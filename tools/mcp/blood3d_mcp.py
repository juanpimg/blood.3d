#!/usr/bin/env python3
"""blood3d-mcp: deterministic video MCP server for blood.3d.

Transport: MCP over stdio using **newline-delimited JSON-RPC 2.0** (one JSON
object per line on stdin/stdout). Content-Length framed messages are also
accepted for clients that use the legacy HTTP-style framing.

Python 3.14 standard library only; no pip dependencies. The server drives the
`blood` 0.0.19 toolchain and `ffmpeg` as local processes and never touches the
network.

Environment:
    BLOOD3D_MCP_WORKSPACE   workspace root (default: current working directory)
    BLOOD                   blood binary (default: ~/.blood/bin/blood)
    BLOOD3D_MCP_FFMPEG      ffmpeg binary (default: ffmpeg)
    BLOOD3D_MCP_ENGINE_VERSION  engine version string for recipe hashing
"""

from __future__ import annotations

import base64
import concurrent.futures
import hashlib
import json
import math
import os
import re
import shutil
import struct
import subprocess
import sys
import zlib
from pathlib import Path
from typing import Any

SERVER_NAME = "blood3d-mcp"
SERVER_VERSION = "0.1.0"
PROTOCOL_VERSION = "2025-03-26"
BACKEND = "native-software"
DEFAULT_MAX_WIDTH = 1920
DEFAULT_MAX_HEIGHT = 1080
DEFAULT_MAX_FRAMES = 900
DEFAULT_COMPILE_TIMEOUT_S = 180
DEFAULT_FRAME_TIMEOUT_S = 60
DEFAULT_MAX_WORKERS = 4

TOOL_NAMES = (
    "engine_info",
    "project_create",
    "project_validate",
    "preview_frame",
    "preview_storyboard",
    "render_video",
    "verify_artifact",
)

FILM_SCHEMA_DOC = """\
# blood.3d film.json schema

A video project directory contains `film.json`, `scene.blood` and
`package.blood`. Only format and timeline live in `film.json`; all visuals are
Blood code in `scene.blood` using `blood3d.video.run(shoot)`.

{
  "title": "string, non-empty",
  "width": "integer > 0, <= 1920",
  "height": "integer > 0, <= 1080",
  "fps": "integer in [1, 240]",
  "duration_s": "finite number > 0; frame_count = ceil(duration_s * fps)",
  "shots": [{"id": "string", "start_s": "number >= 0", "end_s": "number > start_s"}],
  "poster_time_s": "finite number in [0, duration_s]",
  "assets": ["relative paths inside the project directory"],
  "seed": "unsigned 64-bit integer"
}

Invariants:
- shots are sorted by start_s, do not overlap and stay within [0, duration_s]
- assets are relative paths that resolve inside the project and exist
- frame_index i has time_s = i / fps (fixed timestep, no wall clock)
- determinism policy: scene.blood may only `provide { std.sys.Host }`; any
  `std.sys.*` capability other than that provision, `std.os`, `std.time`,
  `std.perf`, `std.net`, `std.http`, real clocks, randomness or network symbols
  are rejected before compiling.
"""


class McpError(Exception):
    """Structured, agent-readable error returned by the MCP server."""

    def __init__(
        self,
        code: str,
        message: str,
        *,
        file: str | None = None,
        line: int | None = None,
        hint: str | None = None,
        extra: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.file = file
        self.line = line
        self.hint = hint
        self.extra = extra or {}

    def to_dict(self) -> dict[str, Any]:
        out: dict[str, Any] = {"code": self.code, "message": self.message}
        if self.file is not None:
            out["file"] = self.file
        if self.line is not None:
            out["line"] = self.line
        if self.hint is not None:
            out["hint"] = self.hint
        out.update(self.extra)
        return out


class Config:
    def __init__(
        self,
        workspace: Path | None = None,
        blood: str | None = None,
        ffmpeg: str | None = None,
        *,
        max_width: int = DEFAULT_MAX_WIDTH,
        max_height: int = DEFAULT_MAX_HEIGHT,
        max_frames: int = DEFAULT_MAX_FRAMES,
        compile_timeout_s: float = DEFAULT_COMPILE_TIMEOUT_S,
        frame_timeout_s: float = DEFAULT_FRAME_TIMEOUT_S,
        max_workers: int = DEFAULT_MAX_WORKERS,
        engine_version: str | None = None,
    ) -> None:
        self.workspace = (workspace or Path(os.environ.get("BLOOD3D_MCP_WORKSPACE", os.getcwd()))).resolve()
        self.blood = blood or os.environ.get("BLOOD", str(Path.home() / ".blood/bin/blood"))
        self.ffmpeg = ffmpeg or os.environ.get("BLOOD3D_MCP_FFMPEG", "ffmpeg")
        self.max_width = int(os.environ.get("BLOOD3D_MCP_MAX_WIDTH", max_width))
        self.max_height = int(os.environ.get("BLOOD3D_MCP_MAX_HEIGHT", max_height))
        self.max_frames = int(os.environ.get("BLOOD3D_MCP_MAX_FRAMES", max_frames))
        self.compile_timeout_s = float(os.environ.get("BLOOD3D_MCP_COMPILE_TIMEOUT_S", compile_timeout_s))
        self.frame_timeout_s = float(os.environ.get("BLOOD3D_MCP_FRAME_TIMEOUT_S", frame_timeout_s))
        self.max_workers = max(1, int(os.environ.get("BLOOD3D_MCP_MAX_WORKERS", max_workers)))
        self.engine_version = engine_version or os.environ.get(
            "BLOOD3D_MCP_ENGINE_VERSION", "0.1.0"
        )
        self.templates = Path(__file__).resolve().parent / "templates"

    def limits(self) -> dict[str, Any]:
        return {
            "max_resolution": {"width": self.max_width, "height": self.max_height},
            "max_frames": self.max_frames,
            "compile_timeout_s": self.compile_timeout_s,
            "frame_timeout_s": self.frame_timeout_s,
        }


# ---------------------------------------------------------------------------
# Pure helpers
# ---------------------------------------------------------------------------


def canonical_json(value: Any) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def sha256_files(paths: list[Path]) -> str:
    h = hashlib.sha256()
    for path in paths:
        h.update(path.name.encode("utf-8"))
        h.update(b"\0")
        h.update(sha256_file(path).encode("ascii"))
        h.update(b"\n")
    return h.hexdigest()


def png_chunk(kind: bytes, data: bytes) -> bytes:
    return (
        struct.pack(">I", len(data))
        + kind
        + data
        + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)
    )


def png_encode_rgba(width: int, height: int, rgba: bytes, *, level: int = 9) -> bytes:
    """Encode RGBA8 bytes as a deterministic PNG (filter 0 on every scanline)."""
    if len(rgba) != width * height * 4:
        raise ValueError("RGBA buffer size mismatch")
    stride = width * 4
    raw = bytearray()
    for y in range(height):
        raw.append(0)  # filter type 0: None
        raw.extend(rgba[y * stride : (y + 1) * stride])
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + png_chunk(b"IHDR", ihdr)
        + png_chunk(b"IDAT", zlib.compress(bytes(raw), level))
        + png_chunk(b"IEND", b"")
    )


def compose_contact_sheet(
    frames: list[tuple[int, int, bytes]], cols: int, *, max_cell_w: int = 320, max_cell_h: int = 200
) -> tuple[int, int, bytes]:
    """Compose RGBA8 frames into a PNG grid with nearest-neighbour downscaling.

    `frames` is a list of (width, height, rgba_bytes). All frames must share size.
    """
    if not frames:
        raise ValueError("empty contact sheet")
    width, height, _ = frames[0]
    cols = max(1, min(cols, len(frames)))
    scale = min(1.0, max_cell_w / width, max_cell_h / height)
    cell_w = max(1, int(width * scale))
    cell_h = max(1, int(height * scale))
    rows = math.ceil(len(frames) / cols)
    sheet_w = cell_w * cols
    sheet_h = cell_h * rows
    bg = bytes((14, 16, 22, 255))
    sheet = bytearray(bg * (sheet_w * sheet_h))
    for idx, (fw, fh, rgba) in enumerate(frames):
        if fw != width or fh != height or len(rgba) != fw * fh * 4:
            raise ValueError("contact sheet frame size mismatch")
        gx = (idx % cols) * cell_w
        gy = (idx // cols) * cell_h
        for dy in range(cell_h):
            sy = dy * fh // cell_h
            src_off = sy * fw * 4
            dst_off = ((gy + dy) * sheet_w + gx) * 4
            for dx in range(cell_w):
                sx = dx * fw // cell_w
                so = src_off + sx * 4
                do = dst_off + dx * 4
                sheet[do : do + 4] = rgba[so : so + 4]
    return sheet_w, sheet_h, png_encode_rgba(sheet_w, sheet_h, bytes(sheet))


def parse_compile_diagnostics(output: str, project: Path) -> dict[str, Any]:
    """Extract file:line diagnostics from blood compiler output."""
    patterns = (
        re.compile(r"^(?P<file>[^\s:]+\.blood):(?P<line>\d+)(?::\d+)?:?\s*(?P<msg>.*)$"),
        re.compile(r"(?:error|warning)[^\n]*?\bat\s+(?P<file>[^\s:]+\.blood):(?P<line>\d+)", re.I),
    )
    for raw_line in output.splitlines():
        line = raw_line.strip()
        for pat in patterns:
            m = pat.search(line)
            if m:
                f = Path(m.group("file"))
                file_str = str(f if f.is_absolute() else project / f)
                return {
                    "file": file_str,
                    "line": int(m.group("line")),
                    "message": line,
                }
    return {}


def strip_blood_comments_and_strings(src: str) -> str:
    """Blank out // comments and string literals while preserving line numbers."""
    out: list[str] = []
    i = 0
    n = len(src)
    while i < n:
        c = src[i]
        if c == "/" and i + 1 < n and src[i + 1] == "/":
            while i < n and src[i] != "\n":
                out.append(" ")
                i += 1
        elif c == '"':
            out.append(" ")
            i += 1
            while i < n and src[i] != '"':
                out.append(" " if src[i] != "\n" else "\n")
                if src[i] == "\\" and i + 1 < n:
                    i += 1
                    out.append(" ")
                i += 1
            if i < n:
                out.append(" ")
                i += 1
        else:
            out.append(c)
            i += 1
    return "".join(out)


FORBIDDEN_POLICY = (
    (re.compile(r"std\.sys\.(?!Host\b)[A-Za-z_]\w*"), "std.sys capabilities other than `provide { std.sys.Host }`"),
    (re.compile(r"\bstd\.(os|time|perf|net|http|env|process)\b"), "real clock, process or OS capabilities"),
    (re.compile(r"\b(now_ms|now_ns|random|rand|Math\.random|fetch|network|getenv|clock)\b"), "non-deterministic symbols"),
)


def check_determinism_policy(scene_path: Path) -> None:
    src = strip_blood_comments_and_strings(scene_path.read_text(encoding="utf-8", errors="replace"))
    # The harness contract requires exactly `provide { std.sys.Host }` in main.
    allow_host = re.compile(r"provide\s*\{\s*std\.sys\.Host\s*\}")
    sanitized = allow_host.sub("provide { HARNESS_HOST }", src)
    for line_no, line in enumerate(sanitized.splitlines(), 1):
        for pat, why in FORBIDDEN_POLICY:
            m = pat.search(line)
            if m:
                raise McpError(
                    "POLICY_ERROR",
                    f"determinism policy violation ({why}): `{m.group(0)}`",
                    file=str(scene_path),
                    line=line_no,
                    hint="Time must come from the harness (`t = frame_index / fps`); "
                    "read declared assets through blood3d.video, not direct host I/O.",
                )


def validate_film(project: Path, cfg: Config) -> tuple[dict[str, Any], list[str], int]:
    """Validate film.json and return (film, asset_relpaths, frame_count)."""
    film_path = project / "film.json"
    if not film_path.is_file():
        raise McpError("VALIDATION_ERROR", "missing film.json", file=str(film_path))
    try:
        film = json.loads(film_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise McpError(
            "VALIDATION_ERROR",
            f"malformed film.json: {exc.msg}",
            file=str(film_path),
            line=exc.lineno,
            hint="film.json must be valid UTF-8 JSON.",
        ) from exc
    if not isinstance(film, dict):
        raise McpError("VALIDATION_ERROR", "film.json root must be an object", file=str(film_path))

    def bad(msg: str, hint: str | None = None) -> None:
        raise McpError("VALIDATION_ERROR", msg, file=str(film_path), hint=hint)

    title = film.get("title")
    if not isinstance(title, str) or not title.strip():
        bad("`title` must be a non-empty string")
    width = film.get("width")
    height = film.get("height")
    if type(width) is not int or width < 1 or width > cfg.max_width:
        bad(f"`width` must be an integer in [1, {cfg.max_width}]")
    if type(height) is not int or height < 1 or height > cfg.max_height:
        bad(f"`height` must be an integer in [1, {cfg.max_height}]")
    fps = film.get("fps")
    if type(fps) is not int or not (1 <= fps <= 240):
        bad("`fps` must be an integer in [1, 240]")
    duration = film.get("duration_s")
    if isinstance(duration, bool) or not isinstance(duration, (int, float)) or not math.isfinite(duration) or duration <= 0:
        bad("`duration_s` must be a finite positive number")
    frame_count = math.ceil(duration * fps)
    if frame_count < 1 or frame_count > cfg.max_frames:
        raise McpError(
            "LIMIT_EXCEEDED",
            f"frame_count {frame_count} outside [1, {cfg.max_frames}]",
            file=str(film_path),
            hint="Reduce duration_s or fps, or raise BLOOD3D_MCP_MAX_FRAMES.",
        )
    seed = film.get("seed")
    if type(seed) is not int or not (0 <= seed <= 2**64 - 1):
        bad("`seed` must be an unsigned 64-bit integer")
    poster = film.get("poster_time_s")
    if isinstance(poster, bool) or not isinstance(poster, (int, float)) or not math.isfinite(poster) or not (0 <= poster <= duration):
        bad("`poster_time_s` must be a finite number in [0, duration_s]")
    shots = film.get("shots")
    if not isinstance(shots, list) or not shots:
        bad("`shots` must be a non-empty array")
    prev_end = -1.0
    for idx, shot in enumerate(shots):
        if not isinstance(shot, dict):
            bad(f"shots[{idx}] must be an object")
        sid = shot.get("id")
        s0, s1 = shot.get("start_s"), shot.get("end_s")
        if not isinstance(sid, str) or not sid.strip():
            bad(f"shots[{idx}].id must be a non-empty string")
        if (
            isinstance(s0, bool) or isinstance(s1, bool)
            or not isinstance(s0, (int, float)) or not isinstance(s1, (int, float))
            or not math.isfinite(s0) or not math.isfinite(s1)
        ):
            bad(f"shots[{idx}] start_s/end_s must be finite numbers")
        if s0 < 0 or s1 <= s0 or s1 > duration + 1e-9:
            bad(f"shots[{idx}] ({sid}) range [{s0}, {s1}] outside [0, duration_s] or empty")
        if s0 + 1e-9 < prev_end:
            bad(f"shots[{idx}] ({sid}) overlaps or is out of order")
        prev_end = float(s1)
    assets = film.get("assets")
    if not isinstance(assets, list) or any(not isinstance(a, str) for a in assets):
        bad("`assets` must be an array of relative path strings")
    asset_rels: list[str] = []
    for rel in assets:
        p = Path(rel)
        if p.is_absolute() or ".." in p.parts:
            bad(f"asset `{rel}` must be a relative path inside the project")
        target = (project / p).resolve()
        try:
            target.relative_to(project.resolve())
        except ValueError:
            bad(f"asset `{rel}` escapes the project directory")
        if not target.is_file():
            bad(f"asset `{rel}` does not exist")
        asset_rels.append(p.as_posix())
    return film, asset_rels, frame_count


# ---------------------------------------------------------------------------
# Server
# ---------------------------------------------------------------------------


class Server:
    def __init__(self, cfg: Config) -> None:
        self.cfg = cfg
        self._toolchain_version: str | None = None
        self._ffmpeg_version: str | None = None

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

    def project_files_hashes(self, project: Path) -> dict[str, str]:
        out: dict[str, str] = {}
        for path in sorted(project.rglob("*")):
            if not path.is_file():
                continue
            rel = path.relative_to(project)
            if ".blood3d" in rel.parts:
                continue
            out[rel.as_posix()] = sha256_file(path)
        return out

    def encoder_settings(self, fmt: str, shots: list[str] | None) -> dict[str, Any]:
        if fmt == "mp4":
            codec = {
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
        else:
            raise McpError(
                "VALIDATION_ERROR",
                f"unsupported format `{fmt}`",
                hint="Choose one of mp4, webm, png_sequence.",
            )
        return {"encoder": codec, "selected_shots": sorted(shots) if shots else None}

    def compute_recipe(
        self,
        project: Path,
        film: dict[str, Any],
        asset_rels: list[str],
        enc: dict[str, Any],
    ) -> tuple[str, dict[str, str]]:
        files = self.project_files_hashes(project)
        assets = {rel: files.get(rel, sha256_file(project / rel)) for rel in asset_rels}
        recipe_body = {
            "engine_version": self.cfg.engine_version,
            "toolchain_version": self.toolchain_version(),
            "project_files_hashes": files,
            "asset_hashes": assets,
            "normalized_film": film,
            "backend": BACKEND,
            "width": film["width"],
            "height": film["height"],
            "fps": film["fps"],
            "duration": film["duration_s"],
            "encoder_settings": enc,
        }
        return sha256_bytes(canonical_json(recipe_body).encode("utf-8")), assets

    def cache_dir(self, project: Path, recipe_hash: str) -> Path:
        return project / ".blood3d" / "cache" / recipe_hash

    def ensure_compiled(self, project: Path, recipe_hash: str) -> Path:
        cache = self.cache_dir(project, recipe_hash)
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
                hint="Simplify scene.blood or raise BLOOD3D_MCP_COMPILE_TIMEOUT_S.",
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
    ) -> dict[str, Any]:
        out_dir.mkdir(parents=True, exist_ok=True)
        png_path = out_dir / "frame.png"
        raw_path = out_dir / "frame.rgba"
        stats_path = out_dir / "frame.json"
        cmd = [
            str(binary),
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
        try:
            cp = subprocess.run(
                cmd,
                cwd=str(project),
                capture_output=True,
                timeout=self.cfg.frame_timeout_s,
                check=False,
            )
        except subprocess.TimeoutExpired as exc:
            raise McpError(
                "RENDER_ERROR",
                f"frame render timed out after {self.cfg.frame_timeout_s}s",
                hint="Reduce resolution or raise BLOOD3D_MCP_FRAME_TIMEOUT_S.",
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
        return {
            "stats": stats,
            "raw": raw,
            "raw_sha256": sha256_bytes(raw),
            "png": png,
            "width": w,
            "height": h,
        }

    # -- tool implementations ---------------------------------------------

    def tool_engine_info(self, args: dict[str, Any]) -> dict[str, Any]:
        return {
            "name": SERVER_NAME,
            "server_version": SERVER_VERSION,
            "engine_version": self.cfg.engine_version,
            "toolchain_version": self.toolchain_version(),
            "ffmpeg_version": self.ffmpeg_version(),
            "backend": BACKEND,
            "workspace": str(self.cfg.workspace),
            "guarantees": [
                "fixed timestep time_s = frame_index / fps; no wall clock or system RNG",
                "same code + assets + recipe produce byte-identical RGBA8 frames and video",
                "preview_frame at scale=1 hashes match render_video manifest frames",
                "determinism policy enforced on scene.blood before compiling",
                "ffmpeg bitexact encoding, no metadata/timestamps in manifest",
            ],
            "limits": self.cfg.limits(),
            "formats": ["mp4", "webm", "png_sequence"],
            "tools": list(TOOL_NAMES),
        }

    def tool_project_create(self, args: dict[str, Any]) -> dict[str, Any]:
        name = args.get("name")
        if not isinstance(name, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]*", name):
            raise McpError(
                "VALIDATION_ERROR",
                "`name` must match [A-Za-z0-9][A-Za-z0-9_-]*",
            )
        template = args.get("template", "minimal")
        if template != "minimal":
            raise McpError("VALIDATION_ERROR", f"unknown template `{template}`", hint="Available: minimal")
        tpl = self.cfg.templates / template
        if not tpl.is_dir():
            raise McpError("VALIDATION_ERROR", f"template directory not found: {tpl}")
        project = self.cfg.workspace / "films" / name
        if project.exists():
            raise McpError("VALIDATION_ERROR", f"project already exists: {project}")
        rel_root = Path(os.path.relpath(self.cfg.workspace, project.resolve())).as_posix()
        project.mkdir(parents=True)
        created: list[str] = []
        for src in sorted(tpl.rglob("*")):
            if not src.is_file():
                continue
            dst = project / src.relative_to(tpl)
            dst.parent.mkdir(parents=True, exist_ok=True)
            text = src.read_text(encoding="utf-8").replace("__WORKSPACE_ROOT__", rel_root)
            dst.write_text(text, encoding="utf-8")
            created.append(dst.relative_to(self.cfg.workspace).as_posix())
        return {
            "name": name,
            "template": template,
            "project": str(project),
            "files": created,
            "workspace_root_dep": rel_root,
            "next": f"Call project_validate with project={str(project)}",
        }

    def _prepare(
        self, project_arg: Any, *, enc: dict[str, Any] | None = None
    ) -> tuple[Path, dict[str, Any], int, list[str], str, Path]:
        if not isinstance(project_arg, str) or not project_arg.strip():
            raise McpError("VALIDATION_ERROR", "`project` must be a path string")
        project = Path(project_arg)
        if not project.is_absolute():
            project = self.cfg.workspace / project
        project = project.resolve()
        if not project.is_dir():
            raise McpError("VALIDATION_ERROR", f"project directory does not exist: {project}")
        film, assets, frame_count = validate_film(project, self.cfg)
        check_determinism_policy(project / "scene.blood")
        enc = enc or self.encoder_settings("mp4", None)
        recipe_hash, asset_hashes = self.compute_recipe(project, film, assets, enc)
        cache = self.ensure_compiled(project, recipe_hash)
        return project, film, frame_count, assets, recipe_hash, cache

    def tool_project_validate(self, args: dict[str, Any]) -> dict[str, Any]:
        if not isinstance(args.get("project"), str) or not args["project"].strip():
            raise McpError("VALIDATION_ERROR", "`project` must be a path string")
        project = Path(args["project"])
        if not project.is_absolute():
            project = self.cfg.workspace / project
        project = project.resolve()
        if not project.is_dir():
            raise McpError("VALIDATION_ERROR", f"project directory does not exist: {project}")
        film, assets, frame_count = validate_film(project, self.cfg)
        check_determinism_policy(project / "scene.blood")
        enc = self.encoder_settings("mp4", None)
        recipe_hash, asset_hashes = self.compute_recipe(project, film, assets, enc)
        cache = self.ensure_compiled(project, recipe_hash)
        frames = frame_count * film["width"] * film["height"]
        return {
            "ok": True,
            "project": str(project),
            "frame_count": frame_count,
            "duration_s": film["duration_s"],
            "fps": film["fps"],
            "resolution": {"width": film["width"], "height": film["height"]},
            "recipe_hash": recipe_hash,
            "asset_hashes": asset_hashes,
            "binary": str(cache / "film"),
            "estimated_cost": {
                "frames": frame_count,
                "total_pixels": frames,
                "rgba_bytes": frames * 4,
                "estimated_render_s": round(frame_count * (0.01 + film["width"] * film["height"] / 4_000_000), 3),
            },
        }

    def tool_preview_frame(self, args: dict[str, Any]) -> tuple[dict[str, Any], list[bytes]]:
        project_arg = args.get("project")
        scale = args.get("scale", 1)
        if isinstance(scale, bool) or not isinstance(scale, (int, float)) or scale <= 0:
            raise McpError("VALIDATION_ERROR", "`scale` must be a positive number")
        frame = args.get("frame")
        time_s = args.get("time_s")
        if frame is not None and time_s is not None:
            raise McpError("VALIDATION_ERROR", "pass either `frame` or `time_s`, not both")
        if frame is not None and (type(frame) is not int or frame < 0):
            raise McpError("VALIDATION_ERROR", "`frame` must be a non-negative integer")
        if time_s is not None and (isinstance(time_s, bool) or not isinstance(time_s, (int, float)) or time_s < 0):
            raise McpError("VALIDATION_ERROR", "`time_s` must be a non-negative number")
        project, film, frame_count, _, recipe_hash, cache = self._prepare(project_arg)
        idx = frame if frame is not None else None
        if idx is None and time_s is None:
            idx = 0
        if idx is not None and idx >= frame_count:
            raise McpError(
                "LIMIT_EXCEEDED",
                f"frame {idx} out of range [0, {frame_count - 1}]",
            )
        if time_s is not None and time_s > film["duration_s"] + 1e-9:
            raise McpError("LIMIT_EXCEEDED", f"time_s {time_s} > duration_s {film['duration_s']}")
        comparable = scale == 1
        if comparable:
            w, h = film["width"], film["height"]
        else:
            w = max(1, round(film["width"] * scale))
            h = max(1, round(film["height"] * scale))
            if w > self.cfg.max_width or h > self.cfg.max_height:
                raise McpError("LIMIT_EXCEEDED", f"scaled resolution {w}x{h} exceeds max {self.cfg.max_width}x{self.cfg.max_height}")
        tag = f"preview_{'f' + str(idx) if idx is not None else 't' + str(float(time_s))}_{w}x{h}"
        res = self.render_frame(
            binary=cache / "film",
            project=project,
            out_dir=cache / "previews" / tag,
            index=idx,
            time_s=time_s,
            width=w if not comparable else None,
            height=h if not comparable else None,
            expected_index=idx,
        )
        payload = {
            "project": str(project),
            "recipe_hash": recipe_hash,
            "scale": scale,
            "comparable": comparable,
            "width": res["width"],
            "height": res["height"],
            "frame_index": res["stats"]["frame_index"],
            "time_s": res["stats"]["time_s"],
            "pixel_blake3": res["stats"]["pixel_blake3"],
            "raw_sha256": res["raw_sha256"],
            "stats": res["stats"],
            "note": (
                "scale=1: pixel_blake3 and raw_sha256 are comparable with the final video manifest"
                if comparable
                else "scale!=1: preview is down/up-scaled by the harness; hashes are NOT comparable with the final video manifest"
            ),
        }
        return payload, [res["png"]]

    def tool_preview_storyboard(self, args: dict[str, Any]) -> tuple[dict[str, Any], list[bytes]]:
        project, film, frame_count, _, recipe_hash, cache = self._prepare(args.get("project"))
        times = args.get("times_s")
        if times is None:
            chosen = [float(film["poster_time_s"])]
            for shot in film["shots"]:
                chosen.append((float(shot["start_s"]) + float(shot["end_s"])) / 2.0)
            times = sorted(set(round(min(t, film["duration_s"]), 6) for t in chosen))
        elif not isinstance(times, list) or not times:
            raise McpError("VALIDATION_ERROR", "`times_s` must be a non-empty array of numbers")
        else:
            for t in times:
                if isinstance(t, bool) or not isinstance(t, (int, float)) or t < 0 or t > film["duration_s"] + 1e-9:
                    raise McpError("VALIDATION_ERROR", f"invalid time_s entry: {t}")
            times = [float(t) for t in times]
        cols = args.get("cols", min(3, len(times)))
        if type(cols) is not int or cols < 1 or cols > 12:
            raise McpError("VALIDATION_ERROR", "`cols` must be an integer in [1, 12]")
        rows: list[dict[str, Any]] = []
        frames: list[tuple[int, int, bytes]] = []
        for pos, t in enumerate(times):
            res = self.render_frame(
                binary=cache / "film",
                project=project,
                out_dir=cache / "previews" / f"story_{pos}_{str(t).replace('.', '_')}",
                time_s=t,
            )
            frames.append((res["width"], res["height"], res["raw"]))
            rows.append(
                {
                    "time_s": res["stats"]["time_s"],
                    "frame_index": res["stats"]["frame_index"],
                    "pixel_blake3": res["stats"]["pixel_blake3"],
                    "raw_sha256": res["raw_sha256"],
                }
            )
        sw, sh, sheet_png = compose_contact_sheet(frames, cols)
        return {
            "project": str(project),
            "recipe_hash": recipe_hash,
            "cols": cols,
            "rows": math.ceil(len(frames) / cols),
            "sheet_size": {"width": sw, "height": sh},
            "frames": rows,
        }, [sheet_png]

    def tool_render_video(self, args: dict[str, Any]) -> tuple[dict[str, Any], list[bytes]]:
        fmt = args.get("format", "mp4")
        shots = args.get("shots")
        if shots is not None:
            if not isinstance(shots, list) or not shots or any(not isinstance(s, str) for s in shots):
                raise McpError("VALIDATION_ERROR", "`shots` must be a non-empty array of shot ids")
        out_arg = args.get("out")
        if out_arg is not None and not isinstance(out_arg, str):
            raise McpError("VALIDATION_ERROR", "`out` must be a path string")
        enc = self.encoder_settings(fmt, shots)
        project, film, frame_count, _, recipe_hash, cache = self._prepare(args.get("project"), enc=enc)

        all_ids = [s["id"] for s in film["shots"]]
        if shots is not None:
            unknown = [s for s in shots if s not in all_ids]
            if unknown:
                raise McpError("VALIDATION_ERROR", f"unknown shot ids: {unknown}")
            selected = [s for s in film["shots"] if s["id"] in shots]
            indices = [
                i
                for i in range(frame_count)
                if any(float(s["start_s"]) <= i / film["fps"] < float(s["end_s"]) for s in selected)
            ]
        else:
            indices = list(range(frame_count))
        if not indices:
            raise McpError("VALIDATION_ERROR", "shot selection produced zero frames")

        video_path = self._video_path(cache, fmt, project, out_arg)
        manifest_path = cache / "manifest.json"
        poster_png = cache / "poster.png"
        contact_png = cache / "contact_sheet.png"
        if self._cache_valid(cache, fmt, recipe_hash, indices, video_path, manifest_path, poster_png, contact_png):
            try:
                self.tool_verify_artifact(
                    {"manifest": str(manifest_path), "video_path": str(video_path)}
                )
            except McpError:
                pass  # cached artifact failed verification: fall through and re-render
            else:
                manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
                return self._render_video_result(project, cache, manifest, video_path, poster_png, contact_png, cached=True)

        # Render every frame of the selected range, deterministically ordered.
        frames_dir = cache / "frames"
        if frames_dir.exists():
            shutil.rmtree(frames_dir)
        frames_dir.mkdir(parents=True, exist_ok=True)
        binary = cache / "film"
        results: dict[int, dict[str, Any]] = {}
        with concurrent.futures.ThreadPoolExecutor(max_workers=self.cfg.max_workers) as pool:
            futures = {
                pool.submit(
                    self.render_frame,
                    binary=binary,
                    project=project,
                    out_dir=frames_dir / f"{i:06d}",
                    index=i,
                    expected_index=i,
                ): i
                for i in indices
            }
            for fut in concurrent.futures.as_completed(futures):
                i = futures[fut]
                results[i] = fut.result()
        ordered = [(i, results[i]) for i in indices]

        # Contiguous numbering for ffmpeg / png_sequence; preserve canonical index in manifest.
        seq_dir = cache / "sequence"
        if seq_dir.exists():
            shutil.rmtree(seq_dir)
        seq_dir.mkdir(parents=True, exist_ok=True)
        manifest_frames: list[dict[str, Any]] = []
        for seq_i, (i, res) in enumerate(ordered):
            (seq_dir / f"{seq_i:06d}.rgba").write_bytes(res["raw"])
            (seq_dir / f"{seq_i:06d}.png").write_bytes(res["png"])
            manifest_frames.append(
                {
                    "index": i,
                    "time_s": res["stats"]["time_s"],
                    "pixel_blake3": res["stats"]["pixel_blake3"],
                    "raw_sha256": res["raw_sha256"],
                }
            )

        # Poster: closest frame to poster_time_s within the selected range.
        target = float(film["poster_time_s"])
        poster_i, poster_res = min(ordered, key=lambda pair: abs(pair[1]["stats"]["time_s"] - target))
        poster_png.write_bytes(poster_res["png"])

        # Contact sheet: up to 9 evenly spaced frames.
        pick_n = min(9, len(ordered))
        picks = [ordered[round(k * (len(ordered) - 1) / max(1, pick_n - 1))] for k in range(pick_n)] if pick_n > 1 else ordered
        sw, sh, sheet_png = compose_contact_sheet(
            [(r["width"], r["height"], r["raw"]) for _, r in picks], min(3, pick_n)
        )
        contact_png.write_bytes(sheet_png)

        video_sha256 = self._encode(cache, seq_dir, video_path, fmt, film)
        manifest = {
            "recipe_hash": recipe_hash,
            "engine_version": self.cfg.engine_version,
            "toolchain_version": self.toolchain_version(),
            "film": film,
            "backend": BACKEND,
            "encoder": enc["encoder"],
            "selected_shots": enc["selected_shots"],
            "ffmpeg_version": self.ffmpeg_version() if fmt != "png_sequence" else None,
            "frames": manifest_frames,
            "poster": {
                "frame_index": poster_i,
                "pixel_blake3": poster_res["stats"]["pixel_blake3"],
                "raw_sha256": poster_res["raw_sha256"],
            },
            "video_sha256": video_sha256,
            "frame_count": len(manifest_frames),
        }
        manifest_path.write_text(canonical_json(manifest) + "\n", encoding="utf-8")
        return self._render_video_result(project, cache, manifest, video_path, poster_png, contact_png, cached=False)

    def _render_video_result(
        self,
        project: Path,
        cache: Path,
        manifest: dict[str, Any],
        video_path: Path,
        poster_png: Path,
        contact_png: Path,
        *,
        cached: bool,
    ) -> tuple[dict[str, Any], list[bytes]]:
        payload = {
            "project": str(project),
            "video_path": str(video_path),
            "video_sha256": manifest["video_sha256"],
            "manifest_path": str(cache / "manifest.json"),
            "manifest": manifest,
            "poster": manifest["poster"],
            "poster_path": str(poster_png),
            "contact_sheet_path": str(contact_png),
            "frame_count": manifest["frame_count"],
            "recipe_hash": manifest["recipe_hash"],
            "cached": cached,
        }
        return payload, [poster_png.read_bytes(), contact_png.read_bytes()]

    def _video_path(self, cache: Path, fmt: str, project: Path, out_arg: str | None) -> Path:
        if out_arg:
            p = Path(out_arg)
            return p if p.is_absolute() else (project / p).resolve()
        if fmt == "png_sequence":
            return cache / "png_sequence"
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
        if fmt == "png_sequence":
            return True
        for seq_i, f in enumerate(frames):
            p = cache / "sequence" / f"{seq_i:06d}.rgba"
            if not p.is_file() or sha256_file(p) != f.get("raw_sha256"):
                return False
        return True

    def _hash_video(self, path: Path, fmt: str) -> str:
        if path.is_dir():
            return sha256_files(sorted(path.glob("*.png")))
        return sha256_file(path)

    def _encode(self, cache: Path, seq_dir: Path, video_path: Path, fmt: str, film: dict[str, Any]) -> str:
        if fmt == "png_sequence":
            if video_path.exists():
                shutil.rmtree(video_path)
            video_path.mkdir(parents=True, exist_ok=True)
            for src in sorted(seq_dir.glob("*.png")):
                shutil.copyfile(src, video_path / src.name)
            return self._hash_video(video_path, fmt)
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
        cmd.append(str(video_path))
        try:
            proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
            assert proc.stdin is not None
            for raw_file in sorted(seq_dir.glob("*.rgba")):
                proc.stdin.write(raw_file.read_bytes())
            proc.stdin.close()
            stdout, stderr = proc.communicate(timeout=self.cfg.compile_timeout_s)
        except subprocess.TimeoutExpired as exc:
            proc.kill()
            proc.communicate()
            raise McpError("ENCODE_ERROR", f"ffmpeg timed out after {self.cfg.compile_timeout_s}s") from exc
        except OSError as exc:
            raise McpError("ENCODE_ERROR", f"cannot run ffmpeg: {exc}") from exc
        if proc.returncode != 0:
            raise McpError(
                "ENCODE_ERROR",
                stderr.decode("utf-8", errors="replace").strip()[-3000:]
                or f"ffmpeg exited with code {proc.returncode}",
            )
        return sha256_file(video_path)

    def tool_verify_artifact(self, args: dict[str, Any]) -> dict[str, Any]:
        manifest_arg = args.get("manifest")
        if manifest_arg is None:
            manifest_arg = args.get("manifest_path")
        full = args.get("full", False)
        if not isinstance(full, bool):
            raise McpError("VALIDATION_ERROR", "`full` must be a boolean")
        if isinstance(manifest_arg, dict):
            manifest = manifest_arg
            manifest_path = None
        elif isinstance(manifest_arg, str):
            mp = Path(manifest_arg)
            if not mp.is_absolute():
                mp = self.cfg.workspace / mp
            manifest_path = mp.resolve()
            try:
                manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            except (OSError, ValueError) as exc:
                raise McpError("VERIFY_FAILED", f"cannot read manifest: {exc}") from exc
        else:
            raise McpError("VALIDATION_ERROR", "`manifest` must be a manifest path or object")

        project_arg = args.get("project")
        if project_arg is not None:
            project = Path(project_arg)
            project = project if project.is_absolute() else self.cfg.workspace / project
            project = project.resolve()
        elif (
            manifest_path is not None
            and len(manifest_path.parents) >= 4
            and manifest_path.parent.parent.name == "cache"
            and manifest_path.parent.parent.parent.name == ".blood3d"
        ):
            project = manifest_path.parents[3]
        else:
            raise McpError("VALIDATION_ERROR", "pass `project` or a manifest under <project>/.blood3d/cache/<hash>/")

        if not isinstance(manifest, dict):
            raise McpError("VERIFY_FAILED", "manifest root must be an object")
        required = {"recipe_hash", "engine_version", "toolchain_version", "film", "backend", "encoder", "frames", "poster", "video_sha256", "frame_count"}
        missing = required - set(manifest)
        if missing:
            raise McpError("VERIFY_FAILED", f"corrupt manifest: missing keys {sorted(missing)}")
        frames = manifest["frames"]
        if not isinstance(frames, list) or len(frames) != manifest["frame_count"] or not frames:
            raise McpError("VERIFY_FAILED", "corrupt manifest: frames list / frame_count mismatch")
        for f in frames:
            if not isinstance(f, dict) or not {"index", "time_s", "pixel_blake3", "raw_sha256"} <= set(f):
                raise McpError("VERIFY_FAILED", "corrupt manifest: malformed frame entry")
        if not isinstance(manifest["video_sha256"], str) or not re.fullmatch(r"[0-9a-f]{64}", manifest["video_sha256"]):
            raise McpError("VERIFY_FAILED", "corrupt manifest: invalid video_sha256")

        try:
            film, assets, _ = validate_film(project, self.cfg)
            check_determinism_policy(project / "scene.blood")
            enc = {
                "encoder": manifest["encoder"],
                "selected_shots": manifest.get("selected_shots"),
            }
            recipe_hash, _ = self.compute_recipe(project, film, assets, enc)
            if recipe_hash != manifest["recipe_hash"]:
                raise McpError(
                    "VERIFY_FAILED",
                    "recipe mismatch: project files or encoder settings changed since the manifest was created",
                )
        except McpError as exc:
            if exc.code == "VERIFY_FAILED":
                raise
            raise McpError("VERIFY_FAILED", f"invalid project for manifest: {exc.message}") from exc

        cache = self.ensure_compiled(project, recipe_hash)
        fmt = manifest["encoder"]["format"]
        video_arg = args.get("video_path")
        video_path = Path(video_arg) if video_arg else self._video_path(cache, fmt, project, None)
        sample = list(range(len(frames))) if full else sorted({0, len(frames) // 2, len(frames) - 1})
        mismatches: list[dict[str, Any]] = []
        verify_dir = cache / "verify"
        if verify_dir.exists():
            shutil.rmtree(verify_dir)
        for i in sample:
            entry = frames[i]
            try:
                res = self.render_frame(
                    binary=cache / "film",
                    project=project,
                    out_dir=verify_dir / f"{i:06d}",
                    index=entry["index"],
                    expected_index=entry["index"],
                )
                if res["stats"]["pixel_blake3"] != entry["pixel_blake3"]:
                    mismatches.append({"index": entry["index"], "field": "pixel_blake3", "expected": entry["pixel_blake3"], "actual": res["stats"]["pixel_blake3"]})
                if res["raw_sha256"] != entry["raw_sha256"]:
                    mismatches.append({"index": entry["index"], "field": "raw_sha256", "expected": entry["raw_sha256"], "actual": res["raw_sha256"]})
            except McpError as exc:
                mismatches.append({"index": entry["index"], "field": "render", "error": exc.message})

        # Also detect tampering with the cached rendered frames on disk.
        seq_dir = cache / "sequence"
        for seq_i, entry in enumerate(frames):
            cached_raw = seq_dir / f"{seq_i:06d}.rgba"
            if cached_raw.is_file() and sha256_file(cached_raw) != entry["raw_sha256"]:
                mismatches.append({"index": entry["index"], "field": "cached_frame_raw_sha256",
                                   "expected": entry["raw_sha256"], "actual": sha256_file(cached_raw)})

        if not video_path.exists():
            mismatches.append({"field": "video", "error": f"missing artifact {video_path}"})
        else:
            actual_video = self._hash_video(video_path, fmt)
            if actual_video != manifest["video_sha256"]:
                mismatches.append({"field": "video_sha256", "expected": manifest["video_sha256"], "actual": actual_video})

        result = {
            "ok": not mismatches,
            "checked_frames": sample,
            "mismatches": mismatches,
            "recipe_hash": recipe_hash,
        }
        if mismatches:
            raise McpError(
                "VERIFY_FAILED",
                f"artifact verification failed with {len(mismatches)} mismatch(es)",
                extra=result,
            )
        return result

    # -- dispatch -----------------------------------------------------------

    def tools_list(self) -> dict[str, Any]:
        def tool(name: str, description: str, props: dict[str, Any], required: list[str] | None = None) -> dict[str, Any]:
            return {
                "name": name,
                "description": description,
                "inputSchema": {
                    "type": "object",
                    "properties": props,
                    "required": required or [],
                    "additionalProperties": False,
                },
            }

        p = {"type": "string", "description": "Path to the video project directory"}
        tools = [
            tool("engine_info", "Report engine, toolchain and ffmpeg versions, backend, guarantees and limits.", {}),
            tool("project_create", "Create a new deterministic video project from a template.", {
                "name": {"type": "string", "description": "Project name ([A-Za-z0-9][A-Za-z0-9_-]*)"},
                "template": {"type": "string", "description": "Template name (default: minimal)", "default": "minimal"},
            }, ["name"]),
            tool("project_validate", "Validate film.json, determinism policy and compile the project without rendering.", {"project": p}, ["project"]),
            tool("preview_frame", "Render one PNG frame and return it as MCP image content plus deterministic hashes.", {
                "project": p,
                "frame": {"type": "integer", "description": "Frame index (alternative to time_s)"},
                "time_s": {"type": "number", "description": "Time in seconds (alternative to frame)"},
                "scale": {"type": "number", "description": "Resolution scale; 1 guarantees hashes comparable with final video", "default": 1},
            }, ["project"]),
            tool("preview_storyboard", "Render a contact sheet of one or more timestamps using only stdlib PNG encoding.", {
                "project": p,
                "times_s": {"type": "array", "items": {"type": "number"}},
                "cols": {"type": "integer", "description": "Contact sheet columns", "default": 3},
            }, ["project"]),
            tool("render_video", "Render all frames, encode deterministically and write a verifiable manifest.", {
                "project": p,
                "format": {"type": "string", "enum": ["mp4", "webm", "png_sequence"], "default": "mp4"},
                "shots": {"type": "array", "items": {"type": "string"}, "description": "Optional shot ids to render"},
                "out": {"type": "string", "description": "Optional output path (relative to project)"},
            }, ["project"]),
            tool("verify_artifact", "Re-render a deterministic sample of frames and verify video/manifest hashes.", {
                "manifest": {"type": "string", "description": "Path to manifest.json (or a manifest object)"},
                "project": p,
                "full": {"type": "boolean", "description": "Verify every frame instead of a sample", "default": False},
                "video_path": {"type": "string", "description": "Override the video artifact path"},
            }, ["manifest"]),
        ]
        return {"tools": tools}

    def resources_list(self) -> dict[str, Any]:
        resources: list[dict[str, Any]] = [
            {"uri": "blood3d://docs/llms.txt", "name": "llms.txt", "mimeType": "text/plain",
             "description": "blood.3d AI index"},
        ]
        docs_dir = self.cfg.workspace / "docs" / "llms-full"
        if docs_dir.is_dir():
            for f in sorted(docs_dir.glob("*.md")):
                resources.append({
                    "uri": f"blood3d://docs/llms-full/{f.name}",
                    "name": f"llms-full/{f.name}",
                    "mimeType": "text/markdown",
                    "description": "Generated package API documentation",
                })
        resources += [
            {"uri": "blood3d://mcp/film-schema", "name": "film-schema", "mimeType": "text/plain",
             "description": "film.json schema and determinism policy"},
            {"uri": "blood3d://mcp/examples/sample", "name": "sample", "mimeType": "application/json",
             "description": "Information about tools/mcp/sample-film"},
        ]
        return {"resources": resources}

    def resources_read(self, uri: str) -> dict[str, Any]:
        if not isinstance(uri, str) or not uri.startswith("blood3d://"):
            raise McpError("VALIDATION_ERROR", f"unsupported resource URI: {uri}")
        path = uri[len("blood3d://"):]
        if path == "mcp/film-schema":
            text = FILM_SCHEMA_DOC
            mime = "text/plain"
        elif path == "mcp/examples/sample":
            sample = self.cfg.templates.parent / "sample-film"
            info: dict[str, Any] = {"path": str(sample), "exists": sample.is_dir()}
            if (sample / "film.json").is_file():
                try:
                    info["film"] = json.loads((sample / "film.json").read_text(encoding="utf-8"))
                except ValueError:
                    info["film_error"] = "malformed film.json"
            text = canonical_json(info)
            mime = "application/json"
        elif path.startswith("docs/"):
            rel = Path(path)
            if ".." in rel.parts or rel.is_absolute():
                raise McpError("VALIDATION_ERROR", f"invalid resource path: {uri}")
            target = (self.cfg.workspace / rel).resolve()
            try:
                target.relative_to(self.cfg.workspace)
            except ValueError as exc:
                raise McpError("VALIDATION_ERROR", f"resource escapes workspace: {uri}") from exc
            if not target.is_file():
                raise McpError("VALIDATION_ERROR", f"resource not found: {uri}")
            text = target.read_text(encoding="utf-8", errors="replace")
            mime = "text/markdown" if target.suffix == ".md" else "text/plain"
        else:
            raise McpError("VALIDATION_ERROR", f"unknown resource: {uri}")
        return {"contents": [{"uri": uri, "mimeType": mime, "text": text}]}

    def tools_call(self, name: str, arguments: dict[str, Any]) -> tuple[dict[str, Any], list[bytes]]:
        if name not in TOOL_NAMES:
            raise McpError("VALIDATION_ERROR", f"unknown tool: {name}")
        if not isinstance(arguments, dict):
            raise McpError("VALIDATION_ERROR", "`arguments` must be an object")
        fn = getattr(self, "tool_" + name)
        res = fn(arguments)
        if isinstance(res, tuple):
            return res
        return res, []

    def handle(self, request: dict[str, Any]) -> dict[str, Any] | None:
        if not isinstance(request, dict) or request.get("jsonrpc") != "2.0":
            return {
                "jsonrpc": "2.0",
                "id": request.get("id") if isinstance(request, dict) else None,
                "error": {"code": -32600, "message": "Invalid Request"},
            }
        method = request.get("method")
        req_id = request.get("id")
        params = request.get("params", {})
        if req_id is None:
            return None  # notification (e.g. notifications/initialized)
        try:
            if method == "initialize":
                result: Any = {
                    "protocolVersion": params.get("protocolVersion", PROTOCOL_VERSION) if isinstance(params, dict) else PROTOCOL_VERSION,
                    "capabilities": {"tools": {"listChanged": False}, "resources": {"subscribe": False, "listChanged": False}},
                    "serverInfo": {"name": SERVER_NAME, "version": SERVER_VERSION},
                }
            elif method == "ping":
                result = {}
            elif method == "tools/list":
                result = self.tools_list()
            elif method == "tools/call":
                if not isinstance(params, dict):
                    raise McpError("VALIDATION_ERROR", "`params` must be an object")
                try:
                    payload, images = self.tools_call(params.get("name"), params.get("arguments", {}))
                except McpError as exc:
                    err_obj = exc.to_dict()
                    return {
                        "jsonrpc": "2.0",
                        "id": req_id,
                        "result": {
                            "isError": True,
                            "content": [{"type": "text", "text": json.dumps(err_obj, ensure_ascii=False, sort_keys=True)}],
                            "structuredContent": err_obj,
                        },
                    }
                content: list[dict[str, Any]] = [{"type": "text", "text": json.dumps(payload, ensure_ascii=False, indent=2, sort_keys=True)}]
                for img in images:
                    content.append({"type": "image", "data": base64.b64encode(img).decode("ascii"), "mimeType": "image/png"})
                out: dict[str, Any] = {"content": content}
                if all(isinstance(k, str) for k in payload):
                    out["structuredContent"] = payload
                result = out
            elif method == "resources/list":
                result = self.resources_list()
            elif method == "resources/read":
                if not isinstance(params, dict) or not isinstance(params.get("uri"), str):
                    raise McpError("VALIDATION_ERROR", "`params.uri` must be a string")
                result = self.resources_read(params["uri"])
            else:
                return {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "error": {"code": -32601, "message": f"Method not found: {method}"},
                }
            return {"jsonrpc": "2.0", "id": req_id, "result": result}
        except McpError as exc:
            err = exc.to_dict()
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "error": {"code": -32000, "message": exc.message, "data": err},
            }
        except Exception as exc:  # never crash the stdio loop
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "error": {"code": -32603, "message": f"Internal error: {exc}"},
            }


def _read_messages(stream: Any) -> Any:
    """Yield JSON strings from newline-delimited or Content-Length framed stdio."""
    header_mode: bool | None = None
    while True:
        line = stream.readline()
        if not line:
            return
        if header_mode is None:
            header_mode = line.lower().startswith(b"content-length:")
        if header_mode:
            length = 0
            while line and line.strip():
                if line.lower().startswith(b"content-length:"):
                    length = int(line.split(b":", 1)[1].strip())
                line = stream.readline()
            if not line:
                return
            yield stream.read(length)
        else:
            if line.strip():
                yield line


def serve(stdin: Any = None, stdout: Any = None, cfg: Config | None = None) -> None:
    inp = stdin if stdin is not None else sys.stdin.buffer
    out = stdout if stdout is not None else sys.stdout.buffer
    server = Server(cfg or Config())
    for raw in _read_messages(inp):
        try:
            request = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, ValueError) as exc:
            resp = {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": f"Parse error: {exc}"}}
            out.write((json.dumps(resp, separators=(",", ":")) + "\n").encode("utf-8"))
            out.flush()
            continue
        resp = server.handle(request)
        if resp is not None:
            out.write((json.dumps(resp, separators=(",", ":"), ensure_ascii=False) + "\n").encode("utf-8"))
            out.flush()


def main() -> int:
    serve()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
