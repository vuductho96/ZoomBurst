"""Motion estimation, consistency checks, and optional frame interpolation."""

import os
import subprocess
import tempfile
from pathlib import Path

import cv2
import numpy as np
from PIL import Image
from gpu_safeguard import GpuUnavailable, run_guarded_program


def grid(shape):
    return np.indices(shape, dtype=np.float32)[::-1].transpose(1, 2, 0)


def warp(array, coordinates):
    if array.dtype == np.bool_:
        array = array.astype(np.uint8)
    return cv2.remap(array, coordinates, None, cv2.INTER_LINEAR)


def motion(current, previous):
    flow = cv2.calcOpticalFlowFarneback(current, previous, None, .5, 3, 15, 3, 5, 1.2, 0)
    return grid(current.shape) + flow


def verified_motion(current, previous):
    coords = motion(current, previous)
    reverse = motion(previous, current)
    origin = grid(current.shape)
    residual = np.linalg.norm(warp(reverse, coords) - origin, axis=2)
    h, w = current.shape
    x, y = coords.transpose(2, 0, 1)
    inside = (x >= 0) & (x <= w - 1) & (y >= 0) & (y <= h - 1)
    return coords, inside & (residual < 1.5)


def split_duration(duration, multiplier):
    count = min(multiplier, duration)
    return [((i + 1) * duration) // count - (i * duration) // count for i in range(count)] if count else []


def as_premultiplied(rgba):
    rgba = rgba.astype(np.float32) / 255
    rgba[:, :, :3] *= rgba[:, :, 3:]
    return rgba


def from_premultiplied(value):
    alpha = value[:, :, 3:]
    rgb = np.divide(value[:, :, :3], np.maximum(alpha, 1e-5))
    return np.rint(np.clip(np.concatenate((rgb, alpha), axis=2), 0, 1) * 255).astype(np.uint8)


def interpolation_pair(first, second):
    """Return an estimator for a stable interval, or a reason to retain its hold."""
    if np.array_equal(first, second):
        return None, "duplicate"
    if min(first.shape[:2]) < 8:
        return None, "frame too small"
    a, b = as_premultiplied(first), as_premultiplied(second)
    ga, gb = (cv2.cvtColor(np.uint8(f[:, :, :3] * 255), cv2.COLOR_RGB2GRAY) for f in (a, b))
    mask_a, mask_b = a[:, :, 3] > .12, b[:, :, 3] > .12
    foreground_a, foreground_b = mask_a.sum(), mask_b.sum()
    if min(foreground_a, foreground_b) < 8 or min(foreground_a, foreground_b) / max(foreground_a, foreground_b) < .60:
        return None, "visibility changed"
    forward, confidence = verified_motion(ga, gb)
    backward, reverse_confidence = verified_motion(gb, ga)
    aligned = warp(b, forward)
    foreground = mask_a | (aligned[:, :, 3] > .12)
    coverage = np.count_nonzero(confidence & foreground) / max(1, np.count_nonzero(foreground))
    overlap = (mask_a & (aligned[:, :, 3] > .12)).sum() / max(1, foreground.sum())
    if coverage < .65 or overlap < .55 or np.median(np.abs(a - aligned)[foreground]) > .13:
        return None, "motion or appearance discontinuity"

    origin = grid(ga.shape)
    flow_a, flow_b = forward - origin, backward - origin

    def estimate(t):
        from_a, from_b = origin - t * flow_a, origin - (1 - t) * flow_b
        a_t, b_t = warp(a, from_a), warp(b, from_b)
        use_a = warp(confidence, from_a).astype(bool)
        use_b = warp(reverse_confidence, from_b).astype(bool)
        diff_mask = np.abs(a_t[:, :, 3] - b_t[:, :, 3]) > .30
        weights = np.full(ga.shape, t, dtype=np.float32)
        weights[diff_mask] = float(t >= .5)
        weights[use_a & ~use_b] = 0
        weights[use_b & ~use_a] = 1
        result = a_t + (b_t - a_t) * weights[:, :, None]
        coverage_t = np.count_nonzero(result[:, :, 3] > .12)
        expected = (1 - t) * foreground_a + t * foreground_b
        if not .72 <= coverage_t / expected <= 1.28:
            raise ValueError("intermediate alpha coverage changed")
        return from_premultiplied(result)

    return estimate, None


def rife_pair(first, second, times, estimator, executable: Path, model: Path, check_cancel, device):
    """Run a user-installed RIFE v4 NCNN model with an optical-flow alpha check."""
    if device == "gpu" and (os.name != "nt" or max(first.shape[:2]) > 256):
        raise GpuUnavailable("Guarded RIFE Vulkan requires Windows and frames at most 256 px on either side")
    with tempfile.TemporaryDirectory(prefix="zoomburst-rife-") as directory:
        folder = Path(directory)
        for name, rgba in (("a", first), ("b", second)):
            premultiplied = as_premultiplied(rgba)
            Image.fromarray(np.rint(premultiplied[:, :, :3] * 255).astype(np.uint8)).save(folder / f"{name}.png")
        for time in times:
            check_cancel()
            reference = estimator(time)
            out = folder / "result.png"
            out.unlink(missing_ok=True)
            args = [
                str(executable.resolve()), "-0", str(folder / "a.png"), "-1", str(folder / "b.png"),
                "-o", str(out), "-s", str(time), "-m", str(model.resolve()), "-g", "0" if device == "gpu" else "-1", "-j", "1:1:1",
            ]
            if device == "gpu":
                run_guarded_program(args, check_cancel)
            else:
                subprocess.run(args, check=True, capture_output=True, timeout=20,
                               creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0)
            with Image.open(out) as predicted:
                rgb = np.asarray(predicted.convert("RGB"), dtype=np.float32) / 255
            alpha = reference[:, :, 3:].astype(np.float32) / 255
            if rgb.shape != (*alpha.shape[:2], 3) or np.mean(np.abs(rgb - as_premultiplied(reference)[:, :, :3])) > .10:
                raise ValueError("RIFE result diverged from the motion-compensated reference")
            yield from_premultiplied(np.concatenate((np.minimum(rgb, alpha), alpha), axis=2))
