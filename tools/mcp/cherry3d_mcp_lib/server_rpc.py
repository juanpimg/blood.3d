"""cherry3d-mcp: MCP tools/list, resources/list|read and JSON-RPC dispatch.
"""

from __future__ import annotations

from typing import Any
from pathlib import Path
import base64
import json
from .constants import BACKENDS, FILM_SCHEMA_DOC, McpError, POST_PRESETS, PROTOCOL_VERSION, QUALITIES, SERVER_NAME, SERVER_VERSION, SSAA_MAX, SSAA_MIN, TOOL_NAMES, V2_FORMATS
from .image import canonical_json
from .policy import capabilities_v2


class ServerRpcMixin:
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
                "exact": {"type": "boolean", "description": "Exact CPU-authoritative bit-exact mode (D2 source)", "default": False},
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
                "exact": {"type": "boolean", "description": "Exact CPU-authoritative bit-exact mode (D2 source)", "default": False},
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
                "exact": {"type": "boolean", "description": "Exact CPU-authoritative bit-exact mode (D2 source)", "default": False},
            }, ["project"]),
        ]
        return {"tools": tools}

    def resources_list(self) -> dict[str, Any]:
        resources: list[dict[str, Any]] = [
            {"uri": "cherry3d://docs/llms.txt", "name": "llms.txt", "mimeType": "text/plain",
             "description": "cherry.3d AI index"},
        ]
        docs_dir = self.cfg.workspace / "docs" / "llms-full"
        if docs_dir.is_dir():
            for f in sorted(docs_dir.glob("*.md")):
                resources.append({
                    "uri": f"cherry3d://docs/llms-full/{f.name}",
                    "name": f"llms-full/{f.name}",
                    "mimeType": "text/markdown",
                    "description": "Generated package API documentation",
                })
        resources += [
            {"uri": "cherry3d://mcp/film-schema", "name": "film-schema", "mimeType": "text/plain",
             "description": "film.json schema and determinism policy"},
            {"uri": "cherry3d://mcp/examples/sample", "name": "sample", "mimeType": "application/json",
             "description": "Information about tools/mcp/sample-film"},
            {"uri": "cherry3d://mcp/capabilities", "name": "capabilities", "mimeType": "application/json",
             "description": "v2 backends, qualities, presets, formats and verification policy"},
            {"uri": "cherry3d://mcp/templates", "name": "templates", "mimeType": "application/json",
             "description": "Available project templates (minimal, pbr-showcase, character)"},
        ]
        return {"resources": resources}

    def resources_read(self, uri: str) -> dict[str, Any]:
        if not isinstance(uri, str) or not uri.startswith("cherry3d://"):
            raise McpError("VALIDATION_ERROR", f"unsupported resource URI: {uri}")
        path = uri[len("cherry3d://"):]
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
