"""GIF sprite extraction with ONNX segmentation and tiled super-resolution."""
import argparse
import json
import hashlib
import os
import sys
import tempfile
import time
import traceback
from pathlib import Path
from contextlib import closing
from dataclasses import replace


class ProcessingCancelled(Exception):
    pass


import cv2
import numpy as np
import onnxruntime as ort
import torch
import torch.nn.functional as F
from PIL import Image, ImageSequence
from onnxruntime.capi.onnxruntime_pybind11_state import Fail, InvalidArgument, InvalidGraph, RuntimeException
from gpu_safeguard import DirectMLWorker, GpuStopFailure, GpuUnavailable, VRAM_LIMIT_BYTES
from asset_options import AssetOptions, PROFILES, parse_background, parse_size
from asset_export import check_runtime, frame_quality, package_asset, write_json
from asset_motion import grid, verified_motion, warp

STAGES = [
    "Extract",
    "Hybrid mask",
    "Alpha matting",
    "Color reconstruction",
    "Temporal alpha",
    "Quality check",
    "Texture restoration",
    "Adaptive fusion",
    "Final export",
]

TILE_SIZE = 48
TILE_HALO = 24
MODEL_SIZE = TILE_SIZE + 2 * TILE_HALO

MODELS = {
    "birefnet-lite": ("onnx-community/BiRefNet_lite-ONNX", "birefnet_lite", "onnx/model_fp16.onnx",
                      "d39b897ceb16ae654c1731f3dba0cf9b368d9cae74b5a57459b455cc8bfec402"),
    "animesharp": ("Kim2091/AnimeSharp", "animesharp", "ONNX/4x-AnimeSharp-fp16-opset17.onnx",
                   "e0f980233bced98fcdba765d2986cc8700c92cf2017c8f78340fce0eda6d11c7"),
    "ultrasharp": ("Kim2091/UltraSharp", "ultrasharp", "ONNX/4x-UltraSharp-fp16-opset17.onnx",
                   "7295b39b71f1d5882fec1ae02f55227f7ca6516f92eae6920ab2a28a39cade73"),
    "birefnet-lite-fp32": ("onnx-community/BiRefNet_lite-ONNX", "birefnet_lite", "onnx/model.onnx",
                          "5600024376f572a557870a5eb0afb1e5961636bef4e1e22132025467d0f03333"),
    "animesharp-fp32": ("Kim2091/AnimeSharp", "animesharp", "ONNX/4x-AnimeSharp-fp32-opset16.onnx",
                        "da3c917439487e0c5b897aae776ce82759dabe8b68a00b0a1fdf5af2f90cc5eb"),
    "ultrasharp-fp32": ("Kim2091/UltraSharp", "ultrasharp", "ONNX/4x-UltraSharp-fp32-opset17.onnx",
                        "c83e0bf4fe1051ec7f2330614aa2edef0ad589d59c718934897a93459b180dd1"),
}
ORT_MODEL_ERRORS = (Fail, InvalidArgument, InvalidGraph, RuntimeException)


class PrecisionFailure(RuntimeError):
    pass

def stage(number: int, i: int, count: int, logs) -> None:
    line = f"{number}/9 {STAGES[number - 1]} | {i + 1}/{count}"
    logs.append(line)
    print(line, flush=True)


def asbyte(a: np.ndarray) -> np.ndarray:
    return np.rint(255.0 * np.clip(a, 0.0, 1.0)).astype(np.uint8)


def resolve_model(cache_dir, name):
    repo, folder, file_name, expected = MODELS[name]
    path = cache_dir / folder / file_name
    if not path.is_file():
        os.environ.setdefault("HF_HOME", str(cache_dir / "_hf_cache"))
        from huggingface_hub import hf_hub_download

        print(f"Setup | Downloading {name} ONNX...", flush=True)
        path = Path(hf_hub_download(repo, file_name, local_dir=cache_dir / folder))
    with path.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != expected:
            raise ValueError(f"Checksum mismatch for {name}: {path}")
    return path


class SpriteEngine:
    """Holds loaded segmentation and super-resolution models across an entire batch."""

    def __init__(self, cache_dir: Path, device_pref: str = "cpu", cancel_file: Path | None = None,
                 model="animesharp", pixel_art=False, pause_file=None, rife_gpu=False) -> None:
        self.cancel_file = cancel_file
        self.pause_file = pause_file
        self.check_cancel()
        available = ort.get_available_providers()
        provider = "CPUExecutionProvider"
        if not pixel_art and device_pref != "cpu" and "DmlExecutionProvider" in available:
            provider = "DmlExecutionProvider"
        if not pixel_art and device_pref == "gpu" and provider == "CPUExecutionProvider":
            raise RuntimeError("GPU mode requires ONNX Runtime DirectML (onnxruntime-directml). Choose CPU or Auto to continue.")
        if (provider == "DmlExecutionProvider" or rife_gpu) and os.name == "nt":
            import msvcrt

            self.gpu_lock = (Path(tempfile.gettempdir()) / "zoomburst-gpu.lock").open("a+b")
            try:
                msvcrt.locking(self.gpu_lock.fileno(), msvcrt.LK_NBLCK, 1)
            except OSError as exc:
                self.gpu_lock.close()
                raise RuntimeError("Another ZoomBurst GPU run is active. Wait for it to finish or choose CPU.") from exc

        self.device = torch.device("cpu")
        threads = min(4, os.cpu_count() or 4)
        torch.set_num_threads(threads)
        cv2.setNumThreads(min(2, threads))
        self.cache_dir = cache_dir
        self.threads = threads
        self.seg_sess = None
        self.sr_path = None
        if not pixel_art:
            self.sr_path = resolve_model(cache_dir, model)
        self.sr_sess = None
        self.gpu = None
        self.info = dict(requested=device_pref, model=None if pixel_art else model,
                         segmentationProvider=None)
        if provider == "DmlExecutionProvider":
            self.info["gpuVramLimitBytes"] = VRAM_LIMIT_BYTES
            try:
                self.gpu = DirectMLWorker(self.sr_path, MODEL_SIZE, self.check_cancel)
                self.info["gpuTileInputSize"] = self.gpu.size
                print(f"Hardware | DirectML tile={self.gpu.size}px | VRAM at startup={self.gpu.peak_bytes / 1024 ** 3:.2f} GiB", flush=True)
            except GpuUnavailable as exc:
                self.use_cpu_after_gpu_failure(exc)
        if not self.gpu and not pixel_art:
            self.load_cpu_upscaler(threads)
        self.log_provider()

    @property
    def upscale_provider(self):
        if getattr(self, "sr_path", True) is None:
            return "nearest-neighbor"
        return "DmlExecutionProvider" if self.gpu else "CPUExecutionProvider"

    def log_provider(self):
        print(f"Engine | Requested={self.info['requested']} | SR={self.upscale_provider}", flush=True)

    def load_cpu_upscaler(self, threads=4, force_fp32=False):
        if self.sr_sess is not None and not force_fp32:
            return
        self.check_cancel()
        options = ort.SessionOptions()
        options.log_severity_level = 3
        options.intra_op_num_threads = threads
        options.enable_mem_pattern = False
        options.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
        for dim, value in {"batch_size": 1, "height": MODEL_SIZE, "width": MODEL_SIZE}.items():
            options.add_free_dimension_override_by_name(dim, value)
        precision = "fp16"
        try:
            self.sr_sess = None if force_fp32 else ort.InferenceSession(
                str(self.sr_path), options, providers=["CPUExecutionProvider"]
            )
        except ORT_MODEL_ERRORS as exc:
            print(f"Safeguard | CPU FP16 model could not initialize: {exc}", flush=True)
        if self.sr_sess is None:
            precision = "fp32"
            path = resolve_model(self.cache_dir, self.info["model"] + "-fp32")
            self.sr_sess = ort.InferenceSession(str(path), options, providers=["CPUExecutionProvider"])
            print("Engine | SR=CPUExecutionProvider (FP32 fallback)", flush=True)
        self.sr_sess.disable_fallback()
        sr_input = self.sr_sess.get_inputs()[0]
        self.sr_input_name = sr_input.name
        self.sr_dtype = np.float16 if "float16" in sr_input.type else np.float32
        self.info["cpuUpscalePrecision"] = precision

    def close(self):
        if self.gpu:
            self.info["peakObservedDedicatedBytes"] = self.gpu.peak_bytes
            self.gpu.close()
            self.gpu = None
        if getattr(self, "gpu_lock", None):
            self.gpu_lock.close()
            self.gpu_lock = None

    def use_cpu_after_gpu_failure(self, exc):
        self.close()
        self.info["gpuFallbackReason"] = str(exc)
        print(f"Safeguard | {exc}. Upscale will continue on CPU.", flush=True)

    def asset_engine_info(self, frames):
        providers = sorted({frame["upscaleProvider"] for frame in frames if "upscaleProvider" in frame})
        provider = providers[0] if len(providers) == 1 else "mixed" if providers else None
        devices = {"DmlExecutionProvider": "gpu", "CPUExecutionProvider": "cpu", "mixed": "mixed", "nearest-neighbor": "cpu"}
        info = dict(self.info, device=devices.get(provider), upscaleProvider=provider, upscaleProviders=providers)
        if self.info.get("segmentationProvider") and not any(f.get("segmentationProvider") for f in frames):
            info["segmentationProvider"] = None
            info.pop("segmentationModel", None)
        if self.gpu:
            info["peakObservedDedicatedBytes"] = self.gpu.peak_bytes
        return info

    def check_cancel(self) -> None:
        if self.cancel_file is not None and self.cancel_file.exists():
            raise ProcessingCancelled()

    def checkpoint(self):
        self.check_cancel()
        while self.pause_file is not None and self.pause_file.exists():
            time.sleep(.15)
            self.check_cancel()

    def segment(self, rgb: np.ndarray) -> np.ndarray:
        """Run BiRefNet-lite on an RGB float32 [0,1] image and return probability map [0,1] at source size."""
        if self.seg_sess is None:
            options = ort.SessionOptions()
            options.log_severity_level = 3
            options.intra_op_num_threads = self.threads
            path = resolve_model(self.cache_dir, "birefnet-lite")
            try:
                self.seg_sess = ort.InferenceSession(str(path), options, providers=["CPUExecutionProvider"])
                self.info["segmentationModel"] = "birefnet-lite"
            except ORT_MODEL_ERRORS:
                path = resolve_model(self.cache_dir, "birefnet-lite-fp32")
                self.seg_sess = ort.InferenceSession(str(path), options, providers=["CPUExecutionProvider"])
                self.info["segmentationModel"] = "birefnet-lite-fp32"
            seg_input = self.seg_sess.get_inputs()[0]
            self.seg_input_name = seg_input.name
            self.seg_dtype = np.float16 if "float16" in seg_input.type else np.float32
            self.info["segmentationProvider"] = "CPUExecutionProvider"
            print("Engine | Seg=CPUExecutionProvider (BiRefNet-lite)", flush=True)
        h, w = rgb.shape[:2]
        resized = cv2.resize(rgb, (1024, 1024), interpolation=cv2.INTER_LINEAR)
        norm = (resized - np.array([0.485, 0.456, 0.406], np.float32)) / np.array([0.229, 0.224, 0.225], np.float32)
        tensor = np.ascontiguousarray(norm.transpose(2, 0, 1)[None], dtype=self.seg_dtype)
        logits = self.seg_sess.run(None, {self.seg_input_name: tensor})[0][0, 0].astype(np.float32)
        prob = 1.0 / (1.0 + np.exp(-np.clip(logits, -30.0, 30.0)))
        return cv2.resize(prob, (w, h), interpolation=cv2.INTER_LINEAR)

    def upscale(self, rgb: np.ndarray, scale: int) -> torch.Tensor:
        try:
            return self.upscale_with_provider(rgb, scale)
        except PrecisionFailure as exc:
            if self.info.get("cpuUpscalePrecision") == "fp32":
                raise
            print(f"Safeguard | {exc}. Retrying this frame with CPU FP32.", flush=True)
            self.load_cpu_upscaler(force_fp32=True)
            return self.upscale_tiles(rgb, scale)

    def upscale_with_provider(self, rgb, scale):
        try:
            return self.upscale_tiles(rgb, scale)
        except GpuUnavailable as exc:
            self.use_cpu_after_gpu_failure(exc)
            self.load_cpu_upscaler()
            self.log_provider()
            return self.upscale_tiles(rgb, scale)

    def upscale_tiles(self, rgb: np.ndarray, scale: int) -> torch.Tensor:
        """Restore overlapping tiles so convolution workspace stays bounded."""
        h, w = rgb.shape[:2]
        model_size = self.gpu.size if self.gpu else MODEL_SIZE
        halo = min(TILE_HALO, model_size // 4)
        tile_size = model_size - 2 * halo
        output = torch.empty((1, 3, h * scale, w * scale), device=self.device)
        for y in range(0, h, tile_size):
            for x in range(0, w, tile_size):
                self.checkpoint()
                bottom, right = min(y + tile_size, h), min(x + tile_size, w)
                top, left = max(0, y - halo), max(0, x - halo)
                tile = self.upscale_tile(rgb[top:bottom + halo, left:right + halo], scale)
                output[..., y * scale:bottom * scale, x * scale:right * scale] = tile[
                    ..., (y - top) * scale:(bottom - top) * scale, (x - left) * scale:(right - left) * scale
                ]
                if self.gpu:
                    time.sleep(0.05)
        return output

    def upscale_tile(self, rgb: np.ndarray, scale: int) -> torch.Tensor:
        h, w = rgb.shape[:2]
        model_size = self.gpu.size if self.gpu else MODEL_SIZE
        padded = np.pad(rgb, ((0, model_size - h), (0, model_size - w), (0, 0)), mode="edge")
        dtype = np.float16 if self.gpu else self.sr_dtype
        model_input = np.ascontiguousarray(padded.transpose(2, 0, 1)[None], dtype=dtype)
        if self.gpu:
            restored = np.frombuffer(self.gpu.run(model_input), dtype=np.float16).reshape(1, 3, model_size * 4, model_size * 4)
        else:
            try:
                restored = self.sr_sess.run(None, {self.sr_input_name: model_input})[0]
            except ORT_MODEL_ERRORS as exc:
                raise PrecisionFailure(f"CPU inference error: {exc}") from exc
            if not np.isfinite(restored).all():
                raise PrecisionFailure("CPU model returned non-finite tile data")
        sr4 = torch.from_numpy(restored[:, :, :h * 4, :w * 4].astype(np.float32)).clamp_(0, 1)
        return F.interpolate(sr4, size=(h * scale, w * scale), mode="area") if scale != 4 else sr4


def guided_filter(guide_rgb: torch.Tensor, src: torch.Tensor, r: int = 2, eps: float = 1e-4) -> torch.Tensor:
    """Fast edge-preserving guided filter on PyTorch tensor (1,C,H,W)."""
    k = 2 * r + 1

    def box(x: torch.Tensor) -> torch.Tensor:
        mode = "reflect" if min(x.shape[-2:]) > r else "replicate"
        return F.avg_pool2d(F.pad(x, (r, r, r, r), mode=mode), k, 1)

    gray = 0.299 * guide_rgb[:, 0:1] + 0.587 * guide_rgb[:, 1:2] + 0.114 * guide_rgb[:, 2:3]
    mean_i = box(gray)
    mean_p = box(src)
    cov_ip = box(gray * src) - mean_i * mean_p
    var_i = box(gray * gray) - mean_i * mean_i
    a = cov_ip / (var_i + eps)
    b = mean_p - a * mean_i
    return (box(a) * gray + box(b)).clamp(0.0, 1.0)


def detect_background(clean, opacity, magenta, override=None, prior=None):
    """Estimate background color and border jitter from frame perimeter."""
    h, w = opacity.shape
    border = np.zeros((h, w), bool)
    border[:2, :] = border[-2:, :] = True
    border[:, :2] = border[:, -2:] = True
    opaque = opacity > 0.95
    if np.any(~opaque):
        return np.zeros(3, np.float32), 0.0, True, 1.0

    samples = clean[border & opaque]
    if override is not None:
        return np.asarray(override, np.float32) / 255, 0.0, False, 1.0
    if magenta:
        pink_samples = samples[np.minimum(samples[:, 0], samples[:, 2]) > samples[:, 1] + 0.06]
        if len(pink_samples) == 0:
            raise ValueError("No magenta background detected on the border")
        samples = pink_samples

    lab = cv2.cvtColor(asbyte(samples.reshape(-1, 1, 3)), cv2.COLOR_RGB2LAB)[:, 0].astype(np.int32)
    bins = lab // 24
    keys = bins @ np.array([121, 11, 1], dtype=np.int32)
    mode = np.argmax(np.bincount(keys))
    bg = np.median(samples[keys == mode], axis=0).astype(np.float32)
    bnoise = np.linalg.norm(samples - bg, axis=1) * 255.0
    nearby = bnoise <= 40
    confidence = float(nearby.mean())
    jitter = min(18.0, float(np.percentile(bnoise[nearby], 75))) if nearby.any() else 0.0
    if prior is not None and confidence > .75 and np.linalg.norm(prior - bg) < .04:
        bg = .8 * bg + .2 * prior
    return bg, jitter, False, confidence


def build_hybrid_mask(
    clean: np.ndarray,
    opacity: np.ndarray,
    sem: np.ndarray,
    tolerance: int,
    magenta: bool,
    override=None,
    prior=None,
    semantic_only=False,
) -> dict:
    """Combine BiRefNet probability, border flood-fill, and enclosed-hole detection."""
    h, w = opacity.shape
    bg, jitter, transparent_bg, confidence = detect_background(clean, opacity, magenta, override, prior)
    if semantic_only and confidence < .65:
        fg_core, bg_def = sem > .92, sem < .06
        alpha = np.clip((sem - .06) / .86, 0, 1).astype(np.float32)
        return dict(alpha=alpha, fg_core=fg_core, bg_def=bg_def, solid_sem=fg_core, pure_fg=fg_core,
                    bg=bg, key=np.ones_like(alpha), pink_bg=False, transparent_bg=False, vfx_chroma=False,
                    confidence=confidence, mask_mode="semantic-trimap")

    if transparent_bg:
        key = opacity.astype(np.float32)
        bg_flood = opacity < 0.05
        pink_bg = False
        pink_ex = np.zeros((h, w), np.float32)
        dist = key * 255.0
        outer = 10.0
    else:
        outer = tolerance * 0.80 + jitter * 0.5
        soft = max(18.0, tolerance * 0.45)
        dist = np.linalg.norm(clean - bg, axis=2) * 255.0
        pink_ex = np.minimum(clean[:, :, 0], clean[:, :, 2]) - clean[:, :, 1]
        pink_bg = (min(bg[0], bg[2]) - bg[1]) > 0.16
        if pink_bg:
            pink = pink_ex > 0.16
            shade = np.maximum(np.abs(clean[:, :, 0] - bg[0]), np.abs(clean[:, :, 2] - bg[2]))
            hue = np.abs(clean[:, :, 0] - clean[:, :, 2] - (bg[0] - bg[2]))
            alt = 255.0 * (shade + 0.5 * hue + 0.25 * np.maximum(0.0, clean[:, :, 1] - bg[1]))
            dist = np.where(pink, np.minimum(dist, alt), dist)

        reach_mask = (dist <= outer + soft).astype(np.uint8)
        ff = np.zeros((h + 2, w + 2), np.uint8)
        for x in range(w):
            if reach_mask[0, x] and ff[1, x + 1] == 0:
                cv2.floodFill(reach_mask, ff, (x, 0), 2)
            if reach_mask[h - 1, x] and ff[h, x + 1] == 0:
                cv2.floodFill(reach_mask, ff, (x, h - 1), 2)
        for y in range(h):
            if reach_mask[y, 0] and ff[y + 1, 1] == 0:
                cv2.floodFill(reach_mask, ff, (0, y), 2)
            if reach_mask[y, w - 1] and ff[y + 1, w] == 0:
                cv2.floodFill(reach_mask, ff, (w - 1, y), 2)
        bg_flood = ff[1:-1, 1:-1] > 0
        key = np.clip((dist - outer) / soft, 0.0, 1.0).astype(np.float32)

    # Solid semantic interior protects pink/red character clothes/eyes from hole punching.
    solid_sem = cv2.erode((sem > 0.94).astype(np.uint8), np.ones((7, 7), np.uint8)) > 0

    # Enclosed background holes (halo filigree, portal rune gaps) outside solid_sem.
    if transparent_bg:
        hole_bg = np.zeros((h, w), bool)
    else:
        hole_thresh = outer + max(18.0, tolerance * 0.45) * (0.85 if pink_bg else 0.55)
        hole_cand = (~bg_flood) & (dist <= hole_thresh) & (~solid_sem)
        if pink_bg:
            hole_cand &= pink_ex > 0.16
        n_cc, lbl, st, _ = cv2.connectedComponentsWithStats(hole_cand.astype(np.uint8), 8)
        strong_cnt = np.bincount(lbl[(dist <= outer * 1.05) & hole_cand], minlength=n_cc)
        keep_hole = (st[:, cv2.CC_STAT_AREA] >= 3) & (strong_cnt >= 1)
        keep_hole[0] = False
        hole_bg = keep_hole[lbl]

    # Detect VFX/semi-transparent chroma scenes (e.g. Portal, tiny flames) where BiRefNet blurs over glow.
    vfx_chroma = False
    if pink_bg and not transparent_bg:
        sem_fg = sem > 0.5
        if sem_fg.any() and float(np.mean(dist[sem_fg] < outer * 1.15)) > 0.12:
            vfx_chroma = True
        elif not np.any(sem > 0.7):
            vfx_chroma = True

    fg_core = solid_sem | ((sem > 0.88) & (key > 0.55)) | ((~bg_flood) & (key > 0.82))
    fg_core &= (~hole_bg) & (opacity > 0.1)
    bg_def = (bg_flood & (sem < 0.15) & (key < 0.15)) | (hole_bg & (dist <= outer * 1.05))
    if vfx_chroma:
        # In VFX scenes, pure background color outside solid_sem must become transparent even if sem > 0.15.
        bg_def |= (bg_flood & (key <= 0.02)) | (hole_bg & (key <= 0.08))

    if vfx_chroma:
        alpha_raw = np.where(solid_sem, np.maximum(sem, key), np.minimum(np.maximum(sem, key * 0.9), key * 1.15).clip(0.0, 1.0))
    else:
        alpha_raw = np.maximum(sem * 0.80 + key * 0.20, key * (sem > 0.10))

    alpha = np.where(fg_core, 1.0, np.where(bg_def, 0.0, alpha_raw)).astype(np.float32)
    alpha = np.minimum(alpha, opacity)

    if pink_bg:
        pure_fg = fg_core & (pink_ex < 0.10)
    else:
        pure_fg = cv2.erode(fg_core.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0

    return {
        "alpha": alpha,
        "fg_core": fg_core,
        "bg_def": bg_def,
        "solid_sem": solid_sem,
        "pure_fg": pure_fg,
        "bg": bg,
        "key": key,
        "pink_bg": pink_bg,
        "transparent_bg": transparent_bg,
        "vfx_chroma": vfx_chroma,
        "confidence": confidence,
        "mask_mode": "vfx-chroma" if vfx_chroma else "hybrid-birefnet",
    }


def color_line_tile(
    rgb_t: torch.Tensor,
    alpha_t: torch.Tensor,
    pure_fg_t: torch.Tensor,
    solid_sem_t: torch.Tensor,
    bg_t: torch.Tensor,
    pink_bg: bool,
    r: int = 4,
) -> tuple[torch.Tensor, torch.Tensor]:
    """Fit observed boundary pixels onto [bg, nearest_pure_fg] color lines and suppress magenta spill."""
    _, _, h, w = rgb_t.shape
    k = 2 * r + 1
    obs_v = rgb_t - bg_t
    fg_patches = F.unfold(rgb_t, k, padding=r).view(1, 3, k * k, h, w)
    valid_patches = F.unfold(pure_fg_t.float(), k, padding=r).view(1, 1, k * k, h, w) > 0.5
    f_v = fg_patches - bg_t.unsqueeze(2)
    len2 = (f_v * f_v).sum(dim=1, keepdim=True)
    t = ((obs_v.unsqueeze(2) * f_v).sum(dim=1, keepdim=True) / len2.clamp_min(1e-4)).clamp(0.0, 1.0)
    err = ((obs_v.unsqueeze(2) - t * f_v) ** 2).sum(dim=1, keepdim=True)

    yy, xx = torch.meshgrid(
        torch.arange(-r, r + 1, device=rgb_t.device),
        torch.arange(-r, r + 1, device=rgb_t.device),
        indexing="ij",
    )
    spatial_pen = ((yy * yy + xx * xx).reshape(1, 1, k * k, 1, 1).float()) * 0.00015
    score = (err + spatial_pen).masked_fill(~valid_patches | (len2 < 0.01), 1e6)
    best_score, best_idx = score.min(dim=2)
    best_t = torch.gather(t, 2, best_idx.unsqueeze(2)).squeeze(2)
    best_fg = torch.gather(fg_patches, 2, best_idx.unsqueeze(2).expand(-1, 3, -1, -1, -1)).squeeze(2)

    near_bg = F.max_pool2d((alpha_t < 0.45).float(), 5, stride=1, padding=2) > 0.5
    edge_zone = (alpha_t > 0.0) & ((alpha_t < 0.98) | near_bg)
    good_fit = (best_score < 0.022) & (best_t < 0.97) & (best_t > 0.01) & edge_zone

    new_alpha = torch.where(good_fit, torch.minimum(alpha_t, best_t), alpha_t)
    new_fg = torch.where(good_fit.expand_as(rgb_t), best_fg, rgb_t)

    rem = edge_zone & (~good_fit) & (new_alpha < 0.98)
    unmix = ((rgb_t - (1.0 - new_alpha) * bg_t) / new_alpha.clamp_min(0.18)).clamp(0.0, 1.0)
    mix_w = ((1.0 - new_alpha) * 1.25).clamp(0.0, 1.0)
    new_fg = torch.where(rem.expand_as(rgb_t), new_fg * (1.0 - mix_w) + unmix * mix_w, new_fg)

    if pink_bg:
        pink_ex = (torch.minimum(new_fg[:, 0:1], new_fg[:, 2:3]) - new_fg[:, 1:2]).clamp_min(0.0)
        do_despill = edge_zone & (~solid_sem_t) & (~pure_fg_t)
        w_spill = torch.where(near_bg, torch.clamp(1.3 - new_alpha * 0.55, 0.4, 1.0), (1.0 - new_alpha).clamp(0.0, 1.0))
        r_new = (new_fg[:, 0:1] - pink_ex * w_spill).clamp(0.0, 1.0)
        b_new = (new_fg[:, 2:3] - pink_ex * w_spill).clamp(0.0, 1.0)
        new_fg = torch.cat(
            [
                torch.where(do_despill, r_new, new_fg[:, 0:1]),
                new_fg[:, 1:2],
                torch.where(do_despill, b_new, new_fg[:, 2:3]),
            ],
            dim=1,
        )

    new_alpha = torch.where(new_alpha < 0.03, torch.zeros_like(new_alpha), new_alpha)
    return new_fg, new_alpha


def color_line_decontaminate(rgb, alpha, pure_fg, solid_sem, bg, pink_bg, r=4):
    """Limit temporary unfold tensors, keeping a halo around each output tile."""
    h, w = alpha.shape[-2:]
    result_rgb, result_alpha = torch.empty_like(rgb), torch.empty_like(alpha)
    tile_size = 128
    for y in range(0, h, tile_size):
        for x in range(0, w, tile_size):
            top, left = max(0, y - r), max(0, x - r)
            bottom, right = min(h, y + tile_size), min(w, x + tile_size)
            region = (..., slice(top, bottom + r), slice(left, right + r))
            tile_rgb, tile_alpha = color_line_tile(
                rgb[region], alpha[region], pure_fg[region], solid_sem[region], bg, pink_bg, r
            )
            core = (..., slice(y - top, bottom - top), slice(x - left, right - left))
            result_rgb[..., y:bottom, x:right] = tile_rgb[core]
            result_alpha[..., y:bottom, x:right] = tile_alpha[core]
    return result_rgb, result_alpha


def pad_foreground_edges(fg: np.ndarray, alpha: np.ndarray, iters: int = 6) -> np.ndarray:
    """Dilate clean foreground colors outward into transparent pixels to prevent dark SR halos."""
    valid = (alpha > 0.05).astype(np.float32)
    fg_pad = fg * valid[:, :, None]
    kernel = np.ones((3, 3), np.uint8)
    for _ in range(iters):
        new_m = cv2.dilate(valid, kernel)
        fill = (new_m > 0) & (valid == 0)
        if not np.any(fill):
            break
        colors = cv2.boxFilter(fg_pad, -1, (3, 3), normalize=False)
        weights = cv2.boxFilter(valid, -1, (3, 3), normalize=False)
        fg_pad[fill] = colors[fill] / weights[fill, None]
        valid = new_m
    return fg_pad


def score_alpha(alpha, sem, mask):
    coverage = float(np.mean(alpha > .10))
    key = mask["key"]
    if mask["vfx_chroma"]:
        subject = mask["fg_core"] & (key > .70)
        if not subject.any():
            subject = alpha > .30
        keyed = key < .03
        leak = float(alpha[keyed].mean()) if keyed.any() else 0.0
    else:
        subject = (sem > .90) & (key > .65)
        if not subject.any():
            subject = mask["fg_core"]
        suspicious = (sem < .05) & (key < .55) & (alpha > .3)
        leak = float(suspicious.sum() / max(1, (alpha > .3).sum()))
    retained = float(alpha[subject].mean()) if subject.any() else 0.0
    return coverage, retained, leak


def export_gif(
    engine: SpriteEngine,
    source: Path,
    output: Path,
    scale: int = 2,
    tolerance: int = 48,
    sharpen: int = 85,
    magenta: bool = False,
    options: AssetOptions = AssetOptions(),
) -> bool:
    """Process one animated GIF end-to-end and export frames, atlases, metadata, preview, and QA."""
    boxes, frame_meta, checks = [], [], []
    spool = output / "_work"
    spool.mkdir()
    prev_gray = prev_alpha = prior_background = None
    profile = PROFILES[options.profile]
    denoise = profile.denoise if options.denoise is None else options.denoise
    antialias = profile.antialias if options.antialias is None else options.antialias
    temporal = profile.temporal if options.temporal is None else options.temporal
    leak_limit = profile.leak_limit if options.leak_limit is None else options.leak_limit
    started = time.perf_counter()
    logs = [f"Source: {source.name}", f"Profile: {options.profile}", f"Device requested: {engine.info['requested']}"]
    previous_rgba = None

    with Image.open(source) as gif:
        if gif.format != "GIF":
            raise ValueError("Select a GIF file")
        count = getattr(gif, "n_frames", 1)
        w, h = gif.size
        if max(w, h) * scale > 16384 or w * h * scale ** 2 > 64_000_000:
            raise ValueError("Master canvas exceeds 16,384 px or 64 megapixels. Reduce upscale.")
        loop = gif.info.get("loop")
        for i, frame in enumerate(ImageSequence.Iterator(gif)):
            engine.checkpoint()
            stage(1, i, count, logs)
            rgba = np.asarray(frame.convert("RGBA"), np.float32) / 255.0
            rgb, op = rgba[:, :, :3], rgba[:, :, 3]
            rgb_u8 = asbyte(rgb)
            clean = rgb
            if denoise and not profile.pixel_art:
                cleaned = cv2.bilateralFilter(rgb_u8, 5, 16, 2.5).astype(np.float32) / 255
                clean = cv2.addWeighted(rgb, 1 - denoise / 100, cleaned, denoise / 100, 0)
            duplicate = previous_rgba is not None and np.array_equal(previous_rgba, rgba)
            previous_rgba = rgba

            stage(2, i, count, logs)
            native_alpha = np.any(op < 1)
            if not native_alpha:
                sem = np.zeros_like(op) if profile.pixel_art else engine.segment(rgb)
                mask_info = build_hybrid_mask(clean, op, sem, tolerance, magenta,
                                              options.background, prior_background, not profile.pixel_art)
                prior_background = mask_info["bg"]
                fg_core, bg_def = mask_info["fg_core"], mask_info["bg_def"]

            stage(3, i, count, logs)
            if not native_alpha and not profile.pixel_art:
                I_t = torch.from_numpy(clean.transpose(2, 0, 1)[None]).to(engine.device)
                a_t = torch.from_numpy(mask_info["alpha"][None, None]).to(engine.device)
                a_ref = guided_filter(I_t, a_t, r=2, eps=1e-4)
                fg_core_t = torch.from_numpy(fg_core[None, None]).to(engine.device)
                bg_def_t = torch.from_numpy(bg_def[None, None]).to(engine.device)
                a_t = torch.where(fg_core_t, torch.ones_like(a_ref), torch.where(bg_def_t, torch.zeros_like(a_ref), a_ref))

            stage(4, i, count, logs)
            if native_alpha:
                fg, alpha = clean, op.copy()
            elif profile.pixel_art:
                fg, alpha = rgb, (mask_info["alpha"] >= .5).astype(np.float32)
            else:
                bg_t = torch.tensor(mask_info["bg"], device=engine.device, dtype=torch.float32).view(1, 3, 1, 1)
                pure_fg_t = torch.from_numpy(mask_info["pure_fg"][None, None]).to(engine.device)
                solid_sem_t = torch.from_numpy(mask_info["solid_sem"][None, None]).to(engine.device)
                fg_t = I_t
                if options.despill and mask_info["mask_mode"] != "semantic-trimap":
                    corrected, refined = color_line_decontaminate(
                        I_t, a_t, pure_fg_t, solid_sem_t, bg_t, mask_info["pink_bg"], r=4 if profile.temporal else 2
                    )
                    strength = options.despill / 100
                    fg_t = torch.lerp(I_t, corrected, strength)
                    a_t = torch.lerp(a_t, refined, strength)
                fg = fg_t[0].permute(1, 2, 0).cpu().numpy()
                alpha = a_t[0, 0].cpu().numpy()

            stage(5, i, count, logs)
            masked_gray = cv2.cvtColor(asbyte(fg * alpha[:, :, None]), cv2.COLOR_RGB2GRAY)
            if temporal and prev_gray is not None and not (native_alpha or profile.pixel_art) and min(masked_gray.shape) > 2:
                coords, valid = verified_motion(masked_gray, prev_gray)
                old_a = warp(prev_alpha, coords)
                consistent = (np.abs(old_a - alpha) < 0.20) & (cv2.absdiff(masked_gray, warp(prev_gray, coords)) < 15)
                edge_band = (~fg_core) & (~bg_def)
                alpha += 0.22 * valid * consistent * edge_band * (old_a - alpha)
                alpha = np.clip(alpha, 0.0, 1.0).astype(np.float32)
            prev_gray, prev_alpha = masked_gray, alpha

            stage(6, i, count, logs)
            retried = False
            if native_alpha or not np.any(alpha):
                area, retained, leak, ok = float(np.mean(alpha > .10)), 1.0, 0.0, True
            else:
                area, retained, leak = score_alpha(alpha, sem, mask_info)
                if options.qa and leak >= leak_limit and mask_info["confidence"] >= .65:
                    # Re-key only low-confidence, background-colored pixels.
                    suspect = (sem < .15) & (mask_info["key"] < .55) & (~fg_core)
                    candidate = np.where(suspect, alpha * mask_info["key"], alpha)
                    new_area, new_retention, new_leak = score_alpha(candidate, sem, mask_info)
                    if new_area and new_retention >= retained * .95 and new_leak < leak:
                        alpha = candidate
                        area, retained, leak = new_area, new_retention, new_leak
                        retried = True
                        prev_gray = cv2.cvtColor(asbyte(fg * alpha[:, :, None]), cv2.COLOR_RGB2GRAY)
                        prev_alpha = alpha
                ok = 0.0 < area < .995 and retained > .65 and leak <= leak_limit and np.isfinite(fg).all()

            confidence = 1.0 if native_alpha else mask_info["confidence"]
            warnings = []
            if confidence < .65:
                warnings.append("Background is not a reliable single color")
            if not native_alpha and not area and np.any(sem > .75):
                ok = False
                warnings.append("Visible subject in segmentation but empty alpha")
            previous_coverage = checks[-1]["coverage"] if checks else None
            metrics, additional = frame_quality(fg, alpha, previous_coverage, options, profile)
            warnings.extend(additional)
            status = "SKIPPED" if not options.qa else "MANUAL REVIEW REQUIRED" if not ok else "WARNING" if warnings else "PASS"
            checks.append(
                dict(
                    frame=i + 1,
                    coverage=area,
                    backgroundLeak=leak,
                    foregroundRetention=retained,
                    maskMode="native-alpha" if native_alpha else "adaptive-chroma" if profile.pixel_art else mask_info["mask_mode"],
                    backgroundConfidence=confidence,
                    duplicateOfPrevious=duplicate,
                    recoveredByRekeying=retried,
                    measurements=metrics,
                    status=status,
                    warnings=warnings if options.qa else [],
                    passed=bool(ok) if options.qa else None,
                )
            )
            if status in ("WARNING", "MANUAL REVIEW REQUIRED"):
                note = f"QA | Frame {i + 1}: {status}"
                print(note, flush=True)
                logs.append(note)

            yy, xx = np.where(alpha > 0.03)
            if xx.size:
                boxes.append((int(xx.min()), int(yy.min()), int(xx.max() + 1), int(yy.max() + 1)))

            np.savez(spool / f"{i:04}.npz", rgb=fg, alpha=alpha, gray=masked_gray)
            dur = int(frame.info.get("duration", 100))
            metadata = dict(file=f"frames/frame_{i + 1:04}.png", durationMs=max(0, dur), qaStatus=status)
            if not native_alpha and not profile.pixel_art:
                metadata["segmentationProvider"] = "CPUExecutionProvider"
            frame_meta.append(metadata)

    passed = bool(boxes) and all(c["status"] in ("PASS", "SKIPPED") for c in checks)
    (output / "qa.json").write_text(json.dumps(dict(passed=passed,
                                                     engine=engine.info, frames=checks), indent=2), encoding="utf-8")

    if not boxes:
        (output / "qa.json").write_text(
            json.dumps(dict(passed=False, error="All frames are transparent", engine=engine.info, frames=checks), indent=2), encoding="utf-8"
        )
        raise ValueError("All frames are transparent")

    x = min(b[0] for b in boxes)
    y = min(b[1] for b in boxes)
    r = max(b[2] for b in boxes)
    b = max(b[3] for b in boxes)
    pivot = ((x + r) / 2.0, float(b))
    pad = options.padding
    x, y, r, b = max(0, x - pad), max(0, y - pad), min(w, r + pad), min(h, b + pad)
    size = ((r - x) * scale, (b - y) * scale)

    (output / "frames").mkdir()
    prev_tex = prev_g = None

    for i, fmeta in enumerate(frame_meta):
        engine.checkpoint()
        stage(7, i, count, logs)
        saved = spool / f"{i:04}.npz"
        with np.load(saved) as data:
            a_crop = data["alpha"][y:b, x:r]
            fg_crop = data["rgb"][y:b, x:r]
            gray_c = data["gray"][y:b, x:r]
        saved.unlink()
        if profile.pixel_art:
            texture = cv2.resize(fg_crop, size, interpolation=cv2.INTER_NEAREST)
            sr_t = torch.from_numpy(texture.transpose(2, 0, 1)[None])
            fmeta["upscaleProvider"] = "nearest-neighbor"
        elif a_crop.any():
            rgb_crop = pad_foreground_edges(fg_crop, a_crop)
            sr_t = engine.upscale(rgb_crop, scale)
            fmeta["upscaleProvider"] = engine.upscale_provider
        else:
            sr_t = torch.zeros((1, 3, size[1], size[0]), device=engine.device)
        stage(8, i, count, logs)
        a_lo = torch.from_numpy(a_crop[None, None]).to(engine.device)
        if profile.pixel_art:
            a_hi = F.interpolate(a_lo, size=(size[1], size[0]), mode="nearest")
        else:
            a_hi = F.interpolate(a_lo, size=(size[1], size[0]), mode="bicubic", align_corners=False).clamp(0.0, 1.0)
            if antialias:
                a_hi = torch.lerp(a_hi, guided_filter(sr_t, a_hi, r=2, eps=1e-4), antialias / 100)
        a_hi_np = a_hi[0, 0].cpu().numpy()
        a_hi_np[a_hi_np < 0.03] = 0.0

        texture = sr_t[0].permute(1, 2, 0).cpu().numpy()
        if profile.fusion and a_crop.any():
            reference = cv2.resize(rgb_crop, size, interpolation=cv2.INTER_CUBIC)
            similarity = np.clip(1 - 6 * np.max(np.abs(reference - texture), axis=2), 0, 1)
            amount = profile.fusion * (1 - similarity) * (a_hi_np > 0)
            texture = texture + amount[:, :, None] * (reference - texture)
        if sharpen > 0 and not profile.pixel_art:
            blur = cv2.GaussianBlur(texture, (3, 3), 0)
            detail = np.clip(texture - blur, -0.06, 0.06)
            edge_weight = np.clip(np.max(np.abs(detail), axis=2) / .035, 0, 1) * a_hi_np
            texture = np.clip(texture + detail * edge_weight[:, :, None] * (sharpen / 100.0), 0.0, 1.0)

        if temporal and not profile.pixel_art and prev_g is not None and a_crop.any() and min(gray_c.shape) > 2:
            coords, valid = verified_motion(gray_c, prev_g)
            stable = valid & (cv2.absdiff(gray_c, warp(prev_g, coords)) < 10)
            disp = cv2.resize(coords - grid(gray_c.shape), size) * scale
            dest = grid(texture.shape[:2])
            old_tex = warp(prev_tex, dest + disp)
            close = np.max(np.abs(old_tex - texture), axis=2) < 0.08
            # Gentle stabilization only in low-edge interior regions so crisp lines stay untouched.
            stab_w = (0.12 * close * cv2.resize(stable.astype(np.float32), size))[:, :, None]
            texture = np.clip(texture + stab_w * (old_tex - texture), 0.0, 1.0)
        prev_tex, prev_g = texture, gray_c

        stage(9, i, count, logs)
        a_u8 = asbyte(a_hi_np)
        color_u8 = asbyte(texture)
        color_u8[a_u8 == 0] = 0
        pic = Image.fromarray(np.dstack((color_u8, a_u8)))
        pic.save(output / fmeta["file"])

    spool.rmdir()
    crop = (x, y, r - x, b - y)
    export_options = options
    if options.rife_device == "gpu" and engine.info.get("gpuFallbackReason"):
        export_options = replace(options, rife_device="cpu")
    frames, runtime, master, interpolation = package_asset(
        output, source, frame_meta, (w, h), crop, scale, export_options, profile, engine.checkpoint
    )
    engine_info = engine.asset_engine_info(frames)
    source_duration = sum(f["durationMs"] for f in frame_meta)
    total_duration = sum(f["durationMs"] for f in frames)
    if total_duration != source_duration:
        raise ValueError("Runtime frame durations do not match the source animation")
    overall = ("SKIPPED" if not options.qa else "MANUAL REVIEW REQUIRED"
               if any(c["status"] == "MANUAL REVIEW REQUIRED" for c in checks) else "PASS" if passed else "WARNING")
    if options.qa:
        runtime_issues = check_runtime(output, frames, runtime, source_duration)
        if runtime_issues:
            write_json(output / "qa.json", dict(passed=False, status="FAIL", issues=runtime_issues, frames=checks))
            raise ValueError("; ".join(runtime_issues))
    write_json(output / "qa.json", dict(passed=passed if options.qa else None, status=overall,
                                       engine=engine_info, frames=checks, interpolation=interpolation,
                                       timing=dict(sourceMs=source_duration, runtimeMs=total_duration)))
    meta = dict(
        schemaVersion=2,
        frameCount=len(frames),
        originalFrameCount=count,
        totalDurationMs=total_duration,
        profile=options.profile,
        scale=scale,
        loop=loop,
        engine=engine_info,
        width=runtime[0],
        height=runtime[1],
        masterSize=dict(width=master[0], height=master[1]),
        sourceSize=dict(width=w, height=h),
        sourceCrop=dict(x=x, y=y, width=r - x, height=b - y),
        pivot=dict(x=(pivot[0] - x) * runtime[0] / crop[2], y=(pivot[1] - y) * runtime[1] / crop[3]),
        interpolation=interpolation,
        frames=frames,
        sourceFrames=[{k: f[k] for k in ("sourceFile", "masterFile", "durationMs", "qaStatus")} for f in frame_meta],
    )
    write_json(output / "animation.json", meta)
    preview = Path(__file__).with_name("ai-preview.html").read_text(encoding="utf-8")
    (output / "preview.html").write_text(preview.replace("__ANIMATION__", json.dumps(meta).replace("<", "\\u003c")), encoding="utf-8")
    elapsed = time.perf_counter() - started
    logs.extend([f"Duration: {elapsed:.2f}s", f"QA: {overall}", f"Runtime frames: {len(frames)}"])
    if engine_info.get("gpuFallbackReason"):
        logs.append(f"Safeguard: {engine_info['gpuFallbackReason']}")
    (output / "processing.log").write_text("\n".join(logs) + "\n", encoding="utf-8")
    write_json(output / "processing_report.json", dict(
        elapsedSeconds=round(elapsed, 3), profile=options.profile, engine=engine_info, qa=overall,
        sourceFrameCount=count, runtimeFrameCount=len(frames), durationMs=total_duration,
        outputSize=runtime, interpolation=interpolation,
        payloadBytes=sum(f.stat().st_size for f in output.rglob("*") if f.is_file()),
    ))
    return passed


def process_gif(engine, source, output, scale=2, tolerance=48, sharpen=85, magenta=False, options=AssetOptions()):
    """Publish complete exports together. Retain diagnostics for failed new targets."""
    if output.exists():
        raise FileExistsError(f"Output already exists: {output}")
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".sprite-", dir=output.parent) as scratch:
        staging = Path(scratch) / "export"
        staging.mkdir()
        try:
            passed = export_gif(engine, source, staging, scale, tolerance, sharpen, magenta, options)
            engine.check_cancel()
            staging.rename(output)
            return passed
        except ProcessingCancelled:
            raise
        except Exception as exc:
            if not output.exists():
                output.mkdir()
                qa = {}
                if (staging / "qa.json").is_file():
                    qa = json.loads((staging / "qa.json").read_text(encoding="utf-8"))
                qa.update(status="FAIL", passed=False, error=str(exc))
                write_json(output / "qa.json", qa)
                diagnostics = traceback.format_exc()
                (output / "error.log").write_text(diagnostics, encoding="utf-8")
                (output / "processing.log").write_text(diagnostics, encoding="utf-8")
                write_json(output / "processing_report.json", dict(status="FAIL", profile=options.profile))
            raise


def run_batch(engine, rows, args: argparse.Namespace) -> int:
    failed = 0
    total = len(rows)
    for idx, row in enumerate(rows):
        engine.check_cancel()
        src = Path(row["Source"])
        dst = Path(row["Target"])
        name = row.get("Name", src.name)
        print(f"FILE_START | {idx + 1}/{total} | {name}", flush=True)
        try:
            passed = process_gif(engine, src, dst, args.scale, args.tolerance, args.sharpen, args.magenta, args.options)
            result = "OK" if passed else "WARN"
            print(f"FILE_DONE | {idx + 1}/{total} | {result} | {name}", flush=True)
        except (ProcessingCancelled, GpuStopFailure):
            raise
        except Exception as exc:
            failed += 1
            print(f"FILE_DONE | {idx + 1}/{total} | ERR | {name} | {exc}", flush=True)
    return 1 if failed else 0


def main() -> None:
    sys.stdout.reconfigure(errors="backslashreplace")
    p = argparse.ArgumentParser()
    p.add_argument("source", nargs="?", type=Path)
    p.add_argument("output", nargs="?", type=Path)
    p.add_argument("cache", nargs="?", type=Path, help="Legacy positional cache path")
    p.add_argument("--cache-dir", type=Path)
    p.add_argument("--cancel-file", type=Path)
    p.add_argument("--pause-file", type=Path)
    p.add_argument("--batch", type=Path, help="JSON manifest of [{Source, Target, Name}]")
    p.add_argument("--scale", type=int, choices=range(1, 5))
    p.add_argument("--tolerance", type=int, choices=range(5, 151), default=48, metavar="5–150")
    p.add_argument("--sharpen", type=int, choices=range(201), metavar="0–200")
    p.add_argument("--profile", choices=PROFILES, default="balanced")
    p.add_argument("--model", choices=("animesharp", "ultrasharp"), default="animesharp")
    p.add_argument("--interpolation", type=int, choices=(1, 2, 4), default=1)
    p.add_argument("--rife-exe", type=Path)
    p.add_argument("--rife-model", type=Path)
    p.add_argument("--rife-device", choices=("cpu", "gpu"), default="cpu")
    p.add_argument("--padding", type=int, choices=range(129), default=16, metavar="0–128")
    p.add_argument("--atlas-size", type=int, choices=(256, 512, 1024, 2048, 4096, 8192), default=4096)
    p.add_argument("--target", type=parse_size)
    p.add_argument("--runtime-format", choices=("png", "webp"), default="png")
    p.add_argument("--background", type=parse_background)
    p.add_argument("--denoise", type=int, choices=range(101), metavar="0–100")
    p.add_argument("--despill", type=int, choices=range(101), default=100, metavar="0–100")
    p.add_argument("--antialias", type=int, choices=range(101), metavar="0–100")
    p.add_argument("--temporal", action=argparse.BooleanOptionalAction, default=None)
    p.add_argument("--qa", action=argparse.BooleanOptionalAction, default=True)
    p.add_argument("--max-background-leak", type=float)
    p.add_argument("--magenta", action="store_true")
    p.add_argument("--device", choices=["auto", "gpu", "cpu"], default="cpu")
    args = p.parse_args()
    legacy_cache = args.source if args.batch else args.cache
    args.cache = args.cache_dir or legacy_cache or Path(__file__).resolve().parent / "models"
    profile = PROFILES[args.profile]
    args.scale = profile.scale if args.scale is None else args.scale
    args.sharpen = profile.sharpen if args.sharpen is None else args.sharpen
    if args.max_background_leak is not None and not 0 <= args.max_background_leak <= 1:
        p.error("--max-background-leak must be between 0 and 1")
    if args.rife_exe or args.rife_model:
        if not (args.rife_exe and args.rife_exe.is_file() and args.rife_model and args.rife_model.is_dir()):
            p.error("Choose both --rife-exe (file) and --rife-model (RIFE v4 model folder)")
    if args.rife_device == "gpu" and (not args.rife_exe or args.interpolation == 1 or os.name != "nt"):
        p.error("Guarded RIFE Vulkan requires Windows, an explicit RIFE model and 2x or 4x interpolation")
    args.options = AssetOptions(
        profile=args.profile, interpolation=args.interpolation, padding=args.padding, atlas_size=args.atlas_size,
        target=args.target, runtime_format=args.runtime_format, background=args.background, denoise=args.denoise,
        despill=args.despill, antialias=args.antialias, temporal=args.temporal, qa=args.qa,
        leak_limit=args.max_background_leak, rife_exe=args.rife_exe, rife_model=args.rife_model, rife_device=args.rife_device,
    )
    engine_args = (args.cache, args.device, args.cancel_file, args.model, profile.pixel_art, args.pause_file, args.rife_device == "gpu")

    try:
        if args.batch:
            rows = json.loads(args.batch.read_text(encoding="utf-8-sig"))
            with closing(SpriteEngine(*engine_args)) as engine:
                raise SystemExit(run_batch(engine, rows, args))
        if not args.source or not args.output:
            raise ValueError("Provide <source> <output> or --batch <manifest.json>")
        with closing(SpriteEngine(*engine_args)) as engine:
            process_gif(engine, args.source, args.output, args.scale, args.tolerance, args.sharpen, args.magenta, args.options)
    except ProcessingCancelled:
        print("CANCELLED", flush=True)
        raise SystemExit(130)
    except SystemExit:
        raise
    except Exception as exc:
        raise SystemExit(str(exc))


if __name__ == "__main__":
    main()
