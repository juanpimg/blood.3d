"""cherry3d-mcp library: modular implementation of the deterministic video MCP server.

Public symbols are re-exported here so both ``cherry3d_mcp.py`` and test suites can
import a single stable surface regardless of the internal module layout.

Layout:
    constants / config / image / policy / film / shaders   pure helpers & invariants
    gpu_harness                                           single live Chrome bridge
    server_core + server_{projects,video,encode,farm,verify,rpc}
                                                          Server composed from mixins
    cli                                                   stdio loop & CLI flags
"""

from .constants import (
    ASSET_KINDS, BACKEND, BACKENDS, BINARY_TEMPLATE_SUFFIXES, BIT_EXACT_BACKENDS,
    DEFAULT_BACKEND, DEFAULT_CHROME, DEFAULT_COMPILE_TIMEOUT_S,
    DEFAULT_EXPOSURE_BY_POST, DEFAULT_FRAME_TIMEOUT_S, DEFAULT_GPU_FLAGS,
    DEFAULT_MAX_FRAMES, DEFAULT_MAX_HEIGHT, DEFAULT_MAX_WIDTH, DEFAULT_MAX_WORKERS,
    DEFAULT_POST, DEFAULT_QUALITY, DEFAULT_SPP_BY_QUALITY, DEFAULT_SSAA,
    DEFAULT_STREAM_BATCH_SIZE, DEFAULT_STREAM_THRESHOLD_BYTES, FILM_SCHEMA_DOC,
    GPU_BACKENDS, GPU_SHADER_LITERALS, GPU_TOLERANCES,
    LEVEL_BY_BACKEND, MCP_DIR, OVERLAY_KINDS, POST_PRESETS, PROTOCOL_VERSION,
    QUALITIES, SERVER_NAME, SERVER_VERSION, SHADER_JS_EXPORTS, SHADERS_JS_HEADER,
    SOURCE_ROOT, SSAA_MAX, SSAA_MIN, TOOL_NAMES, V1_RESOURCE_URIS, V1_TOOL_NAMES,
    V2_CLI_FLAGS, V2_FORMATS, V2_ONLY_FILM_KEYS, V2_OPTIONAL_FILM_KEYS,
    V2_RESOURCE_URIS, V2_TOOL_NAMES, McpError,
)
from .config import Config
from .image import (
    _half_bits, canonical_json, compose_contact_sheet, png_chunk, png_decode_rgba,
    png_encode_rgba, psnr_ssim, sha256_bytes, sha256_file, sha256_files,
    write_exr_rgba,
)
from .policy import (
    FORBIDDEN_POLICY, capabilities_v2, check_determinism_policy,
    parse_compile_diagnostics, policy_for_backend,
    strip_blood_comments_and_strings,
)
from .film import (
    output_ignore, resolve_effective_settings, resolve_in_project,
    resolve_overrides, resolve_project_path, validate_asset_descriptors,
    validate_audio, validate_film, validate_overlays, validate_v2_settings,
)
from .shaders import (
    check_shaders_single_source, extract_all_shaders, extract_blood_str_const,
    generate_shaders_js,
)
from .gpu_harness import GpuHarnessSession
from .server_core import Server
from .server_projects import ServerProjectsMixin
from .server_video import ServerVideoMixin
from .server_encode import ServerEncodeMixin
from .server_farm import ServerFarmMixin
from .server_verify import ServerVerifyMixin
from .server_rpc import ServerRpcMixin
from .cli import _read_messages, main, serve

__all__ = [
    "MCP_DIR", "SOURCE_ROOT",
    "SERVER_NAME", "SERVER_VERSION", "PROTOCOL_VERSION", "BACKEND",
    "DEFAULT_MAX_WIDTH", "DEFAULT_MAX_HEIGHT", "DEFAULT_MAX_FRAMES",
    "DEFAULT_COMPILE_TIMEOUT_S", "DEFAULT_FRAME_TIMEOUT_S", "DEFAULT_MAX_WORKERS",
    "DEFAULT_STREAM_THRESHOLD_BYTES", "DEFAULT_STREAM_BATCH_SIZE",
    "V1_TOOL_NAMES", "V2_TOOL_NAMES", "TOOL_NAMES",
    "V1_RESOURCE_URIS", "V2_RESOURCE_URIS",
    "QUALITIES", "BACKENDS", "POST_PRESETS", "V2_FORMATS",
    "BIT_EXACT_BACKENDS", "GPU_BACKENDS", "DEFAULT_CHROME", "DEFAULT_GPU_FLAGS",
    "GPU_SHADER_LITERALS", "SHADER_JS_EXPORTS", "SHADERS_JS_HEADER",
    "LEVEL_BY_BACKEND", "DEFAULT_SPP_BY_QUALITY", "DEFAULT_EXPOSURE_BY_POST",
    "DEFAULT_QUALITY", "DEFAULT_BACKEND", "DEFAULT_POST", "DEFAULT_SSAA",
    "GPU_TOLERANCES", "V2_OPTIONAL_FILM_KEYS", "V2_ONLY_FILM_KEYS", "V2_CLI_FLAGS",
    "SSAA_MIN", "SSAA_MAX", "ASSET_KINDS", "OVERLAY_KINDS",
    "BINARY_TEMPLATE_SUFFIXES", "FILM_SCHEMA_DOC", "FORBIDDEN_POLICY",
    "McpError", "Config", "canonical_json", "sha256_bytes", "sha256_file",
    "sha256_files", "png_chunk", "png_encode_rgba", "png_decode_rgba",
    "_half_bits", "write_exr_rgba", "psnr_ssim", "compose_contact_sheet",
    "parse_compile_diagnostics", "strip_blood_comments_and_strings",
    "check_determinism_policy", "policy_for_backend", "capabilities_v2",
    "resolve_project_path", "resolve_in_project", "validate_asset_descriptors",
    "validate_overlays", "validate_audio", "resolve_effective_settings",
    "validate_v2_settings", "resolve_overrides", "validate_film", "output_ignore",
    "extract_blood_str_const", "extract_all_shaders", "generate_shaders_js",
    "check_shaders_single_source", "GpuHarnessSession", "Server",
    "ServerProjectsMixin", "ServerVideoMixin", "ServerEncodeMixin",
    "ServerFarmMixin", "ServerVerifyMixin", "ServerRpcMixin",
    "_read_messages", "serve", "main",
]
