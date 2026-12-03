"""Build master and runtime deliverables with timing-preserving atlases."""

import base64
import json
import math
import shutil
import subprocess
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageSequence

from asset_motion import interpolation_pair, rife_pair, split_duration
from gpu_safeguard import GpuUnavailable


GUTTER = 2


def write_json(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def load_rgba(path):
    with Image.open(path) as im:
        return np.asarray(im.convert("RGBA"))


def resize_runtime(sprite, size, pixel_art):
    if sprite.size == size:
        return sprite.copy()
    if pixel_art:
        return sprite.resize(size, Image.Resampling.NEAREST)
    return sprite.convert("RGBa").resize(size, Image.Resampling.LANCZOS).convert("RGBA")


def bleed_transparent_rgb(sprite, radius=3):
    rgba = np.array(sprite)
    empty = rgba[:, :, 3] == 0
    if not empty.any() or empty.all():
        return sprite
    distance, labels = cv2.distanceTransformWithLabels(
        empty.astype(np.uint8), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL
    )
    fill = empty & (distance <= radius)
    nearest = np.zeros((int(labels.max()) + 1, 3), dtype=np.uint8)
    nearest[labels[~empty]] = rgba[~empty, :3]
    rgba[fill, :3] = nearest[labels[fill]]
    return Image.fromarray(rgba)


def fit_size(source, bounds):
    if bounds is None:
        return source
    factor = min(bounds[0] / source[0], bounds[1] / source[1])
    return (max(1, round(source[0] * factor)), max(1, round(source[1] * factor)))


def save_atlas(output, frames, size, maximum, check_cancel):
    w, h = size
    sx, sy = w + GUTTER * 2, h + GUTTER * 2
    cols = min(math.ceil(math.sqrt(len(frames))), maximum // sx)
    rows = maximum // sy
    if not cols or not rows:
        raise ValueError(f"Runtime sprite {w}×{h} with padding exceeds atlas limit {maximum}. Set a smaller runtime target.")
    pages = output / "atlas"
    pages.mkdir()
    capacity = cols * rows
    for page, start in enumerate(range(0, len(frames), capacity), 1):
        check_cancel()
        items = frames[start:start + capacity]
        atlas = Image.new("RGBA", (min(cols, len(items)) * sx, math.ceil(len(items) / cols) * sy))
        path = f"atlas/atlas_{page:03}.png"
        for i, frame in enumerate(items):
            check_cancel()
            x, y = (i % cols) * sx + GUTTER, (i // cols) * sy + GUTTER
            pixels = load_rgba(output / frame["file"])
            # Extrude edge RGB into transparent padding to reduce texture bleeding.
            padded = np.pad(pixels, ((GUTTER, GUTTER), (GUTTER, GUTTER), (0, 0)), mode="edge")
            padded[:GUTTER, :, 3] = padded[-GUTTER:, :, 3] = 0
            padded[:, :GUTTER, 3] = padded[:, -GUTTER:, 3] = 0
            atlas.paste(Image.fromarray(padded), (x - GUTTER, y - GUTTER))
            frame.update(atlas=path, rect=[x, y, w, h])
        atlas.save(output / path)


def package_asset(output, source, originals, source_size, crop, scale, options, profile, check_cancel):
    master_dir, runtime_dir = output / "master" / "frames", output / "runtime" / "frames"
    input_dir, mask_dir = output / "debug" / "source_frames", output / "debug" / "masks"
    for directory in (master_dir, runtime_dir, input_dir, mask_dir, output / "debug" / "failed_frames", output / "debug" / "pixel_data"):
        directory.mkdir(parents=True, exist_ok=True)
    full = (source_size[0] * scale, source_size[1] * scale)
    if max(full) > 16384 or full[0] * full[1] > 64_000_000:
        raise ValueError("Master canvas exceeds 16,384 px or 64 megapixels. Reduce upscale.")
    x, y, width, height = crop
    size = fit_size((width * scale, height * scale), options.target)
    if max(size) + 2 * GUTTER > options.atlas_size:
        raise ValueError("Runtime frame exceeds the atlas. Choose a smaller runtime target.")
    runtime, skipped = [], []
    rife_error = None
    backend = ("rife-ncnn-vulkan" if options.rife_device == "gpu" else "rife-ncnn-cpu") if options.rife_exe else "opencv-flow-cpu"

    def write_runtime(sprite, frame, duration, generated=False, interpolation_time=None):
        number = len(runtime) + 1
        name = f"runtime/frames/frame_{number:04}.{options.runtime_format}"
        pillow_format = "WEBP" if options.runtime_format == "webp" else "PNG"
        img = bleed_transparent_rgb(resize_runtime(sprite, size, profile.pixel_art))
        img.save(output / name, format=pillow_format, **({"lossless": True, "exact": True} if pillow_format == "WEBP" else {}))
        pixel_file = f"debug/pixel_data/frame_{number:04}.js"
        encoded = base64.b64encode((output / name).read_bytes()).decode("ascii")
        (output / pixel_file).write_text(
            f'window.previewPixelSource = "data:image/{options.runtime_format};base64,{encoded}";\n', encoding="ascii"
        )
        mask = f"debug/masks/frame_{number:04}.png"
        img.getchannel("A").save(output / mask)
        if frame["qaStatus"] == "MANUAL REVIEW REQUIRED" and not generated:
            shutil.copyfile(output / name, output / "debug" / "failed_frames" / Path(name).name)
        row = {k: frame[k] for k in ("sourceIndex", "sourceFile", "masterFile", "qaStatus", "upscaleProvider",
                                     "segmentationProvider") if k in frame}
        row.update(file=name, durationMs=duration, alphaFile=mask, pixelFile=pixel_file, interpolated=generated)
        if generated:
            row.pop("upscaleProvider", None)
            row.pop("segmentationProvider", None)
            row.update(interpolationBackend=backend, interpolationTime=interpolation_time)
        runtime.append(row)

    with Image.open(source) as gif:
        for i, raw in enumerate(ImageSequence.Iterator(gif)):
            check_cancel()
            frame = originals[i]
            number = i + 1
            src_name = f"debug/source_frames/frame_{number:04}.png"
            raw.convert("RGBA").crop((x, y, x + width, y + height)).save(output / src_name)
            with Image.open(output / frame["file"]) as opened:
                restored = opened.convert("RGBA")
            master = Image.new("RGBA", full)
            master.paste(restored, (x * scale, y * scale))
            master_name = f"master/frames/frame_{number:04}.png"
            master.save(output / master_name)
            frame.update(sourceIndex=i, sourceFile=src_name, masterFile=master_name)

            hold = frame["durationMs"]
            parts = split_duration(hold, options.interpolation)
            if len(parts) <= 1 or i == len(originals) - 1:
                write_runtime(restored, frame, hold)
                continue
            if rife_error:
                skipped.append(dict(afterSourceFrame=number, reason=rife_error))
                write_runtime(restored, frame, hold)
                continue
            first = np.asarray(restored)
            second = load_rgba(output / originals[i + 1]["file"])
            estimator, reason = interpolation_pair(first, second)
            if estimator is not None:
                elapsed = 0
                positions = []
                for part in parts[:-1]:
                    elapsed += part
                    positions.append(elapsed / hold)
                try:
                    if options.rife_exe:
                        candidates = list(rife_pair(first, second, positions, estimator, options.rife_exe,
                                                    options.rife_model, check_cancel, options.rife_device))
                    else:
                        candidates = [estimator(t) for t in positions]
                except GpuUnavailable as exc:
                    reason = rife_error = str(exc)
                except (ValueError, OSError, subprocess.SubprocessError) as exc:
                    reason = str(exc)
                else:
                    write_runtime(restored, frame, parts[0])
                    for candidate, duration, t in zip(candidates, parts[1:], positions):
                        write_runtime(Image.fromarray(candidate), frame, duration, True, t)
                    continue
            if reason != "duplicate":
                skipped.append(dict(afterSourceFrame=number, reason=reason))
            write_runtime(restored, frame, hold)
    save_atlas(output, runtime, size, options.atlas_size, check_cancel)
    for frame in originals:
        (output / frame["file"]).unlink()
    (output / "frames").rmdir()
    generated = len(runtime) - len(originals)
    interpolation = dict(multiplier=options.interpolation, requestedBackend=backend if options.interpolation > 1 else None,
                         backend=backend if generated else None, generatedFrames=generated, rejectedIntervals=skipped)
    return runtime, size, full, interpolation


def frame_quality(rgb, alpha, previous, opts, profile):
    visible = alpha > .10
    edge = (alpha > .05) & (alpha < .95)
    solid = alpha > .90
    outside = ~visible
    # Report measurements independently of thresholds used for chroma masks.
    h, w = alpha.shape
    luma = cv2.cvtColor(np.ascontiguousarray(rgb), cv2.COLOR_RGB2GRAY)
    contrast = np.abs(cv2.Laplacian(luma, cv2.CV_32F)) if min(h, w) > 2 else np.zeros_like(luma)
    metrics = dict(edgeFraction=float(edge.mean()), solidFraction=float(solid.mean()),
                   transparentFraction=float(outside.mean()),
                   detailContrast=float(np.mean(contrast[visible])) if visible.any() else 0.)
    if previous is not None:
        metrics["coverageChange"] = abs(float(visible.mean()) - previous)
    warnings = []
    if not opts.qa:
        return metrics, warnings
    if visible.sum() >= 24 and metrics["detailContrast"] > (.55 if profile.fusion else .70) and not profile.pixel_art:
        warnings.append("High local contrast")
    if metrics.get("coverageChange", 0) > .50:
        warnings.append("Large opacity change between source frames")
    return metrics, warnings


def check_runtime(output, runtime, size, source_duration):
    """Check published frame, alpha mask and atlas references independently of mask estimation."""
    problems = []
    previous = None
    seen_indices = []
    if sum(frame["durationMs"] for frame in runtime) != source_duration:
        problems.append("Runtime duration differs from source")
    atlas = None
    atlas_name = None
    try:
        for number, frame in enumerate(runtime, 1):
            pixels = load_rgba(output / frame["file"])
            if not frame["interpolated"]:
                seen_indices.append(frame["sourceIndex"])
            if pixels.shape[:2] != size[::-1]:
                problems.append(f"Frame {number} has wrong runtime size")
            if frame["atlas"] != atlas_name:
                if atlas is not None:
                    atlas.close()
                atlas_name = frame["atlas"]
                atlas = Image.open(output / atlas_name)
            x, y, w, h = frame["rect"]
            atlas_pixels = np.asarray(atlas.crop((x, y, x + w, y + h)))
            if not np.array_equal(atlas_pixels, pixels):
                problems.append(f"Frame {number} does not match atlas rectangle")
            with Image.open(output / frame["alphaFile"]) as mask:
                if not np.array_equal(np.asarray(mask), pixels[:, :, 3]):
                    problems.append(f"Frame {number} does not match its alpha debug mask")
            area = float(np.mean(pixels[:, :, 3] > 25))
            frame["alphaCoverage"] = area
            if previous is not None:
                frame["alphaCoverageChange"] = abs(area - previous)
            previous = area
    finally:
        if atlas is not None:
            atlas.close()
    if seen_indices != list(range(len(seen_indices))):
        problems.append("Missing or reordered original frames")
    return problems
