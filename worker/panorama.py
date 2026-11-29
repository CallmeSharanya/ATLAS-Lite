"""Stitch a fixed-center camera sweep into an equirectangular image."""

from pathlib import Path

import cv2
import numpy as np
from scipy.optimize import minimize_scalar
from scipy.spatial.transform import Rotation


class PanoramaError(RuntimeError):
    pass


def nearest_rotation(matrix):
    left, _, right = np.linalg.svd(matrix)
    flip = np.diag([1, 1, np.linalg.det(left @ right)])
    return left @ flip @ right


def camera(focal, width, height):
    return np.array([[focal, 0, (width - 1) / 2], [0, focal, (height - 1) / 2], [0, 0, 1]])


def stitch_panorama(paths: list[Path], output: Path) -> dict:
    cv2.setNumThreads(4)
    detector = cv2.SIFT_create(nfeatures=2600)
    matcher = cv2.BFMatcher()
    frames = []
    for path in paths:
        pixels = cv2.imread(str(path))
        if pixels is None:
            continue
        keypoints, descriptors = detector.detectAndCompute(cv2.cvtColor(pixels, cv2.COLOR_BGR2GRAY), None)
        if descriptors is not None:
            frames.append((pixels, np.float32([point.pt for point in keypoints]), descriptors))
    if len(frames) < 3:
        raise PanoramaError("Too few clear frames. Turn slowly from one spot and keep neighboring views overlapping.")

    height, width = frames[0][0].shape[:2]

    def match(first, second):
        _, points, descriptors = frames[first]
        _, other, other_descriptors = frames[second]
        pairs = [a for pair in matcher.knnMatch(descriptors, other_descriptors, k=2)
                 if len(pair) == 2 for a, b in [pair] if a.distance < 0.72 * b.distance]
        if len(pairs) < 20:
            return None
        source = np.float32([points[pair.queryIdx] for pair in pairs])
        target = np.float32([other[pair.trainIdx] for pair in pairs])
        method = cv2.USAC_MAGSAC
        matrix, mask = cv2.findHomography(source, target, method, 3)
        if matrix is None or mask is None or mask.sum() < 18 or mask.mean() < 0.33:
            return None
        if not np.isfinite(matrix).all() or np.linalg.det(matrix) <= 0:
            return None
        return matrix

    # Fit the focal length that makes adjacent homographies most like pure rotations.
    adjacent = {index: match(index, index + 1) for index in range(len(frames) - 1)}
    links = [matrix for matrix in adjacent.values() if matrix is not None]

    def focal_error(focal):
        intrinsic = camera(focal, width, height)
        inverse = np.linalg.inv(intrinsic)
        errors = []
        for matrix in links:
            singular = np.linalg.svd(inverse @ matrix @ intrinsic, compute_uv=False)
            errors.append(float(np.log(singular[0] / singular[-1])))
        return np.median(errors) + 0.018 * abs(np.log(focal / (0.8 * max(width, height))))

    if len(links) < 2:
        raise PanoramaError("The video has too few overlapping views for a panorama.")
    focal = minimize_scalar(focal_error, bounds=(0.45 * max(width, height), 1.5 * max(width, height)), method="bounded").x
    intrinsic = camera(focal, width, height)
    inverse = np.linalg.inv(intrinsic)

    start = next(index for index, matrix in adjacent.items() if matrix is not None)
    rotations = {start: np.eye(3)}
    for index in range(start + 1, len(frames)):
        for anchor in list(rotations)[-3:][::-1]:
            if index - anchor > 8:
                break
            matrix = adjacent[anchor] if index == anchor + 1 else match(anchor, index)
            if matrix is not None:
                rotations[index] = rotations[anchor] @ nearest_rotation(inverse @ matrix @ intrinsic).T
                break

    if len(rotations) < 3:
        raise PanoramaError("The video breaks between views. Film one slow turn from a fixed spot.")

    used = list(rotations)
    end = used[-1]
    if end - used[0] > 6:
        # Correct accumulated drift when a complete turn returns to its first view.
        closing = match(start, end)
        if closing is not None:
            goal = nearest_rotation(inverse @ closing @ intrinsic).T
            correction = Rotation.from_matrix(goal @ rotations[end].T).as_rotvec()
            if np.linalg.norm(correction) < np.radians(35):
                for index in used:
                    rotations[index] = Rotation.from_rotvec(correction * (index - start) / (end - start)).as_matrix() @ rotations[index]

    return render(frames, rotations, intrinsic, output)


def render(frames, rotations, intrinsic, output):
    width, height = 3072, 1536
    yaw = ((np.arange(width, dtype=np.float32) + 0.5) / width - 0.5) * (2 * np.pi)
    pitch = (0.5 - (np.arange(height, dtype=np.float32) + 0.5) / height) * np.pi
    rays = np.stack(np.broadcast_arrays(
        np.cos(pitch[:, None]) * np.sin(yaw), -np.sin(pitch[:, None]),
        np.cos(pitch[:, None]) * np.cos(yaw),
    ), axis=-1)
    image = np.full((height, width, 3), (42, 45, 45), dtype=np.uint8)
    # Choose the most central observation at each direction. This avoids
    # ghosting moving people or blending misaligned foreground objects.
    best = np.zeros((height, width), dtype=np.float32)
    for index, rotation in rotations.items():
        pixels = frames[index][0]
        h, w = pixels.shape[:2]
        for start in range(0, height, 96):
            rows = slice(start, start + 96)
            local = rays[rows] @ rotation.astype(np.float32)
            z = local[..., 2]
            safe = np.maximum(z, 1e-5)
            x = local[..., 0] * intrinsic[0, 0] / safe + intrinsic[0, 2]
            y = local[..., 1] * intrinsic[1, 1] / safe + intrinsic[1, 2]
            distance = np.minimum.reduce([x, y, w - 1 - x, h - 1 - y])
            score = np.where((z > 0) & (distance > 1), z + np.minimum(distance / 50, 1) * 0.02, 0)
            mask = score > best[rows]
            if np.any(mask):
                u = np.rint(x[mask]).astype(np.int32)
                v = np.rint(y[mask]).astype(np.int32)
                image[rows][mask] = pixels[v, u]
                best[rows][mask] = score[mask]
    if not cv2.imwrite(str(output), image, [cv2.IMWRITE_JPEG_QUALITY, 93]):
        raise PanoramaError("Could not save the stitched panorama.")
    horizon = best[height // 2 - 64:height // 2 + 64]
    coverage = float(np.any(horizon > 0, axis=0).mean())
    # Open partial panoramas facing a solid part of the capture.
    band = (best[height // 2 - 256:height // 2 + 256] > 0).mean(axis=0)
    window = width // 6
    scores = np.convolve(np.pad(band, (window // 2, window // 2 - 1), mode="wrap"), np.ones(window), mode="valid")
    heading = width // 2
    if scores[heading] < scores.max() * 0.9:
        candidates = np.flatnonzero(scores >= scores.max() * 0.98)
        heading = candidates[np.argmin(np.abs(candidates - heading))]
    return {
        "horizontal_coverage": round(360 * coverage),
        "initial_yaw": round(float(yaw[heading]), 4),
        "frames": len(rotations),
    }
