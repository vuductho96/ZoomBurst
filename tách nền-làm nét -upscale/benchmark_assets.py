"""Benchmark the legacy and V2 export paths serially on explicitly selected GIFs."""

import argparse
import ctypes
from ctypes import wintypes
import json
from pathlib import Path
import subprocess
import sys
import time


class ProcessMemory(ctypes.Structure):
    _fields_ = [("cb", wintypes.DWORD), ("faults", wintypes.DWORD)] + [
        (name, ctypes.c_size_t) for name in
        ("peak_working_set", "working_set", "pool_peak", "pool", "np_pool_peak", "np_pool", "pagefile", "peak_pagefile")
    ]


def benchmark(command, logfile):
    kernel = ctypes.WinDLL("kernel32")
    kernel.OpenProcess.argtypes = (wintypes.DWORD, wintypes.BOOL, wintypes.DWORD)
    kernel.OpenProcess.restype = wintypes.HANDLE
    kernel.CloseHandle.argtypes = (wintypes.HANDLE,)
    memory = ctypes.WinDLL("psapi").GetProcessMemoryInfo
    memory.argtypes = (wintypes.HANDLE, ctypes.POINTER(ProcessMemory), wintypes.DWORD)
    values = ProcessMemory()
    values.cb = ctypes.sizeof(values)
    started = time.perf_counter()
    peak = None
    with logfile.open("wb") as log:
        with subprocess.Popen(command, stdout=log, stderr=subprocess.STDOUT) as child:
            handle = kernel.OpenProcess(0x1000, False, child.pid)
            try:
                while child.poll() is None:
                    if handle and memory(handle, ctypes.byref(values), values.cb):
                        peak = max(peak or 0, values.peak_working_set)
                    time.sleep(.2)
            finally:
                if handle:
                    kernel.CloseHandle(handle)
    return child.returncode, round(time.perf_counter() - started, 3), peak


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sources", nargs="+", type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--device", choices=("cpu", "gpu", "auto"), default="cpu")
    parser.add_argument("--magenta", action="store_true")
    args = parser.parse_args()
    for source in args.sources:
        if not source.is_file() or source.suffix.lower() != ".gif":
            parser.error(f"Expected a GIF file: {source}")
    args.output.mkdir(parents=True, exist_ok=False)
    root = Path(__file__).resolve().parent
    results = []
    for index, source in enumerate(args.sources, 1):
        for name, profile, interpolation in (
            ("legacy", None, 1), ("balanced", "balanced", 1),
            ("balanced-interpolation", "balanced", 2), ("ultra", "ultra", 1),
        ):
            dest = args.output / f"{index:02}_{source.stem}_{name}"
            if profile is None:
                cmd = ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(root / "Untitled1.ps1"),
                       "-InputFile", str(source.resolve()), "-OutputDir", str(dest.resolve()), "-NoOpen"]
                if not args.magenta:
                    cmd.append("-AutoColor")
            else:
                cmd = [sys.executable, str(root / "ai_pipeline.py"), str(source.resolve()), str(dest.resolve()),
                       "--device", args.device, "--profile", profile, "--interpolation", str(interpolation)]
                if args.magenta:
                    cmd.append("--magenta")
            print(f"Benchmark {source.name}: {name}", flush=True)
            code, seconds, peak = benchmark(cmd, dest.with_suffix(".log"))
            result = dict(source=str(source), variant=name, returnCode=code, elapsedSeconds=seconds, parentPeakWorkingSetBytes=peak)
            for key, file in (("animation", "animation.json"), ("processing", "processing_report.json")):
                path = dest / file
                if path.is_file():
                    data = json.loads(path.read_text(encoding="utf-8-sig"))
                    data.pop("frames", None)
                    data.pop("sourceFrames", None)
                    result[key] = data
            results.append(result)
            (args.output / "benchmark.json").write_text(json.dumps(results, indent=2), encoding="utf-8")
    return int(any(result["returnCode"] or "animation" not in result for result in results))


if __name__ == "__main__":
    raise SystemExit(main())
