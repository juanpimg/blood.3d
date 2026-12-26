"""blood3d-mcp: One deterministic headless Chrome process and local HTTP bridge for GPU frames.
"""

from __future__ import annotations

from typing import Any
from pathlib import Path
import atexit
import base64
import http.server
import json
import os
import queue
import shutil
import signal
import socketserver
import subprocess
import threading
import time
import urllib.parse
from .config import Config
from .constants import GPU_SHADER_LITERALS, McpError
from .film import resolve_in_project
from .image import canonical_json, sha256_bytes
from .shaders import extract_all_shaders


class GpuHarnessSession:
    """One deterministic Chrome headless process + local HTTP bridge for GPU frames.

    Serves `bench/browser/showcase-gpu.html` (ES modules, production PBR shaders
    extracted from pbr_wgsl.blood) and the confined project assets. Frames are queued
    one at a time, so WebGL2/WebGPU rendering stays strictly deterministic even
    when the MCP encodes frames with several Python worker threads.

    Process-wide RAM guard: a Chrome headless instance costs ~1 GB, so at most
    `MAX_LIVE` sessions may be alive in the whole Python process, even across
    several `Server` objects (e.g. a sweep creating one Server per case). The
    oldest session is closed *before* a new Chrome is launched.
    """

    MAX_LIVE = 1
    _live: list[GpuHarnessSession] = []
    _registry_lock = threading.RLock()

    @classmethod
    def live_sessions(cls) -> list[GpuHarnessSession]:
        """Snapshot of currently registered GPU harness sessions (oldest first)."""
        with cls._registry_lock:
            return list(cls._live)

    @classmethod
    def _evict_to_limit(cls, keep: GpuHarnessSession | None = None) -> None:
        """Close oldest sessions until at most `MAX_LIVE` remain, preferring `keep`.

        Must be called with `_registry_lock` held (RLock allows reentrant close).
        """
        live = list(cls._live)
        if keep is not None and keep not in live:
            live.append(keep)
        others = [s for s in live if s is not keep]
        while len(live) > cls.MAX_LIVE:
            old = others.pop(0) if others else live.pop(0)
            if old in live:
                live.remove(old)
            old.close()

    def __init__(
        self,
        cfg: Config,
        backend: str,
        project: Path,
        cache_dir: Path,
        width: int,
        height: int,
    ) -> None:
        self.cfg = cfg
        self.backend = backend
        self.project = project.resolve()
        self.cache_dir = cache_dir
        self.width = width
        self.height = height
        self.token = sha256_bytes(f"{backend}:{project}:{time.monotonic_ns()}".encode())[:16]
        self.jobs: dict[int, dict[str, Any]] = {}
        self.jobs_lock = threading.Lock()
        self.pending: dict[int, dict[str, Any]] = {}
        self.queue: queue.Queue[dict[str, Any]] = queue.Queue()
        self.ready_event = threading.Event()
        self.ready_or_error = threading.Event()
        self.stopped = threading.Event()
        self.chrome_log = cache_dir / f"chrome-gpu-{backend}.log"
        self.profile_dir: Path | None = None
        self.proc: subprocess.Popen[bytes] | None = None
        self.server: socketserver.ThreadingTCPServer | None = None
        self.thread: threading.Thread | None = None
        self.start_error: str | None = None
        self.url_extra: str = ""
        self._shaders: dict[str, bytes] = {}
        shader_root = cfg.workspace if (cfg.workspace / GPU_SHADER_LITERALS["wgsl_pbr_fs"][0]).is_file() else cfg.source_root
        for key, body in extract_all_shaders(shader_root).items():
            self._shaders[key] = body.encode("utf-8")
        self._closed = False
        self._atexit_registered = False
        with self._registry_lock:
            self._live.append(self)
            atexit.register(self.close)
            self._atexit_registered = True
            self._evict_to_limit(keep=self)

    def __enter__(self) -> GpuHarnessSession:
        return self

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        self.close()

    def _fail(self, error: str) -> None:
        """Unblock every waiting frame with a typed error; never hang on harness failure."""
        self.start_error = self.start_error or error
        self.stopped.set()
        try:
            self.queue.put_nowait({"done": True})
        except queue.Full:
            pass
        with self.jobs_lock:
            jobs = list(self.jobs.values())
            self.jobs.clear()
        for job in jobs:
            try:
                out_dir = Path(job["out_dir"])
                out_dir.mkdir(parents=True, exist_ok=True)
                stats = {"gpu_error": error, "lit_pixels": 0, "adapter": None}
                (out_dir / "frame.json").write_text(canonical_json(stats) + "\n", encoding="utf-8")
                (out_dir / "frame.rgba").write_bytes(b"")
                (out_dir / "frame.png").write_bytes(b"")
            except OSError:
                pass
            ev = job.get("event")
            if ev is not None:
                ev.set()

    def _send_json(self, handler: Any, obj: dict[str, Any], code: int = 200) -> None:
        body = json.dumps(obj, separators=(",", ":")).encode("utf-8")
        handler.send_response(code)
        handler.send_header("Content-Type", "application/json")
        handler.send_header("Content-Length", str(len(body)))
        handler.end_headers()
        handler.wfile.write(body)

    def _make_handler(self):
        outer = self

        class Handler(http.server.BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"
            timeout = 30

            def setup(self) -> None:
                super().setup()
                self.connection.settimeout(30)

            def log_message(self, fmt: str, *args: Any) -> None:
                pass

            def _body(self) -> bytes:
                n = int(self.headers.get("Content-Length", "0"))
                return self.rfile.read(n) if n > 0 else b""

            def _send_file(self, path: Path, mime: str) -> None:
                try:
                    data = path.read_bytes()
                except OSError:
                    self.send_error(404)
                    return
                self.send_response(200)
                self.send_header("Content-Type", mime)
                self.send_header("Content-Length", str(len(data)))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                self.wfile.write(data)

            def do_GET(self) -> None:
                try:
                    self._do_get()
                except (OSError, ValueError) as exc:
                    outer._fail(f"GPU harness I/O error: {exc}")

            def _do_get(self) -> None:
                u = urllib.parse.urlparse(self.path)
                q = urllib.parse.parse_qs(u.query)
                if u.path in ("/next", "/bye") and q.get("token", [None])[0] != outer.token:
                    self.send_error(403)
                    return
                if u.path == "/next":
                    outer.ready_event.set()
                    outer.ready_or_error.set()
                    try:
                        job = outer.queue.get(timeout=5)
                    except queue.Empty:
                        outer._send_json(self, {"retry": True})
                        return
                    if job.get("done"):
                        outer._send_json(self, {"done": True})
                    else:
                        outer._send_json(self, job)
                    return
                if u.path == "/bye":
                    err = q.get("error", [""])[0]
                    outer.ready_or_error.set()
                    outer._fail(err or "Chrome GPU harness exited")
                    outer._send_json(self, {"bye": True})
                    return
                if u.path.startswith("/shaders/"):
                    name = u.path[len("/shaders/"):]
                    data = outer._shaders.get(name)
                    if data is None:
                        self.send_error(404)
                        return
                    self.send_response(200)
                    self.send_header("Content-Type", "text/plain; charset=utf-8")
                    self.send_header("Content-Length", str(len(data)))
                    self.end_headers()
                    self.wfile.write(data)
                    return
                if u.path.startswith("/project/"):
                    rel = urllib.parse.unquote(u.path[len("/project/"):])
                    try:
                        _, target = resolve_in_project(outer.project, rel, "asset")
                    except McpError:
                        self.send_error(403)
                        return
                    self._send_file(target, "application/octet-stream")
                    return
                name = Path(u.path).name
                if u.path == "/" or name == "":
                    name = "showcase-gpu.html"
                if name.endswith((".html", ".js")) and "/" not in u.path.strip("/"):
                    self._send_file(outer.cfg.browser_dir / name,
                                    "text/html; charset=utf-8" if name.endswith(".html") else "text/javascript; charset=utf-8")
                    return
                self.send_error(404)

            def do_POST(self) -> None:
                try:
                    self._do_post()
                except (OSError, ValueError) as exc:
                    outer._fail(f"GPU harness I/O error: {exc}")
                    try:
                        self.send_error(500, str(exc)[:200])
                    except OSError:
                        pass

            def _do_post(self) -> None:
                u = urllib.parse.urlparse(self.path)
                q = urllib.parse.parse_qs(u.query)
                if q.get("token", [None])[0] != outer.token:
                    self.send_error(403)
                    return
                index = int(q.get("index", ["-1"])[0])
                phase = q.get("phase", ["raw"])[0]
                body = self._body()
                with outer.jobs_lock:
                    job = outer.jobs.get(index)
                    if phase == "meta":
                        try:
                            meta = json.loads(body.decode("utf-8"))
                        except (UnicodeDecodeError, ValueError):
                            self.send_error(400)
                            return
                        outer.pending[index] = meta
                        if "png_b64" not in meta:  # GPU error report (no pixels)
                            if meta.get("stats", {}).get("gpu_error"):
                                outer.start_error = str(meta["stats"]["gpu_error"])[:2000]
                            if job:
                                out_dir = Path(job["out_dir"])
                                out_dir.mkdir(parents=True, exist_ok=True)
                                stats = dict(meta.get("stats") or {})
                                stats.setdefault("raw_sha256", sha256_bytes(b""))
                                (out_dir / "frame.json").write_text(canonical_json(stats) + "\n", encoding="utf-8")
                                (out_dir / "frame.rgba").write_bytes(b"")
                                (out_dir / "frame.png").write_bytes(b"")
                                ev = job.get("event")
                                outer.jobs.pop(index, None)
                                outer.pending.pop(index, None)
                                if ev is not None:
                                    ev.set()
                        outer._send_json(self, {"ok": True})
                        return
                    meta = outer.pending.pop(index, {})
                    stats = dict(meta.get("stats") or {})
                    out_dir = Path(job["out_dir"]) if job else outer.cache_dir / "gpu_frames" / f"{index:06d}"
                    out_dir.mkdir(parents=True, exist_ok=True)
                    png_b64 = meta.get("png_b64")
                    (out_dir / "frame.rgba").write_bytes(body)
                    if isinstance(png_b64, str):
                        (out_dir / "frame.png").write_bytes(base64.b64decode(png_b64))
                    stats["raw_sha256"] = sha256_bytes(body)
                    (out_dir / "frame.json").write_text(canonical_json(stats) + "\n", encoding="utf-8")
                    ev = job.get("event") if job else None
                    outer.jobs.pop(index, None)
                    outer._send_json(self, {"ok": True})
                    if ev is not None:
                        ev.set()

        return Handler

    def start(self) -> None:
        # Hold the process-wide lock across eviction *and* Chrome launch: two
        # Servers can never have two Chrome processes alive at the same time.
        with self._registry_lock:
            if self._closed or self.stopped.is_set():
                raise McpError("RENDER_ERROR", "GPU harness session is closed")
            if self not in self._live:
                self._live.append(self)
                atexit.register(self.close)
                self._atexit_registered = True
            self._evict_to_limit(keep=self)
            if self.server is not None:
                return
            cache = self.cache_dir
            cache.mkdir(parents=True, exist_ok=True)
            try:
                import tempfile
                # Prefer the recipe cache (on the project's filesystem): /tmp is
                # often a small tmpfs and Chrome's profile writes fill it quickly.
                bases = [cache / "chrome-profiles", Path("/tmp/opencode"), Path(tempfile.gettempdir())]
                self.profile_dir = None
                for base in bases:
                    try:
                        base.mkdir(parents=True, exist_ok=True)
                        self.profile_dir = Path(tempfile.mkdtemp(prefix="b3d-gpu-profile-", dir=base))
                        break
                    except OSError:
                        continue
                if self.profile_dir is None:
                    raise OSError("no writable directory for Chrome profile")
            except OSError as exc:
                raise McpError("RENDER_ERROR", f"cannot create Chrome profile: {exc}") from exc

            class Server(socketserver.ThreadingTCPServer):
                allow_reuse_address = True
                daemon_threads = True

            try:
                self.server = Server(("127.0.0.1", 0), self._make_handler())
            except OSError as exc:
                raise McpError("RENDER_ERROR", f"cannot start GPU harness server: {exc}") from exc
            port = self.server.server_address[1]
            self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
            self.thread.start()
            url = (f"http://127.0.0.1:{port}/showcase-gpu.html?backend={self.backend}&token={self.token}{self.url_extra}")
            cmd = [self.cfg.chrome, *self.cfg.gpu_flags,
                   f"--user-data-dir={self.profile_dir}",
                   f"--window-size={max(640, self.width)},{max(480, self.height)}", url]
            log = self.chrome_log.open("w", encoding="utf-8")
            try:
                # Own process group so close() can terminate Chrome and every
                # child process (GPU, renderer, zygote) together.
                self.proc = subprocess.Popen(
                    cmd, stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
            except OSError as exc:
                self.close()
                raise McpError("RENDER_ERROR", f"cannot launch Chrome GPU harness ({self.cfg.chrome}): {exc}") from exc
            finally:
                log.close()
            if not self.ready_or_error.wait(timeout=min(90.0, self.cfg.compile_timeout_s)):
                self.close()
                raise McpError("RENDER_ERROR", "Chrome GPU harness did not become ready",
                               hint=f"Check {self.chrome_log} and BLOOD3D_MCP_CHROME / BLOOD3D_MCP_GPU_FLAGS.")
            if self.start_error and not self.ready_event.is_set():
                err = self.start_error
                self.close()
                raise McpError("RENDER_ERROR", f"Chrome GPU harness init failed: {err}",
                               hint=f"Check {self.chrome_log}.")

    def render(self, job: dict[str, Any], timeout: float) -> dict[str, Any]:
        if self.server is None:
            self.start()
        ev = threading.Event()
        payload = dict(job)
        idx = int(payload["index"])
        with self.jobs_lock:
            self.jobs[idx] = {"event": ev, "out_dir": payload["out_dir"]}
        self.queue.put(payload)
        deadline = time.monotonic() + timeout
        while not ev.is_set():
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                with self.jobs_lock:
                    self.jobs.pop(idx, None)
                raise McpError("RENDER_ERROR", f"GPU frame {idx} timed out after {timeout}s",
                               hint=f"Check {self.chrome_log}.")
            if self.proc is not None and self.proc.poll() is not None:
                self._fail(f"Chrome GPU harness exited (code {self.proc.returncode})")
                raise McpError("RENDER_ERROR",
                               f"Chrome GPU harness died rendering frame {idx}: {self.start_error or 'unknown'}",
                               hint=f"Check {self.chrome_log}.")
            if self.stopped.is_set() and self.start_error:
                raise McpError("RENDER_ERROR",
                               f"Chrome GPU harness error on frame {idx}: {self.start_error}",
                               hint=f"Check {self.chrome_log}.")
            ev.wait(timeout=min(0.5, remaining))
        out_dir = Path(payload["out_dir"])
        stats_path = out_dir / "frame.json"
        try:
            stats = json.loads(stats_path.read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            raise McpError("RENDER_ERROR",
                           f"GPU frame {idx} produced invalid stats: {exc}"
                           + (f" ({self.start_error})" if self.start_error else "")) from exc
        return stats

    def _signal_chrome(self, sig: int) -> None:
        """Signal Chrome's dedicated process group, falling back to the child PID."""
        proc = self.proc
        if proc is None:
            return
        pid = getattr(proc, "pid", None)
        if isinstance(pid, int) and pid > 1:
            try:
                # Only killpg a group led by this exact Chrome pid (never ours).
                if os.getpgid(pid) == pid:
                    os.killpg(pid, sig)
                    return
            except (OSError, AttributeError):
                pass
        try:
            proc.send_signal(sig)
        except (OSError, AttributeError):
            pass

    def close(self) -> None:
        # Idempotent, and holds the registry lock while waiting for Chrome to
        # die so no replacement Chrome can be launched before RAM is freed.
        with self._registry_lock:
            if self._closed:
                return
            self._closed = True
            if self in self._live:
                self._live.remove(self)
            if self._atexit_registered:
                atexit.unregister(self.close)
                self._atexit_registered = False
            self.stopped.set()
            try:
                self.queue.put_nowait({"done": True})
            except queue.Full:
                pass
            if self.proc is not None:
                try:
                    self._signal_chrome(signal.SIGTERM)
                    self.proc.wait(timeout=5)
                except (OSError, subprocess.TimeoutExpired):
                    try:
                        self._signal_chrome(signal.SIGKILL)
                        self.proc.wait(timeout=2)
                    except (OSError, subprocess.TimeoutExpired):
                        pass
                self.proc = None
            if self.server is not None:
                try:
                    self.server.shutdown()
                    self.server.server_close()
                except OSError:
                    pass
                self.server = None
            if self.profile_dir is not None:
                shutil.rmtree(self.profile_dir, ignore_errors=True)
                self.profile_dir = None
