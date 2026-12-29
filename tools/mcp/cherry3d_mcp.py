#!/usr/bin/env python3
"""cherry3d-mcp: deterministic video MCP server for cherry.3d (v2).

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

Implementation lives in `cherry3d_mcp_lib/`; this entrypoint re-exports the
stable surface used by tests and external callers.

Environment:
    CHERRY3D_MCP_WORKSPACE   workspace root (default: current working directory)
    BLOOD                   blood binary (default: ~/.blood/bin/blood)
    CHERRY3D_MCP_FFMPEG      ffmpeg binary (default: ffmpeg)
    CHERRY3D_MCP_ENGINE_VERSION  engine version string for recipe hashing
"""

from __future__ import annotations

import sys
from pathlib import Path

if __package__:
    from . import cherry3d_mcp_lib as _lib
else:
    _here = str(Path(__file__).resolve().parent)
    if _here not in sys.path:
        sys.path.insert(0, _here)
    import cherry3d_mcp_lib as _lib

for _name in _lib.__all__:
    globals()[_name] = getattr(_lib, _name)


def serve(stdin=None, stdout=None, cfg=None) -> None:
    """Serve stdio JSON-RPC; resolve `Server` here so tests can patch it."""
    return _lib.serve(stdin, stdout, cfg, server_cls=Server)


if __name__ == "__main__":
    raise SystemExit(_lib.main())
