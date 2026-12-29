"""cherry3d-mcp: Server core: lifecycle, recipe hashing, compilation and frame rendering.
"""

from __future__ import annotations

from typing import Any
from pathlib import Path
import json
import os
import re
import shutil
import struct
import subprocess
import threading
from .config import Config
from .constants import GPU_BACKENDS, McpError, V2_FORMATS, V2_ONLY_FILM_KEYS
from .film import resolve_effective_settings, validate_asset_descriptors, validate_v2_settings
from .gpu_harness import GpuHarnessSession
from .image import canonical_json, png_encode_rgba, sha256_bytes, sha256_file, write_exr_rgba
from .policy import parse_compile_diagnostics
from .server_projects import ServerProjectsMixin
from .server_video import ServerVideoMixin
from .server_encode import ServerEncodeMixin
from .server_farm import ServerFarmMixin
from .server_verify import ServerVerifyMixin
from .server_rpc import ServerRpcMixin


class Server(
    ServerProjectsMixin,
    ServerVideoMixin,
    ServerEncodeMixin,
    ServerFarmMixin,
    ServerVerifyMixin,
    ServerRpcMixin,
):
    def __init__(self, cfg: Config) -> None:
        self.cfg = cfg
        self._toolchain_version: str | None = None
        self._ffmpeg_version: str | None = None
        self._gpu_sessions: dict[tuple[str, str, int, int], GpuHarnessSession] = {}
        self._gpu_lock = threading.Lock()
        self._closed = False

    def close(self) -> None:
        """Close every GPU harness owned by this Server; safe to call repeatedly."""
        with self._gpu_lock:
            self._closed = True
            sessions = list(self._gpu_sessions.values())
            self._gpu_sessions.clear()
        for sess in sessions:
            sess.close()

    def __enter__(self) -> Server:
        return self

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        self.close()

    # -- version probes -----------------------------------------------------

    def toolchain_version(self) -> str:
        if self._toolchain_version is None:
            self._toolchain_version = self._probe_version([self.cfg.blood, "--version"])
        return self._toolchain_version

    def ffmpeg_version(self) -> str:
        if self._ffmpeg_version is None:
            self._ffmpeg_version = self._probe_version([self.cfg.ffmpeg, "-version"])
        return self._ffmpeg_version

    def _probe_version(self, cmd: list[str]) -> str:
        try:
            cp = subprocess.run(cmd, capture_output=True, text=True, timeout=15, check=False)
        except (OSError, subprocess.TimeoutExpired) as exc:
            raise McpError("RENDER_ERROR", f"cannot run `{cmd[0]}`: {exc}") from exc
        text = (cp.stdout or cp.stderr).strip().splitlines()
        return text[0] if text else "unknown"

    # -- recipe & cache -----------------------------------------------------

    def project_files_hashes(self, project: Path, *, ignore: set[str] | frozenset[str] = frozenset()) -> dict[str, str]:
        out: dict[str, str] = {}
        for path in sorted(project.rglob("*")):
            if not path.is_file():
                continue
            rel = path.relative_to(project)
            rel_str = rel.as_posix()
            # `.blood` is the compiler's local store cache and `__pycache__` is
            # Python bytecode: neither is project source and both are mutated
            # by builds, so they must not enter the deterministic recipe.
            if any(part in (".cherry3d", ".blood", "__pycache__") for part in rel.parts) \
                    or any(rel_str == ig or rel_str.startswith(ig + "/") for ig in ignore):
                continue
            out[rel_str] = sha256_file(path)
        return out

    def encoder_settings(self, fmt: str, shots: list[str] | None, *, audio_codec: str | None = None, out: str | None = None) -> dict[str, Any]:
        if fmt == "mp4":
            codec: dict[str, Any] = {
                "format": "mp4",
                "codec": "libx264",
                "preset": "slow",
                "crf": 18,
                "pix_fmt": "yuv420p",
                "bitexact": True,
                "map_metadata": False,
                "map_chapters": False,
                "movflags": "+faststart",
            }
        elif fmt == "webm":
            codec = {
                "format": "webm",
                "codec": "libvpx-vp9",
                "b:v": 0,
                "crf": 30,
                "pix_fmt": "yuv420p",
                "bitexact": True,
                "map_metadata": False,
                "map_chapters": False,
            }
        elif fmt == "png_sequence":
            codec = {"format": "png_sequence", "codec": None, "bitexact": True}
        elif fmt == "exr_sequence":
            codec = {"format": "exr_sequence", "codec": None, "bitexact": True, "pixel_type": "half", "channels": "RGBA"}
        else:
            raise McpError(
                "VALIDATION_ERROR",
                f"unsupported format `{fmt}`",
                hint="Choose one of " + ", ".join(V2_FORMATS) + ".",
            )
        if audio_codec is not None:
            if audio_codec not in ("aac", "pcm_s16le", "libopus"):
                raise McpError("VALIDATION_ERROR", "`audio_codec` must be aac, pcm_s16le or libopus")
            codec["audio_codec"] = audio_codec
        elif out and out.lower().endswith(".mov"):
            codec["audio_codec"] = "pcm_s16le"
        return {"encoder": codec, "selected_shots": sorted(shots) if shots else None}

    def compute_recipe(
        self,
        project: Path,
        film: dict[str, Any],
        asset_rels: list[str],
        enc: dict[str, Any],
        *,
        settings: dict[str, Any] | None = None,
        ignore: set[str] | frozenset[str] = frozenset(),
    ) -> tuple[str, dict[str, str]]:
        files = self.project_files_hashes(project, ignore=ignore)
        assets = {rel: files.get(rel, sha256_file(project / rel)) for rel in asset_rels}
        settings = settings or validate_v2_settings(film, project)
        recipe_body = {
            "engine_version": self.cfg.engine_version,
            "toolchain_version": self.toolchain_version(),
            "project_files_hashes": files,
            "asset_hashes": assets,
            "normalized_film": film,
            "backend": settings["backend"],
            "quality": settings["quality"],
            "samples_spp": settings["samples_spp"],
            "ssaa": settings["ssaa"],
            "post": settings["post"],
            "width": film["width"],
            "height": film["height"],
            "fps": film["fps"],
            "duration": film["duration_s"],
            "encoder_settings": enc,
            "v2": 2 if settings["backend"] != "native-software" else 1,
        }
        return sha256_bytes(canonical_json(recipe_body).encode("utf-8")), assets

    def cache_dir(self, project: Path, recipe_hash: str) -> Path:
        return project / ".cherry3d" / "cache" / recipe_hash

    def ensure_compiled(self, project: Path, recipe_hash: str, *, backend: str | None = None) -> Path:
        cache = self.cache_dir(project, recipe_hash)
        if backend in GPU_BACKENDS:
            try:
                film = json.loads((project / "film.json").read_text(encoding="utf-8"))
            except (OSError, ValueError):
                film = {}
            if self.should_use_gpu_harness(project, film):
                cache.mkdir(parents=True, exist_ok=True)
                (cache / "recipe.json").write_text(
                    canonical_json({"recipe_hash": recipe_hash, "gpu_harness": True}) + "\n",
                    encoding="utf-8",
                )
                return cache
        binary = cache / "film"
        stamp = cache / "recipe.json"
        try:
            if binary.is_file() and os.access(binary, os.X_OK) and stamp.is_file():
                if json.loads(stamp.read_text(encoding="utf-8")).get("recipe_hash") == recipe_hash:
                    return cache
        except (OSError, ValueError):
            pass
        if cache.exists():
            shutil.rmtree(cache)
        cache.mkdir(parents=True, exist_ok=True)
        cmd = [self.cfg.blood, "build", str(project), "--release", "-o", str(binary)]
        try:
            cp = subprocess.run(
                cmd,
                cwd=str(self.cfg.workspace),
                capture_output=True,
                text=True,
                timeout=self.cfg.compile_timeout_s,
                check=False,
            )
        except subprocess.TimeoutExpired as exc:
            raise McpError(
                "COMPILE_ERROR",
                f"blood build timed out after {self.cfg.compile_timeout_s}s",
                hint="Simplify scene.blood or raise CHERRY3D_MCP_COMPILE_TIMEOUT_S.",
            ) from exc
        except OSError as exc:
            raise McpError("COMPILE_ERROR", f"cannot run blood: {exc}") from exc
        output = (cp.stdout or "") + (cp.stderr or "")
        if cp.returncode != 0 or not binary.is_file():
            diag = parse_compile_diagnostics(output, project)
            raise McpError(
                "COMPILE_ERROR",
                output.strip()[-4000:] or f"blood build failed with exit code {cp.returncode}",
                file=diag.get("file"),
                line=diag.get("line"),
                hint="Fix the Blood diagnostic above; diagnostics are reported as file:line.",
            )
        stamp.write_text(
            canonical_json(
                {
                    "recipe_hash": recipe_hash,
                    "engine_version": self.cfg.engine_version,
                    "toolchain_version": self.toolchain_version(),
                }
            )
            + "\n",
            encoding="utf-8",
        )
        return cache

    def film_render_dir(self, project: Path, film: dict[str, Any], settings: dict[str, Any], cache: Path) -> Path:
        """Directory passed to `--film` and used as cwd when overrides are active.

        Defaults to `project` itself (v1 behavior). When v2 overrides change
        quality/backend/spp/post, a derived film.json is written in the recipe
        cache with hardlinked/copied declared assets, so no extra CLI flags are
        needed and the compiled binary contract stays unchanged.
        """
        disk_film = json.loads((project / "film.json").read_text(encoding="utf-8"))
        base_settings = resolve_effective_settings(disk_film)
        if all(settings.get(k) == base_settings.get(k) for k in ("quality", "backend", "samples_spp", "ssaa", "post")):
            return project
        sig = sha256_bytes(canonical_json({k: settings[k] for k in ("quality", "backend", "samples_spp", "ssaa", "post")}).encode())
        derived = cache / "render_config" / sig[:16]
        if derived.is_dir() and (derived / "film.json").is_file():
            return derived
        derived.mkdir(parents=True, exist_ok=True)
        (derived / "film.json").write_text(json.dumps(film, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        for desc in validate_asset_descriptors(film, project):
            src = project / desc["path"]
            dst = derived / desc["path"]
            dst.parent.mkdir(parents=True, exist_ok=True)
            if not dst.exists():
                try:
                    os.link(src, dst)
                except OSError:
                    shutil.copyfile(src, dst)
        return derived

    # -- GPU harness bridge ------------------------------------------------

    def _gpu_session(
        self, backend: str, project: Path, cache: Path, width: int, height: int
    ) -> GpuHarnessSession:
        key = (backend, str(project.resolve()), width, height)
        with self._gpu_lock:
            if self._closed:
                raise McpError("RENDER_ERROR", "MCP Server is closed")
            # `_registry_lock` nests inside `_gpu_lock`; close() releases
            # `_gpu_lock` before calling sess.close(), so locks never invert.
            with GpuHarnessSession._registry_lock:
                sess = self._gpu_sessions.get(key)
                if sess is not None and not sess.stopped.is_set():
                    return sess
                self._gpu_sessions.pop(key, None)
                sess = GpuHarnessSession(self.cfg, backend, project, cache, width, height)
                sess.start()
                self._gpu_sessions[key] = sess
                return sess

    def render_frame_gpu(
        self,
        *,
        backend: str,
        project: Path,
        out_dir: Path,
        index: int | None = None,
        time_s: float | None = None,
        width: int | None = None,
        height: int | None = None,
        expected_index: int | None = None,
        film_dir: Path | None = None,
        exr_path: Path | None = None,
        audio_path: Path | None = None,
        film: dict[str, Any] | None = None,
        keep_raw_file: bool = False,
        keep_png_file: bool = False,
        recipe_hash: str | None = None,
    ) -> dict[str, Any]:
        """Render one frame in real Chrome headless through our PBR GPU hosts."""
        source = film_dir or project
        film = film or json.loads((source / "film.json").read_text(encoding="utf-8"))
        fps = float(film["fps"])
        idx = index if index is not None else (
            int(round(float(time_s) * fps)) if time_s is not None else 0
        )
        t = float(idx) / fps if index is not None else (float(time_s) if time_s is not None else 0.0)
        w = int(width or film["width"])
        h = int(height or film["height"])
        out_dir.mkdir(parents=True, exist_ok=True)
        # Keep the harness log/Chrome profile inside the recipe cache; never in
        # the project root, where it would alter the recipe hash on verify.
        cache = self.cache_dir(project, recipe_hash) if recipe_hash else out_dir
        if not (cache / "recipe.json").is_file():
            cache = out_dir.parent.parent if out_dir.parent.name == "frames" else out_dir
            while cache != project and cache != cache.parent and not (cache / "recipe.json").is_file():
                cache = cache.parent
        session = self._gpu_session(backend, project, cache, w, h)
        stats = session.render({
            "index": idx, "time_s": t, "width": w, "height": h,
            "seed": int(film["seed"]), "post": film.get("post", "neutral"),
            "out_dir": str(out_dir),
        }, self.cfg.frame_timeout_s)
        required = {"frame_index", "time_s", "width", "height", "pixel_blake3", "seed"}
        missing = required - set(stats)
        if missing:
            raise McpError("RENDER_ERROR", f"GPU --stats missing keys: {sorted(missing)}")
        if stats["frame_index"] != idx:
            raise McpError("RENDER_ERROR", f"GPU frame_index {stats['frame_index']} != requested {idx}")
        if (stats["width"], stats["height"]) != (w, h):
            raise McpError("RENDER_ERROR", f"GPU size {w}x{h} != stats {stats['width']}x{stats['height']}")
        if expected_index is not None and stats["frame_index"] != expected_index:
            raise McpError("RENDER_ERROR", f"GPU stats frame_index {stats['frame_index']} != requested {expected_index}")
        if not isinstance(stats["pixel_blake3"], str) or not re.fullmatch(r"[0-9a-f]{64}", stats["pixel_blake3"]):
            raise McpError("RENDER_ERROR", "GPU stats pixel_blake3 must be a 64-char lowercase hex string")
        raw_path, png_path = out_dir / "frame.rgba", out_dir / "frame.png"
        raw = raw_path.read_bytes()
        if stats.get("gpu_error") and len(raw) == 0:
            # GPU error report: keep a correctly sized zero buffer so the
            # verifier can see `gpu_error` in stats instead of a raw size error.
            raw = bytes(w * h * 4)
        png = png_path.read_bytes() if png_path.is_file() else png_encode_rgba(w, h, raw)
        raw_sha256 = sha256_bytes(raw)
        if len(raw) != w * h * 4:
            raise McpError("RENDER_ERROR", f"GPU raw RGBA size {len(raw)} != {w}*{h}*4")
        if not keep_raw_file and raw_path.is_file():
            raw_path.unlink()
        if not keep_png_file and png_path.is_file():
            png_path.unlink()
        exr_bytes: bytes | None = None
        exr_sha256: str | None = None
        if exr_path is not None:
            exr_sha256 = write_exr_rgba(exr_path, w, h, raw)
            exr_bytes = exr_path.read_bytes()
        audio_sha256: str | None = None
        if audio_path is not None:
            if audio_path.is_file() and audio_path.stat().st_size > 0:
                audio_sha256 = sha256_file(audio_path)
            elif isinstance(film.get("audio"), (str, dict)):
                src_rel = film["audio"] if isinstance(film["audio"], str) else film["audio"].get("path")
                if src_rel and (project / src_rel).is_file():
                    shutil.copyfile(project / src_rel, audio_path)
                    audio_sha256 = sha256_file(audio_path)
        extra = {k: stats.get(k) for k in ("backend", "adapter", "gpu_error", "lit_pixels", "gpu_ms")}
        return {
            "stats": stats,
            "raw": raw,
            "raw_sha256": raw_sha256,
            "png": png,
            "width": w,
            "height": h,
            "exr": exr_bytes,
            "exr_sha256": exr_sha256,
            "audio_sha256": audio_sha256,
            "extra_manifest": extra,
        }

    def should_use_gpu_harness(self, project: Path, film: dict[str, Any] | None) -> bool:
        """True when the project's assets can be rendered by the showcase GPU harness.

        The GPU bridge is tied to the showcase scene/GLBs. Other GPU projects
        (and contract stubs in tests) keep using the compiled film harness, so
        v1/v2 behaviour stays unchanged outside the showcase.
        """
        if not (self.cfg.browser_dir / "showcase-gpu.html").is_file():
            return False
        try:
            film = film or json.loads((project / "film.json").read_text(encoding="utf-8"))
            for desc in validate_asset_descriptors(film, project):
                if not desc["path"].lower().endswith(".glb"):
                    continue
                glb = (project / desc["path"]).read_bytes()
                if len(glb) < 20 or glb[:4] != b"glTF" or struct.unpack_from("<I", glb, 4)[0] != 2:
                    return False
                json_len = struct.unpack_from("<I", glb, 12)[0]
                if glb[16:20] != b"JSON" or 20 + json_len > len(glb):
                    return False
                try:
                    parsed = json.loads(glb[20 : 20 + json_len].decode("utf-8"))
                except (UnicodeDecodeError, ValueError):
                    return False
                if not isinstance(parsed, dict) or not parsed.get("meshes"):
                    return False
        except (OSError, McpError):
            return False
        return True

    # -- frame rendering ---------------------------------------------------

    def render_frame(
        self,
        *,
        binary: Path,
        project: Path,
        out_dir: Path,
        index: int | None = None,
        time_s: float | None = None,
        width: int | None = None,
        height: int | None = None,
        expected_index: int | None = None,
        film_dir: Path | None = None,
        exr_path: Path | None = None,
        audio_path: Path | None = None,
        manifest_out_path: Path | None = None,
        film: dict[str, Any] | None = None,
        keep_raw_file: bool = False,
        keep_png_file: bool = False,
        backend: str | None = None,
        recipe_hash: str | None = None,
    ) -> dict[str, Any]:
        if backend in GPU_BACKENDS and self.should_use_gpu_harness(project, film):
            return self.render_frame_gpu(
                backend=backend, project=project, out_dir=out_dir, index=index,
                time_s=time_s, width=width, height=height, expected_index=expected_index,
                film_dir=film_dir, exr_path=exr_path, audio_path=audio_path, film=film,
                keep_raw_file=keep_raw_file, keep_png_file=keep_png_file,
                recipe_hash=recipe_hash,
            )
        work_dir = film_dir or project
        out_dir.mkdir(parents=True, exist_ok=True)
        png_path = out_dir / "frame.png"
        raw_path = out_dir / "frame.rgba"
        stats_path = out_dir / "frame.json"
        cmd = [
            str(binary),
            "--film", str(work_dir),
            "--out", str(png_path),
            "--raw", str(raw_path),
            "--stats", str(stats_path),
        ]
        if index is not None:
            cmd.extend(["--frame", str(index)])
        elif time_s is not None:
            cmd.extend(["--time-s", str(float(time_s))])
        else:
            cmd.extend(["--frame", "0"])
        if width is not None and height is not None:
            cmd.extend(["--width", str(width), "--height", str(height)])
        # v1 compiled binaries reject the three optional v2 flags; only pass
        # them when film.json actually declares v2 settings (run_v2).
        v2_flags = bool(film and any(k in film for k in V2_ONLY_FILM_KEYS))
        if exr_path is not None:
            exr_path.parent.mkdir(parents=True, exist_ok=True)
            if v2_flags:
                cmd.extend(["--exr-out", str(exr_path)])
        if audio_path is not None:
            audio_path.parent.mkdir(parents=True, exist_ok=True)
            if v2_flags:
                cmd.extend(["--audio-out", str(audio_path)])
        if manifest_out_path is not None and v2_flags:
            manifest_out_path.parent.mkdir(parents=True, exist_ok=True)
            cmd.extend(["--manifest-out", str(manifest_out_path)])
        if v2_flags and film and film.get("ssaa") is not None:
            cmd.extend(["--ssaa", str(int(film["ssaa"]))])
        try:
            cp = subprocess.run(
                cmd,
                cwd=str(work_dir),
                capture_output=True,
                timeout=self.cfg.frame_timeout_s,
                check=False,
            )
        except subprocess.TimeoutExpired as exc:
            raise McpError(
                "RENDER_ERROR",
                f"frame render timed out after {self.cfg.frame_timeout_s}s",
                hint="Reduce resolution or raise CHERRY3D_MCP_FRAME_TIMEOUT_S.",
            ) from exc
        except OSError as exc:
            raise McpError("RENDER_ERROR", f"cannot run film binary: {exc}") from exc
        if cp.returncode != 0:
            stderr = cp.stderr.decode("utf-8", errors="replace").strip()
            raise McpError(
                "RENDER_ERROR",
                stderr[-3000:] or f"film binary exited with code {cp.returncode}",
                hint="The harness contract expects --out/--raw/--stats to be written.",
            )
        try:
            stats = json.loads(stats_path.read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            raise McpError("RENDER_ERROR", f"invalid --stats JSON: {exc}") from exc
        required = {"frame_index", "time_s", "width", "height", "pixel_blake3", "seed"}
        missing = required - set(stats)
        if missing:
            raise McpError("RENDER_ERROR", f"--stats missing keys: {sorted(missing)}")
        raw = raw_path.read_bytes()
        raw_sha256 = sha256_bytes(raw)
        # Never accumulate 8.3 MB RGBA8 intermediates per frame on disk; the
        # hash and pixel_blake3 stay in the manifest for bit-exact verification.
        if not keep_raw_file and raw_path.is_file():
            raw_path.unlink()
        w, h = stats["width"], stats["height"]
        if len(raw) != w * h * 4:
            raise McpError(
                "RENDER_ERROR",
                f"raw RGBA size {len(raw)} != {w}*{h}*4",
            )
        if not isinstance(stats["pixel_blake3"], str) or not re.fullmatch(r"[0-9a-f]{64}", stats["pixel_blake3"]):
            raise McpError("RENDER_ERROR", "--stats pixel_blake3 must be a 64-char lowercase hex string")
        if expected_index is not None and stats["frame_index"] != expected_index:
            raise McpError(
                "RENDER_ERROR",
                f"stats frame_index {stats['frame_index']} != requested {expected_index}",
            )
        if width is not None and (w != width or h != height):
            raise McpError("RENDER_ERROR", f"stats size {w}x{h} != requested {width}x{height}")
        png = png_path.read_bytes() if png_path.is_file() else png_encode_rgba(w, h, raw)
        if not keep_png_file and png_path.is_file():
            png_path.unlink()
        extra_manifest: dict[str, Any] | None = None
        if manifest_out_path is not None and manifest_out_path.is_file():
            try:
                parsed = json.loads(manifest_out_path.read_text(encoding="utf-8"))
                if isinstance(parsed, dict):
                    extra_manifest = parsed
            except (OSError, ValueError):
                extra_manifest = None
        exr_bytes: bytes | None = None
        exr_sha256: str | None = None
        if exr_path is not None:
            if exr_path.is_file() and exr_path.read_bytes().startswith(b"\x76\x2f\x31\x01"):
                exr_bytes = exr_path.read_bytes()
                exr_sha256 = sha256_bytes(exr_bytes)
            else:
                exr_sha256 = write_exr_rgba(exr_path, w, h, raw)
                exr_bytes = exr_path.read_bytes()
        audio_sha256: str | None = None
        if audio_path is not None:
            if audio_path.is_file() and audio_path.stat().st_size > 0:
                audio_sha256 = sha256_file(audio_path)
            elif film and isinstance(film.get("audio"), (str, dict)):
                src_rel = film["audio"] if isinstance(film["audio"], str) else film["audio"].get("path")
                if src_rel and (project / src_rel).is_file():
                    shutil.copyfile(project / src_rel, audio_path)
                    audio_sha256 = sha256_file(audio_path)
        return {
            "stats": stats,
            "raw": raw,
            "raw_sha256": raw_sha256,
            "png": png,
            "width": w,
            "height": h,
            "exr": exr_bytes,
            "exr_sha256": exr_sha256,
            "audio_sha256": audio_sha256,
            "extra_manifest": extra_manifest,
        }
