"""Recover the outside of a low-texture object from its foreground silhouettes."""

from dataclasses import dataclass
from functools import lru_cache
import logging
import os
from pathlib import Path

import cv2
import numpy as np
import pycolmap
from PIL import Image


logger = logging.getLogger("atlas-worker")


@dataclass
class View:
    pixels: np.ndarray
    mask: np.ndarray
    distance: np.ndarray
    projection: np.ndarray
    center: np.ndarray
    ray: np.ndarray
    up: np.ndarray
    span: float
    clipped: bool


@lru_cache(maxsize=1)
def mask_session():
    import onnxruntime as ort
    import pooch

    directory = Path(os.getenv("ATLAS_MODEL_DIR") or Path(__file__).with_name(".models"))
    filename = pooch.retrieve(
        "https://github.com/danielgatis/rembg/releases/download/v0.0.0/isnet-general-use.onnx",
        "md5:fc16ebd8b0c10d971d3513d564d01e29",
        path=directory, fname="isnet-general-use.onnx",
    )
    options = ort.SessionOptions()
    options.intra_op_num_threads = 4
    options.inter_op_num_threads = 1
    return ort.InferenceSession(filename, sess_options=options, providers=["CPUExecutionProvider"])


def foreground_probability(rgb):
    session = mask_session()
    image = np.asarray(Image.fromarray(rgb).resize((1024, 1024), Image.Resampling.LANCZOS), dtype=np.float32)
    image = image / max(float(image.max()), 1e-6) - 0.5
    output = session.run(None, {session.get_inputs()[0].name: image.transpose(2, 0, 1)[None]})[0][0, 0]
    low, high = float(output.min()), float(output.max())
    if high <= low:
        return np.zeros(rgb.shape[:2], dtype=np.float32)
    return cv2.resize((output - low) / (high - low), (rgb.shape[1], rgb.shape[0]))


def foreground_view(frame, directory: Path) -> View | None:
    pixels = cv2.imread(str(directory / frame.name))
    if pixels is None:
        return None
    rgb = cv2.cvtColor(pixels, cv2.COLOR_BGR2RGB)
    probability = foreground_probability(rgb)
    binary = np.uint8(probability >= 0.5)
    count, labels, stats, _ = cv2.connectedComponentsWithStats(binary, connectivity=8)
    if count < 2:
        return None
    component = int(np.argmax(stats[1:, cv2.CC_STAT_AREA])) + 1
    x, y, width, height, area = stats[component]
    h, w = binary.shape
    clipped = x < 3 or y < 3 or x + width > w - 3 or y + height > h - 3
    if not 0.025 <= area / (h * w) <= 0.65:
        return None
    mask = np.uint8(labels == component)
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    cv2.drawContours(mask, contours, -1, 1, cv2.FILLED)
    distance = cv2.distanceTransform(mask, cv2.DIST_L2, 3) - cv2.distanceTransform(1 - mask, cv2.DIST_L2, 3)
    calibration = frame.camera.calibration_matrix()
    pose = frame.cam_from_world().matrix()
    pixel = np.array([x + width / 2, y + height / 2, 1])
    ray = pose[:, :3].T @ np.linalg.solve(calibration, pixel)
    ray /= np.linalg.norm(ray)
    span = max(width / calibration[0, 0], height / calibration[1, 1])
    return View(rgb, mask, distance, (calibration @ pose).astype(np.float32), frame.projection_center(), ray, -pose[1, :3], span, clipped)


def project(positions, view):
    camera = positions @ view.projection[:, :3].T + view.projection[:, 3]
    depth = camera[:, 2]
    with np.errstate(divide="ignore", invalid="ignore"):
        pixels = camera[:, :2] / np.maximum(depth[:, None], 1e-6)
    width, height = view.mask.shape[1], view.mask.shape[0]
    valid = (
        (depth > 0) & (pixels[:, 0] >= 0) & (pixels[:, 0] < width - 1)
        & (pixels[:, 1] >= 0) & (pixels[:, 1] < height - 1)
    )
    uv = np.rint(pixels[valid]).astype(np.int32)
    return valid, uv


def object_center(views):
    def fit(inliers):
        projectors = [np.eye(3) - np.outer(view.ray, view.ray) for view in inliers]
        return np.linalg.lstsq(
            np.sum(projectors, axis=0),
            np.sum([matrix @ view.center for matrix, view in zip(projectors, inliers)], axis=0),
            rcond=None,
        )[0]

    complete = [view for view in views if not view.clipped]
    if len(complete) < 7:
        return None
    center = fit(complete)
    offsets = np.array([center - view.center for view in complete])
    rays = np.array([view.ray for view in complete])
    directions = offsets / np.linalg.norm(offsets, axis=1, keepdims=True).clip(min=1e-8)
    errors = np.linalg.norm(np.cross(rays, directions), axis=1)
    keep = (errors <= max(0.045, min(0.15, float(np.median(errors)) * 2.5))) & (np.sum(rays * directions, axis=1) > 0)
    filtered = [view for view, valid in zip(complete, keep) if valid]
    logger.info("step=object_alignment consistent_masks=%s", len(filtered))
    if len(filtered) < 7:
        return None
    center = fit(filtered)
    position = np.asarray([center], dtype=np.float32)
    for view in views:
        if not view.clipped:
            continue
        valid, uv = project(position, view)
        if valid[0] and view.distance[uv[0, 1], uv[0, 0]] > 0:
            filtered.append(view)
    return center, filtered


def support_plane(model, center, up, width):
    import open3d as o3d

    xyz = np.asarray([point.xyz for point in model.points3D.values()])
    nearby = xyz[np.linalg.norm(xyz - center, axis=1) < 1.8 * width]
    cloud = o3d.geometry.PointCloud(o3d.utility.Vector3dVector(nearby))
    for _ in range(5):
        if len(cloud.points) < 45:
            break
        coefficients, indices = cloud.segment_plane(
            distance_threshold=width * 0.012, ransac_n=3, num_iterations=500,
        )
        if len(indices) < 35:
            break
        normal = coefficients[:3]
        if np.dot(normal, up) < 0:
            coefficients = -coefficients
            normal = -normal
        offset = float(center @ normal + coefficients[3])
        if np.dot(normal, up) >= 0.8 and 0.065 * width < offset < 0.65 * width:
            logger.info("step=object_floor points=%s relative_height=%.3f", len(indices), offset / width)
            return coefficients
        cloud = cloud.select_by_index(indices, invert=True)
    return None


def carve(center, views, model):
    from scipy.ndimage import gaussian_filter, label, maximum_filter

    offsets = np.array([view.center - center for view in views])
    distances = np.linalg.norm(offsets, axis=1)
    if np.any(distances <= 1e-6):
        return None
    directions = offsets / distances[:, None]
    separation = float(np.min(directions @ directions.T))
    logger.info("step=object_coverage degrees=%.1f", np.degrees(np.arccos(np.clip(separation, -1, 1))))
    if separation > 0.1:
        return None
    width = float(np.median([view.span * distance for view, distance in zip(views, distances) if not view.clipped]))
    if not np.isfinite(width) or width <= 1e-6:
        return None

    up = np.mean([view.up for view in views], axis=0)
    length = np.linalg.norm(up)
    if length < 1e-6:
        return None
    up /= length
    floor = support_plane(model, center, up, width)
    if floor is not None:
        up = floor[:3]

    resolution = 121
    bound = width * 0.78
    origin = (center - bound).astype(np.float32)
    step = 2 * bound / (resolution - 1)
    coordinate = (np.arange(resolution, dtype=np.float32) * step)
    dy, dz = [plane.ravel() for plane in np.meshgrid(coordinate, coordinate, indexing="ij")]
    volume = np.zeros((resolution, resolution, resolution), dtype=np.float32)
    # Allow a few inconsistent masks instead of cutting gaps through the surface.
    minimum_views = max(6, int(np.ceil(sum(not view.clipped for view in views) * 0.75)))
    for index, dx in enumerate(coordinate):
        positions = origin + np.column_stack((np.full_like(dy, dx), dy, dz))
        votes = np.zeros(len(positions), dtype=np.uint8)
        observations = np.zeros(len(positions), dtype=np.uint8)
        for view in views:
            valid, uv = project(positions, view)
            observations += valid
            votes[valid] += view.distance[uv[:, 1], uv[:, 0]] >= -2
        # Cropped images constrain only the part of the object visible in frame.
        occupied = (observations >= minimum_views) & (votes >= observations * 0.88)
        if floor is not None:
            occupied &= positions @ floor[:3] + floor[3] >= -step
        volume[index] = occupied.reshape(resolution, resolution)

    if floor is not None:
        # Near the floor, retain the footprint under the object and remove flat
        # protrusions caused by cast shadows in the segmentation masks.
        indices = np.argwhere(volume)
        height = (origin + indices * step) @ floor[:3] + floor[3]
        base = indices[height < width * 0.055]
        lifted = base + np.rint(floor[:3] * (width * 0.085 / step)).astype(int)
        lifted = np.clip(lifted, 0, resolution - 1)
        above = maximum_filter(volume, size=5)
        unsupported = base[above[tuple(lifted.T)] == 0]
        volume[tuple(unsupported.T)] = 0

    components, count = label(volume)
    if not count:
        return None
    largest = np.argmax(np.bincount(components.ravel())[1:]) + 1
    solid = components == largest
    logger.info("step=object_volume occupied_fraction=%.4f", solid.mean())
    if not 0.002 <= solid.mean() <= 0.3:
        return None
    if any(np.any(face) for axis in range(3) for face in (solid.take(0, axis), solid.take(-1, axis))):
        return None
    return gaussian_filter(solid.astype(np.float32), 0.95), origin, step, up


def color_vertices(mesh, views):
    positions = np.asarray(mesh.vertices, dtype=np.float32)
    normals = np.asarray(mesh.vertex_normals, dtype=np.float32)
    total = np.zeros((len(positions), 3))
    weights = np.zeros(len(positions))
    for view in views:
        valid, uv = project(positions, view)
        indices = np.flatnonzero(valid)
        margin = view.distance[uv[:, 1], uv[:, 0]]
        inside = margin >= 1
        indices, uv = indices[inside], uv[inside]
        rays = view.center - positions[indices]
        rays /= np.linalg.norm(rays, axis=1, keepdims=True).clip(min=1e-8)
        facing = np.clip(np.sum(normals[indices] * rays, axis=1), 0, 1)
        weight = facing ** 5 * np.minimum(margin[inside] / 5, 1)
        color = view.pixels[uv[:, 1], uv[:, 0]] / 255
        total[indices] += color * weight[:, None]
        weights[indices] += weight
    known = weights > 1e-5
    if not np.any(known):
        return False
    total[known] /= weights[known, None]
    # Carry nearby measured color around the floor edge into unobserved vertices.
    from scipy.spatial import cKDTree

    if np.any(~known):
        _, nearest = cKDTree(positions[known]).query(positions[~known])
        total[~known] = total[known][nearest]
    # Vertex colors in glTF are linear, while photo pixels are sRGB.
    linear = np.where(total <= 0.04045, total / 12.92, ((total + 0.055) / 1.055) ** 2.4)
    mesh.visual.vertex_colors = np.rint(np.clip(linear, 0, 1) * 255).astype(np.uint8)
    return True


def reconstruct_object(
    workspace: Path, output: Path, *, preferred_prefix: str | None = None,
) -> np.ndarray | None:
    from skimage.measure import marching_cubes
    import trimesh

    model = pycolmap.Reconstruction(workspace / "sparse")
    frames = sorted((model.images[key] for key in model.reg_image_ids()), key=lambda frame: frame.name)
    if len(frames) < 7:
        return None
    if len(frames) > 28:
        additions = [frame for frame in frames if preferred_prefix and frame.name.startswith(preferred_prefix)]
        remaining = [frame for frame in frames if not preferred_prefix or not frame.name.startswith(preferred_prefix)]
        indices = np.linspace(0, len(remaining) - 1, 28 - len(additions), dtype=int)
        frames = [remaining[index] for index in indices] + additions
    views = [
        view for frame in frames
        if (view := foreground_view(frame, workspace / "images")) is not None
    ]
    logger.info("step=object_masks usable=%s registered=%s", len(views), len(frames))
    if len(views) < 7:
        return None
    estimated = object_center(views)
    if estimated is None:
        return None
    center, views = estimated
    carved = carve(center, views, model)
    if carved is None:
        return None
    volume, origin, step, up = carved
    vertices, triangles, _, _ = marching_cubes(volume, level=0.5, spacing=(step,) * 3)
    mesh = trimesh.Trimesh(vertices=vertices + origin, faces=triangles, process=False)
    if mesh.volume < 0:
        mesh.invert()
    if not color_vertices(mesh, views):
        return None
    for view in views:
        front = view.center - center
        front -= up * np.dot(up, front)
        length = np.linalg.norm(front)
        if length > 1e-6:
            front /= length
            break
    else:
        return None
    right = np.cross(up, front)
    transform = np.eye(4)
    transform[:3, :3] = np.stack((right, up, front))
    transform[:3, 3] = -transform[:3, :3] @ mesh.bounding_box.centroid
    mesh.apply_transform(transform)
    mesh.export(str(output), file_type="glb", include_normals=True)
    logger.info("step=object_surface views=%s vertices=%s triangles=%s", len(views), len(vertices), len(triangles))
    return transform
