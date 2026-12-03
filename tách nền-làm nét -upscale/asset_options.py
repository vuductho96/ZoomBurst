"""Public processing options and profile defaults."""

from dataclasses import dataclass
from pathlib import Path
import re


@dataclass(frozen=True)
class Profile:
    scale: int
    denoise: int
    sharpen: int
    antialias: int
    temporal: bool
    leak_limit: float
    fusion: float = 0
    pixel_art: bool = False


PROFILES = {
    "fast": Profile(2, 15, 30, 25, False, .07),
    "balanced": Profile(2, 55, 50, 70, True, .035),
    "ultra": Profile(4, 65, 45, 90, True, .025, .30),
    "pixel-art": Profile(2, 0, 0, 0, False, .035, pixel_art=True),
}


@dataclass(frozen=True)
class AssetOptions:
    profile: str = "balanced"
    interpolation: int = 1
    padding: int = 16
    atlas_size: int = 4096
    target: tuple[int, int] | None = None
    runtime_format: str = "png"
    background: tuple[int, int, int] | None = None
    denoise: int | None = None
    despill: int = 100
    antialias: int | None = None
    temporal: bool | None = None
    qa: bool = True
    leak_limit: float | None = None
    rife_exe: Path | None = None
    rife_model: Path | None = None
    rife_device: str = "cpu"


def parse_size(value):
    match = re.fullmatch(r"(\d+)x(\d+)", value, re.IGNORECASE)
    if match:
        w, h = map(int, match.groups())
        if 1 <= w <= 8192 and 1 <= h <= 8192:
            return w, h
    raise ValueError("Target size must be WIDTHxHEIGHT, with dimensions from 1 to 8192")


def parse_background(value):
    value = value.removeprefix("#")
    if not re.fullmatch(r"[A-Fa-f0-9]{6}", value):
        raise ValueError("Background override must be a six-digit RGB hex color")
    return tuple(bytes.fromhex(value))
