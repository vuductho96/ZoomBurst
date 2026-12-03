"""Regression tests for GPU safeguards without loading a model or a GPU provider."""

import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import gpu_safeguard as guard


FAKE_WORKER = r"""
import sys
import time

mode, size = sys.argv[1], int(sys.argv[2])
source, sink = sys.stdin.buffer, sys.stdout.buffer
sink.write(b"R")
sink.flush()
while data := source.read(3 * size * size * 2):
    if mode == "stall":
        time.sleep(60)
    else:
        sink.write(b"T" + data * 16)
        sink.flush()
"""


@unittest.skipUnless(os.name == "nt", "Windows DirectML supervisor")
class GpuSafeguardTests(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        child = Path(scratch.name) / "fake_child.py"
        child.write_text(FAKE_WORKER, encoding="utf-8")
        patchers = [
            patch.object(guard, "__file__", str(child)),
            patch.object(guard, "AdapterMemory", return_value=Mock()),
        ]
        for patcher in patchers:
            patcher.start()
            self.addCleanup(patcher.stop)
        self.memory = guard.AdapterMemory.return_value
        self.memory.peak_adapter_usage.return_value = 0
        self.cancel = Mock()

    def launch(self, mode="echo", size=96):
        worker = guard.DirectMLWorker(Path(mode), size, self.cancel)
        self.addCleanup(worker.close)
        return worker

    def test_binary_tile_roundtrip(self):
        gpu = self.launch()
        data = bytes(range(256)) * 216  # 96×96 RGB FP16, including newline bytes
        self.assertEqual(gpu.run(Mock(tobytes=Mock(return_value=data))), data * 16)

    def test_high_vram_blocks_worker_start(self):
        self.memory.peak_adapter_usage.return_value = guard.VRAM_LIMIT_BYTES
        with patch.object(guard.subprocess, "Popen") as launch:
            with self.assertRaisesRegex(guard.GpuUnavailable, "limit 10 GiB"):
                self.launch()
        launch.assert_not_called()

    def test_elevated_vram_uses_64_pixel_inputs(self):
        self.memory.peak_adapter_usage.return_value = 9 * 1024 ** 3
        gpu = self.launch()
        self.assertEqual(gpu.size, 64)
        data = bytes(64 * 64 * 3 * 2)
        self.assertEqual(gpu.run(Mock(tobytes=Mock(return_value=data))), data * 16)

    def test_lost_vram_counter_stops_dispatch(self):
        gpu = self.launch()
        self.memory.peak_adapter_usage.side_effect = guard.GpuUnavailable("counter unavailable")
        gpu.next_sample = 0
        tile = Mock()
        with self.assertRaisesRegex(guard.GpuUnavailable, "counter unavailable"):
            gpu.run(tile)
        tile.tobytes.assert_not_called()

    def test_stalled_tile_can_be_terminated(self):
        gpu = self.launch("stall")
        child = gpu.process
        with patch.object(guard, "TILE_TIMEOUT", 0.4):
            with self.assertRaisesRegex(guard.GpuUnavailable, "timed out"):
                gpu.run(Mock(tobytes=Mock(return_value=bytes(96 * 96 * 3 * 2))))
        gpu.close()
        self.assertIsNotNone(child.poll())

    def test_cancel_while_waiting_for_tile(self):
        class Cancelled(Exception):
            pass

        gpu = self.launch("stall")
        child = gpu.process
        self.cancel.side_effect = [None, None, Cancelled()]
        with self.assertRaises(Cancelled):
            gpu.run(Mock(tobytes=Mock(return_value=bytes(96 * 96 * 3 * 2))))
        gpu.close()
        self.assertIsNotNone(child.poll())


class CpuFallbackTests(unittest.TestCase):
    def test_gpu_failure_retries_whole_frame_on_cpu_and_reports_provider(self):
        from ai_pipeline import SpriteEngine

        engine = SpriteEngine.__new__(SpriteEngine)
        gpu = Mock(peak_bytes=guard.VRAM_LIMIT_BYTES)
        engine.gpu = gpu
        engine.info = {"requested": "gpu"}
        engine.load_cpu_upscaler = Mock()
        rgb, result = object(), object()
        engine.upscale_tiles = Mock(side_effect=[guard.GpuUnavailable("memory threshold"), result])
        self.assertIs(engine.upscale(rgb, 2), result)
        self.assertEqual(engine.upscale_tiles.call_count, 2)
        self.assertEqual(engine.upscale_tiles.call_args.args, (rgb, 2))
        gpu.close.assert_called_once()
        engine.load_cpu_upscaler.assert_called_once()
        self.assertEqual(engine.upscale_provider, "CPUExecutionProvider")
        info = engine.asset_engine_info([
            {"upscaleProvider": "DmlExecutionProvider"},
            {"upscaleProvider": engine.upscale_provider},
        ])
        self.assertEqual(info["device"], "mixed")
        self.assertEqual(info["gpuFallbackReason"], "memory threshold")
        self.assertEqual(info["peakObservedDedicatedBytes"], guard.VRAM_LIMIT_BYTES)


if __name__ == "__main__":
    unittest.main()
