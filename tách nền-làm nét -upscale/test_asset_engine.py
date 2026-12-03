"""Regression checks for timing, mask selection and the V2 export contract."""

import hashlib
import json
import tempfile
import unittest
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

from ai_pipeline import SpriteEngine, build_hybrid_mask, process_gif
from asset_export import bleed_transparent_rgb, check_runtime, fit_size
from asset_motion import interpolation_pair, split_duration
from asset_options import AssetOptions


def moving_frame(x):
    image = Image.new("RGBA", (72, 54))
    draw = ImageDraw.Draw(image)
    draw.ellipse((x, 10, x + 29, 40), fill=(24, 160, 94, 255), outline=(12, 50, 170, 255), width=2)
    draw.ellipse((x + 17, 18, x + 22, 23), fill=(245, 200, 20, 255))
    return image


class AssetEngineTests(unittest.TestCase):
    def test_duration_split_keeps_exact_total_and_uses_positive_intervals(self):
        for duration in (0, 1, 3, 17, 70, 111):
            parts = split_duration(duration, 4)
            self.assertEqual(sum(parts), duration)
            self.assertTrue(all(part > 0 for part in parts))

    def test_motion_accepts_translation_but_rejects_disappearance(self):
        first, second = (np.asarray(moving_frame(x)) for x in (11, 13))
        estimator, reason = interpolation_pair(first, second)
        self.assertIsNone(reason)
        middle = estimator(.5)
        self.assertEqual(middle.shape, first.shape)
        self.assertTrue(np.any(middle[:, :, 3]))
        _, reason = interpolation_pair(second, np.zeros_like(second))
        self.assertEqual(reason, "visibility changed")

    def test_mixed_background_uses_semantic_trimap(self):
        width, height = 160, 70
        row = np.linspace(0, 1, width, dtype=np.float32)
        rgb = np.tile(np.stack((row, 1 - row, row * .3), axis=1), (height, 1, 1))
        sem = np.zeros((height, width), dtype=np.float32)
        sem[20:40, 60:100] = 1
        sem[30, 125] = 1
        result = build_hybrid_mask(rgb, np.ones_like(sem), sem, 48, False, semantic_only=True)
        self.assertEqual(result["mask_mode"], "semantic-trimap")
        self.assertEqual(result["alpha"][30, 125], 1)
        self.assertEqual(result["alpha"][10, 10], 0)

    def test_rgb_bleed_keeps_alpha_and_changes_only_nearby_transparent_pixels(self):
        source = Image.new("RGBA", (12, 12))
        source.putpixel((5, 5), (24, 160, 94, 255))
        bled = bleed_transparent_rgb(source, radius=2)
        self.assertEqual(bled.getchannel("A").tobytes(), source.getchannel("A").tobytes())
        self.assertEqual(bled.getpixel((5, 6)), (24, 160, 94, 0))
        self.assertEqual(bled.getpixel((0, 0)), (0, 0, 0, 0))

    def test_black_background_preserves_same_color_inside_character(self):
        rgb = np.zeros((64, 64, 3), dtype=np.float32)
        rgb[12:52, 14:50] = [0.7, 0.3, 0.1]
        rgb[26:36, 28:37] = 0
        rgb[8:10, 47:49] = [0.1, 0.8, 0.5]
        sem = np.zeros((64, 64), dtype=np.float32)
        sem[12:52, 14:50] = 0.98
        result = build_hybrid_mask(rgb, np.ones_like(sem), sem, 48, False, semantic_only=True)
        self.assertEqual(result["alpha"][2, 2], 0)
        self.assertEqual(result["alpha"][30, 30], 1)
        self.assertEqual(result["alpha"][8, 47], 1)

    def test_fast_visibility_change_keeps_original_hold(self):
        first = np.asarray(moving_frame(11))
        second = np.asarray(moving_frame(42))
        estimator, reason = interpolation_pair(first, second)
        self.assertIsNone(estimator)
        self.assertEqual(reason, "motion or appearance discontinuity")

    def test_pixel_art_export_preserves_timing_loop_source_and_atlas(self):
        with tempfile.TemporaryDirectory() as scratch:
            root = Path(scratch)
            gif, output = root / "source.gif", root / "result"
            source = [moving_frame(11), moving_frame(13), moving_frame(15)]
            source[0].save(gif, save_all=True, append_images=source[1:], duration=[70, 120, 90], loop=3, disposal=2)
            digest = hashlib.sha256(gif.read_bytes()).digest()
            engine = SpriteEngine(root / "models", pixel_art=True)
            try:
                process_gif(engine, gif, output, options=AssetOptions(profile="pixel-art", interpolation=2))
            finally:
                engine.close()
            manifest = json.loads((output / "animation.json").read_text(encoding="utf-8"))
            self.assertEqual((manifest["originalFrameCount"], manifest["loop"], manifest["totalDurationMs"]), (3, 3, 280))
            self.assertEqual(manifest["engine"]["upscaleProvider"], "nearest-neighbor")
            self.assertEqual(len(list((output / "master" / "frames").glob("*.png"))), 3)
            self.assertFalse(check_runtime(output, manifest["frames"], (manifest["width"], manifest["height"]), 280))
            self.assertEqual(hashlib.sha256(gif.read_bytes()).digest(), digest)
            self.assertTrue((output / "processing_report.json").is_file())
            self.assertTrue((output / "preview.html").is_file())

    def test_custom_runtime_respects_aspect_ratio(self):
        self.assertEqual(fit_size((300, 150), (90, 90)), (90, 45))


if __name__ == "__main__":
    unittest.main()
