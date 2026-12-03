"""Isolate DirectML and enforce time and dedicated-memory limits on Windows."""

import ctypes
import queue
import subprocess
import sys
import threading
import time
from contextlib import redirect_stdout
from ctypes import wintypes
from pathlib import Path


VRAM_LIMIT_BYTES = 10 * 1024 ** 3
POLL_SECONDS = 0.25
STARTUP_TIMEOUT = 25.0
TILE_TIMEOUT = 12.0


class GpuUnavailable(RuntimeError):
    """The current batch should continue on CPU."""


class GpuStopFailure(RuntimeError):
    """Windows has not confirmed GPU worker termination."""


class _PdhValue(ctypes.Structure):
    _fields_ = [("status", wintypes.DWORD), ("value", ctypes.c_longlong)]


class _PdhItem(ctypes.Structure):
    _fields_ = [("name", wintypes.LPWSTR), ("value", _PdhValue)]


class AdapterMemory:
    """Read dedicated usage for each Windows adapter without starting inference."""

    def __init__(self):
        self.pdh = ctypes.WinDLL("pdh")
        self.query = wintypes.HANDLE()
        self.counter = wintypes.HANDLE()
        self.pdh.PdhOpenQueryW.argtypes = (wintypes.LPCWSTR, ctypes.c_size_t, ctypes.POINTER(wintypes.HANDLE))
        self.pdh.PdhAddEnglishCounterW.argtypes = (
            wintypes.HANDLE, wintypes.LPCWSTR, ctypes.c_size_t, ctypes.POINTER(wintypes.HANDLE)
        )
        self.pdh.PdhGetFormattedCounterArrayW.argtypes = (
            wintypes.HANDLE, wintypes.DWORD, ctypes.POINTER(wintypes.DWORD),
            ctypes.POINTER(wintypes.DWORD), ctypes.c_void_p,
        )
        self.pdh.PdhCollectQueryData.argtypes = self.pdh.PdhCloseQuery.argtypes = (wintypes.HANDLE,)
        self._check(self.pdh.PdhOpenQueryW(None, 0, ctypes.byref(self.query)))
        try:
            self._check(self.pdh.PdhAddEnglishCounterW(
                self.query, r"\GPU Adapter Memory(*)\Dedicated Usage", 0, ctypes.byref(self.counter)
            ))
        except Exception:
            self.close()
            raise

    @staticmethod
    def _check(result):
        if result:
            raise GpuUnavailable(f"Windows GPU memory counter unavailable (0x{result & 0xffffffff:08x})")

    def peak_adapter_usage(self):
        self._check(self.pdh.PdhCollectQueryData(self.query))
        size, count = wintypes.DWORD(), wintypes.DWORD()
        args = self.counter, 0x400, ctypes.byref(size), ctypes.byref(count)  # PDH_FMT_LARGE
        result = self.pdh.PdhGetFormattedCounterArrayW(*args, None)
        if result & 0xffffffff != 0x800007D2 or not size.value:  # PDH_MORE_DATA
            raise GpuUnavailable("Windows reported no readable GPU adapter memory samples")
        buffer = ctypes.create_string_buffer(size.value)
        self._check(self.pdh.PdhGetFormattedCounterArrayW(*args, buffer))
        items = ctypes.cast(buffer, ctypes.POINTER(_PdhItem * count.value)).contents
        readings = [
            item.value.value for item in items
            if item.name and item.name.lower().startswith("luid_")
            and item.value.status in (0, 1) and item.value.value >= 0
        ]
        if not readings:
            raise GpuUnavailable("Windows reported no valid GPU adapter memory samples")
        return max(readings)

    def close(self):
        if self.query:
            self.pdh.PdhCloseQuery(self.query)
            self.query = None


class DirectMLWorker:
    """Run one fixed-size DirectML request at a time in a killable process."""

    def __init__(self, model: Path, size: int, check_cancel):
        self.process = None
        self.memory = None
        self.check_cancel = check_cancel
        self.messages = queue.Queue()
        self.requests = queue.Queue()
        self.next_sample = 0.0
        self.peak_bytes = 0
        try:
            self.memory = AdapterMemory()
            self.check_memory(force=True)
            self.size = min(size, 64) if self.peak_bytes >= 8 * 1024 ** 3 else size
            self.response_size = 3 * (4 * self.size) ** 2 * 2  # RGB float16
            self.process = subprocess.Popen(
                [sys.executable, str(Path(__file__).resolve()), str(model), str(self.size)],
                stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                creationflags=subprocess.CREATE_NO_WINDOW,
            )
            threading.Thread(target=self._read_replies, args=(self.process.stdout,), daemon=True).start()
            threading.Thread(target=self._write_requests, args=(self.process.stdin,), daemon=True).start()
            self._wait_for_reply(b"R", STARTUP_TIMEOUT, "initialization")
        except (OSError, AttributeError) as exc:
            self.close()
            raise GpuUnavailable(f"Could not start DirectML safeguards: {exc}") from exc
        except BaseException:
            self.close()
            raise

    def check_memory(self, force=False):
        now = time.monotonic()
        if force or now >= self.next_sample:
            self.next_sample = now + POLL_SECONDS
            usage = self.memory.peak_adapter_usage()
            self.peak_bytes = max(self.peak_bytes, usage)
            if usage >= VRAM_LIMIT_BYTES:
                raise GpuUnavailable(f"Dedicated adapter memory reached {usage / 1024**3:.2f} GiB (limit 10 GiB)")

    def _read_replies(self, stream):
        try:
            while tag := stream.read(1):
                if tag == b"E":
                    self.messages.put((tag, stream.readline(4096).decode("utf-8", "replace").strip()))
                    return
                if tag == b"R":
                    self.messages.put((tag, None))
                elif tag == b"T":
                    data = stream.read(self.response_size)
                    if len(data) != self.response_size:
                        return
                    self.messages.put((tag, data))
                else:
                    return
        except (OSError, ValueError):
            pass
        finally:
            self.messages.put((b"E", "DirectML worker closed its response pipe"))

    def _wait_for_reply(self, expected, timeout, operation):
        deadline = time.monotonic() + timeout
        while True:
            self.check_cancel()
            self.check_memory()
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise GpuUnavailable(f"DirectML {operation} timed out after {timeout:g}s")
            try:
                tag, data = self.messages.get(timeout=min(remaining, POLL_SECONDS))
            except queue.Empty:
                continue
            if tag == b"E":
                raise GpuUnavailable(data)
            if tag != expected:
                raise GpuUnavailable("Unexpected DirectML worker response")
            self.check_memory()
            return data

    def _write_requests(self, stream):
        try:
            while (data := self.requests.get()) is not None:
                stream.write(data)
                stream.flush()
        except (OSError, ValueError) as exc:
            self.messages.put((b"E", f"DirectML worker stopped accepting input: {exc}"))

    def run(self, tile):
        self.check_cancel()
        self.check_memory()
        self.requests.put(tile.tobytes())
        return self._wait_for_reply(b"T", TILE_TIMEOUT, "tile")

    def close(self):
        if self.memory is not None:
            self.memory.close()
            self.memory = None
        if self.process is None:
            return
        self.requests.put(None)
        try:
            if self.process.poll() is None:
                self.process.kill()
            self.process.wait(timeout=3)
        except (OSError, subprocess.TimeoutExpired) as exc:
            raise GpuStopFailure("Windows did not confirm DirectML worker termination. Processing stopped.") from exc
        self.process.stdin.close()
        self.process.stdout.close()
        self.process = None


def run_guarded_program(args, check_cancel):
    """Run an optional Vulkan operation under the same VRAM and timeout policy."""
    memory = AdapterMemory()
    try:
        def check_usage():
            check_cancel()
            usage = memory.peak_adapter_usage()
            if usage >= VRAM_LIMIT_BYTES:
                raise GpuUnavailable(f"Dedicated adapter memory reached {usage / 1024**3:.2f} GiB (limit 10 GiB)")

        check_usage()
        worker = subprocess.Popen(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                  creationflags=subprocess.CREATE_NO_WINDOW)
        deadline = time.monotonic() + TILE_TIMEOUT
        try:
            while worker.poll() is None:
                check_usage()
                if time.monotonic() >= deadline:
                    raise GpuUnavailable(f"Vulkan inference timed out after {TILE_TIMEOUT:g}s")
                time.sleep(POLL_SECONDS)
        except BaseException:
            try:
                if worker.poll() is None:
                    worker.kill()
                worker.wait(timeout=3)
            except (OSError, subprocess.TimeoutExpired) as exc:
                raise GpuStopFailure("Windows did not confirm Vulkan worker termination. Processing stopped.") from exc
            raise
        if worker.returncode:
            raise GpuUnavailable(f"Vulkan inference exited with code {worker.returncode}")
    finally:
        memory.close()


def _worker(model, size):
    import numpy as np
    import onnxruntime as ort

    stream = sys.stdout.buffer
    try:
        options = ort.SessionOptions()
        options.enable_mem_pattern = False
        options.log_severity_level = 3
        options.intra_op_num_threads = 1
        options.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
        for name, value in {"batch_size": 1, "height": size, "width": size}.items():
            options.add_free_dimension_override_by_name(name, value)
        with redirect_stdout(sys.stderr):
            session = ort.InferenceSession(model, options, providers=["DmlExecutionProvider", "CPUExecutionProvider"])
        if session.get_providers()[0] != "DmlExecutionProvider":
            raise RuntimeError("DirectML failed to initialize")
        session.disable_fallback()
        input_spec = session.get_inputs()[0]
        if input_spec.type != "tensor(float16)" or input_spec.shape != [1, 3, size, size]:
            raise RuntimeError("DirectML model input does not match the guarded FP16 tile")
        shape = (1, 3, size * 4, size * 4)
        byte_count = 3 * size * size * 2
        stream.write(b"R")
        stream.flush()
        while data := sys.stdin.buffer.read(byte_count):
            if len(data) != byte_count:
                return
            tile = np.frombuffer(data, dtype=np.float16).reshape(1, 3, size, size)
            result = session.run(None, {input_spec.name: tile})[0]
            if result.shape != shape or result.dtype != np.float16 or not np.isfinite(result).all():
                raise RuntimeError("DirectML returned invalid tile data")
            stream.write(b"T")
            stream.write(result.tobytes())
            stream.flush()
    except Exception as exc:
        message = " ".join(str(exc).splitlines())[:1000]
        stream.write(b"E" + message.encode("utf-8", "replace") + b"\n")
        stream.flush()


if __name__ == "__main__":
    _worker(sys.argv[1], int(sys.argv[2]))
