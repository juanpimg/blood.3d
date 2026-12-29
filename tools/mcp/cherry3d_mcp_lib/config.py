"""cherry3d-mcp: Workspace confinement and environment-driven configuration.
"""

from __future__ import annotations

from typing import Any
from pathlib import Path
import os
from .constants import DEFAULT_CHROME, DEFAULT_COMPILE_TIMEOUT_S, DEFAULT_FRAME_TIMEOUT_S, DEFAULT_GPU_FLAGS, DEFAULT_MAX_FRAMES, DEFAULT_MAX_HEIGHT, DEFAULT_MAX_WIDTH, DEFAULT_MAX_WORKERS, DEFAULT_STREAM_BATCH_SIZE, DEFAULT_STREAM_THRESHOLD_BYTES, MCP_DIR, SOURCE_ROOT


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
        self.workspace = (workspace or Path(os.environ.get("CHERRY3D_MCP_WORKSPACE", os.getcwd()))).resolve()
        self.blood = blood or os.environ.get("BLOOD", str(Path.home() / ".blood/bin/blood"))
        self.ffmpeg = ffmpeg or os.environ.get("CHERRY3D_MCP_FFMPEG", "ffmpeg")
        self.max_width = int(os.environ.get("CHERRY3D_MCP_MAX_WIDTH", max_width))
        self.max_height = int(os.environ.get("CHERRY3D_MCP_MAX_HEIGHT", max_height))
        self.max_frames = int(os.environ.get("CHERRY3D_MCP_MAX_FRAMES", max_frames))
        self.compile_timeout_s = float(os.environ.get("CHERRY3D_MCP_COMPILE_TIMEOUT_S", compile_timeout_s))
        self.frame_timeout_s = float(os.environ.get("CHERRY3D_MCP_FRAME_TIMEOUT_S", frame_timeout_s))
        self.max_workers = max(1, int(os.environ.get("CHERRY3D_MCP_MAX_WORKERS", max_workers)))
        self.engine_version = engine_version or os.environ.get(
            "CHERRY3D_MCP_ENGINE_VERSION", "0.1.0"
        )
        self.stream_threshold_bytes = max(
            0, int(os.environ.get("CHERRY3D_MCP_STREAM_THRESHOLD_BYTES", stream_threshold_bytes))
        )
        self.stream_batch_size = max(
            1, int(os.environ.get("CHERRY3D_MCP_STREAM_BATCH", stream_batch_size))
        )
        self.chrome = chrome or os.environ.get("CHERRY3D_MCP_CHROME", DEFAULT_CHROME)
        raw_flags = os.environ.get("CHERRY3D_MCP_GPU_FLAGS")
        self.gpu_flags = list(gpu_flags) if gpu_flags is not None else (
            list(DEFAULT_GPU_FLAGS) if raw_flags is None else raw_flags.split()
        )
        self.source_root = SOURCE_ROOT
        self.browser_dir = (self.workspace / "bench" / "browser")
        if not (self.browser_dir / "showcase-gpu.html").is_file():
            self.browser_dir = self.source_root / "bench" / "browser"
        self.templates = MCP_DIR / "templates"

    def limits(self) -> dict[str, Any]:
        return {
            "max_resolution": {"width": self.max_width, "height": self.max_height},
            "max_frames": self.max_frames,
            "compile_timeout_s": self.compile_timeout_s,
            "frame_timeout_s": self.frame_timeout_s,
            "stream_threshold_bytes": self.stream_threshold_bytes,
            "stream_batch_size": self.stream_batch_size,
        }
