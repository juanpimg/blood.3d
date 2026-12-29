"""cherry3d-mcp: Frozen v2 vocabulary, protocol constants and structured MCP errors.
"""

from __future__ import annotations

from typing import Any
from pathlib import Path


# Paths are derived from this module (tools/mcp/cherry3d_mcp_lib/constants.py)
MCP_DIR = Path(__file__).resolve().parents[1]
SOURCE_ROOT = Path(__file__).resolve().parents[3]

SERVER_NAME = "cherry3d-mcp"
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
    "cherry3d://docs/llms.txt",
    "cherry3d://mcp/film-schema",
    "cherry3d://mcp/examples/sample",
)
V2_RESOURCE_URIS = (
    "cherry3d://mcp/capabilities",
    "cherry3d://mcp/templates",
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
    "glsl_pbr_vs": ("pkg/cherry3d/host.web/gl/pbr.blood", "GLSL_PBR_VS"),
    "glsl_shadow_fs": ("pkg/cherry3d/host.web/gl/pbr.blood", "GLSL_SHADOW_FS"),
    "glsl_pbr_fs": ("pkg/cherry3d/host.web/gl/pbr.blood", "GLSL_PBR_FS"),
    "glsl_post_vs": ("pkg/cherry3d/host.web/gl/pbr.blood", "GLSL_POST_VS"),
    "glsl_post_fs": ("pkg/cherry3d/host.web/gl/pbr.blood", "GLSL_POST_FS"),
    "wgsl_pbr_vs": ("pkg/cherry3d/host.web.wgpu/pbr_wgsl.blood", "WGSL_PBR_VS"),
    "wgsl_pbr_fs": ("pkg/cherry3d/host.web.wgpu/pbr_wgsl.blood", "WGSL_PBR_FS"),
    "wgsl_shadow_vs": ("pkg/cherry3d/host.web.wgpu/pbr_wgsl.blood", "WGSL_SHADOW_VS"),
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
// GENERATED from pkg/cherry3d/host.web/gl/pbr.blood and
// pkg/cherry3d/host.web.wgpu/pbr_wgsl.blood -- DO NOT EDIT.
// Regenerate: python3 tools/mcp/cherry3d_mcp.py --emit-shaders
// Verify:     python3 tools/mcp/cherry3d_mcp.py --check-shaders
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
# Mirror of `QualityPreset.spp` in pkg/cherry3d/render/options.blood (canonical).
# QualityAndResolutionSingleSourceTests rejects any divergence with the Blood source.
DEFAULT_SPP_BY_QUALITY = {"draft": 1, "preview": 4, "final": 16, "film": 64}
# Mirror of `color_pipeline_for_post` exposure in pkg/cherry3d/video/assets.blood.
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
# cherry.3d film.json schema (v1 + v2)

A video project directory contains `film.json`, `scene.blood` and
`package.blood`. Format, timeline and (optionally) render settings live in
`film.json`; all visuals are Blood code in `scene.blood` using
`cherry3d.video.run(shoot)` (v1) or `cherry3d.video.run_v2(shoot)` (v2).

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
  `film.json` keys, then CLI/MCP overrides. Mirrors `cherry3d.video.resolve_plan_v2`
  and `cherry3d.render.QualityPreset.spp`.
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
