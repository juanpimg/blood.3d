#!/usr/bin/env python3
"""One-shot `stills` facade: delegates each frame to `blood3d_mcp.py --call preview_frame`.

No persistent MCP server, no browser/GPU unless the project asks for a GPU
backend. Every frame is rendered through the same `preview_frame` tool used by
the MCP server, so hashes and recipe remain identical.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MCP_ENTRY = Path(__file__).resolve().parent / "blood3d_mcp.py"

USAGE = """usage: tools/blood3d stills <project> --at f0,f180 [options]

options:
  --at LIST        comma-separated frame indices (`f0`, `f180`) or times in seconds
  --out DIR        output directory (default: <project>/.blood3d/stills)
  --set key=value  MCP override: quality, backend, post, spp/samples_spp, ssaa,
                   exposure, width, height
  --width W        target width (scaled from film.json via `scale`)
  --height H       target height (must be consistent with --width if both given)
  --json           emit one JSON object with frames and recipe_hash
  --dry-run        emit the resolved call plan as JSON without rendering
  -h, --help       show this help
"""

OVERRIDE_KEYS = {
    "quality": "quality",
    "backend": "backend",
    "post": "post",
    "spp": "spp",
    "samples_spp": "spp",
    "ssaa": "ssaa",
    "exposure": "exposure",
    "width": "width",
    "height": "height",
}


def _usage_error(msg: str) -> int:
    print(f"blood3d stills: {msg}", file=sys.stderr)
    return 2


def _parse_at(spec: str) -> tuple[list[dict], str | None]:
    out: list[dict] = []
    for raw in spec.split(","):
        tok = raw.strip()
        if not tok:
            return [], "empty entry in --at"
        if tok.startswith("f") or tok.startswith("F"):
            num = tok[1:]
            if not num.isdigit():
                return [], f"invalid frame '{tok}' in --at"
            out.append({"frame": int(num)})
            continue
        try:
            value = float(tok)
        except ValueError:
            return [], f"invalid time '{tok}' in --at"
        if value < 0 or value != value:
            return [], f"invalid time '{tok}' in --at"
        out.append({"time_s": value})
    if not out:
        return [], "--at requires at least one frame or time"
    return out, None


def _project_dir(project: str) -> Path | None:
    if not project or project.startswith("/") or "\\" in project or ".." in Path(project).parts:
        return None
    path = (ROOT / project).resolve()
    try:
        path.relative_to(ROOT)
    except ValueError:
        return None
    return path if path.is_dir() else (path.parent if path.is_file() else None)


def _film_dimensions(project: str, directory: Path) -> tuple[int, int] | None:
    film = directory / "film.json"
    if not film.is_file():
        return None
    try:
        data = json.loads(film.read_text(encoding="utf-8"))
        return int(data["width"]), int(data["height"])
    except (OSError, ValueError, KeyError, TypeError):
        return None


def _scale_for(width: int | None, height: int | None, base: tuple[int, int] | None) -> float | None:
    if width is None and height is None:
        return None
    if base is None:
        return None
    if width is not None and height is not None:
        sx = width / base[0]
        sy = height / base[1]
        if abs(sx - sy) > 0.01:
            return None
        return sx
    return (width / base[0]) if width is not None else (height / base[1])


def main(argv: list[str] | None = None) -> int:
    args = list(sys.argv[1:] if argv is None else argv)
    if args and args[0] == "stills":
        args = args[1:]
    if not args or args[0] in ("-h", "--help"):
        print(USAGE, end="")
        return 0

    project = ""
    at: list[dict] = []
    out = ""
    width: int | None = None
    height: int | None = None
    overrides: dict[str, object] = {}
    json_out = False
    dry_run = False
    i = 0
    while i < len(args):
        a = args[i]
        if a == "--json":
            json_out = True
        elif a == "--dry-run":
            dry_run = True
        elif a in ("--at", "--out", "--set", "--width", "--height"):
            if i + 1 >= len(args):
                return _usage_error(f"{a} requires a value")
            val = args[i + 1]
            i += 1
            if a == "--at":
                at, err = _parse_at(val)
                if err:
                    return _usage_error(err)
            elif a == "--out":
                out = val
            elif a in ("--width", "--height"):
                if not val.isdigit() or int(val) <= 0:
                    return _usage_error(f"{a} requires a positive integer")
                if a == "--width":
                    width = int(val)
                else:
                    height = int(val)
            else:
                if "=" not in val:
                    return _usage_error("--set requires key=value")
                key, raw = val.split("=", 1)
                key = key.strip()
                if key not in OVERRIDE_KEYS:
                    return _usage_error(f"invalid --set key '{key}'")
                name = OVERRIDE_KEYS[key]
                if key in ("width", "height"):
                    if not raw.isdigit() or int(raw) <= 0:
                        return _usage_error(f"invalid --set '{val}'")
                    if key == "width":
                        width = int(raw)
                    else:
                        height = int(raw)
                    continue
                if name in ("spp", "ssaa"):
                    if not raw.isdigit() or int(raw) <= 0:
                        return _usage_error(f"invalid --set '{val}'")
                    overrides[name] = int(raw)
                elif name == "exposure":
                    try:
                        exposure = float(raw)
                    except ValueError:
                        return _usage_error(f"invalid --set '{val}'")
                    if exposure <= 0:
                        return _usage_error(f"invalid --set '{val}'")
                    overrides[name] = exposure
                else:
                    overrides[name] = raw.strip()
        elif a.startswith("-"):
            return _usage_error(f"unknown flag '{a}'")
        elif not project:
            project = a
        else:
            return _usage_error(f"unexpected argument '{a}'")
        i += 1

    if not project:
        return _usage_error("usage: tools/blood3d stills <project> --at f0,f180 ...")
    if not at:
        return _usage_error("--at requires at least one frame or time")

    directory = _project_dir(project)
    if directory is None:
        return _usage_error(f"project '{project}' must be a relative path inside the workspace")
    base = _film_dimensions(project, directory)
    scale = _scale_for(width, height, base)
    if (width is not None or height is not None) and scale is None:
        return _usage_error("requested --width/--height cannot be resolved from film.json")
    if scale is not None:
        overrides["scale"] = scale

    out_dir = (Path(out) if out.startswith("/") else ROOT / out) if out else (directory / ".blood3d" / "stills")
    out_dir = out_dir.resolve()

    call_args = [{"project": project, **target, **overrides} for target in at]
    bridge = f"python3 tools/mcp/blood3d_mcp.py --call preview_frame <JSON> --out-dir <DIR>"
    if dry_run:
        plan = {
            "project": project,
            "frames": [{"frame": a.get("frame"), "time_s": a.get("time_s", 0.0), "args": c}
                       for a, c in zip(at, call_args)],
            "out": str(out_dir),
            "bridge": bridge,
            "dry_run": True,
        }
        print(json.dumps(plan, sort_keys=True, separators=(",", ":"), ensure_ascii=False))
        return 0

    env = dict(os.environ)
    env["BLOOD3D_MCP_WORKSPACE"] = str(ROOT)
    out_dir.mkdir(parents=True, exist_ok=True)
    entries: list[dict] = []
    recipe_hash = ""
    for item in call_args:
        tmp_dir = out_dir / ".stills_tmp"
        if tmp_dir.exists():
            shutil.rmtree(tmp_dir)
        cmd = [sys.executable, str(MCP_ENTRY), "--call", "preview_frame",
               json.dumps(item, separators=(",", ":")), "--out-dir", str(tmp_dir)]
        proc = subprocess.run(cmd, capture_output=True, text=True, env=env, timeout=1800)
        if proc.returncode != 0:
            if proc.stderr:
                print(proc.stderr, end="", file=sys.stderr)
            if proc.stdout:
                print(proc.stdout, end="")
            return proc.returncode
        try:
            envelope = json.loads(proc.stdout)
        except ValueError:
            print("blood3d stills: invalid MCP one-shot JSON", file=sys.stderr)
            return 1
        if not envelope.get("ok") or not envelope.get("files"):
            print("blood3d stills: MCP preview_frame returned no image", file=sys.stderr)
            return 1
        result = envelope["result"]
        rh = result.get("recipe_hash", "")
        if recipe_hash and rh != recipe_hash:
            print("blood3d stills: inconsistent recipe_hash across frames", file=sys.stderr)
            return 1
        recipe_hash = rh
        dest = out_dir / f"f{int(result['frame_index'])}.png"
        shutil.move(envelope["files"][0]["path"], str(dest))
        shutil.rmtree(tmp_dir, ignore_errors=True)
        entries.append({
            "frame": int(result["frame_index"]),
            "time_s": result["time_s"],
            "path": str(dest),
            "pixel_blake3": result["pixel_blake3"],
            "raw_sha256": result["raw_sha256"],
        })
    if json_out:
        print(json.dumps({"frames": entries, "recipe_hash": recipe_hash},
                         sort_keys=True, separators=(",", ":"), ensure_ascii=False))
    else:
        for e in entries:
            print(f"frame=f{e['frame']} time_s={e['time_s']} path={e['path']} "
                  f"pixel_blake3={e['pixel_blake3']} raw_sha256={e['raw_sha256']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
