"""cherry3d-mcp: Determinism policy, diagnostic parsing and backend capability descriptors.
"""

from __future__ import annotations

from typing import Any
from pathlib import Path
import re
from .constants import BACKENDS, BIT_EXACT_BACKENDS, DEFAULT_SPP_BY_QUALITY, GPU_TOLERANCES, LEVEL_BY_BACKEND, McpError, POST_PRESETS, QUALITIES, SSAA_MAX, SSAA_MIN, V2_CLI_FLAGS, V2_FORMATS, V2_OPTIONAL_FILM_KEYS, V2_RESOURCE_URIS, V2_TOOL_NAMES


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
                    "read declared assets through cherry3d.video, not direct host I/O.",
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
                      "bench/browser/wgpu-host.js + pkg/cherry3d/host.web.wgpu/pbr_wgsl.blood (L8b WGSL_PBR_VS/FS)"],
            "frame_protocol": ["frame_index", "time_s", "width", "height", "pixel_blake3",
                               "raw_sha256", "lit_pixels", "gpu_ms", "adapter", "gpu_error"],
            "chrome_env": ["CHERRY3D_MCP_CHROME", "CHERRY3D_MCP_GPU_FLAGS"],
            "auto_cpu_reference": "same scene recipe_hash under <project>/.cherry3d/cache/<hash>/",
        },
    }
