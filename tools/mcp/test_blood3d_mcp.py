#!/usr/bin/env python3
"""Tests for tools/mcp/blood3d_mcp.py (unittest, stdlib only).

Protocol tests drive the real server over stdio JSON-RPC 2.0. Render tests use
a black-box mock `blood` + film binary that implements the exact FASE-1 harness
contract, so they run without `pkg/blood3d/video` being present. If the real
harness exists in the workspace, an additional real integration test runs it.
"""

from __future__ import annotations

import base64
import hashlib
import json
import os
import shutil
import struct
import subprocess
import sys
import tempfile
import unittest
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SERVER = Path(__file__).resolve().parent / "blood3d_mcp.py"
TEMPLATE = Path(__file__).resolve().parent / "templates" / "minimal"

MOCK_FILM = r'''#!/usr/bin/env python3
"""Contract stub for the blood3d.video harness (pixel hash uses SHA-256)."""
import hashlib, json, struct, sys, time, zlib
from pathlib import Path

args = sys.argv[1:]
def opt(name):
    return args[args.index(name) + 1] if name in args else None

_sleep = opt("--sleep") or __import__("os").environ.get("B3D_MOCK_SLEEP")
if _sleep:
    time.sleep(float(_sleep))
out_p, raw_p, stats_p = opt("--out"), opt("--raw"), opt("--stats")
film = json.loads((Path.cwd() / "film.json").read_text())
fps = float(film["fps"])
seed = int(film["seed"])
frame = int(opt("--frame")) if "--frame" in args else None
time_s = float(opt("--time-s")) if "--time-s" in args else (frame / fps if frame is not None else 0.0)
if frame is None:
    frame = int(round(time_s * fps))
w = int(opt("--width") or film["width"])
h = int(opt("--height") or film["height"])
q = int(round(time_s * 1000.0))
rgba = bytearray(w * h * 4)
for y in range(h):
    for x in range(w):
        o = (y * w + x) * 4
        rgba[o] = (x * 3 + q // 7 + seed) & 255
        rgba[o + 1] = (y * 5 + q // 11 + seed * 2) & 255
        rgba[o + 2] = ((x + y) + q // 13 + seed * 3) & 255
        rgba[o + 3] = 255
raw = bytes(rgba)
Path(raw_p).write_bytes(raw)
rows = b"".join(b"\x00" + raw[y * w * 4:(y + 1) * w * 4] for y in range(h))
def chunk(t, d):
    return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
png = (b"\x89PNG\r\n\x1a\n"
       + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0))
       + chunk(b"IDAT", zlib.compress(rows, 6))
       + chunk(b"IEND", b""))
Path(out_p).write_bytes(png)
stats = {"frame_index": frame, "time_s": time_s, "width": w, "height": h,
         "pixel_blake3": hashlib.sha256(raw).hexdigest(), "seed": seed}
Path(stats_p).write_text(json.dumps(stats))
'''

MOCK_BLOOD = '''#!/usr/bin/env python3
import pathlib, sys
MOCK_FILM = ''' + repr(MOCK_FILM) + '''
if sys.argv[1:2] == ["--version"]:
    print("blood 0.0.19 (#mock, store vintage #00000000)")
    sys.exit(0)
if sys.argv[1:2] == ["build"]:
    project = pathlib.Path(sys.argv[2]).resolve()
    out = pathlib.Path(sys.argv[sys.argv.index("-o") + 1])
    if not (project / "film.json").is_file():
        print(f"{project}/film.json:0: error: missing film.json", file=sys.stderr)
        sys.exit(1)
    scene = (project / "scene.blood").read_text()
    if "COMPILE_FAIL" in scene:
        print(f"{project}/scene.blood:7: error: simulated Blood diagnostic", file=sys.stderr)
        sys.exit(1)
    if "SLOW_BUILD" in scene:
        import time
        time.sleep(5)
    out.write_text(MOCK_FILM)
    out.chmod(0o755)
    sys.exit(0)
sys.exit(2)
'''


class RpcClient:
    def __init__(self, env: dict[str, str] | None = None) -> None:
        e = os.environ.copy()
        if env:
            e.update(env)
        self.proc = subprocess.Popen(
            [sys.executable, str(SERVER)],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            env=e,
        )
        self._id = 0

    def send_raw(self, obj: dict | bytes) -> None:
        assert self.proc.stdin is not None
        data = obj if isinstance(obj, bytes) else (json.dumps(obj) + "\n").encode("utf-8")
        self.proc.stdin.write(data)
        self.proc.stdin.flush()

    def call(self, method: str, params: dict | None = None, *, expect_response: bool = True):
        self._id += 1
        req_id = self._id
        self.send_raw({"jsonrpc": "2.0", "id": req_id, "method": method, "params": params or {}})
        if not expect_response:
            return None
        assert self.proc.stdout is not None
        line = self.proc.stdout.readline()
        if not line:
            stderr = self.proc.stderr.read().decode("utf-8", errors="replace") if self.proc.stderr else ""
            raise AssertionError(f"server closed stdout; stderr={stderr}")
        data = json.loads(line.decode("utf-8"))
        assert data["jsonrpc"] == "2.0"
        assert data["id"] == req_id
        return data

    def tool(self, name: str, arguments: dict | None = None):
        return self.call("tools/call", {"name": name, "arguments": arguments or {}})

    def close(self) -> None:
        if self.proc.stdin:
            self.proc.stdin.close()
        try:
            self.proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            self.proc.kill()
            self.proc.wait()
        for stream in (self.proc.stdout, self.proc.stderr):
            if stream:
                stream.close()


def tool_payload(resp: dict) -> dict:
    assert "result" in resp, resp
    assert not resp["result"].get("isError"), resp
    return resp["result"]["structuredContent"]


def tool_images(resp: dict) -> list[bytes]:
    return [
        base64.b64decode(c["data"])
        for c in resp["result"]["content"]
        if c["type"] == "image"
    ]


def tool_error(resp: dict) -> dict:
    assert "result" in resp and resp["result"].get("isError"), resp
    out = json.loads(resp["result"]["content"][0]["text"])
    assert out == resp["result"]["structuredContent"]
    return out


def make_mock_workspace(tmp: Path, *, frame_width: int = 64, frame_height: int = 36, fps: int = 8, duration: float = 0.5) -> tuple[Path, Path]:
    ws = tmp / "workspace"
    ws.mkdir()
    blood = tmp / "mock_blood"
    blood.write_text(MOCK_BLOOD)
    blood.chmod(0o755)
    ffmpeg = shutil.which("ffmpeg") or "/usr/bin/ffmpeg"
    env = {
        "BLOOD3D_MCP_WORKSPACE": str(ws),
        "BLOOD": str(blood),
        "BLOOD3D_MCP_FFMPEG": ffmpeg,
    }
    shutil.copytree(TEMPLATE, ws / "films" / "demo")
    film = json.loads((ws / "films" / "demo" / "film.json").read_text())
    film.update({"width": frame_width, "height": frame_height, "fps": fps,
                 "duration_s": duration, "shots": [{"id": "s1", "start_s": 0.0, "end_s": duration}],
                 "poster_time_s": duration / 2.0})
    (ws / "films" / "demo" / "film.json").write_text(json.dumps(film, indent=2) + "\n")
    (ws / "films" / "demo" / "package.blood").write_text(
        (ws / "films" / "demo" / "package.blood").read_text().replace("__WORKSPACE_ROOT__", "../..")
    )
    return ws, env


class ProtocolTests(unittest.TestCase):
    def test_initialize_ping_tools_resources(self):
        env = {"BLOOD3D_MCP_WORKSPACE": str(ROOT)}
        c = RpcClient(env)
        try:
            init = c.call("initialize", {"protocolVersion": "2025-03-26", "capabilities": {}})
            self.assertEqual(init["result"]["serverInfo"]["name"], "blood3d-mcp")
            self.assertIn("tools", init["result"]["capabilities"])
            c.send_raw({"jsonrpc": "2.0", "method": "notifications/initialized"})
            self.assertEqual(c.call("ping")["result"], {})
            tools = c.call("tools/list")["result"]["tools"]
            names = [t["name"] for t in tools]
            self.assertEqual(names, [
                "engine_info", "project_create", "project_validate", "preview_frame",
                "preview_storyboard", "render_video", "verify_artifact",
            ])
            res = c.call("resources/list")["result"]["resources"]
            uris = [r["uri"] for r in res]
            self.assertIn("blood3d://docs/llms.txt", uris)
            self.assertIn("blood3d://mcp/film-schema", uris)
            self.assertIn("blood3d://mcp/examples/sample", uris)
            self.assertTrue(any(u.startswith("blood3d://docs/llms-full/") for u in uris))
            info = c.call("resources/read", {"uri": "blood3d://engine_info"})["error"]
            self.assertEqual(info["code"], -32000)
            schema = c.call("resources/read", {"uri": "blood3d://mcp/film-schema"})["result"]["contents"][0]["text"]
            self.assertIn("determinism policy", schema)
            llms = c.call("resources/read", {"uri": "blood3d://docs/llms.txt"})["result"]["contents"][0]["text"]
            self.assertTrue(len(llms) > 100)
            escape = c.call("resources/read", {"uri": "blood3d://docs/../../../etc/passwd"})
            self.assertEqual(escape["error"]["code"], -32000)
        finally:
            c.close()
        # Content-Length framing is also accepted (per session).
        c2 = RpcClient(env)
        try:
            body = json.dumps({"jsonrpc": "2.0", "id": 99, "method": "ping", "params": {}}).encode("utf-8")
            c2.send_raw(b"Content-Length: " + str(len(body)).encode() + b"\r\n\r\n" + body)
            framed = json.loads(c2.proc.stdout.readline().decode("utf-8"))
            self.assertEqual(framed, {"jsonrpc": "2.0", "id": 99, "result": {}})
        finally:
            c2.close()


class ProjectAndValidationTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="b3d-mcp-"))
        self.ws, self.env = make_mock_workspace(self.tmp)
        self.c = RpcClient(self.env)

    def tearDown(self):
        self.c.close()
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_engine_info(self):
        info = tool_payload(self.c.tool("engine_info"))
        self.assertIn("blood 0.0.19", info["toolchain_version"])
        self.assertEqual(info["backend"], "native-software")
        self.assertEqual(info["limits"]["max_resolution"], {"width": 1920, "height": 1080})
        self.assertEqual(info["formats"], ["mp4", "webm", "png_sequence"])

    def test_project_create_and_validate(self):
        created = tool_payload(self.c.tool("project_create", {"name": "new_film"}))
        proj = Path(created["project"])
        self.assertTrue((proj / "film.json").is_file())
        self.assertTrue((proj / "scene.blood").is_file())
        self.assertIn("../../pkg/blood3d/video", (proj / "package.blood").read_text())
        self.assertEqual(tool_error(self.c.tool("project_create", {"name": "new_film"}))["code"], "VALIDATION_ERROR")
        val = tool_payload(self.c.tool("project_validate", {"project": str(proj)}))
        self.assertTrue(val["ok"])
        self.assertEqual(val["frame_count"], 24)
        self.assertEqual(val["recipe_hash"], created["recipe_hash"] if "recipe_hash" in created else val["recipe_hash"])
        self.assertFalse((proj / ".blood3d" / "cache" / val["recipe_hash"] / "frames").exists())

    def test_validation_errors(self):
        proj = self.ws / "films" / "demo"
        film_path = proj / "film.json"
        original = film_path.read_text()
        try:
            film_path.write_text("{bad json")
            err = tool_error(self.c.tool("project_validate", {"project": str(proj)}))
            self.assertEqual(err["code"], "VALIDATION_ERROR")
            self.assertEqual(err["line"], 1)
            film_path.write_text(original)
            film = json.loads(original)
            film["shots"] = [{"id": "s1", "start_s": 0.0, "end_s": 9.0}]
            film_path.write_text(json.dumps(film))
            err = tool_error(self.c.tool("project_validate", {"project": str(proj)}))
            self.assertEqual(err["code"], "VALIDATION_ERROR")
            self.assertIn("outside", err["message"])
            film_path.write_text(original)
            scene_path = proj / "scene.blood"
            scene = scene_path.read_text()
            scene_path.write_text(scene.replace("let w = ctx.width", "let x = std.time.now_ms()\n    let w = ctx.width"))
            err = tool_error(self.c.tool("project_validate", {"project": str(proj)}))
            self.assertEqual(err["code"], "POLICY_ERROR")
            self.assertEqual(err["line"], scene.splitlines().index("    let w = ctx.width") + 1)
            scene_path.write_text(scene.replace("let w = ctx.width", "// COMPILE_FAIL\n    let w = ctx.width"))
            err = tool_error(self.c.tool("project_validate", {"project": str(proj)}))
            self.assertEqual(err["code"], "COMPILE_ERROR")
            self.assertIn("scene.blood:7", err["message"])
        finally:
            film_path.write_text(original)


class DeterminismTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="b3d-mcp-"))
        self.ws, self.env = make_mock_workspace(self.tmp)
        self.c = RpcClient(self.env)
        self.proj = self.ws / "films" / "demo"

    def tearDown(self):
        self.c.close()
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_preview_determinism_and_compare_with_render(self):
        a = self.c.tool("preview_frame", {"project": str(self.proj), "frame": 2})
        b = self.c.tool("preview_frame", {"project": str(self.proj), "frame": 2})
        pa, pb = tool_payload(a), tool_payload(b)
        self.assertEqual(pa["pixel_blake3"], pb["pixel_blake3"])
        self.assertEqual(pa["raw_sha256"], pb["raw_sha256"])
        self.assertTrue(pa["comparable"])
        imgs = tool_images(a)
        self.assertEqual(len(imgs), 1)
        self.assertEqual(imgs[0][:8], b"\x89PNG\r\n\x1a\n")

        scaled = tool_payload(self.c.tool("preview_frame", {"project": str(self.proj), "frame": 2, "scale": 0.5}))
        self.assertFalse(scaled["comparable"])
        self.assertEqual((scaled["width"], scaled["height"]), (32, 18))

        story = self.c.tool("preview_storyboard", {"project": str(self.proj), "times_s": [0.0, 0.25, 0.5], "cols": 2})
        sp = tool_payload(story)
        self.assertEqual(len(sp["frames"]), 3)
        self.assertEqual(sp["cols"], 2)
        self.assertEqual(tool_images(story)[0][:8], b"\x89PNG\r\n\x1a\n")
        auto = tool_payload(self.c.tool("preview_storyboard", {"project": str(self.proj)}))
        self.assertGreaterEqual(len(auto["frames"]), 1)

        r1 = tool_payload(self.c.tool("render_video", {"project": str(self.proj), "format": "mp4"}))
        matches = [f for f in r1["manifest"]["frames"] if f["index"] == 2]
        self.assertEqual(len(matches), 1)
        self.assertEqual(pa["pixel_blake3"], matches[0]["pixel_blake3"])
        self.assertEqual(pa["raw_sha256"], matches[0]["raw_sha256"])
        self.assertEqual(r1["video_sha256"], tool_payload(self.c.tool("render_video", {"project": str(self.proj), "format": "mp4"}))["video_sha256"])

    def test_render_video_twice_same_hashes_and_verify(self):
        r1 = tool_payload(self.c.tool("render_video", {"project": str(self.proj), "format": "mp4"}))
        r2 = tool_payload(self.c.tool("render_video", {"project": str(self.proj), "format": "mp4"}))
        self.assertFalse(r1["cached"])
        self.assertTrue(r2["cached"])
        self.assertEqual(r1["video_sha256"], r2["video_sha256"])
        self.assertEqual(r1["manifest"]["frames"], r2["manifest"]["frames"])
        self.assertEqual(len(tool_images(self.c.tool("render_video", {"project": str(self.proj)}))), 2)

        v = tool_payload(self.c.tool("verify_artifact", {"manifest": r1["manifest_path"]}))
        self.assertTrue(v["ok"])
        self.assertEqual(v["checked_frames"], [0, 2, 3])
        full = tool_payload(self.c.tool("verify_artifact", {"manifest": r1["manifest_path"], "full": True}))
        self.assertEqual(full["checked_frames"], list(range(4)))

        # Tamper with the video artifact -> verification must fail.
        Path(r1["video_path"]).write_bytes(Path(r1["video_path"]).read_bytes() + b"\x00")
        err = tool_error(self.c.tool("verify_artifact", {"manifest": r1["manifest_path"]}))
        self.assertEqual(err["code"], "VERIFY_FAILED")
        self.assertFalse(err["ok"])
        self.assertTrue(any(m["field"] == "video_sha256" for m in err["mismatches"]))

        # Restore video, tamper with a rendered raw frame -> verification fails on frame too.
        r3 = tool_payload(self.c.tool("render_video", {"project": str(self.proj), "format": "mp4"}))
        seq = Path(r3["manifest_path"]).parent / "sequence" / "000001.rgba"
        seq.write_bytes(b"\x00" * seq.stat().st_size)
        err = tool_error(self.c.tool("verify_artifact", {"manifest": r3["manifest_path"]}))
        self.assertEqual(err["code"], "VERIFY_FAILED")
        self.assertTrue(any(m["field"] in ("pixel_blake3", "raw_sha256", "cached_frame_raw_sha256") for m in err["mismatches"]))

    def test_formats_shots_and_limits(self):
        mp4 = tool_payload(self.c.tool("render_video", {"project": str(self.proj), "format": "mp4"}))
        webm = tool_payload(self.c.tool("render_video", {"project": str(self.proj), "format": "webm"}))
        png = tool_payload(self.c.tool("render_video", {"project": str(self.proj), "format": "png_sequence"}))
        self.assertNotEqual(mp4["video_sha256"], webm["video_sha256"])
        self.assertTrue((Path(png["video_path"]) / "000000.png").is_file())
        subset = tool_payload(self.c.tool("render_video", {"project": str(self.proj), "shots": ["s1"]}))
        self.assertEqual(subset["frame_count"], 4)
        self.assertEqual(
            tool_error(self.c.tool("render_video", {"project": str(self.proj), "shots": ["nope"]}))["code"],
            "VALIDATION_ERROR",
        )
        self.assertEqual(
            tool_error(self.c.tool("preview_frame", {"project": str(self.proj), "frame": 999}))["code"],
            "LIMIT_EXCEEDED",
        )
        self.assertEqual(
            tool_error(self.c.tool("render_video", {"project": str(self.proj), "format": "avi"}))["code"],
            "VALIDATION_ERROR",
        )
        self.assertTrue(tool_payload(self.c.tool("verify_artifact", {"manifest": webm["manifest_path"]}))["ok"])
        self.assertTrue(tool_payload(self.c.tool("verify_artifact", {"manifest": png["manifest_path"]}))["ok"])

    def test_timeout_and_limit_configuration(self):
        c2 = RpcClient({
            **self.env,
            "BLOOD3D_MCP_FRAME_TIMEOUT_S": "0.2",
            "BLOOD3D_MCP_COMPILE_TIMEOUT_S": "0.5",
            "B3D_MOCK_SLEEP": "2",
        })
        try:
            err = tool_error(c2.tool("preview_frame", {"project": str(self.proj), "frame": 0}))
            self.assertEqual(err["code"], "RENDER_ERROR")
            self.assertIn("timed out", err["message"])
        finally:
            c2.close()


class SampleFilmTests(unittest.TestCase):
    """Validates tools/mcp/sample-film against schema and determinism policy."""

    def test_sample_film_schema_policy_and_resource(self):
        sample = ROOT / "tools" / "mcp" / "sample-film"
        if not (sample / "film.json").is_file():
            self.skipTest("sample-film/film.json not yet available")
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        import blood3d_mcp as m
        cfg = m.Config(workspace=ROOT)
        film, assets, frame_count = m.validate_film(sample, cfg)
        self.assertEqual(frame_count, round(film["duration_s"] * film["fps"]))
        self.assertEqual(assets, [])
        m.check_determinism_policy(sample / "scene.blood")
        c = RpcClient({"BLOOD3D_MCP_WORKSPACE": str(ROOT)})
        try:
            resource = c.call("resources/read", {"uri": "blood3d://mcp/examples/sample"})["result"]["contents"][0]
            info = json.loads(resource["text"])
            self.assertTrue(info["exists"])
            self.assertEqual(info["film"]["seed"], film["seed"])
        finally:
            c.close()


class RealHarnessIntegrationTests(unittest.TestCase):
    """Runs only when the FASE-1 harness is present in the workspace."""

    def setUp(self):
        self.harness = ROOT / "pkg" / "blood3d" / "video" / "frame.blood"
        if not self.harness.is_file():
            self.skipTest("pkg/blood3d/video/frame.blood not yet available")

    def test_sample_or_template_real_harness(self):
        candidate = ROOT / "tools" / "mcp" / "sample-film"
        if not (candidate / "film.json").is_file():
            candidate = ROOT / "films" / "mcp-smoke"
            if not (candidate / "film.json").is_file():
                self.skipTest("no real sample film present")
        env = {
            "BLOOD3D_MCP_WORKSPACE": str(ROOT),
            "BLOOD": str(Path.home() / ".blood/bin/blood"),
            "BLOOD3D_MCP_FFMPEG": "/usr/bin/ffmpeg",
        }
        c = RpcClient(env)
        try:
            preview = c.tool("preview_frame", {"project": str(candidate), "frame": 0})
            if preview["result"].get("isError"):
                err = tool_error(preview)
                if "expected exactly one build entry" in err["message"]:
                    self.skipTest("workspace.blood does not yet list film projects as members (FASE 3)")
                self.fail(err)
            p = tool_payload(preview)
            r = tool_payload(c.tool("render_video", {"project": str(candidate), "format": "mp4"}))
            matches = [f for f in r["manifest"]["frames"] if f["index"] == 0]
            self.assertEqual(p["pixel_blake3"], matches[0]["pixel_blake3"])
            self.assertEqual(p["raw_sha256"], matches[0]["raw_sha256"])
            v = tool_payload(c.tool("verify_artifact", {"manifest": r["manifest_path"]}))
            self.assertTrue(v["ok"])
        finally:
            c.close()


if __name__ == "__main__":
    unittest.main()
