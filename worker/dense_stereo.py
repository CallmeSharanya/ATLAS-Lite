"""CPU stereo reconstruction using camera poses from COLMAP."""

import logging
from itertools import combinations
from pathlib import Path

import cv2
import numpy as np
import open3d as o3d
import pycolmap


logger = logging.getLogger("atlas-worker")


def prepare_stereo(reconstruction: pycolmap.Reconstruction, image_dir: Path, root: Path) -> Path:
    workspace = root / "stereo"
    if (workspace / "sparse" / "images.bin").is_file():
        return workspace
    model_dir = root / "registered"
    model_dir.mkdir()
    reconstruction.write(model_dir)
    options = pycolmap.UndistortCameraOptions()
    options.max_image_size = 1280
    pycolmap.undistort_images(workspace, model_dir, image_dir, undistort_options=options)
    return workspace


def densify(
    reconstruction: pycolmap.Reconstruction, image_dir: Path, root: Path, output: Path,
    *, preferred_prefix: str = "refine-",
) -> int:
    cv2.setNumThreads(4)
    workspace = prepare_stereo(reconstruction, image_dir, root)
    model = pycolmap.Reconstruction(workspace / "sparse")

    points = {key: point.xyz for key, point in model.points3D.items()}
    if len(points) < 50:
        return 0
    views = [model.images[key] for key in model.reg_image_ids()]
    observed = {
        view.image_id: {point.point3D_id for point in view.get_observation_points2D()}
        for view in views
    }
    centers = {view.image_id: view.projection_center() for view in views}

    # Select pairs with shared landmarks and enough parallax for depth.
    pairs = []
    for first, second in combinations(views, 2):
        shared = observed[first.image_id] & observed[second.image_id]
        if len(shared) < 35:
            continue
        landmarks = np.asarray([points[key] for key in shared])
        center = np.median(landmarks, axis=0)
        left = centers[first.image_id] - center
        right = centers[second.image_id] - center
        cosine = np.dot(left, right) / max(np.linalg.norm(left) * np.linalg.norm(right), 1e-12)
        angle = np.degrees(np.arccos(np.clip(cosine, -1, 1)))
        if 3 <= angle <= 27:
            score = len(shared) / (1 + abs(angle - 12) / 12)
            pairs.append((score, first, second, landmarks))

    xyz = np.asarray(list(points.values()))
    lower, upper = np.percentile(xyz, [1, 99], axis=0)
    span = float(np.linalg.norm(upper - lower))
    if span <= 0:
        return 0
    margin = span * 0.12
    voxel = span / 240
    samples = []
    used = {view.image_id: 0 for view in views}
    ranked = sorted(pairs, key=lambda pair: pair[0], reverse=True)
    preferred = []
    covered = set()
    for index, (_, first, second, _) in enumerate(ranked):
        names = {view.name for view in (first, second) if view.name.startswith(preferred_prefix)}
        if names - covered and len(preferred) < 12:
            preferred.append(index)
            covered.update(names)
    preferred_set = set(preferred)
    order = preferred + [index for index in range(len(ranked)) if index not in preferred_set]
    for index in order:
        _, first, second, landmarks = ranked[index]
        if len(samples) >= 28:
            break
        if max(used[first.image_id], used[second.image_id]) >= 3:
            continue
        try:
            points_pair, colors = stereo_pair(workspace / "images", first, second, landmarks)
        except cv2.error as error:
            logger.debug("Could not rectify or match pair %s and %s: %s", first.name, second.name, error)
            continue
        inside = np.all((points_pair >= lower - margin) & (points_pair <= upper + margin), axis=1)
        logger.debug("stereo points in bounds: %s", np.count_nonzero(inside))
        if np.count_nonzero(inside) < 250:
            continue
        points_pair, colors = points_pair[inside], colors[inside]
        # Each pair contributes at most one vote per voxel.
        keys = np.floor(points_pair / voxel).astype(np.int32)
        _, first_samples = np.unique(keys, axis=0, return_index=True)
        samples.append((keys[first_samples], points_pair[first_samples], colors[first_samples]))
        used[first.image_id] += 1
        used[second.image_id] += 1

    logger.info("step=stereo_pairs candidates=%s usable=%s", len(pairs), len(samples))
    if len(samples) < 2:
        return 0
    keys, positions, colors = (np.concatenate(parts) for parts in zip(*samples))
    _, inverse, counts = np.unique(keys, axis=0, return_inverse=True, return_counts=True)
    supported = counts >= 2
    logger.info("step=stereo_fusion supported=%s sparse=%s", np.count_nonzero(supported), len(points))
    if np.count_nonzero(supported) < max(800, len(points) * 1.5):
        return 0

    def average(values):
        return np.column_stack([
            np.bincount(inverse, weights=axis)[supported] / counts[supported]
            for axis in values.T
        ])

    cloud = o3d.geometry.PointCloud()
    cloud.points = o3d.utility.Vector3dVector(average(positions))
    cloud.colors = o3d.utility.Vector3dVector(average(colors) / 255)
    if not o3d.io.write_point_cloud(str(output), cloud):
        raise RuntimeError("Could not write dense stereo points")
    return len(cloud.points)


def stereo_pair(
    directory: Path, first: pycolmap.Image, second: pycolmap.Image, landmarks: np.ndarray
) -> tuple[np.ndarray, np.ndarray]:
    left = cv2.imread(str(directory / first.name))
    right = cv2.imread(str(directory / second.name))
    if left is None or right is None:
        raise RuntimeError("Could not read undistorted images")
    height, width = left.shape[:2]
    size = (width, height)
    k1 = first.camera.calibration_matrix()
    k2 = second.camera.calibration_matrix()
    k2 = np.diag([width / right.shape[1], height / right.shape[0], 1.0]) @ k2
    right = cv2.resize(right, size)
    left_pose = first.cam_from_world().matrix()
    right_pose = second.cam_from_world().matrix()
    left_rotation, left_offset = left_pose[:, :3], left_pose[:, 3]
    # Convert the right camera pose from world coordinates to the left camera.
    relative_rotation = right_pose[:, :3] @ left_rotation.T
    relative_offset = right_pose[:, 3] - relative_rotation @ left_offset
    r1, r2, p1, p2, q, roi1, roi2 = cv2.stereoRectify(
        k1, None, k2, None, size, relative_rotation, relative_offset,
        flags=cv2.CALIB_ZERO_DISPARITY, alpha=-1,
    )
    empty = (np.empty((0, 3)), np.empty((0, 3)))
    if abs(p2[0, 3]) < abs(p2[1, 3]) or abs(p2[0, 3]) < 1e-9:
        logger.debug("stereo pair has vertical disparity: %s %s", p2[0, 3], p2[1, 3])
        return empty
    depth = ((landmarks @ left_rotation.T + left_offset) @ r1.T)[:, 2]
    if np.count_nonzero(depth > 0) < 20:
        return empty
    near, far = np.percentile(depth[depth > 0], [5, 95])
    near *= 0.87
    far *= 1.20
    disparities = sorted((-p2[0, 3] / near, -p2[0, 3] / far))
    minimum = int(np.floor(disparities[0])) - 3
    count = max(16, 16 * int(np.ceil((disparities[1] + 4 - minimum) / 16)))
    if count > 320 or max(abs(minimum), abs(minimum + count)) >= width * 0.75:
        logger.debug("disparity range rejected: min=%s count=%s width=%s", minimum, count, width)
        return empty

    def rectify(image, camera, rotation, projection):
        maps = cv2.initUndistortRectifyMap(camera, None, rotation, projection, size, cv2.CV_16SC2)
        return cv2.remap(image, *maps, interpolation=cv2.INTER_LINEAR)

    left = rectify(left, k1, r1, p1)
    right = rectify(right, k2, r2, p2)
    left_gray, right_gray = (cv2.cvtColor(image, cv2.COLOR_BGR2GRAY) for image in (left, right))

    def match(a, b, low):
        return cv2.StereoSGBM_create(
            minDisparity=low, numDisparities=count, blockSize=5,
            P1=200, P2=800, uniquenessRatio=12,
            speckleWindowSize=100, speckleRange=2,
            disp12MaxDiff=1,
        ).compute(a, b).astype(np.float32) / 16

    disparity = match(left_gray, right_gray, minimum)
    # Reject mismatches and occlusions by matching in both directions.
    reverse = match(right_gray, left_gray, -minimum - count + 1)
    x, y, w, h = cv2.getValidDisparityROI(roi1, roi2, minimum, count, 5)
    rows, cols = np.mgrid[y:y + h:2, x:x + w:2]
    values = disparity[rows, cols]
    right_cols = np.rint(cols - values).astype(np.int32)
    reverse_values = reverse[rows, np.clip(right_cols, 0, width - 1)]
    valid = (
        (values >= minimum) & (right_cols >= 0) & (right_cols < width)
        & (reverse_values >= -minimum - count + 1)
        & (np.abs(values + reverse_values) <= 1.25)
    )
    rectified = cv2.reprojectImageTo3D(disparity, q)[rows[valid], cols[valid]]
    depths = rectified[:, 2]
    valid_depth = np.isfinite(rectified).all(axis=1) & (depths >= near) & (depths <= far)
    world = (rectified[valid_depth] @ r1 - left_offset) @ left_rotation
    colors = left[rows[valid][valid_depth], cols[valid][valid_depth], ::-1]
    logger.debug("stereo result valid=%s inside_depth=%s roi=%s min=%s count=%s", np.count_nonzero(valid), len(world), (x, y, w, h), minimum, count)
    return world, colors
