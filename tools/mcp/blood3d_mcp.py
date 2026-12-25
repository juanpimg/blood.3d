#!/usr/bin/env python3
"""blood3d-mcp: deterministic video MCP server for blood.3d (v2).

Transport: MCP over stdio using **newline-delimited JSON-RPC 2.0** (one JSON
object per line on stdin/stdout). Content-Length framed messages are also
accepted for clients that use the legacy HTTP-style framing.

Python 3.14 standard library only; no pip dependencies. The server drives the
`blood` 0.0.23 toolchain and `ffmpeg` as local processes and never touches the
network.

v1 remains backwards-compatible: the 7 original tools, 4 original resources,
`--stats` v1 keys and mp4/webm/png_sequence formats are unchanged. v2 adds
quality/backend/post/spp, assets/overlays/audio/EXR, farm rendering and
backend-aware artifact verification.

Environment:
    BLOOD3D_MCP_WORKSPACE   workspace root (default: current working directory)
    BLOOD                   blood binary (default: ~/.blood/bin/blood)
    BLOOD3D_MCP_FFMPEG      ffmpeg binary (default: ffmpeg)
    BLOOD3D_MCP_ENGINE_VERSION  engine version string for recipe hashing
"""

from __future__ import annotations

import atexit
import base64
import concurrent.futures
import hashlib
import http.server
import json
import math
import os
import queue
import re
import shutil
import signal
import socketserver
import struct
import subprocess
import sys
import threading
import time
import urllib.parse
import zlib
from pathlib import Path
from typing import Any, Callable

SERVER_NAME = "blood3d-mcp"
SERVER_VERSION = "0.2.0"
PROTOCOL_VERSION = "2025-03-26"
BACKEND = "native-software"
DEFAULT_MAX_WIDTH = 1920
DEFAULT_MAX_HEIGHT = 1920
DEFAULT_MAX_FRAMES = 900
DEFAULT_COMPILE_TIMEOUT_S = 180
DEFAULT_FRAME_TIMEOUT_S = 60
DEFAULT_MAX_WORKERS = 4
# Streaming threshold on *raw* RGBA8 frames: above it, never materialise the
# full raw frame sequence; render in bounded batches and pipe to ffmpeg.
DEFAULT_STREAM_THRESHOLD_BYTES = 256 * 1024 * 1024
DEFAULT_STREAM_BATCH_SIZE = 8

V1_TOOL_NAMES = (
    "engine_info",
    "project_create",
    "project_validate",
    "preview_frame",
    "preview_storyboard",
    "render_video",
    "verify_artifact",
)
V2_TOOL_NAMES = ("project_assets", "render_farm")
TOOL_NAMES = V1_TOOL_NAMES + V2_TOOL_NAMES

V1_RESOURCE_URIS = (
    "blood3d://docs/llms.txt",
    "blood3d://mcp/film-schema",
    "blood3d://mcp/examples/sample",
)
V2_RESOURCE_URIS = (
    "blood3d://mcp/capabilities",
    "blood3d://mcp/templates",
)

# Frozen v2 vocabulary (plan L0/L12, contract C7/C8).
QUALITIES = ("draft", "preview", "final", "film")
BACKENDS = ("cpu_raster", "cpu_pt", "webgl2", "webgpu")
POST_PRESETS = ("neutral", "cinematic", "neon", "night")
V2_FORMATS = ("mp4", "webm", "png_sequence", "exr_sequence")
BIT_EXACT_BACKENDS = frozenset({"cpu_raster", "cpu_pt"})
GPU_BACKENDS = frozenset({"webgl2", "webgpu"})
DEFAULT_CHROME = "google-chrome-stable"
DEFAULT_GPU_FLAGS = (
    "--headless=new", "--no-sandbox", "--disable-dev-shm-usage",
    "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
    "--enable-unsafe-webgpu", "--enable-features=Vulkan",
)
GPU_SHADER_LITERALS = {
    "glsl_pbr_vs": ("pkg/blood3d/host.web/gl/pbr.blood", "GLSL_PBR_VS"),
    "glsl_shadow_fs": ("pkg/blood3d/host.web/gl/pbr.blood", "GLSL_SHADOW_FS"),
    "glsl_pbr_fs": ("pkg/blood3d/host.web/gl/pbr.blood", "GLSL_PBR_FS"),
    "glsl_post_vs": ("pkg/blood3d/host.web/gl/pbr.blood", "GLSL_POST_VS"),
    "glsl_post_fs": ("pkg/blood3d/host.web/gl/pbr.blood", "GLSL_POST_FS"),
    "wgsl_pbr_vs": ("pkg/blood3d/host.web.wgpu/pbr.blood", "WGSL_PBR_VS"),
    "wgsl_pbr_fs": ("pkg/blood3d/host.web.wgpu/pbr.blood", "WGSL_PBR_FS"),
    "wgsl_shadow_vs": ("pkg/blood3d/host.web.wgpu/pbr.blood", "WGSL_SHADOW_VS"),
}
# Ordered JS export names of the generated bench/browser/shaders.js module.
# The `pub const ...: str = """..."""` literals in Blood are the only source.
SHADER_JS_EXPORTS = {
    "glsl_pbr_vs": "GLSL_PBR_VS",
    "glsl_shadow_fs": "GLSL_SHADOW_FS",
    "glsl_pbr_fs": "GLSL_PBR_FS",
    "glsl_post_vs": "GLSL_POST_VS",
    "glsl_post_fs": "GLSL_POST_FS",
    "wgsl_pbr_vs": "WGSL_PBR_VS",
    "wgsl_pbr_fs": "WGSL_PBR_FS",
    "wgsl_shadow_vs": "WGSL_SHADOW_VS",
}
SHADERS_JS_HEADER = """\
// GENERATED from pkg/blood3d/host.web/gl/pbr.blood and
// pkg/blood3d/host.web.wgpu/pbr.blood -- DO NOT EDIT.
// Regenerate: python3 tools/mcp/blood3d_mcp.py --emit-shaders
// Verify:     python3 tools/mcp/blood3d_mcp.py --check-shaders
// Single source of truth: the Blood `pub const ...: str` literals below;
// /shaders/* serves the exact same bytes. Static pages that do not use the
// MCP server import this generated module instead of inline shader copies.
"""
LEVEL_BY_BACKEND = {
    "native-software": "bit-exact",
    "cpu_raster": "bit-exact",
    "cpu_pt": "bit-exact",
    "webgl2": "gpu-perceptual",
    "webgpu": "gpu-perceptual",
}
# Mirror of `QualityPreset.spp` in pkg/blood3d/render/options.blood (canonical).
# QualityAndResolutionSingleSourceTests rejects any divergence with the Blood source.
DEFAULT_SPP_BY_QUALITY = {"draft": 1, "preview": 4, "final": 16, "film": 64}
# Mirror of `color_pipeline_for_post` exposure in pkg/blood3d/video/assets.blood.
DEFAULT_EXPOSURE_BY_POST = {"neutral": 1.0, "cinematic": 1.0, "neon": 1.15, "night": 0.85}
DEFAULT_QUALITY = "draft"
DEFAULT_BACKEND = "cpu_raster"
DEFAULT_POST = "neutral"
DEFAULT_SSAA = 1
GPU_TOLERANCES = {"psnr_db": 30.0, "ssim": 0.95, "lit_pixels_fraction": 0.15}
V2_OPTIONAL_FILM_KEYS = (
    "quality", "backend", "post", "samples_spp", "ssaa", "environment",
    "assets", "overlays", "audio", "exr", "audio_out", "render_steps",
)
V2_ONLY_FILM_KEYS = (
    "quality", "backend", "post", "samples_spp", "ssaa", "environment",
    "overlays", "audio", "exr", "audio_out", "render_steps",
)
V2_CLI_FLAGS = (
    "--film", "--out", "--raw", "--stats", "--frame", "--time-s",
    "--width", "--height", "--seed",
    "--exr-out", "--audio-out", "--manifest-out", "--ssaa",
)
SSAA_MIN = 1
SSAA_MAX = 4
ASSET_KINDS = ("gltf", "glb", "texture", "environment", "audio", "font", "data")
OVERLAY_KINDS = ("text", "title", "subtitle", "letterbox", "rect", "circle", "image", "fade")
BINARY_TEMPLATE_SUFFIXES = frozenset({".glb", ".gltf", ".bin", ".png", ".jpg", ".jpeg", ".wav", ".exr", ".ktx2", ".hdr", ".otf", ".ttf"})

FILM_SCHEMA_DOC = """\
# blood.3d film.json schema (v1 + v2)

A video project directory contains `film.json`, `scene.blood` and
`package.blood`. Format, timeline and (optionally) render settings live in
`film.json`; all visuals are Blood code in `scene.blood` using
`blood3d.video.run(shoot)` (v1) or `blood3d.video.run_v2(shoot)` (v2).

{
  "title": "string, non-empty",
  "width": "integer > 0, <= 1920",
  "height": "integer > 0, <= 1080",
  "fps": "integer in [1, 240]",
  "duration_s": "finite number > 0; frame_count = ceil(duration_s * fps)",
  "shots": [{"id": "string", "start_s": "number >= 0", "end_s": "number > start_s"}],
  "poster_time_s": "finite number in [0, duration_s]",
  "assets": ["relative path inside the project"] | [{"path": "...", "id": "...", "kind": "glb"}],
  "seed": "unsigned 64-bit integer",

  // Optional v2 keys (v1 films remain valid with defaults):
  "quality": "draft|preview|final|film",
  "backend": "cpu_raster|cpu_pt|webgl2|webgpu",
  "post": "neutral|cinematic|neon|night",
  "samples_spp": "integer in [1, 1024]",
  "ssaa": "integer in [1, 4] (CPU backends only, default 1)",
  "environment": "procedural preset name or relative asset path",
  "overlays": [{"kind": "title|subtitle|text|letterbox|rect|circle|image|fade", ...}],
  "audio": {"path": "relative WAV path", "gain": 1.0, "start_s": 0.0} | "relative WAV path",
  "exr": false | true | "relative output directory",
  "audio_out": "relative WAV output path",
  "render_steps": ["optional ordered composition steps"]
}

Invariants:
- single resolution order (lowest -> highest priority) for quality, post,
  color/exposure, samples_spp, ssaa and backend: defaults from `quality`
  (`draft/preview/final/film` = 1/4/16/64 spp, `ssaa` = 1), post/color preset
  (exposure 1.0/1.0/1.15/0.85 for neutral/cinematic/neon/night), explicit
  `film.json` keys, then CLI/MCP overrides. Mirrors `blood3d.video.resolve_plan_v2`
  and `blood3d.render.QualityPreset.spp`.
- shots are sorted by start_s, do not overlap and stay within [0, duration_s]
- assets, audio paths and `environment` asset paths resolve inside the project
  (no absolute paths, no `..`, no symlinks escaping the project)
- frame_index i has time_s = i / fps (fixed timestep, no wall clock)
- `comparable: true` in previews requires a bit-exact backend and matching
  resolution, quality, backend, spp, ssaa and post relative to the final render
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
        stream_threshold_bytes: int = DEFAULT_STREAM_THRESHOLD_BYTES,
        stream_batch_size: int = DEFAULT_STREAM_BATCH_SIZE,
        chrome: str | None = None,
        gpu_flags: tuple[str, ...] | list[str] | None = None,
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
        self.stream_threshold_bytes = max(
            0, int(os.environ.get("BLOOD3D_MCP_STREAM_THRESHOLD_BYTES", stream_threshold_bytes))
        )
        self.stream_batch_size = max(
            1, int(os.environ.get("BLOOD3D_MCP_STREAM_BATCH", stream_batch_size))
        )
        self.chrome = chrome or os.environ.get("BLOOD3D_MCP_CHROME", DEFAULT_CHROME)
        raw_flags = os.environ.get("BLOOD3D_MCP_GPU_FLAGS")
        self.gpu_flags = list(gpu_flags) if gpu_flags is not None else (
            list(DEFAULT_GPU_FLAGS) if raw_flags is None else raw_flags.split()
        )
        self.source_root = Path(__file__).resolve().parents[2]
        self.browser_dir = (self.workspace / "bench" / "browser")
        if not (self.browser_dir / "showcase-gpu.html").is_file():
            self.browser_dir = self.source_root / "bench" / "browser"
        self.templates = Path(__file__).resolve().parent / "templates"

    def limits(self) -> dict[str, Any]:
        return {
            "max_resolution": {"width": self.max_width, "height": self.max_height},
            "max_frames": self.max_frames,
            "compile_timeout_s": self.compile_timeout_s,
            "frame_timeout_s": self.frame_timeout_s,
            "stream_threshold_bytes": self.stream_threshold_bytes,
            "stream_batch_size": self.stream_batch_size,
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


def png_decode_rgba(data: bytes) -> tuple[int, int, bytes]:
    """Decode an 8-bit RGB/RGBA non-interlaced PNG into RGBA8 (stdlib only)."""
    if not data.startswith(b"\x89PNG\r\n\x1a\n"):
        raise ValueError("not a PNG")
    pos = 8
    width = height = 0
    channels = 0
    idat = bytearray()
    while pos + 8 <= len(data):
        size = struct.unpack(">I", data[pos : pos + 4])[0]
        kind = data[pos + 4 : pos + 8]
        payload = data[pos + 8 : pos + 8 + size]
        pos += 12 + size
        if kind == b"IHDR":
            width, height, depth, color_type, _, _, interlace = struct.unpack(">IIBBBBB", payload)
            if depth != 8 or interlace != 0 or color_type not in (2, 6):
                raise ValueError(f"unsupported PNG format depth={depth} color={color_type} interlace={interlace}")
            channels = 4 if color_type == 6 else 3
        elif kind == b"IDAT":
            idat.extend(payload)
        elif kind == b"IEND":
            break
    if width <= 0 or height <= 0 or channels == 0:
        raise ValueError("malformed PNG header")
    raw = zlib.decompress(bytes(idat))
    bpp = channels
    stride = width * bpp
    if len(raw) != height * (stride + 1):
        raise ValueError("malformed PNG scanline data")
    out = bytearray(width * height * 4)
    prev = bytearray(stride)
    for y in range(height):
        start = y * (stride + 1)
        ftype = raw[start]
        scan = bytearray(raw[start + 1 : start + 1 + stride])
        if ftype == 1:  # Sub
            for x in range(bpp, stride):
                scan[x] = (scan[x] + scan[x - bpp]) & 255
        elif ftype == 2:  # Up
            for x in range(stride):
                scan[x] = (scan[x] + prev[x]) & 255
        elif ftype == 3:  # Average
            for x in range(stride):
                left = scan[x - bpp] if x >= bpp else 0
                scan[x] = (scan[x] + ((left + prev[x]) >> 1)) & 255
        elif ftype == 4:  # Paeth
            for x in range(stride):
                a = scan[x - bpp] if x >= bpp else 0
                b = prev[x]
                c = prev[x - bpp] if x >= bpp else 0
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                pr = a if pa <= pb and pa <= pc else (b if pb <= pc else c)
                scan[x] = (scan[x] + pr) & 255
        elif ftype != 0:
            raise ValueError(f"unsupported PNG filter {ftype}")
        for x in range(width):
            s = x * bpp
            d = (y * width + x) * 4
            out[d] = scan[s]
            out[d + 1] = scan[s + 1]
            out[d + 2] = scan[s + 2]
            out[d + 3] = scan[s + 3] if bpp == 4 else 255
        prev = scan
    return width, height, bytes(out)


def _half_bits(v: float) -> int:
    """IEEE-754 binary16 bits for a finite float (round to nearest even)."""
    if v == 0.0:
        return 0
    sign = 0x8000 if v < 0.0 else 0
    v = abs(v)
    if v > 65504.0:
        return sign | 0x7BFF
    if v < 6.103515625e-5:
        return sign | min(0x03FF, int(round(v / 5.960464477539063e-8)))
    bits = struct.unpack(">I", struct.pack(">f", v))[0]
    exp = (bits >> 23) & 0xFF
    mant = bits & 0x7FFFFF
    half_exp = exp - 127 + 15
    if half_exp <= 0:
        return sign | ((mant | 0x800000) >> (14 - half_exp))
    return sign | (half_exp << 10) | (mant >> 13)


def write_exr_rgba(path: Path, width: int, height: int, rgba: bytes) -> str:
    """Write a deterministic uncompressed OpenEXR (RGBA, HALF) from RGBA8.

    Used as a stdlib fallback when the compiled harness does not emit `--exr-out`.
    Linear-to-sRGB is left untouched: RGBA8 values are normalized to [0, 1].
    """
    if len(rgba) != width * height * 4:
        raise ValueError("EXR source RGBA size mismatch")
    magic = struct.pack("<II", 20000630, 2)  # EXR magic + scanline image, no tiled/long-names
    attrs: list[bytes] = []
    attrs.append(b"channels\0" + struct.pack("<I", 0) + b"chlist\0")
    # Build channel list: A, B, G, R (OpenEXR requires alphabetical order).
    chlist = bytearray()
    for name in ("A", "B", "G", "R"):
        chlist.extend(name.encode("ascii") + b"\0")
        chlist.extend(struct.pack("<iI", 1, 0))  # HALF, pLinear=0, reserved
        chlist.extend(struct.pack("<ii", 1, 1))  # xSampling, ySampling
    chlist.append(0)
    attrs[-1] = b"channels\0" + struct.pack("<I", len(chlist)) + b"chlist\0" + bytes(chlist)
    attrs.append(b"compression\0" + struct.pack("<I", 1) + b"compression\0" + b"\x00")
    attrs.append(b"dataWindow\0" + struct.pack("<I", 16) + b"box2i\0"
                 + struct.pack("<iiii", 0, 0, width - 1, height - 1))
    attrs.append(b"displayWindow\0" + struct.pack("<I", 16) + b"box2i\0"
                 + struct.pack("<iiii", 0, 0, width - 1, height - 1))
    attrs.append(b"lineOrder\0" + struct.pack("<I", 1) + b"lineOrder\0" + b"\x00")
    attrs.append(b"pixelAspectRatio\0" + struct.pack("<I", 4) + b"float\0" + struct.pack("<f", 1.0))
    attrs.append(b"screenWindowCenter\0" + struct.pack("<I", 8) + b"v2f\0" + struct.pack("<ff", 0.0, 0.0))
    attrs.append(b"screenWindowWidth\0" + struct.pack("<I", 4) + b"float\0" + struct.pack("<f", 1.0))
    header = magic + b"".join(attrs) + b"\0"
    data_start = len(header) + height * 8
    offsets = [data_start + y * (8 + width * 8) for y in range(height)]
    offset_table = struct.pack(f"<{height}Q", *offsets)
    body = bytearray()
    for y in range(height):
        body.extend(struct.pack("<ii", y, width * 8))
        row = rgba[y * width * 4 : (y + 1) * width * 4]
        for x in range(width):
            r, g, b, a = row[x * 4 : x * 4 + 4]
            for c in (a, b, g, r):
                body.extend(struct.pack("<H", _half_bits(c / 255.0)))
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(header + offset_table + bytes(body))
    return sha256_bytes(header + offset_table + bytes(body))


def psnr_ssim(a: bytes, b: bytes) -> dict[str, float]:
    """Deterministic PSNR (dB) and SSIM on equal-size RGBA8 buffers."""
    if len(a) != len(b) or len(a) % 4:
        raise ValueError("RGBA buffer size mismatch for perceptual metrics")
    count = len(a) // 4
    if count == 0:
        return {"psnr_db": 0.0, "ssim": 0.0}
    mse = 0.0
    mean_a = mean_b = 0.0
    var_a = var_b = cov = 0.0
    for i in range(0, len(a), 4):
        for c in range(3):
            x = a[i + c]
            y = b[i + c]
            d = x - y
            mse += d * d
            mean_a += x
            mean_b += y
            var_a += x * x
            var_b += y * y
            cov += x * y
    n = count * 3
    mean_a /= n
    mean_b /= n
    var_a = var_a / n - mean_a * mean_a
    var_b = var_b / n - mean_b * mean_b
    cov = cov / n - mean_a * mean_b
    mse /= n
    psnr = 99.0 if mse == 0 else 10.0 * math.log10((255.0 * 255.0) / mse)
    c1 = (0.01 * 255.0) ** 2
    c2 = (0.03 * 255.0) ** 2
    ssim = ((2 * mean_a * mean_b + c1) * (2 * cov + c2)) / (
        (mean_a * mean_a + mean_b * mean_b + c1) * (var_a + var_b + c2)
    )
    return {"psnr_db": round(psnr, 4), "ssim": round(ssim, 6)}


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


def policy_for_backend(backend: str) -> dict[str, Any]:
    """Returns the C8 verification policy for a backend id."""
    level = LEVEL_BY_BACKEND.get(backend)
    if level is None:
        raise McpError(
            "VALIDATION_ERROR",
            f"unknown backend `{backend}`",
            hint="Choose one of " + ", ".join(BACKENDS),
        )
    if level == "bit-exact":
        return {
            "level": "bit-exact",
            "backends": sorted(BIT_EXACT_BACKENDS),
            "method": "re-render sample/full and compare pixel_blake3 + raw_sha256",
            "tolerance": None,
            "byte_comparison": True,
        }
    return {
        "level": "gpu-perceptual",
        "backends": ["webgl2", "webgpu"],
        "method": "check lit_pixels, absence of gpu_error, adapter and declared PSNR/SSIM tolerance against golden when present",
        "tolerance": dict(GPU_TOLERANCES),
        "byte_comparison": False,
    }


def capabilities_v2() -> dict[str, Any]:
    return {
        "version": 2,
        "backends": list(BACKENDS),
        "bit_exact_backends": sorted(BIT_EXACT_BACKENDS),
        "qualities": list(QUALITIES),
        "presets": list(POST_PRESETS),
        "formats": list(V2_FORMATS),
        "image_formats": ["png", "exr"],
        "audio_formats": ["wav", "aac", "pcm_s16le"],
        "video_formats": ["mp4", "webm"],
        "default_samples_spp": dict(DEFAULT_SPP_BY_QUALITY),
        "default_ssaa": 1,
        "ssaa_range": [SSAA_MIN, SSAA_MAX],
        "v2_cli_flags": list(V2_CLI_FLAGS),
        "v2_film_keys": list(V2_OPTIONAL_FILM_KEYS),
        "determinism_levels": {
            "bit-exact": {
                "backends": sorted(BIT_EXACT_BACKENDS),
                "criterion": "identical bytes, pixel_blake3 and raw_sha256 for identical recipe",
                "preview_comparable": True,
            },
            "gpu-perceptual": {
                "backends": ["webgl2", "webgpu"],
                "criterion": "lit_pixels, no gpu_error, adapter declared, PSNR/SSIM tolerance vs golden",
                "preview_comparable": False,
                "tolerance": dict(GPU_TOLERANCES),
            },
            "offline-film": {
                "backends": ["cpu_pt"],
                "criterion": "fixed sample sequence (seed, spp, deterministic jitter); bit-exact on CPU",
                "preview_comparable": True,
            },
        },
        "verification_policy": {
            "bit-exact": policy_for_backend("cpu_raster"),
            "gpu-perceptual": policy_for_backend("webgl2"),
        },
        "tools_v2": list(V2_TOOL_NAMES),
        "resources_v2": list(V2_RESOURCE_URIS),
        "gpu_bridge": {
            "page": "bench/browser/showcase-gpu.html",
            "driver": "bench/browser/showcase-gpu.js",
            "hosts": ["bench/browser/gl-host-bench.js (L8a GLSL_PBR_VS/FS)",
                      "bench/browser/wgpu-host.js + pkg/blood3d/host.web.wgpu/pbr.blood (L8b WGSL_PBR_VS/FS)"],
            "frame_protocol": ["frame_index", "time_s", "width", "height", "pixel_blake3",
                               "raw_sha256", "lit_pixels", "gpu_ms", "adapter", "gpu_error"],
            "chrome_env": ["BLOOD3D_MCP_CHROME", "BLOOD3D_MCP_GPU_FLAGS"],
            "auto_cpu_reference": "same scene recipe_hash under <project>/.blood3d/cache/<hash>/",
        },
    }


def resolve_project_path(project_arg: Any, workspace: Path) -> Path:
    if not isinstance(project_arg, str) or not project_arg.strip():
        raise McpError("VALIDATION_ERROR", "`project` must be a path string")
    project = Path(project_arg)
    if not project.is_absolute():
        project = workspace / project
    project = project.resolve()
    if not project.is_dir():
        raise McpError("VALIDATION_ERROR", f"project directory does not exist: {project}")
    return project


def resolve_in_project(project: Path, rel: Any, what: str) -> tuple[str, Path]:
    """Resolve a relative path inside `project`; rejects escapes and symlinks."""
    if not isinstance(rel, str) or not rel.strip():
        raise McpError("VALIDATION_ERROR", f"`{what}` must be a non-empty relative path string")
    p = Path(rel)
    if p.is_absolute() or ".." in p.parts:
        raise McpError(
            "VALIDATION_ERROR",
            f"`{what}` `{rel}` must be a relative path inside the project",
            hint="Use a relative path such as `assets/skinned.glb` without `..`.",
        )
    base = project.resolve()
    candidate = base / p
    # Check every ancestor (including the target) for symlinks leaving the project.
    cur = base
    for part in p.parts:
        cur = cur / part
        if cur.is_symlink():
            try:
                cur.resolve().relative_to(base)
            except ValueError as exc:
                raise McpError(
                    "POLICY_ERROR",
                    f"`{what}` `{rel}` escapes the project directory via a symlink",
                    hint="Copy the asset into the project instead of linking outside it.",
                ) from exc
    target = candidate.resolve()
    try:
        target.relative_to(base)
    except ValueError as exc:
        raise McpError(
            "POLICY_ERROR",
            f"`{what}` `{rel}` escapes the project directory",
            hint="Assets must be confined to the project directory.",
        ) from exc
    return p.as_posix(), target


def validate_asset_descriptors(film: dict[str, Any], project: Path) -> list[dict[str, Any]]:
    """Validate v1 string or v2 object `assets` and return descriptors."""
    assets = film.get("assets", [])
    if not isinstance(assets, list):
        raise McpError("VALIDATION_ERROR", "`assets` must be an array of paths or asset objects")
    out: list[dict[str, Any]] = []
    seen: set[str] = set()
    for idx, entry in enumerate(assets):
        if isinstance(entry, str):
            rel, target = resolve_in_project(project, entry, f"assets[{idx}]")
            if not target.is_file():
                raise McpError("VALIDATION_ERROR", f"asset `{rel}` does not exist")
            desc: dict[str, Any] = {"path": rel}
        elif isinstance(entry, dict):
            rel, target = resolve_in_project(project, entry.get("path"), f"assets[{idx}].path")
            if not target.is_file():
                raise McpError("VALIDATION_ERROR", f"asset `{rel}` does not exist")
            desc = dict(entry)
            desc["path"] = rel
            kind = desc.get("kind")
            if kind is not None and (not isinstance(kind, str) or kind not in ASSET_KINDS):
                raise McpError(
                    "VALIDATION_ERROR",
                    f"assets[{idx}].kind `{kind}` is unsupported",
                    hint="Choose one of " + ", ".join(ASSET_KINDS),
                )
            for key in ("id", "name", "sha256"):
                if key in desc and (not isinstance(desc[key], str) or not desc[key].strip()):
                    raise McpError("VALIDATION_ERROR", f"assets[{idx}].{key} must be a non-empty string")
            if "sha256" in desc and not re.fullmatch(r"[0-9a-f]{64}", desc["sha256"]):
                raise McpError("VALIDATION_ERROR", f"assets[{idx}].sha256 must be a 64-char lowercase hex string")
            if "required" in desc and not isinstance(desc["required"], bool):
                raise McpError("VALIDATION_ERROR", f"assets[{idx}].required must be a boolean")
        else:
            raise McpError("VALIDATION_ERROR", f"assets[{idx}] must be a path string or an object")
        if rel in seen:
            raise McpError("VALIDATION_ERROR", f"duplicate declared asset `{rel}`")
        seen.add(rel)
        out.append(desc)
    return out


def validate_overlays(film: dict[str, Any], project: Path) -> list[dict[str, Any]]:
    if "overlays" not in film:
        return []
    overlays = film["overlays"]
    if not isinstance(overlays, list):
        raise McpError("VALIDATION_ERROR", "`overlays` must be an array of overlay objects")
    duration = float(film["duration_s"])
    out: list[dict[str, Any]] = []
    for idx, ov in enumerate(overlays):
        if not isinstance(ov, dict):
            raise McpError("VALIDATION_ERROR", f"overlays[{idx}] must be an object")
        kind = ov.get("kind")
        if not isinstance(kind, str) or kind not in OVERLAY_KINDS:
            raise McpError(
                "VALIDATION_ERROR",
                f"overlays[{idx}].kind must be one of {', '.join(OVERLAY_KINDS)}",
            )
        for key in ("start_s", "end_s"):
            if key in ov:
                v = ov[key]
                if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or v < 0 or v > duration + 1e-9:
                    raise McpError("VALIDATION_ERROR", f"overlays[{idx}].{key} must be in [0, duration_s]")
        if "start_s" in ov and "end_s" in ov and float(ov["end_s"]) <= float(ov["start_s"]):
            raise McpError("VALIDATION_ERROR", f"overlays[{idx}] end_s must be greater than start_s")
        if kind in ("text", "title", "subtitle") and ("text" not in ov or not isinstance(ov["text"], str)):
            raise McpError("VALIDATION_ERROR", f"overlays[{idx}].text must be a string for kind `{kind}`")
        if "gain" in ov:
            g = ov["gain"]
            if isinstance(g, bool) or not isinstance(g, (int, float)) or not math.isfinite(g) or g < 0:
                raise McpError("VALIDATION_ERROR", f"overlays[{idx}].gain must be a finite non-negative number")
        for key in ("x", "y", "width", "height", "scale"):
            if key in ov:
                v = ov[key]
                if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
                    raise McpError("VALIDATION_ERROR", f"overlays[{idx}].{key} must be a finite number")
        for key in ("color", "to_color", "rgba"):
            if key in ov:
                v = ov[key]
                if not isinstance(v, list) or len(v) < 4 or any(
                    isinstance(c, bool) or not isinstance(c, (int, float)) or not math.isfinite(c) for c in v[:4]
                ):
                    raise McpError("VALIDATION_ERROR", f"overlays[{idx}].{key} must be an array of 4 finite numbers")
        if "path" in ov:
            _, target = resolve_in_project(project, ov["path"], f"overlays[{idx}].path")
            if not target.is_file():
                raise McpError("VALIDATION_ERROR", f"overlays[{idx}].path `{ov['path']}` does not exist")
        out.append(dict(ov))
    return out


def validate_audio(film: dict[str, Any], project: Path) -> dict[str, Any] | None:
    if "audio" not in film or film["audio"] is None:
        return None
    audio = film["audio"]
    declared_paths = {
        (a["path"] if isinstance(a, dict) else a)
        for a in (film.get("assets") or [])
        if isinstance(a, (str, dict))
    }
    if isinstance(audio, str):
        # v2 L12a: string `audio` names a declared asset; v1/MCP also accepts a
        # relative WAV path inside the project.
        if audio in declared_paths:
            return {"path": audio}
        rel, audio_target = resolve_in_project(project, audio, "audio")
        if not audio_target.is_file():
            raise McpError("VALIDATION_ERROR", f"audio `{rel}` does not exist")
        return {"path": rel}
    if not isinstance(audio, dict):
        raise McpError("VALIDATION_ERROR", "`audio` must be a relative WAV path or an object")
    if audio.get("synth") is True:
        for key in ("freq_hz", "gain", "bpm"):
            if key in audio:
                v = audio[key]
                if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
                    raise McpError("VALIDATION_ERROR", f"audio.{key} must be a finite number")
        return dict(audio)
    if "path" not in audio and "source" not in audio:
        raise McpError("VALIDATION_ERROR", "`audio` object requires `path` (or `source`), or `synth: true`")
    key = "path" if "path" in audio else "source"
    if audio[key] in declared_paths:
        return dict(audio)
    rel, target = resolve_in_project(project, audio[key], f"audio.{key}")
    if not target.is_file():
        raise McpError("VALIDATION_ERROR", f"audio `{rel}` does not exist")
    out = dict(audio)
    out["path"] = rel
    for key in ("gain", "volume"):
        if key in out:
            v = out[key]
            if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or v < 0:
                raise McpError("VALIDATION_ERROR", f"audio.{key} must be a finite non-negative number")
    for key in ("start_s", "fade_in_s", "fade_out_s"):
        if key in out:
            v = out[key]
            if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or v < 0:
                raise McpError("VALIDATION_ERROR", f"audio.{key} must be a finite non-negative number")
    if "clips" in out:
        if not isinstance(out["clips"], list):
            raise McpError("VALIDATION_ERROR", "audio.clips must be an array")
        for idx, clip in enumerate(out["clips"]):
            if not isinstance(clip, dict):
                raise McpError("VALIDATION_ERROR", f"audio.clips[{idx}] must be an object")
            if "path" in clip:
                resolve_in_project(project, clip["path"], f"audio.clips[{idx}].path")
    return out


def resolve_effective_settings(
    film: dict[str, Any],
    overrides: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Single resolution order for `quality`, `post`, `color`/`exposure`,
    `samples_spp`, `ssaa` and `backend` (lowest to highest priority):

    1. defaults de calidad (`DEFAULT_SPP_BY_QUALITY`, `DEFAULT_SSAA`);
    2. preset de post/color (`DEFAULT_EXPOSURE_BY_POST`);
    3. claves explícitas de `film.json` (`quality`/`post` gobiernan 1 y 2);
    4. overrides de CLI/MCP (`quality`, `backend`, `post`, `spp`, `ssaa`, `exposure`).

    Mirrors `blood3d.video.resolve_plan_v2` and is the only place where these
    defaults and overrides are combined. `overrides` keys use MCP names (`spp`).
    """
    ov = overrides or {}
    quality = ov.get("quality", film.get("quality", DEFAULT_QUALITY))
    if quality not in QUALITIES:
        raise McpError("VALIDATION_ERROR", f"`quality` must be one of {', '.join(QUALITIES)}")
    backend = ov.get("backend", film.get("backend", DEFAULT_BACKEND))
    if backend not in BACKENDS:
        raise McpError("VALIDATION_ERROR", f"`backend` must be one of {', '.join(BACKENDS)}")
    post = ov.get("post", film.get("post", DEFAULT_POST))
    if post not in POST_PRESETS:
        raise McpError("VALIDATION_ERROR", f"`post` must be one of {', '.join(POST_PRESETS)}")

    spp = DEFAULT_SPP_BY_QUALITY[quality]
    ssaa = DEFAULT_SSAA
    exposure = DEFAULT_EXPOSURE_BY_POST[post]
    if "samples_spp" in film:
        spp = film["samples_spp"]
    if "ssaa" in film:
        ssaa = film["ssaa"]
    if "exposure" in film:
        exposure = film["exposure"]
    if "samples_spp" in ov or "spp" in ov:
        spp = ov.get("samples_spp", ov.get("spp"))
    if "ssaa" in ov:
        ssaa = ov["ssaa"]
    if "exposure" in ov:
        exposure = ov["exposure"]

    if type(spp) is not int or not (1 <= spp <= 1024):
        raise McpError("VALIDATION_ERROR", "`samples_spp` must be an integer in [1, 1024]")
    if type(ssaa) is not int or not (SSAA_MIN <= ssaa <= SSAA_MAX):
        raise McpError("VALIDATION_ERROR", "`ssaa` must be an integer in [1, 4]")
    if isinstance(exposure, bool) or not isinstance(exposure, (int, float)) or not math.isfinite(exposure) or not (0 < exposure <= 8):
        raise McpError("VALIDATION_ERROR", "`exposure` must be a finite number in (0, 8]")
    if ssaa > 1 and backend in GPU_BACKENDS:
        raise McpError("VALIDATION_ERROR", "`ssaa` > 1 is only supported on CPU backends")
    policy = policy_for_backend(backend)["level"]
    return {
        "quality": quality,
        "backend": backend,
        "post": post,
        "samples_spp": spp,
        "ssaa": ssaa,
        "exposure": float(exposure),
        "policy": policy,
        "determinism_level": "offline-film" if quality == "film" else policy,
    }


def validate_v2_settings(film: dict[str, Any], project: Path) -> dict[str, Any]:
    """Validate project-relative v2 keys and return effective rendering settings."""
    settings = resolve_effective_settings(film)
    if "environment" in film:
        env = film["environment"]
        if not isinstance(env, str) or not env.strip():
            raise McpError("VALIDATION_ERROR", "`environment` must be a non-empty preset name or relative asset path")
        if "/" in env or "\\" in env or env.lower().endswith((".hdr", ".exr", ".ktx2", ".png")):
            resolve_in_project(project, env, "environment")
    if "exr" in film:
        exr = film["exr"]
        if isinstance(exr, bool):
            pass
        elif isinstance(exr, str):
            resolve_in_project(project, exr, "exr")
        else:
            raise McpError("VALIDATION_ERROR", "`exr` must be a boolean or a relative path string")
    if "audio_out" in film and film["audio_out"] is not None:
        resolve_in_project(project, film["audio_out"], "audio_out")
    if "render_steps" in film:
        steps = film["render_steps"]
        if not isinstance(steps, list) or any(not isinstance(s, (str, dict)) for s in steps):
            raise McpError("VALIDATION_ERROR", "`render_steps` must be an array of strings or objects")
    validate_asset_descriptors(film, project)
    validate_overlays(film, project)
    validate_audio(film, project)
    return settings


def resolve_overrides(args: dict[str, Any]) -> dict[str, Any]:
    """Extract and validate per-call v2 overrides from a tool's arguments."""
    out: dict[str, Any] = {}
    if "quality" in args and args["quality"] is not None:
        if args["quality"] not in QUALITIES:
            raise McpError("VALIDATION_ERROR", f"`quality` must be one of {', '.join(QUALITIES)}")
        out["quality"] = args["quality"]
    if "backend" in args and args["backend"] is not None:
        if args["backend"] not in BACKENDS:
            raise McpError("VALIDATION_ERROR", f"`backend` must be one of {', '.join(BACKENDS)}")
        out["backend"] = args["backend"]
    if "spp" in args and args["spp"] is not None:
        spp = args["spp"]
        if type(spp) is not int or not (1 <= spp <= 1024):
            raise McpError("VALIDATION_ERROR", "`spp` must be an integer in [1, 1024]")
        out["samples_spp"] = spp
    if "ssaa" in args and args["ssaa"] is not None:
        ssaa = args["ssaa"]
        if type(ssaa) is not int or not (SSAA_MIN <= ssaa <= SSAA_MAX):
            raise McpError("VALIDATION_ERROR", "`ssaa` must be an integer in [1, 4]")
        out["ssaa"] = ssaa
    if "post" in args and args["post"] is not None:
        if args["post"] not in POST_PRESETS:
            raise McpError("VALIDATION_ERROR", f"`post` must be one of {', '.join(POST_PRESETS)}")
        out["post"] = args["post"]
    if "exposure" in args and args["exposure"] is not None:
        exposure = args["exposure"]
        if isinstance(exposure, bool) or not isinstance(exposure, (int, float)) or not math.isfinite(exposure) or not (0 < exposure <= 8):
            raise McpError("VALIDATION_ERROR", "`exposure` must be a finite number in (0, 8]")
        out["exposure"] = exposure
    return out


def validate_film(project: Path, cfg: Config) -> tuple[dict[str, Any], list[str], int]:
    """Validate film.json (v1 and v2) and return (film, asset_relpaths, frame_count)."""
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
    # v1 requires `assets`; v2 validation accepts its absence as [].
    if "assets" not in film:
        film["assets"] = []
    descriptors = validate_asset_descriptors(film, project)
    validate_v2_settings(film, project)
    return film, [d["path"] for d in descriptors], frame_count


def output_ignore(project: Path, *paths: Any, film: dict[str, Any] | None = None) -> set[str]:
    """Relative paths of files/dirs written by the MCP itself inside a project."""
    candidates = [p for p in paths if p]
    if film:
        for key in ("audio_out", "exr"):
            val = film.get(key)
            if isinstance(val, str) and val:
                candidates.append(val)
    out: set[str] = set()
    for c in candidates:
        p = Path(c)
        if not p.is_absolute():
            p = project / p
        try:
            out.add(p.resolve().relative_to(project.resolve()).as_posix())
        except ValueError:
            pass
    return out


def extract_blood_str_const(path: Path, name: str, workspace: Path) -> str:
    """Read a `pub const NAME: str = \"\"\"...\"\"\"` literal verbatim from Blood source."""
    full = path if path.is_absolute() else workspace / path
    try:
        src = full.read_text(encoding="utf-8")
    except OSError as exc:
        raise McpError("RENDER_ERROR", f"cannot read shader source {full}: {exc}") from exc
    match = re.search(r'pub\s+const\s+' + re.escape(name) + r'\s*:\s*str\s*=\s*"""(.*?)"""', src, re.S)
    if match is None:
        raise McpError("RENDER_ERROR", f"shader constant `{name}` not found in {full}")
    return match.group(1).strip("\n") + "\n"


def extract_all_shaders(root: Path) -> dict[str, str]:
    """Extract every production GLSL/WGSL literal from the `.blood` sources."""
    return {
        key: extract_blood_str_const(Path(rel), const, root)
        for key, (rel, const) in GPU_SHADER_LITERALS.items()
    }


def generate_shaders_js(root: Path) -> str:
    """Build the deterministic `bench/browser/shaders.js` module from Blood."""
    shaders = extract_all_shaders(root)
    chunks = [SHADERS_JS_HEADER]
    for key, export in SHADER_JS_EXPORTS.items():
        body = shaders[key]
        if "`" in body or "${" in body:
            raise McpError("RENDER_ERROR", f"shader `{key}` contains a JS template delimiter")
        chunks.append(f"export const {export} = `{body}`;\n")
    return "\n".join(chunks)


def check_shaders_single_source(root: Path = Path(__file__).resolve().parents[2]) -> list[str]:
    """Fail if any browser harness reintroduces an inline shader copy."""
    errors: list[str] = []
    browser = root / "bench" / "browser"
    target = browser / "shaders.js"
    expected = generate_shaders_js(root)
    if not target.is_file():
        errors.append(f"shaders: missing generated module {target}")
    elif target.read_text(encoding="utf-8") != expected:
        errors.append(f"shaders: {target} is stale; run --emit-shaders")
    bench = browser / "gl-host-bench.js"
    text = bench.read_text(encoding="utf-8")
    if "#version 300 es" in text:
        errors.append("shaders: gl-host-bench.js contains an inline GLSL copy")
    if "export {" not in text or "from './shaders.js'" not in text:
        errors.append("shaders: gl-host-bench.js must import/re-export GLSL from ./shaders.js")
    page = browser / "wgpu-pbr.html"
    html = page.read_text(encoding="utf-8")
    if '<script type="x-shader/wgsl"' in html:
        errors.append("shaders: wgpu-pbr.html contains an inline WGSL copy")
    if "from './shaders.js'" not in html:
        errors.append("shaders: wgpu-pbr.html does not import ./shaders.js")
    return errors


class GpuHarnessSession:
    """One deterministic Chrome headless process + local HTTP bridge for GPU frames.

    Serves `bench/browser/showcase-gpu.html` (ES modules, production PBR shaders
    extracted from pbr.blood) and the confined project assets. Frames are queued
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


# ---------------------------------------------------------------------------
# Server
# ---------------------------------------------------------------------------


class Server:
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
            if any(part in (".blood3d", ".blood", "__pycache__") for part in rel.parts) \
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
        return project / ".blood3d" / "cache" / recipe_hash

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
                "v2: bit-exact verification for CPU backends, perceptual policy for GPU backends",
            ],
            "limits": self.cfg.limits(),
            "formats": ["mp4", "webm", "png_sequence"],
            "tools": list(TOOL_NAMES),
            "capabilities_v2": capabilities_v2(),
        }

    def tool_project_create(self, args: dict[str, Any]) -> dict[str, Any]:
        name = args.get("name")
        if not isinstance(name, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]*", name):
            raise McpError(
                "VALIDATION_ERROR",
                "`name` must match [A-Za-z0-9][A-Za-z0-9_-]*",
            )
        template = args.get("template", "minimal")
        if template not in ("minimal", "pbr-showcase", "character"):
            raise McpError(
                "VALIDATION_ERROR",
                f"unknown template `{template}`",
                hint="Available: minimal, pbr-showcase, character",
            )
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
            raw = src.read_bytes()
            if src.suffix.lower() in BINARY_TEMPLATE_SUFFIXES or b"\x00" in raw:
                dst.write_bytes(raw)
            else:
                dst.write_text(raw.decode("utf-8").replace("__WORKSPACE_ROOT__", rel_root), encoding="utf-8")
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
        self,
        project_arg: Any,
        *,
        enc: dict[str, Any] | None = None,
        overrides: dict[str, Any] | None = None,
        extra_outputs: tuple[Any, ...] = (),
    ) -> tuple[Path, dict[str, Any], int, list[str], str, Path, dict[str, Any]]:
        """Return (project, film, frame_count, assets, recipe_hash, cache, settings).

        Note: v1 internal callers may unpack the first 6 fields; `_prepare_v1`
        preserves that exact arity.
        """
        project = resolve_project_path(project_arg, self.cfg.workspace)
        film, assets, frame_count = validate_film(project, self.cfg)
        settings = validate_v2_settings(film, project)
        if overrides:
            # Overrides are applied once, through the same precedence function.
            settings = resolve_effective_settings(film, overrides)
            film = dict(film)
            film.update(overrides)
            if "spp" in overrides:
                film["samples_spp"] = overrides["spp"]
        check_determinism_policy(project / "scene.blood")
        enc = enc or self.encoder_settings("mp4", None)
        ignore = output_ignore(project, *extra_outputs, film=film)
        recipe_hash, _asset_hashes = self.compute_recipe(project, film, assets, enc, settings=settings, ignore=ignore)
        cache = self.ensure_compiled(project, recipe_hash, backend=settings["backend"])
        return project, film, frame_count, assets, recipe_hash, cache, settings

    def _prepare_v1(
        self, project_arg: Any, *, enc: dict[str, Any] | None = None
    ) -> tuple[Path, dict[str, Any], int, list[str], str, Path]:
        project, film, frame_count, assets, recipe_hash, cache, _ = self._prepare(project_arg, enc=enc)
        return project, film, frame_count, assets, recipe_hash, cache

    def tool_project_validate(self, args: dict[str, Any]) -> dict[str, Any]:
        project = resolve_project_path(args.get("project"), self.cfg.workspace)
        film, assets, frame_count = validate_film(project, self.cfg)
        settings = validate_v2_settings(film, project)
        check_determinism_policy(project / "scene.blood")
        enc = self.encoder_settings("mp4", None)
        recipe_hash, asset_hashes = self.compute_recipe(
            project, film, assets, enc, settings=settings,
            ignore=output_ignore(project, film=film),
        )
        cache = self.ensure_compiled(project, recipe_hash, backend=settings["backend"])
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
            "settings_v2": settings,
            "estimated_cost": {
                "frames": frame_count,
                "total_pixels": frames,
                "rgba_bytes": frames * 4,
                "estimated_render_s": round(frame_count * (0.01 + film["width"] * film["height"] / 4_000_000), 3),
            },
        }

    def tool_project_assets(self, args: dict[str, Any]) -> dict[str, Any]:
        project = resolve_project_path(args.get("project"), self.cfg.workspace)
        film_path = project / "film.json"
        if not film_path.is_file():
            raise McpError("VALIDATION_ERROR", "missing film.json", file=str(film_path))
        try:
            film = json.loads(film_path.read_text(encoding="utf-8"))
        except ValueError as exc:
            raise McpError("VALIDATION_ERROR", f"malformed film.json: {exc}", file=str(film_path)) from exc
        if not isinstance(film, dict):
            raise McpError("VALIDATION_ERROR", "film.json root must be an object", file=str(film_path))
        descriptors = validate_asset_descriptors(film, project)
        audio = validate_audio(film, project)
        if audio and "path" in audio:
            # Audio WAVs are assets too, but keep them under `audio` in the response.
            _, audio_target = resolve_in_project(project, audio["path"], "audio.path")
            if not audio_target.is_file():
                raise McpError("VALIDATION_ERROR", f"audio `{audio['path']}` does not exist")
        entries: list[dict[str, Any]] = []
        for desc in descriptors:
            rel, target = resolve_in_project(project, desc["path"], "assets.path")
            entry = dict(desc)
            entry["path"] = rel
            entry["size_bytes"] = target.stat().st_size
            entry["sha256"] = sha256_file(target)
            entry["confined"] = True
            if "sha256" in desc and desc["sha256"] != entry["sha256"]:
                raise McpError(
                    "VERIFY_FAILED",
                    f"asset `{rel}` sha256 mismatch with film.json declaration",
                    extra={"path": rel, "expected": desc["sha256"], "actual": entry["sha256"]},
                )
            entries.append(entry)
        wanted = args.get("asset")
        if wanted is not None:
            if not isinstance(wanted, str):
                raise McpError("VALIDATION_ERROR", "`asset` must be a path or asset id string")
            entries = [
                e for e in entries
                if e["path"] == wanted or e.get("id") == wanted or e.get("name") == wanted
            ]
            if not entries:
                raise McpError("VALIDATION_ERROR", f"declared asset not found: `{wanted}`")
        return {
            "project": str(project),
            "assets": entries,
            "count": len(entries),
            "total_bytes": sum(e["size_bytes"] for e in entries),
            "confined": True,
            "audio": audio,
        }

    def tool_preview_frame(self, args: dict[str, Any]) -> tuple[dict[str, Any], list[bytes]]:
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
        overrides = resolve_overrides(args)
        project, film, frame_count, _, recipe_hash, cache, settings = self._prepare(args.get("project"), overrides=overrides)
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
        comparable = scale == 1 and settings["backend"] in BIT_EXACT_BACKENDS and not overrides
        if comparable:
            w, h = film["width"], film["height"]
        else:
            w = max(1, round(film["width"] * scale))
            h = max(1, round(film["height"] * scale))
            if w > self.cfg.max_width or h > self.cfg.max_height:
                raise McpError("LIMIT_EXCEEDED", f"scaled resolution {w}x{h} exceeds max {self.cfg.max_width}x{self.cfg.max_height}")
        tag = f"preview_{'f' + str(idx) if idx is not None else 't' + str(float(time_s))}_{w}x{h}"
        film_dir = self.film_render_dir(project, film, settings, cache)
        res = self.render_frame(
            binary=cache / "film",
            project=project,
            film_dir=film_dir,
            out_dir=cache / "previews" / tag,
            index=idx,
            time_s=time_s,
            width=w if not comparable else None,
            height=h if not comparable else None,
            expected_index=idx,
            backend=settings["backend"],
            recipe_hash=recipe_hash,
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
            "backend": settings["backend"],
            "quality": settings["quality"],
            "samples_spp": settings["samples_spp"],
            "ssaa": settings["ssaa"],
            "post": settings["post"],
            "policy": settings["policy"],
            "overrides": overrides,
            "note": (
                "scale=1, bit-exact backend and final settings: pixel_blake3 and raw_sha256 are comparable with the final video manifest"
                if comparable
                else "preview is scaled, uses overrides or uses a perceptual GPU backend; hashes are NOT comparable with the final video manifest"
            ),
        }
        return payload, [res["png"]]

    def tool_preview_storyboard(self, args: dict[str, Any]) -> tuple[dict[str, Any], list[bytes]]:
        overrides = resolve_overrides(args)
        project, film, frame_count, _, recipe_hash, cache, settings = self._prepare(args.get("project"), overrides=overrides)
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
        film_dir = self.film_render_dir(project, film, settings, cache)
        for pos, t in enumerate(times):
            res = self.render_frame(
                binary=cache / "film",
                project=project,
                film_dir=film_dir,
                out_dir=cache / "previews" / f"story_{pos}_{str(t).replace('.', '_')}",
                time_s=t,
                backend=settings["backend"],
                recipe_hash=recipe_hash,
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
            "backend": settings["backend"],
            "quality": settings["quality"],
            "samples_spp": settings["samples_spp"],
            "ssaa": settings["ssaa"],
            "post": settings["post"],
            "comparable": settings["backend"] in BIT_EXACT_BACKENDS and not overrides,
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
        audio_out_arg = args.get("audio_out")
        if audio_out_arg is not None and not isinstance(audio_out_arg, str):
            raise McpError("VALIDATION_ERROR", "`audio_out` must be a path string")
        exr_arg = args.get("exr")
        if exr_arg is not None and not isinstance(exr_arg, (bool, str)):
            raise McpError("VALIDATION_ERROR", "`exr` must be a boolean or a path string")
        audio_codec = args.get("audio_codec")
        overrides = resolve_overrides(args)
        enc = self.encoder_settings(fmt, shots, audio_codec=audio_codec, out=out_arg)
        project, film, frame_count, _, recipe_hash, cache, settings = self._prepare(
            args.get("project"), enc=enc, overrides=overrides,
            extra_outputs=(out_arg, audio_out_arg),
        )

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
        audio_path = self._audio_path(cache, project, audio_out_arg, film)
        want_exr = fmt == "exr_sequence" or bool(exr_arg) or bool(film.get("exr"))
        if self._cache_valid(cache, fmt, recipe_hash, indices, video_path, manifest_path, poster_png, contact_png, audio_path=audio_path):
            try:
                self.tool_verify_artifact(
                    {"manifest": str(manifest_path), "video_path": str(video_path), "audio_path": str(audio_path) if audio_path else None}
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
        film_dir = self.film_render_dir(project, film, settings, cache)
        exr_dir = cache / "exr"
        if want_exr and exr_dir.exists():
            shutil.rmtree(exr_dir)
        if want_exr:
            exr_dir.mkdir(parents=True, exist_ok=True)
        asset_hashes = self.compute_recipe(
            project, film, [d["path"] for d in validate_asset_descriptors(film, project)],
            enc, settings=settings, ignore=output_ignore(project, out_arg, audio_out_arg, film=film),
        )[1]

        def render_one(i: int) -> dict[str, Any]:
            return self.render_frame(
                binary=binary,
                project=project,
                film_dir=film_dir,
                out_dir=frames_dir / f"{i:06d}",
                index=i,
                expected_index=i,
                exr_path=(exr_dir / f"{i:06d}.exr") if want_exr else None,
                audio_path=None if self.should_stream(film, len(indices)) else (
                    audio_path if (i == indices[0] and audio_path) else None),
                manifest_out_path=(frames_dir / f"{i:06d}" / "frame_manifest.json") if settings["backend"] != "native-software" or want_exr else None,
                film=film,
                backend=settings["backend"],
                recipe_hash=recipe_hash,
            )

        if self.should_stream(film, len(indices)):
            manifest = self.encode_video_streaming(
                project=project, cache=cache, indices=indices, render_one=render_one,
                fmt=fmt, film=film, video_path=video_path, recipe_hash=recipe_hash,
                enc=enc, settings=settings, asset_hashes=asset_hashes,
                audio_path=audio_path, want_exr=want_exr,
            )
        else:
            results: dict[int, dict[str, Any]] = {}
            with concurrent.futures.ThreadPoolExecutor(max_workers=self.cfg.max_workers) as pool:
                futures = {pool.submit(render_one, i): i for i in indices}
                for fut in concurrent.futures.as_completed(futures):
                    i = futures[fut]
                    results[i] = fut.result()
            ordered = [(i, results[i]) for i in indices]
            manifest = self.encode_video(
                project=project, cache=cache, ordered=ordered, fmt=fmt, film=film,
                video_path=video_path, recipe_hash=recipe_hash, enc=enc, settings=settings,
                asset_hashes=asset_hashes, audio_path=audio_path, want_exr=want_exr,
                extra_manifest=results[indices[0]]["extra_manifest"],
            )
        manifest_path.write_text(canonical_json(manifest) + "\n", encoding="utf-8")
        return self._render_video_result(project, cache, manifest, video_path, poster_png, contact_png, cached=False)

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

    def encode_video(
        self,
        *,
        project: Path,
        cache: Path,
        ordered: list[tuple[int, dict[str, Any]]],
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
    ) -> dict[str, Any]:
        """Shared deterministic encoder/manifest assembler for render_video and render_farm."""
        # Contiguous numbering for ffmpeg / png_sequence; preserve canonical index in manifest.
        seq_dir = cache / "sequence"
        if seq_dir.exists():
            shutil.rmtree(seq_dir)
        seq_dir.mkdir(parents=True, exist_ok=True)
        manifest_frames: list[dict[str, Any]] = []
        for seq_i, (i, res) in enumerate(ordered):
            (seq_dir / f"{seq_i:06d}.rgba").write_bytes(res["raw"])
            (seq_dir / f"{seq_i:06d}.png").write_bytes(res["png"])
            if want_exr and res.get("exr"):
                (seq_dir / f"{seq_i:06d}.exr").write_bytes(res["exr"])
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

        # Poster: closest frame to poster_time_s within the selected range.
        target = float(film["poster_time_s"])
        poster_i, poster_res = min(ordered, key=lambda pair: abs(pair[1]["stats"]["time_s"] - target))
        poster_png = cache / "poster.png"
        poster_png.write_bytes(poster_res["png"])

        # Contact sheet: up to 9 evenly spaced frames.
        pick_n = min(9, len(ordered))
        picks = [ordered[round(k * (len(ordered) - 1) / max(1, pick_n - 1))] for k in range(pick_n)] if pick_n > 1 else ordered
        sw, sh, sheet_png = compose_contact_sheet(
            [(r["width"], r["height"], r["raw"]) for _, r in picks], min(3, pick_n)
        )
        contact_png = cache / "contact_sheet.png"
        contact_png.write_bytes(sheet_png)

        audio_sha256 = sha256_file(audio_path) if audio_path and audio_path.is_file() else None
        video_sha256 = self._encode(
            cache, seq_dir, video_path, fmt, film,
            audio_path=audio_path if audio_sha256 else None,
            audio_codec=enc["encoder"].get("audio_codec"),
            exr_sequence=want_exr,
        )
        policy = policy_for_backend(settings["backend"])
        poster_entry = {
            "frame_index": poster_i,
            "pixel_blake3": poster_res["stats"]["pixel_blake3"],
            "raw_sha256": poster_res["raw_sha256"],
            "sha256": sha256_file(poster_png),
        }
        contact_entry = {
            "width": sw,
            "height": sh,
            "rows": math.ceil(len(picks) / min(3, pick_n)),
            "cols": min(3, pick_n),
            "sha256": sha256_file(contact_png),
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
            "audio_sha256": manifest.get("audio_sha256"),
            "manifest_path": str(cache / "manifest.json"),
            "manifest": manifest,
            "manifest_v2": manifest.get("manifest_v2"),
            "poster": manifest["poster"],
            "poster_path": str(poster_png),
            "contact_sheet": manifest.get("contact_sheet"),
            "contact_sheet_path": str(contact_png),
            "frame_count": manifest["frame_count"],
            "recipe_hash": manifest["recipe_hash"],
            "backend": manifest.get("backend"),
            "quality": manifest.get("quality"),
            "ssaa": manifest.get("ssaa"),
            "policy": manifest.get("policy"),
            "streaming": manifest.get("streaming", False),
            "cached": cached,
        }
        return payload, [poster_png.read_bytes(), contact_png.read_bytes()]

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
            proc.stdin.close()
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

    def tool_render_farm(self, args: dict[str, Any]) -> tuple[dict[str, Any], list[bytes]]:
        """Render a frame range in parallel over independent film processes."""
        fmt = args.get("format", "mp4")
        workers = args.get("workers", self.cfg.max_workers)
        if type(workers) is not int or not (1 <= workers <= self.cfg.max_workers):
            raise McpError(
                "VALIDATION_ERROR",
                f"`workers` must be an integer in [1, {self.cfg.max_workers}]",
            )
        resume = args.get("resume", True)
        if not isinstance(resume, bool):
            raise McpError("VALIDATION_ERROR", "`resume` must be a boolean")
        out_arg = args.get("out")
        if out_arg is not None and not isinstance(out_arg, str):
            raise McpError("VALIDATION_ERROR", "`out` must be a path string")
        audio_codec = args.get("audio_codec")
        overrides = resolve_overrides(args)
        enc = self.encoder_settings(fmt, None, audio_codec=audio_codec, out=out_arg)
        project, film, frame_count, _, recipe_hash, cache, settings = self._prepare(
            args.get("project"), enc=enc, overrides=overrides,
            extra_outputs=(out_arg, args.get("audio_out")),
        )
        start = args.get("start_frame", 0)
        end = args.get("end_frame", frame_count - 1)
        if type(start) is not int or type(end) is not int or not (0 <= start <= end < frame_count):
            raise McpError(
                "VALIDATION_ERROR",
                f"`start_frame`/`end_frame` must satisfy 0 <= start <= end < {frame_count}",
            )
        indices = list(range(start, end + 1))
        video_path = self._video_path(cache, fmt, project, out_arg)
        audio_path = self._audio_path(cache, project, args.get("audio_out"), film)
        want_exr = fmt == "exr_sequence" or bool(args.get("exr")) or bool(film.get("exr"))
        manifest_path = cache / "manifest.json"
        poster_png = cache / "poster.png"
        contact_png = cache / "contact_sheet.png"
        if resume and self._cache_valid(cache, fmt, recipe_hash, indices, video_path, manifest_path, poster_png, contact_png, audio_path=audio_path):
            try:
                self.tool_verify_artifact(
                    {"manifest": str(manifest_path), "video_path": str(video_path), "audio_path": str(audio_path) if audio_path else None}
                )
            except McpError:
                pass
            else:
                manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
                payload, imgs = self._render_video_result(project, cache, manifest, video_path, poster_png, contact_png, cached=True)
                farm = dict(manifest.get("farm") or {})
                farm.update({"reused_frames": len(indices), "rendered_frames": 0, "cached": True})
                payload["farm"] = farm
                payload["reused_frames"] = len(indices)
                payload["rendered_frames"] = 0
                return payload, imgs

        streaming = self.should_stream(film, len(indices))
        farm_dir = cache / "farm" / f"{start:06d}-{end:06d}"
        stamp = farm_dir / "farm.json"
        frames_dir = farm_dir / "frames"
        if resume and stamp.is_file():
            try:
                if json.loads(stamp.read_text(encoding="utf-8")).get("recipe_hash") != recipe_hash:
                    shutil.rmtree(farm_dir)
            except (OSError, ValueError):
                shutil.rmtree(farm_dir)
        elif not resume and farm_dir.exists():
            shutil.rmtree(farm_dir)
        frames_dir.mkdir(parents=True, exist_ok=True)
        exr_dir = farm_dir / "exr"
        if want_exr:
            exr_dir.mkdir(parents=True, exist_ok=True)
        film_dir = self.film_render_dir(project, film, settings, cache)
        binary = cache / "film"

        manifest_out = (args.get("manifest_out") is not None) or settings["backend"] != "native-software"
        asset_hashes = self.compute_recipe(
            project, film, [d["path"] for d in validate_asset_descriptors(film, project)],
            enc, settings=settings,
            ignore=output_ignore(project, out_arg, args.get("audio_out"), film=film),
        )[1]
        counters = {"rendered": 0, "reused": 0}

        def cached_result(i: int) -> dict[str, Any] | None:
            if not resume:
                return None
            entry_dir = frames_dir / f"{i:06d}"
            meta_path = entry_dir / "frame_meta.json"
            png_path = entry_dir / "frame.png"
            if not (meta_path.is_file() and png_path.is_file()):
                return None
            try:
                meta = json.loads(meta_path.read_text(encoding="utf-8"))
                png = png_path.read_bytes()
                w, h, raw = png_decode_rgba(png)
                if (meta.get("recipe_hash") == recipe_hash
                        and meta.get("raw_sha256") == sha256_bytes(raw)
                        and len(raw) == film["width"] * film["height"] * 4
                        and meta["stats"]["frame_index"] == i):
                    exr_file = exr_dir / f"{i:06d}.exr" if want_exr else None
                    exr_bytes = exr_file.read_bytes() if exr_file and exr_file.is_file() else None
                    counters["reused"] += 1
                    return {
                        "stats": meta["stats"],
                        "raw": raw,
                        "raw_sha256": meta["raw_sha256"],
                        "png": png,
                        "width": w,
                        "height": h,
                        "exr": exr_bytes,
                        "exr_sha256": sha256_bytes(exr_bytes) if exr_bytes else None,
                        "audio_sha256": meta.get("audio_sha256"),
                        "extra_manifest": meta.get("extra_manifest"),
                    }
            except (OSError, ValueError, KeyError):
                pass
            return None

        def farm_render_one(i: int) -> dict[str, Any]:
            hit = cached_result(i)
            if hit is not None:
                return hit
            res = self.render_frame(
                binary=binary,
                project=project,
                film_dir=film_dir,
                out_dir=frames_dir / f"{i:06d}",
                index=i,
                expected_index=i,
                exr_path=(exr_dir / f"{i:06d}.exr") if want_exr else None,
                audio_path=None if streaming else (
                    audio_path if (i == indices[0] and audio_path) else None),
                manifest_out_path=(frames_dir / f"{i:06d}" / "frame_manifest.json") if manifest_out else None,
                film=film,
                keep_png_file=resume,
                backend=settings["backend"],
                recipe_hash=recipe_hash,
            )
            meta = {
                "recipe_hash": recipe_hash,
                "raw_sha256": res["raw_sha256"],
                "png_sha256": sha256_bytes(res["png"]),
                "stats": res["stats"],
                "audio_sha256": res["audio_sha256"],
                "extra_manifest": res["extra_manifest"],
            }
            (frames_dir / f"{i:06d}" / "frame_meta.json").write_text(canonical_json(meta) + "\n", encoding="utf-8")
            counters["rendered"] += 1
            return res

        if streaming:
            # Bounded batches: frames are hashed and piped to ffmpeg in canonical
            # order, never materialising a 900-frame raw RGBA sequence on disk.
            manifest = self.encode_video_streaming(
                project=project, cache=cache, indices=indices, render_one=farm_render_one,
                fmt=fmt, film=film, video_path=video_path, recipe_hash=recipe_hash,
                enc=enc, settings=settings, asset_hashes=asset_hashes,
                audio_path=audio_path, want_exr=want_exr,
                farm_info={
                    "start_frame": start, "end_frame": end, "workers": workers,
                    "rendered_frames": 0, "reused_frames": 0,
                },
                max_workers=workers,
            )
        else:
            results: dict[int, dict[str, Any]] = {}
            pending: list[int] = []
            for i in indices:
                hit = cached_result(i)
                if hit is not None:
                    results[i] = hit
                else:
                    pending.append(i)
            with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
                futures = {pool.submit(farm_render_one, i): i for i in pending}
                for fut in concurrent.futures.as_completed(futures):
                    i = futures[fut]
                    results[i] = fut.result()
            ordered = [(i, results[i]) for i in indices]
            manifest = self.encode_video(
                project=project, cache=cache, ordered=ordered, fmt=fmt, film=film,
                video_path=video_path, recipe_hash=recipe_hash, enc=enc, settings=settings,
                asset_hashes=asset_hashes, audio_path=audio_path, want_exr=want_exr,
                extra_manifest=results[indices[0]]["extra_manifest"],
                farm_info={
                    "start_frame": start, "end_frame": end, "workers": workers,
                    "rendered_frames": 0, "reused_frames": 0,
                },
            )
        stamp.write_text(canonical_json({"recipe_hash": recipe_hash, "start_frame": start, "end_frame": end}) + "\n", encoding="utf-8")

        farm_info = {
            "start_frame": start,
            "end_frame": end,
            "workers": workers,
            "rendered_frames": counters["rendered"],
            "reused_frames": counters["reused"],
            "streaming": streaming,
        }
        manifest["farm"] = farm_info
        manifest_path.write_text(canonical_json(manifest) + "\n", encoding="utf-8")
        payload, imgs = self._render_video_result(project, cache, manifest, video_path, poster_png, contact_png, cached=False)
        payload["farm"] = farm_info
        payload["rendered_frames"] = farm_info["rendered_frames"]
        payload["reused_frames"] = farm_info["reused_frames"]
        return payload, imgs

    def cpu_reference_frames(self, project: Path, scene_recipe_hash: str, indices: list[int]) -> dict[int, bytes]:
        """Read RGBA8 CPU reference frames for the same scene recipe (read-only).

        Supports streaming manifests (`sequence/<seq:06d>.png`) and farm caches
        (`farm/<range>/frames/<index:06d>/frame.png`). Never mutates the cache.
        """
        scene_cache = project / ".blood3d" / "cache" / scene_recipe_hash
        if not scene_cache.is_dir():
            return {}
        index_to_seq: dict[int, int] = {}
        manifest_path = scene_cache / "manifest.json"
        if not manifest_path.is_file():
            return {}
        try:
            cpu_manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {}
        if (cpu_manifest.get("backend") not in BIT_EXACT_BACKENDS
                or cpu_manifest.get("recipe_hash") != scene_recipe_hash):
            return {}
        for seq_i, f in enumerate(cpu_manifest.get("frames", [])):
            index_to_seq[int(f["index"])] = seq_i
        out: dict[int, bytes] = {}
        for idx in indices:
            candidates: list[Path] = []
            if idx in index_to_seq:
                candidates.append(scene_cache / "sequence" / f"{index_to_seq[idx]:06d}.png")
            candidates.append(scene_cache / "sequence" / f"{idx:06d}.png")
            candidates.extend(sorted(scene_cache.glob(f"farm/*/frames/{idx:06d}/frame.png")))
            for cand in candidates:
                if cand.is_file():
                    try:
                        data = cand.read_bytes()
                        out[idx] = png_decode_rgba(data)[2] if data.startswith(b"\x89PNG") else data
                        break
                    except (OSError, ValueError):
                        continue
        return out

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

        backend = manifest.get("backend", BACKEND)
        policy = policy_for_backend(backend)
        manifest_v2 = manifest.get("manifest_v2")
        if manifest_v2 is not None:
            if not isinstance(manifest_v2, dict):
                raise McpError("VERIFY_FAILED", "corrupt manifest: manifest_v2 must be an object")
            for key in ("video_sha256", "backend", "policy"):
                if key in manifest_v2 and manifest_v2[key] != manifest.get(key):
                    raise McpError(
                        "VERIFY_FAILED",
                        f"corrupt manifest: manifest_v2.{key} disagrees with manifest",
                        extra={"mismatches": [{"field": key, "manifest_v2": manifest_v2[key], "manifest": manifest.get(key)}]},
                    )
            if policy["level"] != policy_for_backend(manifest_v2.get("backend", backend))["level"]:
                raise McpError("VERIFY_FAILED", "corrupt manifest: verification policy disagrees with backend",
                               extra={"mismatches": [{"field": "policy", "expected": policy["level"]}]})
            if manifest_v2.get("audio_sha256") != manifest.get("audio_sha256"):
                raise McpError("VERIFY_FAILED", "corrupt manifest: audio_sha256 disagrees with manifest_v2",
                               extra={"mismatches": [{"field": "audio_sha256"}]})

        try:
            disk_film, assets, _ = validate_film(project, self.cfg)
            # El manifiesto guarda `film` normalizado con los overrides de backend/quality;
            # recomputar la receta con `disk_film` fabricaría un recipe mismatch falso.
            film = manifest.get("film") or disk_film
            check_determinism_policy(project / "scene.blood")
            enc = {
                "encoder": manifest["encoder"],
                "selected_shots": manifest.get("selected_shots"),
            }
            settings = validate_v2_settings(film, project)
            for key in ("quality", "backend", "samples_spp", "ssaa", "post"):
                if key in manifest:
                    settings[key] = manifest[key]
                if manifest_v2 and key in manifest_v2 and manifest_v2[key] != manifest.get(key):
                    raise McpError(
                        "VERIFY_FAILED",
                        f"corrupt manifest: manifest_v2.{key} disagrees with manifest",
                        extra={"mismatches": [{"field": key, "manifest_v2": manifest_v2[key], "manifest": manifest.get(key)}]},
                    )
            ignore = set(manifest_v2.get("generated_outputs", [])) if isinstance(manifest_v2, dict) else set()
            recipe_hash, _ = self.compute_recipe(project, film, assets, enc, settings=settings, ignore=ignore)
            if recipe_hash != manifest["recipe_hash"]:
                raise McpError(
                    "VERIFY_FAILED",
                    "recipe mismatch: project files or encoder settings changed since the manifest was created",
                )
        except McpError as exc:
            if exc.code == "VERIFY_FAILED":
                raise
            raise McpError("VERIFY_FAILED", f"invalid project for manifest: {exc.message}") from exc

        cache = self.ensure_compiled(project, recipe_hash, backend=backend)
        fmt = manifest["encoder"]["format"]
        video_arg = args.get("video_path")
        if video_arg:
            video_path = Path(video_arg)
        elif manifest.get("video_path") and (self._video_path(cache, fmt, project, None)).exists() is False:
            video_path = Path(manifest["video_path"])
            if not video_path.is_absolute():
                video_path = (self.cfg.workspace / video_path).resolve()
        else:
            video_path = self._video_path(cache, fmt, project, None)
        audio_arg = args.get("audio_path")
        audio_path = Path(audio_arg) if audio_arg else None
        if audio_path is None and manifest.get("audio_sha256"):
            declared = manifest_v2.get("audio_path") if isinstance(manifest_v2, dict) else None
            audio_path = Path(declared) if declared and Path(declared).is_file() else (cache / "audio.wav")
        sample = list(range(len(frames))) if full else sorted({0, len(frames) // 2, len(frames) - 1})
        mismatches: list[dict[str, Any]] = []
        metrics: list[dict[str, Any]] = []
        verify_dir = cache / "verify"
        if verify_dir.exists():
            shutil.rmtree(verify_dir)
        bit_exact = policy["level"] == "bit-exact"
        golden_path = args.get("golden") or (manifest_v2.get("golden") if isinstance(manifest_v2, dict) else None)
        golden_dir: Path | None = None
        golden_single: bytes | None = None
        if golden_path:
            gp = Path(golden_path)
            if not gp.is_absolute():
                gp = self.cfg.workspace / gp
            if gp.is_dir():
                golden_dir = gp
            elif gp.is_file():
                try:
                    data = gp.read_bytes()
                    golden_single = png_decode_rgba(data)[2] if data.startswith(b"\x89PNG") else data
                except ValueError as exc:
                    mismatches.append({"field": "golden", "error": str(exc)})
            else:
                mismatches.append({"field": "golden", "error": f"missing golden reference {gp}"})

        def golden_for(index: int) -> bytes | None:
            if golden_single is not None:
                return golden_single
            if golden_dir is None:
                return None
            for name in (f"{index:06d}.rgba", f"{index:06d}.png"):
                cand = golden_dir / name
                if cand.is_file():
                    data = cand.read_bytes()
                    return png_decode_rgba(data)[2] if data.startswith(b"\x89PNG") else data
            return None

        settings_from_file = json.loads((project / "film.json").read_text(encoding="utf-8"))
        film_dir = self.film_render_dir(project, settings_from_file, settings, cache)
        # gpu-perceptual: auto-discover CPU reference frames produced with the
        # same scene recipe hash (film.json with its declared CPU backend).
        scene_recipe_hash: str | None = None
        cpu_refs: dict[int, bytes] = {}
        if policy["level"] == "gpu-perceptual":
            try:
                scene_settings = validate_v2_settings(settings_from_file, project)
                scene_enc = {"encoder": manifest["encoder"], "selected_shots": manifest.get("selected_shots")}
                candidates = sorted((project / ".blood3d" / "cache").glob("*/manifest.json"))
                for cand in candidates:
                    try:
                        cpu_manifest = json.loads(cand.read_text(encoding="utf-8"))
                    except (OSError, ValueError):
                        continue
                    if cpu_manifest.get("backend") not in BIT_EXACT_BACKENDS:
                        continue
                    cpu_ignore = set((cpu_manifest.get("manifest_v2") or {}).get("generated_outputs", []))
                    h = self.compute_recipe(
                        project, settings_from_file, assets, scene_enc, settings=scene_settings,
                        ignore=cpu_ignore,
                    )[0]
                    if h == cpu_manifest.get("recipe_hash"):
                        scene_recipe_hash = h
                        cpu_refs = self.cpu_reference_frames(project, h, sample)
                        break
            except McpError:
                pass
            # A GPU error declared at manifest level is a hard rejection.
            if isinstance(manifest_v2, dict) and manifest_v2.get("gpu_error"):
                mismatches.append({"field": "gpu_error", "actual": manifest_v2["gpu_error"]})
        for i in sample:
            entry = frames[i]
            try:
                res = self.render_frame(
                    binary=cache / "film",
                    project=project,
                    film_dir=film_dir,
                    out_dir=verify_dir / f"{i:06d}",
                    index=entry["index"],
                    expected_index=entry["index"],
                    manifest_out_path=verify_dir / f"{i:06d}" / "frame_manifest.json",
                    film=settings_from_file,
                    backend=backend,
                    recipe_hash=recipe_hash,
                )
                stats = res["stats"]
                if bit_exact:
                    if stats["pixel_blake3"] != entry["pixel_blake3"]:
                        mismatches.append({"index": entry["index"], "field": "pixel_blake3", "expected": entry["pixel_blake3"], "actual": stats["pixel_blake3"]})
                    if res["raw_sha256"] != entry["raw_sha256"]:
                        mismatches.append({"index": entry["index"], "field": "raw_sha256", "expected": entry["raw_sha256"], "actual": res["raw_sha256"]})
                else:
                    # gpu-perceptual: no byte comparison against the CPU/manifest hash,
                    # but reject GPU errors and missing adapter / unlit frames.
                    meta = entry.get("render_meta") if isinstance(entry.get("render_meta"), dict) else {}
                    err = (stats.get("gpu_error") or (res.get("extra_manifest") or {}).get("gpu_error")
                           or meta.get("gpu_error") or (manifest_v2 or {}).get("gpu_error"))
                    if err:
                        mismatches.append({"index": entry["index"], "field": "gpu_error", "actual": err})
                    adapter = None
                    if isinstance(manifest_v2, dict) and "adapter" in manifest_v2:
                        adapter = manifest_v2["adapter"]
                    else:
                        adapter = stats.get("adapter") or (res.get("extra_manifest") or {}).get("adapter") or meta.get("adapter")
                    if not adapter:
                        mismatches.append({"index": entry["index"], "field": "adapter", "error": "GPU adapter not declared in manifest or stats"})
                    lit = stats.get("lit_pixels")
                    if lit is None:
                        lit = sum(1 for k in range(0, len(res["raw"]), 4) if max(res["raw"][k : k + 3]) > 8)
                    if lit <= 0:
                        mismatches.append({"index": entry["index"], "field": "lit_pixels", "actual": lit, "error": "frame has no lit pixels"})
                    elif (meta.get("lit_pixels") is not None
                          and lit < meta["lit_pixels"] * (1.0 - GPU_TOLERANCES["lit_pixels_fraction"])):
                        mismatches.append({"index": entry["index"], "field": "lit_pixels", "expected": meta["lit_pixels"], "actual": lit})
                    golden_raw = golden_for(entry["index"]) or cpu_refs.get(entry["index"])
                    golden_src = "explicit_golden" if golden_for(entry["index"]) is not None else (
                        "cpu_reference" if entry["index"] in cpu_refs else None)
                    if golden_raw is not None:
                        if len(golden_raw) != len(res["raw"]):
                            mismatches.append({"index": entry["index"], "field": "golden", "error": "golden size mismatch"})
                        else:
                            m = psnr_ssim(res["raw"], golden_raw)
                            if golden_src:
                                m["source"] = golden_src
                            if golden_src == "cpu_reference":
                                m["reference_recipe_hash"] = scene_recipe_hash
                            metrics.append(m)
                            if m["psnr_db"] < policy["tolerance"]["psnr_db"] or m["ssim"] < policy["tolerance"]["ssim"]:
                                mismatches.append({
                                    "index": entry["index"], "field": "perceptual_tolerance",
                                    "cause": (f"PSNR {m['psnr_db']} dB < {policy['tolerance']['psnr_db']} dB "
                                              f"or SSIM {m['ssim']} < {policy['tolerance']['ssim']} "
                                              f"against {golden_src}"),
                                    "metrics": m, "tolerance": policy["tolerance"],
                                })
            except McpError as exc:
                mismatches.append({"index": entry["index"], "field": "render", "error": exc.message})

        # Also detect tampering with the cached rendered frames on disk.
        seq_dir = cache / "sequence"
        for seq_i, entry in enumerate(frames):
            cached_raw = seq_dir / f"{seq_i:06d}.rgba"
            if cached_raw.is_file():
                actual_raw_sha = sha256_file(cached_raw)
                if actual_raw_sha != entry["raw_sha256"]:
                    mismatches.append({"index": entry["index"], "field": "cached_frame_raw_sha256",
                                       "expected": entry["raw_sha256"], "actual": actual_raw_sha})
            else:
                cached_png = seq_dir / f"{seq_i:06d}.png"
                if cached_png.is_file():
                    try:
                        actual_raw_sha = sha256_bytes(png_decode_rgba(cached_png.read_bytes())[2])
                    except (OSError, ValueError) as exc:
                        mismatches.append({"index": entry["index"], "field": "cached_frame_png_sha256",
                                           "error": str(exc)})
                    else:
                        if actual_raw_sha != entry["raw_sha256"]:
                            mismatches.append({"index": entry["index"], "field": "cached_frame_raw_sha256",
                                               "expected": entry["raw_sha256"], "actual": actual_raw_sha})
            if "exr_sha256" in entry:
                cached_exr = seq_dir / f"{seq_i:06d}.exr"
                if not cached_exr.is_file():
                    mismatches.append({"index": entry["index"], "field": "cached_frame_exr_sha256", "error": "missing EXR frame"})
                elif sha256_file(cached_exr) != entry["exr_sha256"]:
                    mismatches.append({"index": entry["index"], "field": "cached_frame_exr_sha256",
                                       "expected": entry["exr_sha256"], "actual": sha256_file(cached_exr)})
        poster_png = cache / "poster.png"
        if poster_png.is_file() and "sha256" in manifest["poster"] and sha256_file(poster_png) != manifest["poster"]["sha256"]:
            mismatches.append({"field": "poster_sha256", "expected": manifest["poster"]["sha256"], "actual": sha256_file(poster_png)})
        contact_png = cache / "contact_sheet.png"
        if contact_png.is_file() and isinstance(manifest.get("contact_sheet"), dict) and "sha256" in manifest["contact_sheet"]:
            if sha256_file(contact_png) != manifest["contact_sheet"]["sha256"]:
                mismatches.append({"field": "contact_sheet_sha256", "expected": manifest["contact_sheet"]["sha256"], "actual": sha256_file(contact_png)})

        if not video_path.exists():
            mismatches.append({"field": "video", "error": f"missing artifact {video_path}"})
        else:
            actual_video = self._hash_video(video_path, fmt)
            if actual_video != manifest["video_sha256"]:
                mismatches.append({"field": "video_sha256", "expected": manifest["video_sha256"], "actual": actual_video})
        if manifest.get("audio_sha256") is not None:
            if audio_path is None or not audio_path.is_file():
                mismatches.append({"field": "audio_sha256", "error": f"missing audio artifact {audio_path}"})
            elif sha256_file(audio_path) != manifest["audio_sha256"]:
                mismatches.append({"field": "audio_sha256", "expected": manifest["audio_sha256"], "actual": sha256_file(audio_path)})

        result = {
            "ok": not mismatches,
            "checked_frames": sample,
            "mismatches": mismatches,
            "recipe_hash": recipe_hash,
            "backend": backend,
            "policy": policy["level"],
            "tolerance": policy["tolerance"],
        }
        if metrics:
            result["metrics"] = metrics
        if scene_recipe_hash:
            result["cpu_reference_recipe_hash"] = scene_recipe_hash
            result["cpu_reference_checked"] = sorted(cpu_refs)
        if golden_path:
            result["golden"] = str(golden_path)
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
        quality = {"type": "string", "enum": list(QUALITIES), "description": "Render quality preset (default from film.json)"}
        backend = {"type": "string", "enum": list(BACKENDS), "description": "Render backend (default from film.json)"}
        spp = {"type": "integer", "description": "Samples per pixel override (1..1024)"}
        ssaa = {"type": "integer", "description": "Supersampling factor per axis override (1..4, CPU backends only)", "minimum": SSAA_MIN, "maximum": SSAA_MAX}
        post = {"type": "string", "enum": list(POST_PRESETS), "description": "Post-processing preset (default from film.json)"}
        tools = [
            tool("engine_info", "Report engine, toolchain and ffmpeg versions, backend, guarantees, limits and capabilities_v2.", {}),
            tool("project_create", "Create a new deterministic video project from a template.", {
                "name": {"type": "string", "description": "Project name ([A-Za-z0-9][A-Za-z0-9_-]*)"},
                "template": {"type": "string", "enum": ["minimal", "pbr-showcase", "character"], "description": "Template name (default: minimal)", "default": "minimal"},
            }, ["name"]),
            tool("project_validate", "Validate film.json (v1+v2), determinism policy and compile without rendering.", {"project": p}, ["project"]),
            tool("preview_frame", "Render one PNG frame with optional v2 settings and return deterministic hashes.", {
                "project": p,
                "frame": {"type": "integer", "description": "Frame index (alternative to time_s)"},
                "time_s": {"type": "number", "description": "Time in seconds (alternative to frame)"},
                "scale": {"type": "number", "description": "Resolution scale; 1 guarantees hashes comparable with final video", "default": 1},
                "quality": quality,
                "backend": backend,
                "spp": spp,
                "ssaa": ssaa,
                "post": post,
            }, ["project"]),
            tool("preview_storyboard", "Render a contact sheet of timestamps using only stdlib PNG encoding.", {
                "project": p,
                "times_s": {"type": "array", "items": {"type": "number"}},
                "cols": {"type": "integer", "description": "Contact sheet columns", "default": 3},
                "quality": quality,
                "backend": backend,
                "spp": spp,
                "ssaa": ssaa,
                "post": post,
            }, ["project"]),
            tool("render_video", "Render frames, encode deterministically (MP4/WebM/PNG/EXR + optional WAV audio) and write a verifiable manifest.", {
                "project": p,
                "format": {"type": "string", "enum": list(V2_FORMATS), "default": "mp4"},
                "shots": {"type": "array", "items": {"type": "string"}, "description": "Optional shot ids to render"},
                "out": {"type": "string", "description": "Optional output path (relative to project)"},
                "audio_out": {"type": "string", "description": "Optional WAV audio output path"},
                "audio_codec": {"type": "string", "enum": ["aac", "pcm_s16le", "libopus"]},
                "exr": {"type": ["boolean", "string"], "description": "Emit EXR frames through --exr-out"},
                "quality": quality,
                "backend": backend,
                "spp": spp,
                "ssaa": ssaa,
                "post": post,
            }, ["project"]),
            tool("verify_artifact", "Verify frames, video, audio and manifest under the backend's determinism policy.", {
                "manifest": {"type": "string", "description": "Path to manifest.json (or a manifest object)"},
                "project": p,
                "full": {"type": "boolean", "description": "Verify every frame instead of a sample", "default": False},
                "video_path": {"type": "string", "description": "Override the video artifact path"},
                "audio_path": {"type": "string", "description": "Override the audio artifact path"},
                "golden": {"type": "string", "description": "Optional reference PNG/RAW for GPU perceptual tolerance"},
            }, ["manifest"]),
            tool("project_assets", "Inspect declared assets with sizes, SHA-256 and project confinement.", {
                "project": p,
                "asset": {"type": "string", "description": "Optional asset path, id or name filter"},
            }, ["project"]),
            tool("render_farm", "Render a frame range in parallel over independent film processes, resume from cache and assemble a manifest.", {
                "project": p,
                "start_frame": {"type": "integer", "description": "First frame index (inclusive, default 0)"},
                "end_frame": {"type": "integer", "description": "Last frame index (inclusive, default frame_count-1)"},
                "workers": {"type": "integer", "description": "Parallel worker processes"},
                "resume": {"type": "boolean", "description": "Reuse cached valid frames", "default": True},
                "format": {"type": "string", "enum": list(V2_FORMATS), "default": "mp4"},
                "out": {"type": "string"},
                "audio_out": {"type": "string"},
                "audio_codec": {"type": "string", "enum": ["aac", "pcm_s16le", "libopus"]},
                "exr": {"type": ["boolean", "string"]},
                "quality": quality,
                "backend": backend,
                "spp": spp,
                "ssaa": ssaa,
                "post": post,
            }, ["project"]),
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
            {"uri": "blood3d://mcp/capabilities", "name": "capabilities", "mimeType": "application/json",
             "description": "v2 backends, qualities, presets, formats and verification policy"},
            {"uri": "blood3d://mcp/templates", "name": "templates", "mimeType": "application/json",
             "description": "Available project templates (minimal, pbr-showcase, character)"},
        ]
        return {"resources": resources}

    def resources_read(self, uri: str) -> dict[str, Any]:
        if not isinstance(uri, str) or not uri.startswith("blood3d://"):
            raise McpError("VALIDATION_ERROR", f"unsupported resource URI: {uri}")
        path = uri[len("blood3d://"):]
        if path == "mcp/film-schema":
            text = FILM_SCHEMA_DOC
            mime = "text/plain"
        elif path == "mcp/capabilities":
            text = canonical_json(capabilities_v2())
            mime = "application/json"
        elif path == "mcp/templates":
            templates: list[dict[str, Any]] = []
            if self.cfg.templates.is_dir():
                for tpl in sorted(self.cfg.templates.iterdir()):
                    if not tpl.is_dir():
                        continue
                    entry: dict[str, Any] = {
                        "name": tpl.name,
                        "path": str(tpl),
                        "files": sorted(f.relative_to(tpl).as_posix() for f in tpl.rglob("*") if f.is_file()),
                    }
                    film_file = tpl / "film.json"
                    if film_file.is_file():
                        try:
                            entry["film"] = json.loads(film_file.read_text(encoding="utf-8"))
                        except ValueError:
                            entry["film_error"] = "malformed film.json"
                    templates.append(entry)
            text = canonical_json({"templates": templates})
            mime = "application/json"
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
    try:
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
    finally:
        server.close()


def main() -> int:
    args = sys.argv[1:]
    root = Path(__file__).resolve().parents[2]
    if args == ["--emit-shaders"]:
        target = root / "bench" / "browser" / "shaders.js"
        expected = generate_shaders_js(root)
        if not target.is_file() or target.read_text(encoding="utf-8") != expected:
            target.write_text(expected, encoding="utf-8")
            print(f"wrote {target}", file=sys.stderr)
        return 0
    if args == ["--check-shaders"]:
        errors = check_shaders_single_source(root)
        for err in errors:
            print(err, file=sys.stderr)
        if errors:
            return 1
        print("ok: shaders.js matches Blood literals; no inline shader copies")
        return 0
    if args:
        print("usage: blood3d_mcp.py [--emit-shaders|--check-shaders]", file=sys.stderr)
        return 2
    serve()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
