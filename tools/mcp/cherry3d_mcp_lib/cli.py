"""cherry3d-mcp: stdio JSON-RPC loop, one-shot `--call` and shader CLI flags."""

from __future__ import annotations

from typing import Any
from pathlib import Path
import json
import sys
from .config import Config
from .constants import McpError, SERVER_NAME, SERVER_VERSION, SOURCE_ROOT, TOOL_NAMES
from .image import canonical_json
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


def _call_usage() -> str:
    return "usage: cherry3d_mcp.py --call TOOL [JSON] [--out-dir DIR] [--json-only]"


def _parse_call_args(argv: list[str]) -> tuple[str, dict[str, Any], str | None, bool, str | None]:
    """Parses `--call` flags; returns (tool, arguments, out_dir, json_only, error)."""
    if not argv or argv[0] != "--call":
        return "", {}, None, False, _call_usage()
    rest = argv[1:]
    name = ""
    arguments: dict[str, Any] = {}
    out_dir: str | None = None
    json_only = False
    positional = 0
    i = 0
    while i < len(rest):
        a = rest[i]
        if a == "--out-dir":
            if i + 1 >= len(rest):
                return "", {}, None, False, "--call: --out-dir requires DIR"
            out_dir = rest[i + 1]
            i += 2
            continue
        if a == "--json-only":
            json_only = True
        elif a.startswith("-"):
            return "", {}, None, False, f"--call: unknown flag '{a}'"
        elif not name:
            name = a
            positional += 1
        elif positional == 1:
            try:
                parsed = json.loads(a)
            except ValueError as exc:
                return "", {}, None, False, f"--call: invalid JSON arguments: {exc}"
            if not isinstance(parsed, dict):
                return "", {}, None, False, "--call: tool arguments must be a JSON object"
            arguments = parsed
            positional += 1
        else:
            return "", {}, None, False, f"--call: unexpected argument '{a}'"
        i += 1
    if not name:
        return "", {}, None, False, _call_usage()
    if name not in TOOL_NAMES:
        return "", {}, None, False, f"--call: unknown tool: {name}"
    return name, arguments, out_dir, json_only, None


def _validate_call_fields(tool_spec: dict[str, Any], name: str, arguments: dict[str, Any]) -> str | None:
    """Validates the JSON Schema subset advertised by `tools/list`."""
    schema = tool_spec.get("inputSchema", {})
    props = schema.get("properties", {})
    for req in schema.get("required", []):
        if req not in arguments or arguments[req] is None:
            return f"--call {name}: missing required field `{req}`"
    for key, value in arguments.items():
        if key not in props:
            return f"--call {name}: invalid field `{key}`"
        spec = props[key]
        types = spec.get("type", "string")
        allowed = types if isinstance(types, list) else [types]
        ok_type = False
        for t in allowed:
            if t == "object":
                ok_type |= isinstance(value, dict)
            elif t == "array":
                ok_type |= isinstance(value, list)
            elif t == "string":
                ok_type |= isinstance(value, str)
            elif t == "boolean":
                ok_type |= isinstance(value, bool)
            elif t == "integer":
                ok_type |= type(value) is int
            elif t == "number":
                ok_type |= isinstance(value, (int, float)) and not isinstance(value, bool)
        if not ok_type:
            return f"--call {name}: invalid type for field `{key}`"
        if "enum" in spec and value not in spec["enum"]:
            return f"--call {name}: invalid value for field `{key}`"
        if isinstance(value, (int, float)) and not isinstance(value, bool):
            if "minimum" in spec and value < spec["minimum"]:
                return f"--call {name}: field `{key}` below minimum {spec['minimum']}"
            if "maximum" in spec and value > spec["maximum"]:
                return f"--call {name}: field `{key}` above maximum {spec['maximum']}"
    return None


def call_once(
    argv: list[str],
    cfg: Config | None = None,
    *,
    stdout: Any = None,
    stderr: Any = None,
) -> int:
    """Runs one MCP tool without a persistent server; never opens Chrome unless asked."""
    out = stdout if stdout is not None else sys.stdout
    err = stderr if stderr is not None else sys.stderr
    name, arguments, out_dir, json_only, error = _parse_call_args(argv)
    if error:
        print(error, file=err)
        return 2
    server = Server(cfg or Config())
    try:
        tool_spec = next((t for t in server.tools_list()["tools"] if t["name"] == name), None)
        if tool_spec is None:
            print(f"--call: unknown tool: {name}", file=err)
            return 2
        field_error = _validate_call_fields(tool_spec, name, arguments)
        if field_error:
            print(field_error, file=err)
            return 2
        try:
            payload, images = server.tools_call(name, arguments)
        except McpError as exc:
            obj = exc.to_dict()
            print(f"--call {name}: {obj['code']}: {obj['message']}", file=err)
            print(canonical_json({"ok": False, "engine": SERVER_NAME, "tool": name, "error": obj}), file=out)
            return 2 if obj.get("code") in ("VALIDATION_ERROR", "LIMIT_EXCEEDED", "POLICY_ERROR") else 1
        files: list[dict[str, Any]] = []
        if out_dir and not json_only:
            target = Path(out_dir)
            target.mkdir(parents=True, exist_ok=True)
        for idx, blob in enumerate(images):
            fname = f"image_{idx}.png"
            entry: dict[str, Any] = {"name": fname, "bytes": len(blob)}
            if out_dir and not json_only:
                path = Path(out_dir) / fname
                path.write_bytes(blob)
                entry["path"] = str(path)
            files.append(entry)
        envelope = {
            "ok": True,
            "engine": SERVER_NAME,
            "server_version": SERVER_VERSION,
            "tool": name,
            "result": payload,
            "files": files,
        }
        print(canonical_json(envelope), file=out)
        return 0
    finally:
        server.close()


def main() -> int:
    args = sys.argv[1:]
    root = SOURCE_ROOT
    if args and args[0] == "--call":
        return call_once(args)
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
        print(f"usage: cherry3d_mcp.py [--emit-shaders|--check-shaders|--call TOOL [JSON] [--out-dir DIR] [--json-only]]", file=sys.stderr)
        return 2
    serve()
    return 0
