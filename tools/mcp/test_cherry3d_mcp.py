#!/usr/bin/env python3
"""Tests for tools/mcp/cherry3d_mcp.py (unittest, stdlib only).

Protocol tests drive the real server over stdio JSON-RPC 2.0. Render tests use
a black-box mock `blood` + film binary that implements the exact FASE-1 harness
contract, so they run without `pkg/cherry3d/video` being present. If the real
harness exists in the workspace, an additional real integration test runs it.
"""

from __future__ import annotations

import base64
import gc
import hashlib
import json
import os
import re
import shutil
import signal
import struct
import subprocess
import sys
import tempfile
import time
import unittest
import weakref
import zlib
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
SERVER = Path(__file__).resolve().parent / "cherry3d_mcp.py"
TEMPLATE = Path(__file__).resolve().parent / "templates" / "minimal"

MOCK_FILM = r'''#!/usr/bin/env python3
"""Contract stub for the cherry3d.video harness (pixel hash uses SHA-256).

Supports v1 flags (--out/--raw/--stats/--frame/--time-s/--width/--height/--film)
and optional v2 flags (--exr-out/--audio-out/--manifest-out).
"""
import hashlib, json, math, os, struct, sys, time, zlib
from pathlib import Path

args = sys.argv[1:]
def opt(name):
    return args[args.index(name) + 1] if name in args else None

_sleep = opt("--sleep") or os.environ.get("C3D_MOCK_SLEEP")
if _sleep:
    time.sleep(float(_sleep))
out_p, raw_p, stats_p = opt("--out"), opt("--raw"), opt("--stats")
film_dir = Path(opt("--film") or Path.cwd())
film = json.loads((film_dir / "film.json").read_text())
fps = float(film["fps"])
seed = int(film["seed"])
frame = int(opt("--frame")) if "--frame" in args else None
time_s = float(opt("--time-s")) if "--time-s" in args else (frame / fps if frame is not None else 0.0)
if frame is None:
    frame = int(round(time_s * fps))
w = int(opt("--width") or film["width"])
h = int(opt("--height") or film["height"])
q = int(round(time_s * 1000.0))
# v2 settings influence pixels so backend/quality/spp/post changes are observable.
backend = os.environ.get("C3D_MOCK_BACKEND") or film.get("backend") or "cpu_raster"
quality = film.get("quality") or "draft"
spp = int(film.get("samples_spp") or 1)
post = film.get("post") or "neutral"
shift = {"cpu_raster": 0, "cpu_pt": 7, "webgl2": 19, "webgpu": 31}.get(backend, 0)
shift += {"draft": 0, "preview": 3, "final": 5, "film": 11}.get(quality, 0)
shift += {"neutral": 0, "cinematic": 2, "neon": 4, "night": 6}.get(post, 0) + spp % 13
rgba = bytearray(w * h * 4)
for y in range(h):
    for x in range(w):
        o = (y * w + x) * 4
        rgba[o] = (x * 3 + q // 7 + seed + shift) & 255
        rgba[o + 1] = (y * 5 + q // 11 + seed * 2 + shift) & 255
        rgba[o + 2] = ((x + y) + q // 13 + seed * 3 + shift) & 255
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
if opt("--exr-out"):
    # Minimal OpenEXR magic + deterministic payload; the server also has a full
    # stdlib HALF EXR writer fallback when the harness omits this flag.
    Path(opt("--exr-out")).write_bytes(b"\x76\x2f\x31\x01" + struct.pack("<II", 2, frame) + raw[:64])
if opt("--audio-out"):
    n = 4410
    samples = b"".join(struct.pack("<h", int(8000 * math.sin(2 * math.pi * 220 * i / 44100))) for i in range(n))
    data = samples
    wav = (b"RIFF" + struct.pack("<I", 36 + len(data)) + b"WAVEfmt "
           + struct.pack("<IHHIIHH", 16, 1, 1, 44100, 88200, 2, 16)
           + b"data" + struct.pack("<I", len(data)) + data)
    Path(opt("--audio-out")).write_bytes(wav)
if opt("--manifest-out"):
    lit = sum(1 for k in range(0, len(raw), 4) if max(raw[k:k + 3]) > 8)
    meta = {"backend": backend, "quality": quality, "samples_spp": spp, "post": post,
            "lit_pixels": lit, "gpu_error": os.environ.get("C3D_MOCK_GPU_ERROR") or None}
    if backend in ("webgl2", "webgpu"):
        meta["adapter"] = "mock-gpu-adapter"
    Path(opt("--manifest-out")).write_text(json.dumps(meta))
'''

MOCK_BLOOD = '''#!/usr/bin/env python3
import pathlib, sys
MOCK_FILM = ''' + repr(MOCK_FILM) + '''
if sys.argv[1:2] == ["--version"]:
    print("blood 0.0.26 (#mock, store vintage #00000000)")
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
        "CHERRY3D_MCP_WORKSPACE": str(ws),
        "BLOOD": str(blood),
        "CHERRY3D_MCP_FFMPEG": ffmpeg,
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
        env = {"CHERRY3D_MCP_WORKSPACE": str(ROOT)}
        c = RpcClient(env)
        try:
            init = c.call("initialize", {"protocolVersion": "2025-03-26", "capabilities": {}})
            self.assertEqual(init["result"]["serverInfo"]["name"], "cherry3d-mcp")
            self.assertIn("tools", init["result"]["capabilities"])
            c.send_raw({"jsonrpc": "2.0", "method": "notifications/initialized"})
            self.assertEqual(c.call("ping")["result"], {})
            tools = c.call("tools/list")["result"]["tools"]
            names = [t["name"] for t in tools]
            self.assertEqual(names[:7], [
                "engine_info", "project_create", "project_validate", "preview_frame",
                "preview_storyboard", "render_video", "verify_artifact",
            ])
            self.assertEqual(set(names[7:]), {"project_assets", "render_farm"})
            res = c.call("resources/list")["result"]["resources"]
            uris = [r["uri"] for r in res]
            self.assertIn("cherry3d://docs/llms.txt", uris)
            self.assertIn("cherry3d://mcp/film-schema", uris)
            self.assertIn("cherry3d://mcp/examples/sample", uris)
            self.assertIn("cherry3d://mcp/capabilities", uris)
            self.assertIn("cherry3d://mcp/templates", uris)
            self.assertTrue(any(u.startswith("cherry3d://docs/llms-full/") for u in uris))
            info = c.call("resources/read", {"uri": "cherry3d://engine_info"})["error"]
            self.assertEqual(info["code"], -32000)
            schema = c.call("resources/read", {"uri": "cherry3d://mcp/film-schema"})["result"]["contents"][0]["text"]
            self.assertIn("determinism policy", schema)
            llms = c.call("resources/read", {"uri": "cherry3d://docs/llms.txt"})["result"]["contents"][0]["text"]
            self.assertTrue(len(llms) > 100)
            escape = c.call("resources/read", {"uri": "cherry3d://docs/../../../etc/passwd"})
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
        self.tmp = Path(tempfile.mkdtemp(prefix="c3d-mcp-"))
        self.ws, self.env = make_mock_workspace(self.tmp)
        self.c = RpcClient(self.env)

    def tearDown(self):
        self.c.close()
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_engine_info(self):
        info = tool_payload(self.c.tool("engine_info"))
        self.assertIn("blood 0.0.26", info["toolchain_version"])
        self.assertEqual(info["backend"], "native-software")
        self.assertEqual(info["limits"]["max_resolution"], {"width": 1920, "height": 1920})
        self.assertEqual(info["formats"], ["mp4", "webm", "png_sequence"])

    def test_project_create_and_validate(self):
        created = tool_payload(self.c.tool("project_create", {"name": "new_film"}))
        proj = Path(created["project"])
        self.assertTrue((proj / "film.json").is_file())
        self.assertTrue((proj / "scene.blood").is_file())
        self.assertIn("../../pkg/cherry3d/video", (proj / "package.blood").read_text())
        self.assertEqual(tool_error(self.c.tool("project_create", {"name": "new_film"}))["code"], "VALIDATION_ERROR")
        val = tool_payload(self.c.tool("project_validate", {"project": str(proj)}))
        self.assertTrue(val["ok"])
        self.assertEqual(val["frame_count"], 24)
        self.assertEqual(val["recipe_hash"], created["recipe_hash"] if "recipe_hash" in created else val["recipe_hash"])
        self.assertFalse((proj / ".cherry3d" / "cache" / val["recipe_hash"] / "frames").exists())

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
        self.tmp = Path(tempfile.mkdtemp(prefix="c3d-mcp-"))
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
            "CHERRY3D_MCP_FRAME_TIMEOUT_S": "0.2",
            "CHERRY3D_MCP_COMPILE_TIMEOUT_S": "0.5",
            "C3D_MOCK_SLEEP": "2",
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
        import cherry3d_mcp as m
        cfg = m.Config(workspace=ROOT)
        film, assets, frame_count = m.validate_film(sample, cfg)
        self.assertEqual(frame_count, round(film["duration_s"] * film["fps"]))
        self.assertEqual(assets, [])
        m.check_determinism_policy(sample / "scene.blood")
        c = RpcClient({"CHERRY3D_MCP_WORKSPACE": str(ROOT)})
        try:
            resource = c.call("resources/read", {"uri": "cherry3d://mcp/examples/sample"})["result"]["contents"][0]
            info = json.loads(resource["text"])
            self.assertTrue(info["exists"])
            self.assertEqual(info["film"]["seed"], film["seed"])
        finally:
            c.close()


class RealHarnessIntegrationTests(unittest.TestCase):
    """Runs only when the FASE-1 harness is present in the workspace."""

    def setUp(self):
        self.harness = ROOT / "pkg" / "cherry3d" / "video" / "frame.blood"
        if not self.harness.is_file():
            self.skipTest("pkg/cherry3d/video/frame.blood not yet available")

    def test_sample_or_template_real_harness(self):
        candidate = ROOT / "tools" / "mcp" / "sample-film"
        if not (candidate / "film.json").is_file():
            candidate = ROOT / "films" / "mcp-smoke"
            if not (candidate / "film.json").is_file():
                self.skipTest("no real sample film present")
        env = {
            "CHERRY3D_MCP_WORKSPACE": str(ROOT),
            "BLOOD": str(Path.home() / ".blood/bin/blood"),
            "CHERRY3D_MCP_FFMPEG": shutil.which("ffmpeg") or "/usr/bin/ffmpeg",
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


# ---------------------------------------------------------------------------
# v2 helpers and tests
# ---------------------------------------------------------------------------


def make_wav_bytes(duration_s: float = 0.1, freq: float = 220.0) -> bytes:
    import math
    n = int(44100 * duration_s)
    data = b"".join(struct.pack("<h", int(9000 * math.sin(2 * math.pi * freq * i / 44100))) for i in range(n))
    return (b"RIFF" + struct.pack("<I", 36 + len(data)) + b"WAVEfmt "
            + struct.pack("<IHHIIHH", 16, 1, 1, 44100, 88200, 2, 16)
            + b"data" + struct.pack("<I", len(data)) + data)


def make_v2_project(ws: Path, name: str = "v2demo", **updates) -> Path:
    proj = ws / "films" / name
    shutil.copytree(TEMPLATE, proj)
    (proj / "package.blood").write_text(
        (proj / "package.blood").read_text().replace("__WORKSPACE_ROOT__", "../..")
    )
    (proj / "assets").mkdir(exist_ok=True)
    (proj / "assets" / "model.glb").write_bytes(b"glTF\x02\x00\x00\x00" + b"mock-glb-payload")
    (proj / "assets" / "audio.wav").write_bytes(make_wav_bytes())
    film = json.loads((proj / "film.json").read_text())
    film.update({
        "width": 64, "height": 36, "fps": 8, "duration_s": 0.5,
        "shots": [{"id": "s1", "start_s": 0.0, "end_s": 0.5}],
        "poster_time_s": 0.25,
        "quality": "preview", "backend": "cpu_raster", "post": "cinematic",
        "samples_spp": 16, "environment": "studio",
        "assets": [{"path": "assets/model.glb", "id": "hero", "kind": "glb"}],
        "overlays": [{"kind": "title", "text": "HELLO", "start_s": 0.0, "end_s": 0.5}],
        "audio": {"path": "assets/audio.wav", "gain": 0.8},
        "audio_out": "out/audio.wav",
        "exr": True,
    })
    film.update(updates)
    (proj / "film.json").write_text(json.dumps(film, indent=2) + "\n")
    return proj


class V2ProtocolTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="c3d-mcp-v2-"))
        self.ws, self.env = make_mock_workspace(self.tmp)
        self.c = RpcClient(self.env)

    def tearDown(self):
        self.c.close()
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_engine_info_capabilities_v2_and_resources(self):
        info = tool_payload(self.c.tool("engine_info"))
        cap = info["capabilities_v2"]
        self.assertEqual(cap["backends"], ["cpu_raster", "cpu_pt", "webgl2", "webgpu"])
        self.assertEqual(cap["qualities"], ["draft", "preview", "final", "film"])
        self.assertEqual(cap["presets"], ["neutral", "cinematic", "neon", "night"])
        self.assertEqual(cap["formats"], ["mp4", "webm", "png_sequence", "exr_sequence"])
        self.assertIn("exr", cap["image_formats"])
        self.assertIn("wav", cap["audio_formats"])
        self.assertIn("bit-exact", cap["verification_policy"])
        self.assertIn("gpu-perceptual", cap["verification_policy"])
        self.assertEqual(cap["tools_v2"], ["project_assets", "render_farm"])
        self.assertEqual(info["formats"], ["mp4", "webm", "png_sequence"])

        caps_res = self.c.call("resources/read", {"uri": "cherry3d://mcp/capabilities"})["result"]["contents"][0]
        self.assertEqual(json.loads(caps_res["text"])["backends"], cap["backends"])
        tpl_res = self.c.call("resources/read", {"uri": "cherry3d://mcp/templates"})["result"]["contents"][0]
        names = [t["name"] for t in json.loads(tpl_res["text"])["templates"]]
        for expected in ("minimal", "pbr-showcase", "character"):
            self.assertIn(expected, names)

    def test_v2_film_validation_and_recipe_hash(self):
        proj = make_v2_project(self.ws)
        val = tool_payload(self.c.tool("project_validate", {"project": str(proj)}))
        self.assertTrue(val["ok"])
        self.assertEqual(val["settings_v2"]["quality"], "preview")
        self.assertEqual(val["settings_v2"]["backend"], "cpu_raster")
        self.assertEqual(val["settings_v2"]["samples_spp"], 16)
        base_recipe = val["recipe_hash"]
        film_path = proj / "film.json"
        film = json.loads(film_path.read_text())
        try:
            for key, value in (("backend", "cpu_pt"), ("quality", "final"), ("samples_spp", 32)):
                film[key] = value
                film_path.write_text(json.dumps(film))
                changed = tool_payload(self.c.tool("project_validate", {"project": str(proj)}))["recipe_hash"]
                self.assertNotEqual(base_recipe, changed, f"{key} must affect recipe_hash")
            # Invalid values yield structured errors with the offending key.
            valid = dict(film)
            for key, value in (("quality", "ultra"), ("backend", "cuda"),
                               ("post", "vhs"), ("samples_spp", 0), ("samples_spp", 2048)):
                film = dict(valid)
                film[key] = value
                film_path.write_text(json.dumps(film))
                err = tool_error(self.c.tool("project_validate", {"project": str(proj)}))
                self.assertEqual(err["code"], "VALIDATION_ERROR")
                self.assertIn(key, err["message"])
            film = dict(valid)
            film["overlays"] = [{"kind": "bogus"}]
            film_path.write_text(json.dumps(film))
            self.assertIn("overlays", tool_error(self.c.tool("project_validate", {"project": str(proj)}))["message"])
            film["overlays"] = [{"kind": "title", "text": "OK", "start_s": 0.0, "end_s": 0.5}]
            film["audio"] = "assets/missing.wav"
            film_path.write_text(json.dumps(film))
            self.assertIn("audio", tool_error(self.c.tool("project_validate", {"project": str(proj)}))["message"])
        finally:
            film_path.write_text(json.dumps(json.loads((self.ws / "films" / "demo" / "film.json").read_text())))
            # Restore v2 film content below via make_v2_project replacement.
            film.update({
                "quality": "preview", "backend": "cpu_raster", "post": "cinematic", "samples_spp": 16,
                "overlays": [{"kind": "title", "text": "HELLO", "start_s": 0.0, "end_s": 0.5}],
                "audio": {"path": "assets/audio.wav", "gain": 0.8},
            })
            film_path.write_text(json.dumps(film))

    def test_ssaa_validation_override_recipe_and_verify(self):
        proj = make_v2_project(self.ws)
        val = tool_payload(self.c.tool("project_validate", {"project": str(proj)}))
        self.assertEqual(val["settings_v2"]["ssaa"], 1)
        base_recipe = val["recipe_hash"]
        info = tool_payload(self.c.tool("engine_info"))
        self.assertEqual(info["capabilities_v2"]["ssaa_range"], [1, 4])
        self.assertIn("--ssaa", info["capabilities_v2"]["v2_cli_flags"])

        film_path = proj / "film.json"
        film = json.loads(film_path.read_text())
        try:
            film["ssaa"] = 2
            film_path.write_text(json.dumps(film))
            val2 = tool_payload(self.c.tool("project_validate", {"project": str(proj)}))
            self.assertEqual(val2["settings_v2"]["ssaa"], 2)
            self.assertNotEqual(base_recipe, val2["recipe_hash"])
            for bad in (0, 5, True, 2.5, "2"):
                test_film = dict(film)
                test_film["ssaa"] = bad
                film_path.write_text(json.dumps(test_film))
                err = tool_error(self.c.tool("project_validate", {"project": str(proj)}))
                self.assertEqual(err["code"], "VALIDATION_ERROR")
                self.assertIn("ssaa", err["message"])
            gpu_film = dict(film)
            gpu_film["backend"] = "webgl2"
            film_path.write_text(json.dumps(gpu_film))
            err = tool_error(self.c.tool("project_validate", {"project": str(proj)}))
            self.assertEqual(err["code"], "VALIDATION_ERROR")
            self.assertIn("ssaa", err["message"])
        finally:
            film_path.write_text(json.dumps(film if film.get("ssaa") == 1 else {**film, "ssaa": 1}))

        # Per-call overrides change the recipe and are recorded in the manifest.
        base_preview = tool_payload(self.c.tool("preview_frame", {"project": str(proj), "frame": 0}))
        ov = tool_payload(self.c.tool("preview_frame", {"project": str(proj), "frame": 0, "ssaa": 2}))
        self.assertEqual(ov["ssaa"], 2)
        self.assertFalse(ov["comparable"])
        self.assertNotEqual(base_preview["recipe_hash"], ov["recipe_hash"])
        err = tool_error(self.c.tool("preview_frame", {"project": str(proj), "frame": 0, "ssaa": 9}))
        self.assertEqual(err["code"], "VALIDATION_ERROR")
        self.assertIn("ssaa", err["message"])

        farm = tool_payload(self.c.tool("render_farm", {
            "project": str(proj), "start_frame": 0, "end_frame": 1, "ssaa": 2, "format": "mp4",
        }))
        self.assertEqual(farm["manifest"]["ssaa"], 2)
        self.assertEqual(farm["manifest"]["manifest_v2"]["ssaa"], 2)
        self.assertNotEqual(base_preview["recipe_hash"], farm["recipe_hash"])
        mp = Path(farm["manifest_path"])
        original = mp.read_text()
        try:
            tampered = json.loads(original)
            tampered["ssaa"] = 1
            mp.write_text(json.dumps(tampered))
            err = tool_error(self.c.tool("verify_artifact", {"manifest": str(mp)}))
            self.assertEqual(err["code"], "VERIFY_FAILED")
            self.assertTrue(any(m["field"] == "ssaa" for m in err["mismatches"]))
        finally:
            mp.write_text(original)
        self.assertEqual(tool_payload(self.c.tool("verify_artifact", {"manifest": str(mp)}))["ok"], True)

    def test_project_assets_and_confinement(self):
        proj = make_v2_project(self.ws)
        payload = tool_payload(self.c.tool("project_assets", {"project": str(proj)}))
        self.assertEqual(payload["count"], 1)
        self.assertEqual(payload["confined"], True)
        asset = payload["assets"][0]
        self.assertEqual(asset["path"], "assets/model.glb")
        self.assertEqual(asset["id"], "hero")
        self.assertEqual(asset["size_bytes"], (proj / "assets" / "model.glb").stat().st_size)
        self.assertEqual(asset["sha256"], hashlib.sha256((proj / "assets" / "model.glb").read_bytes()).hexdigest())
        self.assertEqual(tool_payload(self.c.tool("project_assets", {"project": str(proj), "asset": "hero"}))["count"], 1)
        self.assertEqual(tool_error(self.c.tool("project_assets", {"project": str(proj), "asset": "nope"}))["code"], "VALIDATION_ERROR")

        film_path = proj / "film.json"
        film = json.loads(film_path.read_text())
        outside = self.tmp / "outside.glb"
        outside.write_bytes(b"secret")
        try:
            (proj / "assets" / "escape.glb").symlink_to(outside)
            film["assets"] = [{"path": "assets/escape.glb"}]
            film_path.write_text(json.dumps(film))
            err = tool_error(self.c.tool("project_assets", {"project": str(proj)}))
            self.assertEqual(err["code"], "POLICY_ERROR")
            self.assertIn("escapes", err["message"])
            err2 = tool_error(self.c.tool("project_validate", {"project": str(proj)}))
            self.assertEqual(err2["code"], "POLICY_ERROR")
            film["assets"] = [{"path": "../../outside.glb"}]
            film_path.write_text(json.dumps(film))
            self.assertEqual(tool_error(self.c.tool("project_validate", {"project": str(proj)}))["code"], "VALIDATION_ERROR")
        finally:
            film["assets"] = [{"path": "assets/model.glb", "id": "hero", "kind": "glb"}]
            film_path.write_text(json.dumps(film))

    def test_preview_v2_settings_and_comparable(self):
        proj = make_v2_project(self.ws, backend="cpu_pt", quality="final", samples_spp=32, post="neon")
        p = tool_payload(self.c.tool("preview_frame", {"project": str(proj), "frame": 1}))
        self.assertTrue(p["comparable"])
        self.assertEqual((p["backend"], p["quality"], p["samples_spp"], p["post"]),
                         ("cpu_pt", "final", 32, "neon"))
        r = tool_payload(self.c.tool("render_video", {"project": str(proj), "format": "mp4"}))
        match = [f for f in r["manifest"]["frames"] if f["index"] == 1][0]
        self.assertEqual(p["pixel_blake3"], match["pixel_blake3"])
        self.assertEqual(p["raw_sha256"], match["raw_sha256"])
        self.assertEqual(r["backend"], "cpu_pt")
        self.assertEqual(r["policy"], "bit-exact")

        # Overrides and perceptual backends are never marked comparable.
        ov = tool_payload(self.c.tool("preview_frame", {"project": str(proj), "frame": 1,
                                                        "quality": "draft", "spp": 4, "backend": "cpu_raster"}))
        self.assertFalse(ov["comparable"])
        self.assertEqual(ov["quality"], "draft")
        self.assertEqual(ov["samples_spp"], 4)
        self.assertNotEqual(ov["pixel_blake3"], p["pixel_blake3"])
        gpu = tool_payload(self.c.tool("preview_frame", {"project": str(proj), "frame": 1, "backend": "webgl2"}))
        self.assertFalse(gpu["comparable"])
        self.assertEqual(gpu["policy"], "gpu-perceptual")
        story = tool_payload(self.c.tool("preview_storyboard", {"project": str(proj),
                                                                "times_s": [0.0, 0.25], "backend": "webgpu", "post": "night"}))
        self.assertFalse(story["comparable"])
        self.assertEqual(story["backend"], "webgpu")
        self.assertEqual(len(story["frames"]), 2)

    def test_exr_sequence_and_audio_overlays(self):
        proj = make_v2_project(self.ws)
        out = tool_payload(self.c.tool("render_video", {"project": str(proj), "format": "exr_sequence"}))
        self.assertEqual(out["manifest_v2"]["exr_sequence"], True)
        self.assertEqual(out["manifest_v2"]["version"], 2)
        self.assertIsNotNone(out["audio_sha256"])
        exr_dir = Path(out["video_path"])
        exr_files = sorted(exr_dir.glob("*.exr"))
        self.assertEqual(len(exr_files), 4)
        self.assertTrue(all(f.read_bytes().startswith(b"\x76\x2f\x31\x01") for f in exr_files))
        self.assertEqual(out["manifest"]["frames"][0]["exr_sha256"],
                         hashlib.sha256(exr_files[0].read_bytes()).hexdigest())
        audio = Path(out["manifest_v2"]["audio_path"])
        self.assertTrue(audio.is_file())
        self.assertEqual(out["audio_sha256"], hashlib.sha256(audio.read_bytes()).hexdigest())
        self.assertTrue(tool_payload(self.c.tool("verify_artifact", {"manifest": out["manifest_path"]}))["ok"])
        # Also exercise bitexact ffmpeg audio muxing in mp4.
        mp4 = tool_payload(self.c.tool("render_video", {"project": str(proj), "format": "mp4", "audio_codec": "aac"}))
        self.assertEqual(mp4["policy"], "bit-exact")
        self.assertIsNotNone(mp4["audio_sha256"])
        self.assertTrue(tool_payload(self.c.tool("verify_artifact", {"manifest": mp4["manifest_path"]}))["ok"])
        # pcm_s16le audio codec for mov output path.
        mov = tool_payload(self.c.tool("render_video", {"project": str(proj), "format": "mp4",
                                                        "out": "out/film.mov"}))
        self.assertEqual(mov["manifest"]["encoder"]["audio_codec"], "pcm_s16le")
        self.assertTrue(Path(mov["video_path"]).is_file())

    def test_render_farm_parallel_deterministic_resume(self):
        proj = make_v2_project(self.ws, audio=None, audio_out=None, exr=False)
        env4 = {**self.env, "C3D_MOCK_SLEEP": "0.15"}
        c4 = RpcClient(env4)
        try:
            t0 = time.monotonic()
            f4 = tool_payload(c4.tool("render_farm", {"project": str(proj), "start_frame": 0,
                                                      "end_frame": 3, "workers": 4, "format": "mp4"}))
            dt4 = time.monotonic() - t0
        finally:
            c4.close()
        self.assertEqual(f4["frame_count"], 4)
        self.assertEqual([f["index"] for f in f4["manifest"]["frames"]], [0, 1, 2, 3])
        self.assertEqual(f4["farm"]["workers"], 4)
        self.assertEqual(f4["farm"]["rendered_frames"], 4)
        self.assertIsNotNone(f4["video_sha256"])
        self.assertEqual(len(tool_images(self.c.tool("render_farm", {"project": str(proj),
                                                                     "start_frame": 0, "end_frame": 3}))), 2)
        # Resume from cache: no frames re-rendered, identical video hash.
        res = tool_payload(self.c.tool("render_farm", {"project": str(proj), "start_frame": 0,
                                                       "end_frame": 3, "workers": 4}))
        self.assertEqual(res["farm"]["reused_frames"], 4)
        self.assertEqual(res["video_sha256"], f4["video_sha256"])
        # Single worker produces byte-identical frames and video (canonical order).
        c1 = RpcClient({**self.env, "C3D_MOCK_SLEEP": "0.15"})
        try:
            t0 = time.monotonic()
            f1 = tool_payload(c1.tool("render_farm", {"project": str(proj), "start_frame": 0,
                                                      "end_frame": 3, "workers": 1,
                                                      "resume": False, "format": "mp4"}))
            dt1 = time.monotonic() - t0
        finally:
            c1.close()
        self.assertEqual(f1["video_sha256"], f4["video_sha256"])
        self.assertEqual(f1["manifest"]["frames"], f4["manifest"]["frames"])
        self.assertLess(dt4, dt1, "4 workers should finish faster than 1 worker")

    def test_verify_policy_cpu_bit_exact_vs_gpu_perceptual(self):
        proj = make_v2_project(self.ws, audio=None, audio_out=None, exr=False, backend="cpu_raster")
        cpu = tool_payload(self.c.tool("render_video", {"project": str(proj), "format": "mp4"}))
        self.assertEqual(tool_payload(self.c.tool("verify_artifact", {"manifest": cpu["manifest_path"]}))["policy"], "bit-exact")
        # CPU backend rejects any byte difference on re-render.
        frames = json.loads(Path(cpu["manifest_path"]).read_text())["frames"]
        orig = frames[0]["pixel_blake3"]
        frames[0]["pixel_blake3"] = "0" * 64
        tampered = dict(json.loads(Path(cpu["manifest_path"]).read_text()), frames=frames)
        err = tool_error(self.c.tool("verify_artifact", {"manifest": tampered, "project": str(proj),
                                                         "video_path": cpu["video_path"]}))
        self.assertEqual(err["code"], "VERIFY_FAILED")
        self.assertTrue(any(m["field"] == "pixel_blake3" for m in err["mismatches"]))

        # GPU backend: perceptual policy, no byte comparison, adapter/lit_pixels required.
        gpu_proj = make_v2_project(self.ws, "gpudemo", audio=None, audio_out=None, exr=False,
                                   backend="webgl2", quality="preview")
        gpu = tool_payload(self.c.tool("render_video", {"project": str(gpu_proj), "format": "mp4"}))
        self.assertEqual(gpu["policy"], "gpu-perceptual")
        self.assertEqual(gpu["manifest_v2"]["adapter"], "mock-gpu-adapter")
        v = tool_payload(self.c.tool("verify_artifact", {"manifest": gpu["manifest_path"]}))
        self.assertTrue(v["ok"])
        self.assertEqual(v["policy"], "gpu-perceptual")
        self.assertEqual(v["tolerance"]["psnr_db"], 30.0)
        # Per-frame golden references within tolerance -> metrics; bad golden -> failure.
        golden = self.tmp / "golden_frames"
        golden.mkdir()
        seq = Path(gpu["manifest_path"]).parent / "sequence"
        for idx in (0, 2, 3):
            (golden / f"{idx:06d}.rgba").write_bytes((seq / f"{idx:06d}.rgba").read_bytes())
        ok_golden = tool_payload(self.c.tool("verify_artifact", {"manifest": gpu["manifest_path"], "golden": str(golden)}))
        self.assertEqual([m["psnr_db"] for m in ok_golden["metrics"]], [99.0, 99.0, 99.0])
        for f in golden.glob("*.rgba"):
            f.write_bytes(bytes([255 - b for b in f.read_bytes()]))
        bad = tool_error(self.c.tool("verify_artifact", {"manifest": gpu["manifest_path"], "golden": str(golden)}))
        self.assertEqual(bad["code"], "VERIFY_FAILED")
        self.assertTrue(any(m["field"] == "perceptual_tolerance" for m in bad["mismatches"]))
        # Missing adapter / gpu_error are rejected under gpu-perceptual policy.
        manifest = json.loads(Path(gpu["manifest_path"]).read_text())
        manifest["manifest_v2"]["adapter"] = None
        env_err = {**self.env, "C3D_MOCK_GPU_ERROR": "GL_INVALID_OPERATION"}
        c_err = RpcClient(env_err)
        try:
            err = tool_error(c_err.tool("verify_artifact", {"manifest": manifest, "project": str(gpu_proj)}))
            self.assertEqual(err["code"], "VERIFY_FAILED")
            fields = {m["field"] for m in err["mismatches"]}
            self.assertIn("gpu_error", fields)
            self.assertIn("adapter", fields)
        finally:
            c_err.close()

    def test_manifest_tamper_detection(self):
        proj = make_v2_project(self.ws, audio=None, audio_out=None, exr=False)
        r = tool_payload(self.c.tool("render_video", {"project": str(proj), "format": "mp4"}))
        mp = Path(r["manifest_path"])
        original = mp.read_text()
        manifest = json.loads(original)
        try:
            manifest["manifest_v2"]["video_sha256"] = "0" * 64
            mp.write_text(json.dumps(manifest))
            err = tool_error(self.c.tool("verify_artifact", {"manifest": str(mp)}))
            self.assertEqual(err["code"], "VERIFY_FAILED")
            self.assertTrue(any(m["field"] == "video_sha256" for m in err["mismatches"]))
            manifest = json.loads(original)
            manifest["frames"][1]["raw_sha256"] = "f" * 64
            mp.write_text(json.dumps(manifest))
            err = tool_error(self.c.tool("verify_artifact", {"manifest": str(mp)}))
            self.assertEqual(err["code"], "VERIFY_FAILED")
            self.assertTrue(any("cached_frame_raw_sha256" in m["field"] for m in err["mismatches"]))
        finally:
            mp.write_text(original)

    def test_v2_templates_create_and_assets(self):
        created = tool_payload(self.c.tool("project_create", {"name": "showcase", "template": "pbr-showcase"}))
        proj = Path(created["project"])
        film = json.loads((proj / "film.json").read_text())
        self.assertEqual(film["quality"], "final")
        self.assertEqual(film["post"], "cinematic")
        self.assertEqual(film["backend"], "cpu_raster")
        self.assertIn("run_v2", (proj / "scene.blood").read_text())
        self.assertIn("../../pkg/cherry3d/video", (proj / "package.blood").read_text())
        self.assertTrue(tool_payload(self.c.tool("project_validate", {"project": str(proj)}))["ok"])

        created2 = tool_payload(self.c.tool("project_create", {"name": "hero", "template": "character"}))
        proj2 = Path(created2["project"])
        glb = proj2 / "assets" / "skinned.glb"
        self.assertTrue(glb.is_file())
        self.assertEqual(glb.read_bytes()[:4], b"glTF")
        assets = tool_payload(self.c.tool("project_assets", {"project": str(proj2)}))["assets"]
        self.assertEqual(len(assets), 1)
        self.assertEqual(assets[0]["id"], "skinned")
        self.assertEqual(assets[0]["sha256"], hashlib.sha256(glb.read_bytes()).hexdigest())
        self.assertTrue(tool_payload(self.c.tool("project_validate", {"project": str(proj2)}))["ok"])


class V2RealHarnessStatusTests(unittest.TestCase):
    """Reports the exact gap left by the parallel L12a harness line."""

    def test_run_v2_harness_availability(self):
        harness = ROOT / "pkg" / "cherry3d" / "video" / "frame.blood"
        pipeline = ROOT / "pkg" / "cherry3d" / "video" / "pipeline_v2.blood"
        if not harness.is_file():
            self.skipTest("pkg/cherry3d/video/frame.blood missing")
        src = harness.read_text(encoding="utf-8") + (
            pipeline.read_text(encoding="utf-8") if pipeline.is_file() else ""
        )
        if "pub fn run_v2" not in src:
            self.skipTest("pending L12a: pkg/cherry3d/video has no run_v2 yet; "
                          "v2 templates, --exr-out/--audio-out/--manifest-out and capabilities "
                          "were validated against the contract stub in test_cherry3d_mcp.py")
        # L12a has published run_v2: validate the pbr-showcase template with the real toolchain.
        c = RpcClient({
            "CHERRY3D_MCP_WORKSPACE": str(ROOT),
            "BLOOD": str(Path.home() / ".blood/bin/blood"),
            "CHERRY3D_MCP_FFMPEG": shutil.which("ffmpeg") or "/usr/bin/ffmpeg",
        })
        try:
            created = tool_payload(c.tool("project_create", {"name": "v2_real_smoke", "template": "pbr-showcase"}))
            resp = c.tool("project_validate", {"project": created["project"]})
            if resp["result"].get("isError"):
                err = tool_error(resp)
                if "pipeline_v2.blood" in err.get("message", ""):
                    self.skipTest("pending L12a compile fix in pkg/cherry3d/video/pipeline_v2.blood: "
                                  + err["message"].splitlines()[0])
                self.fail(err)
            val = tool_payload(resp)
            self.assertTrue(val["ok"])
        finally:
            c.close()
            shutil.rmtree(ROOT / "films" / "v2_real_smoke", ignore_errors=True)


class StreamingDiskBudgetTests(unittest.TestCase):
    """Streaming render path: bounded intermediates + deterministic assembly."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.ws, self.env = make_mock_workspace(root)
        self.env["CHERRY3D_MCP_STREAM_THRESHOLD_BYTES"] = "0"
        self.env["CHERRY3D_MCP_STREAM_BATCH"] = "2"
        self.c = RpcClient(self.env)
        self.proj = make_v2_project(self.ws, audio=None, audio_out=None, exr=False)

    def tearDown(self):
        self.c.close()
        self.tmp.cleanup()

    def _disk_bytes(self, path: Path) -> int:
        return sum(p.stat().st_size for p in path.rglob("*") if p.is_file()) if path.is_dir() else 0

    def test_render_video_streams_without_raw_sequence(self):
        out = tool_payload(self.c.tool("render_video", {"project": str(self.proj), "format": "mp4"}))
        self.assertTrue(out["streaming"])
        cache = Path(out["manifest_path"]).parent
        self.assertEqual(len(list((cache / "sequence").glob("*.rgba"))), 0)
        self.assertEqual(len(list((cache / "frames").rglob("*.rgba"))), 0)
        self.assertEqual(len(list((cache / "frames").rglob("*.png"))), 0)
        self.assertTrue((cache / "sequence" / "000000.png").is_file())
        self.assertEqual(out["frame_count"], 4)
        self.assertEqual(len(out["manifest"]["frames"]), 4)
        for f in out["manifest"]["frames"]:
            self.assertRegex(f["raw_sha256"], r"^[0-9a-f]{64}$")
            self.assertRegex(f["pixel_blake3"], r"^[0-9a-f]{64}$")
        # 4 frames * 64*36*4 = 36 KiB raw; cached PNG samples are far smaller.
        self.assertLess(self._disk_bytes(cache / "sequence"), 4 * 64 * 36 * 4)
        ver = tool_payload(self.c.tool("verify_artifact", {"manifest": out["manifest_path"]}))
        self.assertTrue(ver["ok"])
        self.assertEqual(ver["mismatches"], [])
        # Cache hit uses the sample PNGs and produces the exact same video hash.
        again = tool_payload(self.c.tool("render_video", {"project": str(self.proj), "format": "mp4"}))
        self.assertTrue(again["cached"])
        self.assertEqual(again["video_sha256"], out["video_sha256"])

    def test_render_farm_streaming_workers_and_resume(self):
        env4 = {**self.env, "C3D_MOCK_SLEEP": "0.05"}
        c4 = RpcClient(env4)
        c1 = RpcClient({**self.env, "C3D_MOCK_SLEEP": "0.05"})
        try:
            f4 = tool_payload(c4.tool("render_farm", {"project": str(self.proj),
                                                      "start_frame": 0, "end_frame": 3,
                                                      "workers": 4, "format": "mp4"}))
            f1 = tool_payload(c1.tool("render_farm", {"project": str(self.proj),
                                                      "start_frame": 0, "end_frame": 3,
                                                      "workers": 1, "format": "mp4",
                                                      "resume": False}))
        finally:
            c4.close()
            c1.close()
        self.assertTrue(f4["streaming"])
        self.assertEqual(f4["video_sha256"], f1["video_sha256"])
        self.assertEqual(f4["manifest"]["frames"], f1["manifest"]["frames"])
        self.assertEqual(f4["farm"]["rendered_frames"], 4)
        cache = Path(f4["manifest_path"]).parent
        self.assertEqual(len(list((cache / "frames").rglob("*.rgba"))), 0)
        self.assertEqual(len(list((cache / "sequence").glob("*.rgba"))), 0)
        res = tool_payload(self.c.tool("render_farm", {"project": str(self.proj),
                                                       "start_frame": 0, "end_frame": 3,
                                                       "workers": 4}))
        self.assertEqual(res["farm"]["reused_frames"], 4)
        self.assertEqual(res["video_sha256"], f4["video_sha256"])
        self.assertTrue(tool_payload(self.c.tool("verify_artifact", {"manifest": f4["manifest_path"]}))["ok"])

    def test_streaming_cached_png_tamper_detection(self):
        out = tool_payload(self.c.tool("render_video", {"project": str(self.proj), "format": "mp4"}))
        sample = Path(out["manifest_path"]).parent / "sequence" / "000001.png"
        sample.write_bytes(b"\x00" * sample.stat().st_size)
        err = tool_error(self.c.tool("verify_artifact", {"manifest": out["manifest_path"]}))
        self.assertEqual(err["code"], "VERIFY_FAILED")
        self.assertTrue(any(m["field"] in ("cached_frame_raw_sha256", "cached_frame_png_sha256")
                            for m in err["mismatches"]))


# ---------------------------------------------------------------------------
# GPU bridge tests (stub Chrome speaking the real HTTP frame protocol)
# ---------------------------------------------------------------------------

STUB_CHROME = '''#!/usr/bin/env python3
"""Fake Chrome headless implementing the showcase-gpu.html frame protocol."""
import base64, hashlib, json, os, struct, sys, urllib.parse, urllib.request, zlib
from pathlib import Path

url = next(a for a in sys.argv if a.startswith("http://127.0.0.1:"))
u = urllib.parse.urlparse(url)
q = urllib.parse.parse_qs(u.query)
base = "http://127.0.0.1:" + str(u.port)
token = q["token"][0]
backend = q.get("backend", ["webgl2"])[0]
error = os.environ.get("C3D_STUB_GPU_ERROR") or None
adapter = os.environ.get("C3D_STUB_ADAPTER") or "stub-gpu-adapter"
lit = int(os.environ.get("C3D_STUB_LIT", "1"))
fatal = os.environ.get("C3D_STUB_FATAL")
if fatal:
    try:
        urllib.request.urlopen(base + "/bye?token=" + token + "&error=" + urllib.parse.quote(fatal), timeout=5).read()
    except Exception:
        pass
    sys.exit(0)

def stub_rgba(w, h, idx, seed):
    out = bytearray(w * h * 4)
    for y in range(h):
        for x in range(w):
            o = (y * w + x) * 4
            out[o] = (x * 3 + idx * 7 + seed) & 255
            out[o + 1] = (y * 5 + idx * 11 + seed * 2) & 255
            out[o + 2] = ((x + y) + idx * 13 + seed * 3) & 255
            out[o + 3] = 255
    return bytes(out)

def png_rgba(w, h, rgba):
    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    rows = b"".join(b"\\x00" + rgba[y * w * 4:(y + 1) * w * 4] for y in range(h))
    return (b"\\x89PNG\\r\\n\\x1a\\n"
            + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(rows, 6)) + chunk(b"IEND", b""))

def post(path, data, content_type="application/json"):
    req = urllib.request.Request(base + path, data=data,
                                 headers={"Content-Type": content_type}, method="POST")
    with urllib.request.urlopen(req, timeout=30) as r:
        r.read()

while True:
    with urllib.request.urlopen(base + "/next?token=" + token, timeout=30) as r:
        job = json.loads(r.read())
    if job.get("done") or job.get("retry"):
        if job.get("done"):
            break
        continue
    idx, w, h = int(job["index"]), int(job["width"]), int(job["height"])
    raw = stub_rgba(w, h, idx, int(job["seed"]))
    stats = {"frame_index": idx, "time_s": job["time_s"], "width": w, "height": h,
             "pixel_blake3": hashlib.sha256(raw).hexdigest(), "backend": backend,
             "seed": int(job["seed"]), "adapter": adapter, "gpu_error": error,
             "lit_pixels": (w * h if lit else 0), "gpu_ms": 1.25}
    if error:
        post(f"/result?token={token}&index={idx}&phase=meta",
             json.dumps({"stats": stats}).encode())
    else:
        post(f"/result?token={token}&index={idx}&phase=meta",
             json.dumps({"stats": stats,
                         "png_b64": base64.b64encode(png_rgba(w, h, raw)).decode()}).encode())
        post(f"/result?token={token}&index={idx}&phase=raw", raw, "application/octet-stream")
try:
    urllib.request.urlopen(base + "/bye?token=" + token, timeout=5).read()
except Exception:
    pass
'''


def stub_rgba(w: int, h: int, idx: int, seed: int) -> bytes:
    out = bytearray(w * h * 4)
    for y in range(h):
        for x in range(w):
            o = (y * w + x) * 4
            out[o] = (x * 3 + idx * 7 + seed) & 255
            out[o + 1] = (y * 5 + idx * 11 + seed * 2) & 255
            out[o + 2] = ((x + y) + idx * 13 + seed * 3) & 255
            out[o + 3] = 255
    return bytes(out)


class GpuBackendTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.ws, self.env = make_mock_workspace(root)
        self.chrome = root / "stub_chrome"
        self.chrome.write_text(STUB_CHROME)
        self.chrome.chmod(0o755)
        self.env["CHERRY3D_MCP_CHROME"] = str(self.chrome)
        self.env["CHERRY3D_MCP_GPU_FLAGS"] = "--headless=new"
        self.c = RpcClient(self.env)
        self.proj = make_v2_project(self.ws, "gpu_demo", backend="webgl2",
                                    audio=None, audio_out=None, exr=False)
        # Minimal valid GLB 2.0 JSON chunk so the showcase GPU harness is chosen.
        js = json.dumps({"meshes": [{"primitives": []}]}).encode("utf-8")
        js += b" " * (4 - len(js) % 4)
        (self.proj / "assets" / "model.glb").write_bytes(
            b"glTF" + struct.pack("<II", 2, 20 + len(js) + 4)
            + struct.pack("<I", len(js)) + b"JSON" + js + b"BIN\x00")

    def tearDown(self):
        self.c.close()
        self.tmp.cleanup()

    def test_gpu_backend_selection_and_frame_protocol(self):
        p = tool_payload(self.c.tool("preview_frame", {"project": str(self.proj), "frame": 1}))
        self.assertEqual(p["backend"], "webgl2")
        self.assertEqual(p["policy"], "gpu-perceptual")
        self.assertFalse(p["comparable"])
        stats = p["stats"]
        for key in ("frame_index", "time_s", "width", "height", "pixel_blake3",
                    "raw_sha256", "lit_pixels", "gpu_ms", "adapter", "gpu_error"):
            self.assertIn(key, stats)
        self.assertEqual(stats["frame_index"], 1)
        self.assertEqual(stats["gpu_error"], None)
        self.assertRegex(stats["pixel_blake3"], r"^[0-9a-f]{64}$")
        self.assertGreater(stats["lit_pixels"], 0)
        self.assertEqual(stats["adapter"], "stub-gpu-adapter")
        seed = int(json.loads((self.proj / "film.json").read_text())["seed"])
        self.assertEqual(p["raw_sha256"], hashlib.sha256(stub_rgba(64, 36, 1, seed)).hexdigest())

        # render_video and render_farm both route through the GPU bridge.
        v = tool_payload(self.c.tool("render_video", {"project": str(self.proj), "format": "mp4"}))
        self.assertEqual(v["backend"], "webgl2")
        self.assertEqual(v["policy"], "gpu-perceptual")
        self.assertEqual(v["manifest_v2"]["adapter"], "stub-gpu-adapter")
        self.assertIsNone(v["manifest_v2"]["gpu_error"])
        self.assertEqual(v["manifest"]["frames"][1]["render_meta"]["lit_pixels"], 64 * 36)
        f = tool_payload(self.c.tool("render_farm", {"project": str(self.proj),
                                                     "start_frame": 0, "end_frame": 1,
                                                     "workers": 2}))
        self.assertEqual(f["backend"], "webgl2")
        self.assertEqual(f["farm"]["rendered_frames"], 2)
        self.assertEqual(f["manifest_v2"]["adapter"], "stub-gpu-adapter")

    def test_gpu_perceptual_policy_ok_rejects_gpu_error_and_low_psnr(self):
        golden = Path(self.tmp.name) / "golden"
        golden.mkdir()
        film = json.loads((self.proj / "film.json").read_text())
        for i in range(4):
            (golden / f"{i:06d}.rgba").write_bytes(stub_rgba(64, 36, i, film["seed"]))
        v = tool_payload(self.c.tool("render_video", {"project": str(self.proj), "format": "mp4"}))
        ok = tool_payload(self.c.tool("verify_artifact", {"manifest": v["manifest_path"],
                                                          "golden": str(golden)}))
        self.assertTrue(ok["ok"])
        self.assertEqual(ok["policy"], "gpu-perceptual")
        self.assertEqual([m["psnr_db"] for m in ok["metrics"]], [99.0, 99.0, 99.0])
        self.assertEqual(ok["tolerance"]["psnr_db"], 30.0)
        self.assertEqual(ok["tolerance"]["ssim"], 0.95)
        # Low PSNR against a corrupted golden must fail with real metrics.
        for f in golden.glob("*.rgba"):
            f.write_bytes(bytes(255 - b for b in f.read_bytes()))
        bad = tool_error(self.c.tool("verify_artifact", {"manifest": v["manifest_path"],
                                                         "golden": str(golden)}))
        self.assertEqual(bad["code"], "VERIFY_FAILED")
        self.assertFalse(bad["ok"])
        self.assertTrue(any(m["field"] == "perceptual_tolerance" for m in bad["mismatches"]))
        self.assertLess(bad["metrics"][0]["psnr_db"], 30.0)
        # GPU error is rejected explicitly.
        c_err = RpcClient({**self.env, "C3D_STUB_GPU_ERROR": "GL_INVALID_OPERATION"})
        try:
            err = tool_error(c_err.tool("verify_artifact", {"manifest": v["manifest_path"],
                                                            "project": str(self.proj)}))
            self.assertEqual(err["code"], "VERIFY_FAILED")
            self.assertTrue(any(m["field"] == "gpu_error" for m in err["mismatches"]))
        finally:
            c_err.close()
        # Unlit frames are rejected.
        c_dark = RpcClient({**self.env, "C3D_STUB_LIT": "0"})
        try:
            err = tool_error(c_dark.tool("verify_artifact", {"manifest": v["manifest_path"],
                                                             "project": str(self.proj)}))
            self.assertTrue(any(m["field"] == "lit_pixels" for m in err["mismatches"]))
        finally:
            c_dark.close()

    def test_gpu_manifest_consistency_and_cpu_reference_autodiscovery(self):
        # First render the same project with the declared CPU backend to create
        # reference frames under the scene's recipe hash.
        cpu_proj = make_v2_project(self.ws, "cpu_ref", backend="cpu_raster",
                                   audio=None, audio_out=None, exr=False)
        cpu = tool_payload(self.c.tool("render_video", {"project": str(cpu_proj), "format": "mp4"}))
        self.assertEqual(cpu["policy"], "bit-exact")
        # Copy the CPU cache under the scene recipe hash of the GPU project.
        # The two projects only differ in backend, so compute the GPU project's
        # scene recipe hash (with film.json's CPU backend) via project_validate
        # on a CPU copy of the GPU film.
        gpu_film_path = self.proj / "film.json"
        gpu_film = json.loads(gpu_film_path.read_text())
        cpu_film = dict(gpu_film, backend="cpu_raster")
        gpu_film_path.write_text(json.dumps(cpu_film, indent=2) + "\n")
        try:
            validate = tool_payload(self.c.tool("project_validate", {"project": str(self.proj)}))
            scene_hash = validate["recipe_hash"]
        finally:
            gpu_film_path.write_text(json.dumps(gpu_film, indent=2) + "\n")
        scene_cache = self.proj / ".cherry3d" / "cache" / scene_hash
        scene_cache.mkdir(parents=True, exist_ok=True)
        cpu_seq = Path(cpu["manifest_path"]).parent / "sequence"
        seq_dir = scene_cache / "sequence"
        seq_dir.mkdir(exist_ok=True)
        for f in cpu_seq.glob("*.png"):
            shutil.copyfile(f, seq_dir / f.name)
        cpu_manifest = dict(json.loads(Path(cpu["manifest_path"]).read_text()), recipe_hash=scene_hash)
        (scene_cache / "manifest.json").write_text(json.dumps(cpu_manifest) + "\n")

        # Render on WebGPU and verify against the auto-discovered CPU frames.
        gpu_proj = make_v2_project(self.ws, "wgpu_demo", backend="webgpu",
                                   audio=None, audio_out=None, exr=False)
        js = json.dumps({"meshes": [{"primitives": []}]}).encode("utf-8")
        js += b" " * (4 - len(js) % 4)
        (gpu_proj / "assets" / "model.glb").write_bytes(
            b"glTF" + struct.pack("<II", 2, 20 + len(js) + 4)
            + struct.pack("<I", len(js)) + b"JSON" + js + b"BIN\x00")
        v = tool_payload(self.c.tool("render_video", {"project": str(gpu_proj), "format": "mp4"}))
        self.assertEqual(v["backend"], "webgpu")
        self.assertEqual(v["policy"], "gpu-perceptual")
        self.assertEqual(v["manifest_v2"]["adapter"], "stub-gpu-adapter")
        self.assertIsNone(v["manifest_v2"]["gpu_error"])
        manifest = json.loads(Path(v["manifest_path"]).read_text())
        self.assertEqual(manifest["manifest_v2"]["backend"], "webgpu")
        self.assertEqual(manifest["manifest_v2"]["policy"], "gpu-perceptual")
        # Tampering with the declared adapter is caught.
        manifest["manifest_v2"]["adapter"] = None
        tampered = self.tmp.name + "/tampered_manifest.json"
        Path(tampered).write_text(json.dumps(manifest))
        err = tool_error(self.c.tool("verify_artifact", {"manifest": tampered,
                                                         "project": str(gpu_proj)}))
        self.assertTrue(any(m["field"] == "adapter" for m in err["mismatches"]))
        self.assertEqual(v["backend"], "webgpu")

    def test_gpu_context_loss_reports_typed_error_without_hang(self):
        # Simulates webglcontextlost / device.lost / harness I/O failure: the
        # stub reports a fatal error via /bye?error= and the MCP must fail fast
        # with RENDER_ERROR rather than waiting for the 60s frame timeout.
        c_fatal = RpcClient({**self.env, "C3D_STUB_FATAL": "WEBGL2 context lost"})
        try:
            t0 = time.monotonic()
            err = tool_error(c_fatal.tool("preview_frame", {"project": str(self.proj), "frame": 0}))
            self.assertEqual(err["code"], "RENDER_ERROR")
            self.assertIn("WEBGL2 context lost", err["message"])
            self.assertLess(time.monotonic() - t0, 15.0)
        finally:
            c_fatal.close()

    def test_capabilities_and_cpu_backends_unchanged(self):
        info = tool_payload(self.c.tool("engine_info"))
        cap = info["capabilities_v2"]
        self.assertIn("gpu-perceptual", cap["verification_policy"])
        self.assertEqual(cap["verification_policy"]["gpu-perceptual"]["byte_comparison"], False)
        self.assertEqual(cap["determinism_levels"]["gpu-perceptual"]["preview_comparable"], False)
        cpu_proj = make_v2_project(self.ws, "cpu_compat", backend="cpu_raster",
                                   audio=None, audio_out=None, exr=False)
        p = tool_payload(self.c.tool("preview_frame", {"project": str(cpu_proj), "frame": 0}))
        self.assertTrue(p["comparable"])
        self.assertEqual(p["policy"], "bit-exact")
        v = tool_payload(self.c.tool("render_video", {"project": str(cpu_proj), "format": "mp4"}))
        self.assertEqual(p["pixel_blake3"], v["manifest"]["frames"][0]["pixel_blake3"])
        self.assertTrue(tool_payload(self.c.tool("verify_artifact", {"manifest": v["manifest_path"]}))["ok"])


class ShaderSingleSourceTests(unittest.TestCase):
    """Production GLSL/WGSL lives only in `.blood`; browser harnesses use generated JS."""

    def setUp(self):
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        import cherry3d_mcp as m
        self.m = m

    def test_generated_module_matches_blood_literals(self):
        shaders = self.m.extract_all_shaders(ROOT)
        self.assertEqual(len(shaders), len(self.m.GPU_SHADER_LITERALS))
        self.assertEqual(set(shaders), set(self.m.SHADER_JS_EXPORTS))
        js = (ROOT / "bench/browser/shaders.js").read_text(encoding="utf-8")
        self.assertEqual(js, self.m.generate_shaders_js(ROOT))
        for key, export in self.m.SHADER_JS_EXPORTS.items():
            self.assertIn(f"export const {export} = `{shaders[key]}`;", js)

    def test_no_inline_shader_copies_in_browser_harnesses(self):
        self.assertEqual(self.m.check_shaders_single_source(ROOT), [])
        bench = (ROOT / "bench/browser/gl-host-bench.js").read_text(encoding="utf-8")
        page = (ROOT / "bench/browser/wgpu-pbr.html").read_text(encoding="utf-8")
        self.assertNotIn("#version 300 es", bench)
        self.assertNotIn('<script type="x-shader/wgsl"', page)
        self.assertIn("from './shaders.js'", bench)
        self.assertIn("from './shaders.js'", page)

    def test_mcp_serves_exact_blood_shader_bytes(self):
        cfg = self.m.Config(workspace=ROOT)
        with tempfile.TemporaryDirectory() as tmp:
            session = self.m.GpuHarnessSession(
                cfg, "webgl2", ROOT / "tools/mcp/sample-film", Path(tmp), 64, 36)
            try:
                expected = self.m.extract_all_shaders(ROOT)
                self.assertEqual(set(session._shaders), set(expected))
                for key, body in expected.items():
                    self.assertEqual(session._shaders[key], body.encode("utf-8"))
            finally:
                session.close()

    def test_check_shaders_gate_rejects_reintroduced_inline_copy(self):
        proc = subprocess.run([sys.executable, str(SERVER), "--check-shaders"],
                              capture_output=True, text=True)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            for rel, _ in self.m.GPU_SHADER_LITERALS.values():
                target = root / rel
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes((ROOT / rel).read_bytes())
            browser = root / "bench/browser"
            browser.mkdir(parents=True)
            (browser / "shaders.js").write_text(self.m.generate_shaders_js(root), encoding="utf-8")
            (browser / "gl-host-bench.js").write_text(
                "import { GLSL_PBR_VS } from './shaders.js';\n"
                "export { GLSL_PBR_VS };\nconst S = `#version 300 es\n`;\n", encoding="utf-8")
            (browser / "wgpu-pbr.html").write_text(
                '<script type="x-shader/wgsl" id="WGSL_PBR_VS">\n</script>\n', encoding="utf-8")
            errors = self.m.check_shaders_single_source(root)
            self.assertTrue(any("inline GLSL copy" in e for e in errors), errors)
            self.assertTrue(any("inline WGSL copy" in e for e in errors), errors)


class QualityAndResolutionSingleSourceTests(unittest.TestCase):
    """One quality/spp ladder and one precedence chain across Blood and MCP."""

    def setUp(self):
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        import cherry3d_mcp as m
        self.m = m

    @staticmethod
    def _quality_spp_from_blood() -> dict[str, int]:
        src = (ROOT / "pkg/cherry3d/render/options.blood").read_text(encoding="utf-8")
        fn = src.split("pub fn QualityPreset.spp", 1)[1].split("\n}", 1)[0]
        return {
            name.lower(): int(val.rstrip("u32"))
            for name, val in re.findall(r"\.(Draft|Preview|Final|Film)\s*=>\s*(\d+u32)", fn)
        }

    def test_mcp_spp_ladder_mirrors_blood_quality_preset(self):
        blood = self._quality_spp_from_blood()
        self.assertEqual(blood, {"draft": 1, "preview": 4, "final": 16, "film": 64})
        self.assertEqual(self.m.DEFAULT_SPP_BY_QUALITY, blood)
        self.assertEqual(self.m.capabilities_v2()["default_samples_spp"], blood)

    def test_no_divergent_quality_post_table(self):
        options = (ROOT / "pkg/cherry3d/render/options.blood").read_text(encoding="utf-8")
        self.assertIn("pub fn QualityPreset.post_settings", options)
        assets = (ROOT / "pkg/cherry3d/video/assets.blood").read_text(encoding="utf-8")
        q2o = assets.split("pub fn quality_to_options", 1)[1].split("\n}", 1)[0]
        self.assertIn("QualityPreset.post_settings(q)", q2o)
        self.assertNotIn("PostSettings {", q2o)
        # Single canonical ladder: render/cpu delegates to it instead of
        # keeping a second (possibly divergent) fallback table.
        cpu = (ROOT / "pkg/cherry3d/render/cpu/scene_render_v2.blood").read_text(encoding="utf-8")
        eff = cpu.split("pub fn v2_effective_config", 1)[1].split("\n}", 1)[0]
        canonical = options.split("pub fn QualityPreset.post_settings", 1)[1].split("\n}", 1)[0]
        self.assertIn("QualityPreset.post_settings(o.quality)", eff)
        self.assertNotIn("PostSettings {", eff)
        self.assertIn(".Film => PostSettings.cinematic()", canonical)
        for field in ("bloom", "bloom_strength", "fxaa", "dof", "ssao"):
            self.assertTrue(re.findall(rf"{field}:\s*([^\n]+)", canonical),
                            f"missing {field} in canonical QualityPreset.post_settings")

    def test_resolution_order_defaults_then_post_then_film_then_cli(self):
        # No film keys: draft defaults, neutral post/color, spp 1, ssaa 1.
        base = self.m.resolve_effective_settings({"title": "x"})
        self.assertEqual((base["quality"], base["post"], base["samples_spp"], base["ssaa"], base["exposure"]),
                         ("draft", "neutral", 1, 1, 1.0))
        # Quality overrides recompute the spp default; post preset sets exposure.
        quality = self.m.resolve_effective_settings({}, {"quality": "film"})
        self.assertEqual(quality["samples_spp"], 64)
        post = self.m.resolve_effective_settings({}, {"post": "neon"})
        self.assertEqual(post["exposure"], 1.15)
        # film.json wins over quality/post defaults, CLI wins over film.json.
        film = {"quality": "final", "post": "cinematic", "samples_spp": 8, "ssaa": 2}
        self.assertEqual(self.m.resolve_effective_settings(film)["samples_spp"], 8)
        cli = self.m.resolve_effective_settings(film, {"quality": "draft", "post": "night", "spp": 32, "ssaa": 3})
        self.assertEqual((cli["quality"], cli["post"], cli["samples_spp"], cli["ssaa"], cli["exposure"]),
                         ("draft", "night", 32, 3, 0.85))

    def test_preview_frame_resolves_cli_over_film_over_preset(self):
        with tempfile.TemporaryDirectory() as td:
            ws, env = make_mock_workspace(Path(td))
            client = RpcClient(env)
            try:
                proj = make_v2_project(ws, "prec", quality="final", post="cinematic", ssaa=3)
                film_path = proj / "film.json"
                film = json.loads(film_path.read_text(encoding="utf-8"))
                del film["samples_spp"]
                film_path.write_text(json.dumps(film), encoding="utf-8")
                # film.json quality=final + no samples_spp -> canonical 16 spp.
                base = tool_payload(client.tool("preview_frame", {"project": str(proj), "frame": 0}))
                self.assertEqual((base["quality"], base["post"], base["samples_spp"], base["ssaa"]),
                                 ("final", "cinematic", 16, 3))
                # CLI wins over film.json for post, quality (recomputing spp) and ssaa.
                cli = tool_payload(client.tool("preview_frame", {
                    "project": str(proj), "frame": 0, "quality": "film", "post": "night", "ssaa": 2,
                }))
                self.assertEqual((cli["quality"], cli["post"], cli["samples_spp"], cli["ssaa"]),
                                 ("film", "night", 64, 2))
                self.assertNotEqual(base["recipe_hash"], cli["recipe_hash"])
            finally:
                client.close()

    def test_sample_film_render_video_and_verify_artifact(self):
        srv = self.m.Server(self.m.Config(workspace=ROOT))
        vid = srv.tool_render_video({"project": "tools/mcp/sample-film", "format": "mp4",
                                     "shots": ["opening"]})[0]
        self.assertEqual((vid["quality"], vid["manifest_v2"]["samples_spp"],
                          vid["manifest_v2"]["ssaa"], vid["manifest_v2"]["post"]),
                         ("draft", 1, 1, "neutral"))
        self.assertTrue(srv.tool_verify_artifact({"manifest": vid["manifest_path"]})["ok"])


# ---------------------------------------------------------------------------
# GPU session lifecycle / memory safety (no real Chrome, mocks only)
# ---------------------------------------------------------------------------


class FakeChromeProc:
    """In-memory stand-in for `subprocess.Popen` running Chrome headless."""

    def __init__(self, pid: int = 999999) -> None:
        self.pid = pid
        self.returncode: int | None = None
        self.signals: list[int] = []

    def send_signal(self, sig: int) -> None:
        self.signals.append(sig)
        self.returncode = -sig

    def terminate(self) -> None:
        self.send_signal(signal.SIGTERM)

    def kill(self) -> None:
        self.send_signal(signal.SIGKILL)

    def poll(self) -> int | None:
        return self.returncode

    def wait(self, timeout: float | None = None) -> int | None:
        return self.returncode


class GpuSessionLifecycleTests(unittest.TestCase):
    """Process-wide session cap, deterministic close and process hygiene."""

    def setUp(self):
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        import cherry3d_mcp as m
        self.m = m
        self.tmp = tempfile.TemporaryDirectory()
        self.cache = Path(self.tmp.name)
        self.cfg = m.Config(workspace=ROOT)
        for sess in list(getattr(m.GpuHarnessSession, "_live", ())):
            sess.close()

    def tearDown(self):
        for sess in list(getattr(self.m.GpuHarnessSession, "_live", ())):
            sess.close()
        self.tmp.cleanup()

    def live(self):
        return list(getattr(self.m.GpuHarnessSession, "_live", ()))

    def fake_start(self, session):
        """Simulate a launched Chrome without spawning any OS process."""
        session.proc = FakeChromeProc()

    def session_patch(self):
        # Plain function replacement: unlike autospec/Mock, it does not retain
        # call arguments (and thus a strong ref to the session) for weakref GC.
        test = self

        def fake_start(session):
            test.fake_start(session)

        return mock.patch.object(self.m.GpuHarnessSession, "start", fake_start)

    def test_two_servers_cannot_hold_two_live_gpu_sessions(self):
        with self.session_patch():
            s1 = self.m.Server(self.cfg)
            s2 = self.m.Server(self.cfg)
            first = s1._gpu_session("webgl2", ROOT, self.cache, 64, 36)
            first_proc = first.proc
            second = s2._gpu_session("webgl2", ROOT, self.cache, 64, 36)
            self.assertIsNot(first, second)
            self.assertEqual(self.live(), [second])
            self.assertLessEqual(len(self.live()), self.m.GpuHarnessSession.MAX_LIVE)
            self.assertTrue(first.stopped.is_set())
            self.assertIn(signal.SIGTERM, first_proc.signals)
            self.assertEqual(first_proc.returncode, -signal.SIGTERM)
            self.assertFalse(second.stopped.is_set())
            s1.close()
            s2.close()

    def test_server_close_closes_all_sessions_and_is_idempotent(self):
        with mock.patch.object(self.m.GpuHarnessSession, "MAX_LIVE", 2), self.session_patch():
            srv = self.m.Server(self.cfg)
            a = srv._gpu_session("webgl2", ROOT, self.cache, 64, 36)
            b = srv._gpu_session("webgpu", ROOT, self.cache, 64, 36)
            procs = (a.proc, b.proc)
            self.assertEqual(self.live(), [a, b])
            srv.close()
            srv.close()  # idempotent
            for sess, proc in zip((a, b), procs):
                self.assertTrue(sess.stopped.is_set())
                self.assertIsNone(sess.proc)
                self.assertIn(signal.SIGTERM, proc.signals)
                self.assertEqual(proc.wait(), -signal.SIGTERM)
            self.assertEqual(self.live(), [])
            self.assertEqual(srv._gpu_sessions, {})

    def test_repeated_server_sweep_keeps_at_most_one_chrome(self):
        procs: list[FakeChromeProc] = []

        def fake_start(session):
            proc = FakeChromeProc()
            procs.append(proc)
            session.proc = proc

        with mock.patch.object(self.m.GpuHarnessSession, "start", fake_start):
            # Five independent Servers, as in a sweep that forgets to call close.
            for _ in range(5):
                srv = self.m.Server(self.cfg)
                sess = srv._gpu_session("webgl2", ROOT, self.cache, 64, 36)
                self.assertEqual(self.live(), [sess])
                self.assertLessEqual(len(self.live()), 1)
            self.assertEqual(len(procs), 5)
            for earlier in procs[:-1]:
                self.assertIn(signal.SIGTERM, earlier.signals)
            # A well-behaved caller using the context manager leaves nothing alive.
            with self.m.Server(self.cfg) as srv:
                srv._gpu_session("webgl2", ROOT, self.cache, 64, 36)
                self.assertEqual(len(self.live()), 1)
            self.assertEqual(self.live(), [])
            self.assertIn(signal.SIGTERM, procs[-1].signals)

    def test_close_removes_all_registry_and_atexit_references(self):
        with self.session_patch():
            srv = self.m.Server(self.cfg)
            sess = srv._gpu_session("webgl2", ROOT, self.cache, 64, 36)
            self.assertEqual(self.live(), [sess])
            self.assertTrue(getattr(sess, "_atexit_registered", True))
            ref = weakref.ref(sess)
            srv.close()
            self.assertEqual(self.live(), [])
            self.assertEqual(srv._gpu_sessions, {})
            self.assertFalse(getattr(sess, "_atexit_registered", True))
            del sess
            gc.collect()
            self.assertIsNone(ref())

    def test_close_escalates_to_sigkill_on_terminate_timeout(self):
        class HangingProc(FakeChromeProc):
            def wait(self, timeout=None):
                if signal.SIGTERM in self.signals and signal.SIGKILL not in self.signals:
                    raise subprocess.TimeoutExpired(cmd="chrome", timeout=timeout or 5)
                return self.returncode

        with self.session_patch():
            srv = self.m.Server(self.cfg)
            sess = srv._gpu_session("webgl2", ROOT, self.cache, 64, 36)
            proc = HangingProc()
            sess.proc = proc
            srv.close()
            self.assertEqual(proc.signals, [signal.SIGTERM, signal.SIGKILL])
            self.assertIsNone(sess.proc)
            self.assertEqual(self.live(), [])

    def test_serve_shutdown_closes_gpu_sessions(self):
        req = json.dumps({"jsonrpc": "2.0", "id": 1, "method": "ping"}).encode() + b"\n"
        inp = mock.Mock()
        inp.readline.side_effect = [req, b""]
        out = mock.Mock()
        servers: list = []
        real_server = self.m.Server

        def capture(cfg):
            srv = real_server(cfg)
            servers.append(srv)
            return srv

        with mock.patch.object(self.m, "Server", side_effect=capture):
            self.m.serve(stdin=inp, stdout=out, cfg=self.cfg)
        self.assertEqual(len(servers), 1)
        self.assertTrue(servers[0]._closed)
        self.assertEqual(self.live(), [])


class OneShotCallTests(unittest.TestCase):
    """`--call` runs a single MCP tool without a persistent stdio server or Chrome."""

    def run_call(self, *args: str, env: dict | None = None):
        e = {"CHERRY3D_MCP_WORKSPACE": str(ROOT)}
        if env:
            e.update(env)
        return subprocess.run(
            [sys.executable, str(SERVER), "--call", *args],
            capture_output=True, text=True, env={**os.environ, **e}, timeout=90,
        )

    def test_call_engine_info_ok_without_chrome(self):
        proc = self.run_call("engine_info")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        out = json.loads(proc.stdout)
        self.assertTrue(out["ok"])
        self.assertIn("engine", out)
        self.assertEqual(out["tool"], "engine_info")
        self.assertIn("engine_version", out["result"])
        self.assertEqual(out["files"], [])

    def test_call_unknown_tool_exits_2(self):
        proc = self.run_call("no_existe")
        self.assertEqual(proc.returncode, 2)
        self.assertEqual(proc.stdout, "")
        self.assertIn("unknown tool", proc.stderr)

    def test_call_invalid_fields_exit_2(self):
        proc = self.run_call("engine_info", '{"nope": 1}')
        self.assertEqual(proc.returncode, 2)
        self.assertEqual(proc.stdout, "")
        self.assertIn("field", proc.stderr)
        bad_json = self.run_call("engine_info", "{not json")
        self.assertEqual(bad_json.returncode, 2)
        self.assertEqual(bad_json.stdout, "")
        bad_args = self.run_call("preview_frame", "[]")
        self.assertEqual(bad_args.returncode, 2)
        self.assertEqual(bad_args.stdout, "")

    def test_call_preview_frame_writes_blobs_and_json_only_skips_them(self):
        with tempfile.TemporaryDirectory() as td:
            ws, env = make_mock_workspace(Path(td))
            out_dir = Path(td) / "out"
            args = json.dumps({"project": "films/demo", "frame": 0})
            proc = self.run_call("preview_frame", args, "--out-dir", str(out_dir), env=env)
            self.assertEqual(proc.returncode, 0, proc.stderr)
            out = json.loads(proc.stdout)
            self.assertTrue(out["ok"])
            self.assertEqual(out["tool"], "preview_frame")
            self.assertIn("pixel_blake3", out["result"])
            self.assertIn("raw_sha256", out["result"])
            self.assertEqual(len(out["files"]), 1)
            self.assertEqual(out["files"][0]["name"], "image_0.png")
            self.assertGreater(out["files"][0]["bytes"], 0)
            blob = Path(out["files"][0]["path"])
            self.assertTrue(blob.is_file())
            self.assertEqual(blob.read_bytes(), (out_dir / "image_0.png").read_bytes())
            self.assertEqual(proc.stderr, "")

            json_only_dir = Path(td) / "json_only"
            proc2 = self.run_call("preview_frame", args, "--out-dir", str(json_only_dir),
                                  "--json-only", env=env)
            self.assertEqual(proc2.returncode, 0, proc2.stderr)
            out2 = json.loads(proc2.stdout)
            self.assertTrue(out2["ok"])
            self.assertEqual(out2["files"][0]["name"], "image_0.png")
            self.assertFalse(json_only_dir.exists())


class StillsFacadeTests(unittest.TestCase):
    """`tools/cherry3d stills --help` and `--dry-run` never render or launch Chrome."""

    @staticmethod
    def run_stills(*args: str):
        wrapper = ROOT / "tools" / "cherry3d"
        return subprocess.run(
            [str(wrapper), "stills", *args],
            capture_output=True, text=True, timeout=60,
        )

    def test_stills_help_lists_options_without_rendering(self):
        proc = self.run_stills("--help")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertIn("--at", proc.stdout)
        self.assertIn("--out", proc.stdout)
        self.assertIn("--dry-run", proc.stdout)
        self.assertNotIn('"frames"', proc.stdout)

    def test_stills_dry_run_emits_plan_json_without_rendering(self):
        proc = self.run_stills("tools/mcp/sample-film", "--at", "f0,f1", "--dry-run", "--json")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        plan = json.loads(proc.stdout)
        self.assertEqual(plan["project"], "tools/mcp/sample-film")
        self.assertEqual(len(plan["frames"]), 2)
        self.assertEqual([f["frame"] for f in plan["frames"]], [0, 1])
        self.assertEqual(plan["frames"][0]["time_s"], 0.0)
        self.assertTrue(plan["dry_run"])
        self.assertIn("--call", plan["bridge"])
        self.assertIn("preview_frame", plan["bridge"])
        # Non-finite and negative `--at` values must never reach the JSON plan.
        for bad in ("inf", "-inf", "nan", "-0.5", "f0,1e400"):
            bad_proc = self.run_stills("tools/mcp/sample-film", "--at", bad, "--dry-run", "--json")
            self.assertEqual(bad_proc.returncode, 2, bad)
            self.assertEqual(bad_proc.stdout, "", bad)
            self.assertIn("invalid time", bad_proc.stderr, bad)

    def test_stills_every_set_key_is_accepted_by_preview_frame_schema(self):
        """Every advertised `--set` key must survive `preview_frame` validation."""
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        import cherry3d_mcp as m
        import cherry3d_stills as stills
        from cherry3d_mcp_lib.cli import _validate_call_fields

        help_text = self.run_stills("--help").stdout
        self.assertIn("--set key=value", help_text)
        for key in stills.OVERRIDE_KEYS:
            self.assertRegex(help_text, r"\b" + re.escape(key) + r"\b", key)
        tool_spec = next(t for t in m.Server(m.Config(workspace=ROOT)).tools_list()["tools"]
                         if t["name"] == "preview_frame")
        schema = tool_spec["inputSchema"]
        required = set(schema.get("required", []))
        optional = set(schema["properties"]) - required
        samples = {
            "quality": "draft", "backend": "cpu_raster", "post": "neutral",
            "spp": 4, "samples_spp": 4, "ssaa": 2, "exposure": 1.2,
            "width": 32, "height": 18,
        }
        args = ["tools/mcp/sample-film", "--at", "f0", "--dry-run", "--json"]
        for key in stills.OVERRIDE_KEYS:
            args += ["--set", f"{key}={samples[key]}"]
        proc = self.run_stills(*args)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        plan = json.loads(proc.stdout)
        call_args = plan["frames"][0]["args"]
        self.assertIn("scale", call_args)
        for key, target in stills.OVERRIDE_KEYS.items():
            if target in ("width", "height"):
                continue  # translated to `scale`, not a preview_frame field
            self.assertIn(target, optional, f"--set {key} maps to undeclared field")
            self.assertEqual(call_args[target], samples[key])
        self.assertIsNone(_validate_call_fields(tool_spec, "preview_frame", call_args))


class ModuleLayoutTests(unittest.TestCase):
    """Modular MCP layout preserves the entrypoint contract and module size cap."""

    def test_library_modules_are_bounded_and_entrypoint_reexports_surface(self):
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        import cherry3d_mcp as m
        import cherry3d_mcp_lib as lib

        modules = sorted((Path(lib.__file__).parent).glob("*.py"))
        self.assertGreaterEqual(len(modules), 12)
        for path in modules:
            loc = len(path.read_text(encoding="utf-8").splitlines())
            self.assertLessEqual(loc, 600, f"{path.name} exceeds 600 lines ({loc})")
        for name in lib.__all__:
            self.assertTrue(hasattr(m, name), f"cherry3d_mcp does not re-export {name}")
        for name in m.TOOL_NAMES:
            self.assertTrue(callable(getattr(m.Server, f"tool_{name}")), name)
        self.assertEqual(m.GpuHarnessSession.MAX_LIVE, 1)
        self.assertEqual(m.SOURCE_ROOT, ROOT)
        self.assertEqual(m.MCP_DIR, Path(__file__).resolve().parent)

    def test_entrypoint_import_shares_one_gpu_session_registry_with_library(self):
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        import cherry3d_mcp as m
        import cherry3d_mcp_lib as lib

        self.assertIs(m.GpuHarnessSession, lib.GpuHarnessSession)
        self.assertIs(m.Server, lib.Server)
        self.assertEqual(lib.SOURCE_ROOT, ROOT)


if __name__ == "__main__":
    unittest.main()
