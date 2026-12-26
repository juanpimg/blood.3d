"""blood3d-mcp: stdio JSON-RPC serving loop and CLI entrypoint (--emit-shaders, --check-shaders).
"""

from __future__ import annotations

from typing import Any
import json
import sys
from .config import Config
from .constants import SOURCE_ROOT
from .server_core import Server
from .shaders import check_shaders_single_source, generate_shaders_js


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


def serve(
    stdin: Any = None,
    stdout: Any = None,
    cfg: Config | None = None,
    *,
    server_cls: type[Server] | None = None,
) -> None:
    inp = stdin if stdin is not None else sys.stdin.buffer
    out = stdout if stdout is not None else sys.stdout.buffer
    server = (server_cls or Server)(cfg or Config())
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
    root = SOURCE_ROOT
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
