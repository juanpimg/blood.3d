"""cherry3d-mcp: ffmpeg command construction, bounded streaming and audio helpers.
"""

from __future__ import annotations

from typing import Any
from typing import Callable
from pathlib import Path
import concurrent.futures
import json
import math
import shutil
import subprocess
from .constants import McpError, V2_CLI_FLAGS
from .film import output_ignore
from .image import compose_contact_sheet, png_decode_rgba, sha256_bytes, sha256_file, sha256_files
from .policy import policy_for_backend


class ServerEncodeMixin:
    def _audio_path(self, cache: Path, project: Path, out_arg: str | None, film: dict[str, Any]) -> Path | None:
        if out_arg:
            p = Path(out_arg)
            return p if p.is_absolute() else (project / p).resolve()
        declared = film.get("audio_out")
        if isinstance(declared, str) and declared.strip():
            p = Path(declared)
            return p if p.is_absolute() else (project / p).resolve()
        if film.get("audio"):
            return cache / "audio.wav"
        return None
    def _video_path(self, cache: Path, fmt: str, project: Path, out_arg: str | None) -> Path:
        if out_arg:
            p = Path(out_arg)
            return p if p.is_absolute() else (project / p).resolve()
        if fmt in ("png_sequence", "exr_sequence"):
            return cache / fmt
        return cache / f"film.{fmt}"

    def _cache_valid(
        self,
        cache: Path,
        fmt: str,
        recipe_hash: str,
        indices: list[int],
        video_path: Path,
        manifest_path: Path,
        poster_png: Path,
        contact_png: Path,
        *,
        audio_path: Path | None = None,
    ) -> bool:
        if not (manifest_path.is_file() and poster_png.is_file() and contact_png.is_file()):
            return False
        try:
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        except ValueError:
            return False
        if manifest.get("recipe_hash") != recipe_hash:
            return False
        frames = manifest.get("frames", [])
        if len(frames) != len(indices) or [f.get("index") for f in frames] != indices:
            return False
        if not video_path.exists():
            return False
        if self._hash_video(video_path, fmt) != manifest.get("video_sha256"):
            return False
        if audio_path is not None:
            if not audio_path.is_file() or sha256_file(audio_path) != manifest.get("audio_sha256"):
                return False
        elif manifest.get("audio_sha256") is not None:
            return False
        streaming = bool(manifest.get("streaming"))
        sample = sorted({0, len(frames) // 2, len(frames) - 1})
        for seq_i, f in enumerate(frames):
            if streaming and seq_i not in sample:
                continue
            p = cache / "sequence" / f"{seq_i:06d}.rgba"
            if streaming or not p.is_file():
                p = cache / "sequence" / f"{seq_i:06d}.png"
                try:
                    raw_from_png = png_decode_rgba(p.read_bytes())[2] if p.is_file() else b""
                except (OSError, ValueError):
                    return False
                if sha256_bytes(raw_from_png) != f.get("raw_sha256"):
                    return False
            elif sha256_file(p) != f.get("raw_sha256"):
                return False
            if "exr_sha256" in f:
                exr = cache / "sequence" / f"{seq_i:06d}.exr"
                if not exr.is_file() or sha256_file(exr) != f["exr_sha256"]:
                    return False
        return True

    def _hash_video(self, path: Path, fmt: str) -> str:
        if path.is_dir():
            pattern = "*.exr" if fmt == "exr_sequence" else "*.png"
            return sha256_files(sorted(path.glob(pattern)))
        return sha256_file(path)

    def _encode_cmd(
        self,
        video_path: Path,
        fmt: str,
        film: dict[str, Any],
        *,
        audio_path: Path | None = None,
        audio_codec: str | None = None,
    ) -> list[str]:
        # The rawvideo demuxer does not expand `%06d` globs in ffmpeg 9.x, so
        # stream the ordered RGBA8 frames through stdin with a fixed timestep.
        cmd = [
            self.cfg.ffmpeg,
            "-hide_banner", "-loglevel", "error", "-y",
            "-f", "rawvideo",
            "-pixel_format", "rgba",
            "-video_size", f"{film['width']}x{film['height']}",
            "-framerate", str(film["fps"]),
            "-i", "pipe:0",
        ]
        if audio_path is not None:
            cmd += ["-i", str(audio_path)]
        cmd += [
            "-fflags", "+bitexact",
            "-flags:v", "+bitexact",
            "-map_metadata", "-1",
            "-map_chapters", "-1",
            "-threads", "1",
        ]
        if fmt == "mp4":
            cmd += [
                "-c:v", "libx264", "-preset", "slow", "-crf", "18",
                "-pix_fmt", "yuv420p", "-movflags", "+faststart",
            ]
        else:
            cmd += ["-c:v", "libvpx-vp9", "-b:v", "0", "-crf", "30", "-pix_fmt", "yuv420p"]
        if audio_path is not None:
            codec = audio_codec or ("libopus" if fmt == "webm" else "aac")
            cmd += ["-map", "0:v:0", "-map", "1:a:0", "-c:a", codec,
                    "-t", f"{math.ceil(film['duration_s'] * film['fps']) / film['fps']:.6f}"]
        cmd.append(str(video_path))
        return cmd

    def _start_encode(self, cmd: list[str]) -> subprocess.Popen[bytes]:
        Path(cmd[-1]).parent.mkdir(parents=True, exist_ok=True)
        try:
            proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
            assert proc.stdin is not None
            return proc
        except OSError as exc:
            raise McpError("ENCODE_ERROR", f"cannot run ffmpeg: {exc}") from exc

    def _feed_encode(self, proc: subprocess.Popen[bytes], raw: bytes) -> None:
        assert proc.stdin is not None
        try:
            proc.stdin.write(raw)
        except OSError as exc:
            stderr = proc.stderr.read().decode("utf-8", errors="replace") if proc.stderr else ""
            proc.kill()
            proc.communicate()
            raise McpError("ENCODE_ERROR", stderr.strip()[-3000:] or f"cannot feed ffmpeg: {exc}") from exc

    def _finish_encode(self, proc: subprocess.Popen[bytes], video_path: Path) -> str:
        assert proc.stdin is not None
        try:
            # communicate() flushes and closes stdin; closing it first raises
            # "flush of closed file" on older Python 3 releases.
            _, stderr = proc.communicate(timeout=self.cfg.compile_timeout_s)
        except subprocess.TimeoutExpired as exc:
            proc.kill()
            proc.communicate()
            raise McpError("ENCODE_ERROR", f"ffmpeg timed out after {self.cfg.compile_timeout_s}s") from exc
        if proc.returncode != 0:
            raise McpError(
                "ENCODE_ERROR",
                stderr.decode("utf-8", errors="replace").strip()[-3000:]
                or f"ffmpeg exited with code {proc.returncode}",
            )
        return sha256_file(video_path)

    def _encode(
        self,
        cache: Path,
        seq_dir: Path,
        video_path: Path,
        fmt: str,
        film: dict[str, Any],
        *,
        audio_path: Path | None = None,
        audio_codec: str | None = None,
        exr_sequence: bool = False,
    ) -> str:
        if fmt in ("png_sequence", "exr_sequence"):
            if video_path.exists():
                shutil.rmtree(video_path)
            video_path.mkdir(parents=True, exist_ok=True)
            ext = "exr" if fmt == "exr_sequence" else "png"
            for src in sorted(seq_dir.glob(f"*.{ext}")):
                shutil.copyfile(src, video_path / src.name)
            return self._hash_video(video_path, fmt)
        proc = self._start_encode(self._encode_cmd(video_path, fmt, film,
                                                   audio_path=audio_path, audio_codec=audio_codec))
        for raw_file in sorted(seq_dir.glob("*.rgba")):
            self._feed_encode(proc, raw_file.read_bytes())
        return self._finish_encode(proc, video_path)

    # -- bounded streaming render/encode -----------------------------------

    def should_stream(self, film: dict[str, Any], frame_count: int) -> bool:
        """True when accumulating raw RGBA8 frames would exceed the disk budget."""
        full = max(frame_count, math.ceil(float(film["duration_s"]) * film["fps"]))
        return full * film["width"] * film["height"] * 4 > self.cfg.stream_threshold_bytes

    def _stream_batches(
        self,
        indices: list[int],
        render_one: Callable[[int], dict[str, Any]],
        max_workers: int,
    ):
        """Render in canonical order with at most `stream_batch_size` frames live."""
        step = min(self.cfg.stream_batch_size, max(1, max_workers * 2))
        for start in range(0, len(indices), step):
            batch = indices[start:start + step]
            with concurrent.futures.ThreadPoolExecutor(max_workers=max_workers) as pool:
                futures = {pool.submit(render_one, i): i for i in batch}
                out: dict[int, dict[str, Any]] = {}
                for fut in concurrent.futures.as_completed(futures):
                    out[futures[fut]] = fut.result()
            for i in batch:
                yield i, out[i]

    def _ensure_audio_file(self, cache: Path, project: Path, film: dict[str, Any]) -> Path | None:
        """Copy a declared WAV asset into the recipe cache once for ffmpeg."""
        target = cache / "audio.wav"
        if target.is_file() and target.stat().st_size > 0:
            return target
        src_rel = film.get("audio") if isinstance(film.get("audio"), str) else None
        if isinstance(film.get("audio"), dict):
            src_rel = film["audio"].get("path")
        if src_rel and (project / src_rel).is_file():
            shutil.copyfile(project / src_rel, target)
            return target
        return None

    def encode_video_streaming(
        self,
        *,
        project: Path,
        cache: Path,
        indices: list[int],
        render_one: Callable[[int], dict[str, Any]],
        fmt: str,
        film: dict[str, Any],
        video_path: Path,
        recipe_hash: str,
        enc: dict[str, Any],
        settings: dict[str, Any],
        asset_hashes: dict[str, str],
        audio_path: Path | None = None,
        want_exr: bool = False,
        extra_manifest: dict[str, Any] | None = None,
        farm_info: dict[str, Any] | None = None,
        max_workers: int | None = None,
    ) -> dict[str, Any]:
        """Stream frames directly to ffmpeg in canonical order; no raw sequence on disk.

        Only PNGs needed for verification (`verify_artifact` sample frames) and
        the poster/contact sheet are cached; `.rgba` intermediates are hashed
        and freed immediately in `render_frame`.
        """
        seq_dir = cache / "sequence"
        if seq_dir.exists():
            shutil.rmtree(seq_dir)
        seq_dir.mkdir(parents=True, exist_ok=True)
        if fmt in ("png_sequence", "exr_sequence") and video_path.exists():
            shutil.rmtree(video_path)
        if fmt in ("png_sequence", "exr_sequence"):
            video_path.mkdir(parents=True, exist_ok=True)

        if audio_path is not None and not audio_path.is_file() and audio_path.parent == cache:
            audio_path = None
        if audio_path is None and film.get("audio"):
            audio_path = self._ensure_audio_file(cache, project, film)
        audio_sha256 = sha256_file(audio_path) if audio_path and audio_path.is_file() else None
        n = len(indices)
        poster_time = float(film["poster_time_s"])
        pick_n = min(9, n)
        pick_seq = (
            [round(k * (n - 1) / max(1, pick_n - 1)) for k in range(pick_n)]
            if pick_n > 1 else [0]
        )
        # Sample frames kept on disk for cache validity and tamper detection.
        keep_seq = set(sorted({0, n // 2, n - 1})) | set(pick_seq) | {-1}
        manifest_frames: list[dict[str, Any]] = []
        poster_seq = 0
        poster_png = b""
        pick_pngs: dict[int, bytes] = {}
        proc: subprocess.Popen[bytes] | None = None
        if fmt not in ("png_sequence", "exr_sequence"):
            proc = self._start_encode(self._encode_cmd(video_path, fmt, film,
                                                       audio_path=audio_path if audio_sha256 else None,
                                                       audio_codec=enc["encoder"].get("audio_codec")))
        try:
            for seq_i, (i, res) in enumerate(self._stream_batches(
                indices, render_one, max_workers or self.cfg.max_workers
            )):
                if extra_manifest is None and res.get("extra_manifest"):
                    extra_manifest = res["extra_manifest"]
                raw = res["raw"]
                png = res["png"]
                entry: dict[str, Any] = {
                    "index": i,
                    "time_s": res["stats"]["time_s"],
                    "pixel_blake3": res["stats"]["pixel_blake3"],
                    "raw_sha256": res["raw_sha256"],
                }
                if want_exr and res.get("exr_sha256"):
                    entry["exr_sha256"] = res["exr_sha256"]
                if res.get("extra_manifest"):
                    entry["render_meta"] = res["extra_manifest"]
                manifest_frames.append(entry)
                if seq_i in keep_seq or seq_i in pick_seq:
                    (seq_dir / f"{seq_i:06d}.png").write_bytes(png)
                if want_exr and res.get("exr"):
                    (seq_dir / f"{seq_i:06d}.exr").write_bytes(res["exr"])
                if fmt == "png_sequence":
                    (video_path / f"{seq_i:06d}.png").write_bytes(png)
                elif fmt == "exr_sequence" and res.get("exr"):
                    (video_path / f"{seq_i:06d}.exr").write_bytes(res["exr"])
                elif proc is not None:
                    self._feed_encode(proc, raw)
                if abs(float(entry["time_s"]) - poster_time) < abs(float(manifest_frames[poster_seq]["time_s"]) - poster_time):
                    poster_seq = seq_i
                    poster_png = png
                if seq_i == 0:
                    poster_png = png
                if seq_i in pick_seq:
                    pick_pngs[seq_i] = png
                # `raw` and `png` go out of scope at the end of this iteration.
            if proc is not None:
                video_sha256 = self._finish_encode(proc, video_path)
                proc = None
            else:
                video_sha256 = self._hash_video(video_path, fmt)
        except Exception:
            if proc is not None:
                proc.kill()
                proc.communicate()
            raise

        poster_path = cache / "poster.png"
        poster_path.write_bytes(poster_png)
        picks_ordered = sorted(pick_seq)
        sw = sh = 0
        sheet_png = b""
        if picks_ordered:
            decoded = []
            for seq_i in picks_ordered:
                w, h, rgba = png_decode_rgba(pick_pngs[seq_i])
                decoded.append((w, h, rgba))
            cols = min(3, pick_n)
            sw, sh, sheet_png = compose_contact_sheet(decoded, cols)
        contact_path = cache / "contact_sheet.png"
        contact_path.write_bytes(sheet_png)

        policy = policy_for_backend(settings["backend"])
        poster_entry = {
            "frame_index": manifest_frames[poster_seq]["index"],
            "pixel_blake3": manifest_frames[poster_seq]["pixel_blake3"],
            "raw_sha256": manifest_frames[poster_seq]["raw_sha256"],
            "sha256": sha256_file(poster_path),
        }
        contact_entry = {
            "width": sw,
            "height": sh,
            "rows": math.ceil(len(picks_ordered) / max(1, min(3, pick_n))),
            "cols": min(3, pick_n),
            "sha256": sha256_file(contact_path),
        }
        manifest_v2 = {
            "version": 2,
            "backend": settings["backend"],
            "quality": settings["quality"],
            "samples_spp": settings["samples_spp"],
            "ssaa": settings["ssaa"],
            "post": settings["post"],
            "policy": policy["level"],
            "tolerance": policy["tolerance"],
            "determinism_level": settings["determinism_level"],
            "capabilities": list(V2_CLI_FLAGS),
            "asset_hashes": asset_hashes,
            "audio_sha256": audio_sha256,
            "audio_path": str(audio_path) if audio_path and audio_path.is_file() else None,
            "exr_sequence": want_exr,
            "video_sha256": video_sha256,
            "poster": poster_entry,
            "contact_sheet": contact_entry,
            "seed": film["seed"],
            "width": film["width"],
            "height": film["height"],
            "color": {"tonemap": "Agx" if settings["post"] in ("cinematic", "film") else "Aces"},
            "adapter": (extra_manifest or {}).get("adapter"),
            "gpu_error": (extra_manifest or {}).get("gpu_error"),
            "generated_outputs": sorted(output_ignore(project, video_path, audio_path, film=film)),
        }
        manifest: dict[str, Any] = {
            "recipe_hash": recipe_hash,
            "engine_version": self.cfg.engine_version,
            "toolchain_version": self.toolchain_version(),
            "film": film,
            "backend": settings["backend"],
            "quality": settings["quality"],
            "samples_spp": settings["samples_spp"],
            "ssaa": settings["ssaa"],
            "post": settings["post"],
            "policy": policy["level"],
            "video_sha256": video_sha256,
            "video_path": str(video_path),
            "audio_sha256": audio_sha256,
            "streaming": True,
            "stream_batch_size": self.cfg.stream_batch_size,
            "manifest_v2": manifest_v2,
            "encoder": enc["encoder"],
            "selected_shots": enc["selected_shots"],
            "ffmpeg_version": self.ffmpeg_version() if fmt not in ("png_sequence", "exr_sequence") else None,
            "frames": manifest_frames,
            "poster": poster_entry,
            "contact_sheet": contact_entry,
            "frame_count": len(manifest_frames),
        }
        if farm_info:
            manifest["farm"] = farm_info
        return manifest
