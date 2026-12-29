"""cherry3d-mcp: Project path confinement and film.json / v2 settings validation.
"""

from __future__ import annotations

from typing import Any
from pathlib import Path
import json
import math
import re
from .config import Config
from .constants import ASSET_KINDS, BACKENDS, DEFAULT_BACKEND, DEFAULT_EXPOSURE_BY_POST, DEFAULT_POST, DEFAULT_QUALITY, DEFAULT_SPP_BY_QUALITY, DEFAULT_SSAA, GPU_BACKENDS, McpError, OVERLAY_KINDS, POST_PRESETS, QUALITIES, SSAA_MAX, SSAA_MIN
from .policy import policy_for_backend


def resolve_project_path(project_arg: Any, workspace: Path) -> Path:
    if not isinstance(project_arg, str) or not project_arg.strip():
        raise McpError("VALIDATION_ERROR", "`project` must be a path string")
    project = Path(project_arg)
    if not project.is_absolute():
        project = workspace / project
    project = project.resolve()
    if not project.is_dir():
        raise McpError("VALIDATION_ERROR", f"project directory does not exist: {project}")
    return project


def resolve_in_project(project: Path, rel: Any, what: str) -> tuple[str, Path]:
    """Resolve a relative path inside `project`; rejects escapes and symlinks."""
    if not isinstance(rel, str) or not rel.strip():
        raise McpError("VALIDATION_ERROR", f"`{what}` must be a non-empty relative path string")
    p = Path(rel)
    if p.is_absolute() or ".." in p.parts:
        raise McpError(
            "VALIDATION_ERROR",
            f"`{what}` `{rel}` must be a relative path inside the project",
            hint="Use a relative path such as `assets/skinned.glb` without `..`.",
        )
    base = project.resolve()
    candidate = base / p
    # Check every ancestor (including the target) for symlinks leaving the project.
    cur = base
    for part in p.parts:
        cur = cur / part
        if cur.is_symlink():
            try:
                cur.resolve().relative_to(base)
            except ValueError as exc:
                raise McpError(
                    "POLICY_ERROR",
                    f"`{what}` `{rel}` escapes the project directory via a symlink",
                    hint="Copy the asset into the project instead of linking outside it.",
                ) from exc
    target = candidate.resolve()
    try:
        target.relative_to(base)
    except ValueError as exc:
        raise McpError(
            "POLICY_ERROR",
            f"`{what}` `{rel}` escapes the project directory",
            hint="Assets must be confined to the project directory.",
        ) from exc
    return p.as_posix(), target


def validate_asset_descriptors(film: dict[str, Any], project: Path) -> list[dict[str, Any]]:
    """Validate v1 string or v2 object `assets` and return descriptors."""
    assets = film.get("assets", [])
    if not isinstance(assets, list):
        raise McpError("VALIDATION_ERROR", "`assets` must be an array of paths or asset objects")
    out: list[dict[str, Any]] = []
    seen: set[str] = set()
    for idx, entry in enumerate(assets):
        if isinstance(entry, str):
            rel, target = resolve_in_project(project, entry, f"assets[{idx}]")
            if not target.is_file():
                raise McpError("VALIDATION_ERROR", f"asset `{rel}` does not exist")
            desc: dict[str, Any] = {"path": rel}
        elif isinstance(entry, dict):
            rel, target = resolve_in_project(project, entry.get("path"), f"assets[{idx}].path")
            if not target.is_file():
                raise McpError("VALIDATION_ERROR", f"asset `{rel}` does not exist")
            desc = dict(entry)
            desc["path"] = rel
            kind = desc.get("kind")
            if kind is not None and (not isinstance(kind, str) or kind not in ASSET_KINDS):
                raise McpError(
                    "VALIDATION_ERROR",
                    f"assets[{idx}].kind `{kind}` is unsupported",
                    hint="Choose one of " + ", ".join(ASSET_KINDS),
                )
            for key in ("id", "name", "sha256"):
                if key in desc and (not isinstance(desc[key], str) or not desc[key].strip()):
                    raise McpError("VALIDATION_ERROR", f"assets[{idx}].{key} must be a non-empty string")
            if "sha256" in desc and not re.fullmatch(r"[0-9a-f]{64}", desc["sha256"]):
                raise McpError("VALIDATION_ERROR", f"assets[{idx}].sha256 must be a 64-char lowercase hex string")
            if "required" in desc and not isinstance(desc["required"], bool):
                raise McpError("VALIDATION_ERROR", f"assets[{idx}].required must be a boolean")
        else:
            raise McpError("VALIDATION_ERROR", f"assets[{idx}] must be a path string or an object")
        if rel in seen:
            raise McpError("VALIDATION_ERROR", f"duplicate declared asset `{rel}`")
        seen.add(rel)
        out.append(desc)
    return out


def validate_overlays(film: dict[str, Any], project: Path) -> list[dict[str, Any]]:
    if "overlays" not in film:
        return []
    overlays = film["overlays"]
    if not isinstance(overlays, list):
        raise McpError("VALIDATION_ERROR", "`overlays` must be an array of overlay objects")
    duration = float(film["duration_s"])
    out: list[dict[str, Any]] = []
    for idx, ov in enumerate(overlays):
        if not isinstance(ov, dict):
            raise McpError("VALIDATION_ERROR", f"overlays[{idx}] must be an object")
        kind = ov.get("kind")
        if not isinstance(kind, str) or kind not in OVERLAY_KINDS:
            raise McpError(
                "VALIDATION_ERROR",
                f"overlays[{idx}].kind must be one of {', '.join(OVERLAY_KINDS)}",
            )
        for key in ("start_s", "end_s"):
            if key in ov:
                v = ov[key]
                if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or v < 0 or v > duration + 1e-9:
                    raise McpError("VALIDATION_ERROR", f"overlays[{idx}].{key} must be in [0, duration_s]")
        if "start_s" in ov and "end_s" in ov and float(ov["end_s"]) <= float(ov["start_s"]):
            raise McpError("VALIDATION_ERROR", f"overlays[{idx}] end_s must be greater than start_s")
        if kind in ("text", "title", "subtitle") and ("text" not in ov or not isinstance(ov["text"], str)):
            raise McpError("VALIDATION_ERROR", f"overlays[{idx}].text must be a string for kind `{kind}`")
        if "gain" in ov:
            g = ov["gain"]
            if isinstance(g, bool) or not isinstance(g, (int, float)) or not math.isfinite(g) or g < 0:
                raise McpError("VALIDATION_ERROR", f"overlays[{idx}].gain must be a finite non-negative number")
        for key in ("x", "y", "width", "height", "scale"):
            if key in ov:
                v = ov[key]
                if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
                    raise McpError("VALIDATION_ERROR", f"overlays[{idx}].{key} must be a finite number")
        for key in ("color", "to_color", "rgba"):
            if key in ov:
                v = ov[key]
                if not isinstance(v, list) or len(v) < 4 or any(
                    isinstance(c, bool) or not isinstance(c, (int, float)) or not math.isfinite(c) for c in v[:4]
                ):
                    raise McpError("VALIDATION_ERROR", f"overlays[{idx}].{key} must be an array of 4 finite numbers")
        if "path" in ov:
            _, target = resolve_in_project(project, ov["path"], f"overlays[{idx}].path")
            if not target.is_file():
                raise McpError("VALIDATION_ERROR", f"overlays[{idx}].path `{ov['path']}` does not exist")
        out.append(dict(ov))
    return out


def validate_audio(film: dict[str, Any], project: Path) -> dict[str, Any] | None:
    if "audio" not in film or film["audio"] is None:
        return None
    audio = film["audio"]
    declared_paths = {
        (a["path"] if isinstance(a, dict) else a)
        for a in (film.get("assets") or [])
        if isinstance(a, (str, dict))
    }
    if isinstance(audio, str):
        # v2 L12a: string `audio` names a declared asset; v1/MCP also accepts a
        # relative WAV path inside the project.
        if audio in declared_paths:
            return {"path": audio}
        rel, audio_target = resolve_in_project(project, audio, "audio")
        if not audio_target.is_file():
            raise McpError("VALIDATION_ERROR", f"audio `{rel}` does not exist")
        return {"path": rel}
    if not isinstance(audio, dict):
        raise McpError("VALIDATION_ERROR", "`audio` must be a relative WAV path or an object")
    if audio.get("synth") is True:
        for key in ("freq_hz", "gain", "bpm"):
            if key in audio:
                v = audio[key]
                if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
                    raise McpError("VALIDATION_ERROR", f"audio.{key} must be a finite number")
        return dict(audio)
    if "path" not in audio and "source" not in audio:
        raise McpError("VALIDATION_ERROR", "`audio` object requires `path` (or `source`), or `synth: true`")
    key = "path" if "path" in audio else "source"
    if audio[key] in declared_paths:
        return dict(audio)
    rel, target = resolve_in_project(project, audio[key], f"audio.{key}")
    if not target.is_file():
        raise McpError("VALIDATION_ERROR", f"audio `{rel}` does not exist")
    out = dict(audio)
    out["path"] = rel
    for key in ("gain", "volume"):
        if key in out:
            v = out[key]
            if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or v < 0:
                raise McpError("VALIDATION_ERROR", f"audio.{key} must be a finite non-negative number")
    for key in ("start_s", "fade_in_s", "fade_out_s"):
        if key in out:
            v = out[key]
            if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or v < 0:
                raise McpError("VALIDATION_ERROR", f"audio.{key} must be a finite non-negative number")
    if "clips" in out:
        if not isinstance(out["clips"], list):
            raise McpError("VALIDATION_ERROR", "audio.clips must be an array")
        for idx, clip in enumerate(out["clips"]):
            if not isinstance(clip, dict):
                raise McpError("VALIDATION_ERROR", f"audio.clips[{idx}] must be an object")
            if "path" in clip:
                resolve_in_project(project, clip["path"], f"audio.clips[{idx}].path")
    return out


def resolve_effective_settings(
    film: dict[str, Any],
    overrides: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Single resolution order for `quality`, `post`, `color`/`exposure`,
    `samples_spp`, `ssaa` and `backend` (lowest to highest priority):

    1. defaults de calidad (`DEFAULT_SPP_BY_QUALITY`, `DEFAULT_SSAA`);
    2. preset de post/color (`DEFAULT_EXPOSURE_BY_POST`);
    3. claves explícitas de `film.json` (`quality`/`post` gobiernan 1 y 2);
    4. overrides de CLI/MCP (`quality`, `backend`, `post`, `spp`, `ssaa`, `exposure`).

    Mirrors `cherry3d.video.resolve_plan_v2` and is the only place where these
    defaults and overrides are combined. `overrides` keys use MCP names (`spp`).
    """
    ov = overrides or {}
    quality = ov.get("quality", film.get("quality", DEFAULT_QUALITY))
    if quality not in QUALITIES:
        raise McpError("VALIDATION_ERROR", f"`quality` must be one of {', '.join(QUALITIES)}")
    backend = ov.get("backend", film.get("backend", DEFAULT_BACKEND))
    if backend not in BACKENDS:
        raise McpError("VALIDATION_ERROR", f"`backend` must be one of {', '.join(BACKENDS)}")
    post = ov.get("post", film.get("post", DEFAULT_POST))
    if post not in POST_PRESETS:
        raise McpError("VALIDATION_ERROR", f"`post` must be one of {', '.join(POST_PRESETS)}")

    spp = DEFAULT_SPP_BY_QUALITY[quality]
    ssaa = DEFAULT_SSAA
    exposure = DEFAULT_EXPOSURE_BY_POST[post]
    if "samples_spp" in film:
        spp = film["samples_spp"]
    if "ssaa" in film:
        ssaa = film["ssaa"]
    if "exposure" in film:
        exposure = film["exposure"]
    if "samples_spp" in ov or "spp" in ov:
        spp = ov.get("samples_spp", ov.get("spp"))
    if "ssaa" in ov:
        ssaa = ov["ssaa"]
    if "exposure" in ov:
        exposure = ov["exposure"]

    if type(spp) is not int or not (1 <= spp <= 1024):
        raise McpError("VALIDATION_ERROR", "`samples_spp` must be an integer in [1, 1024]")
    if type(ssaa) is not int or not (SSAA_MIN <= ssaa <= SSAA_MAX):
        raise McpError("VALIDATION_ERROR", "`ssaa` must be an integer in [1, 4]")
    if isinstance(exposure, bool) or not isinstance(exposure, (int, float)) or not math.isfinite(exposure) or not (0 < exposure <= 8):
        raise McpError("VALIDATION_ERROR", "`exposure` must be a finite number in (0, 8]")
    if ssaa > 1 and backend in GPU_BACKENDS:
        raise McpError("VALIDATION_ERROR", "`ssaa` > 1 is only supported on CPU backends")
    policy = policy_for_backend(backend)["level"]
    return {
        "quality": quality,
        "backend": backend,
        "post": post,
        "samples_spp": spp,
        "ssaa": ssaa,
        "exposure": float(exposure),
        "policy": policy,
        "determinism_level": "offline-film" if quality == "film" else policy,
    }


def validate_v2_settings(film: dict[str, Any], project: Path) -> dict[str, Any]:
    """Validate project-relative v2 keys and return effective rendering settings."""
    settings = resolve_effective_settings(film)
    if "environment" in film:
        env = film["environment"]
        if not isinstance(env, str) or not env.strip():
            raise McpError("VALIDATION_ERROR", "`environment` must be a non-empty preset name or relative asset path")
        if "/" in env or "\\" in env or env.lower().endswith((".hdr", ".exr", ".ktx2", ".png")):
            resolve_in_project(project, env, "environment")
    if "exr" in film:
        exr = film["exr"]
        if isinstance(exr, bool):
            pass
        elif isinstance(exr, str):
            resolve_in_project(project, exr, "exr")
        else:
            raise McpError("VALIDATION_ERROR", "`exr` must be a boolean or a relative path string")
    if "audio_out" in film and film["audio_out"] is not None:
        resolve_in_project(project, film["audio_out"], "audio_out")
    if "render_steps" in film:
        steps = film["render_steps"]
        if not isinstance(steps, list) or any(not isinstance(s, (str, dict)) for s in steps):
            raise McpError("VALIDATION_ERROR", "`render_steps` must be an array of strings or objects")
    validate_asset_descriptors(film, project)
    validate_overlays(film, project)
    validate_audio(film, project)
    return settings


def resolve_overrides(args: dict[str, Any]) -> dict[str, Any]:
    """Extract and validate per-call v2 overrides from a tool's arguments."""
    out: dict[str, Any] = {}
    if "quality" in args and args["quality"] is not None:
        if args["quality"] not in QUALITIES:
            raise McpError("VALIDATION_ERROR", f"`quality` must be one of {', '.join(QUALITIES)}")
        out["quality"] = args["quality"]
    if "backend" in args and args["backend"] is not None:
        if args["backend"] not in BACKENDS:
            raise McpError("VALIDATION_ERROR", f"`backend` must be one of {', '.join(BACKENDS)}")
        out["backend"] = args["backend"]
    if "spp" in args and args["spp"] is not None:
        spp = args["spp"]
        if type(spp) is not int or not (1 <= spp <= 1024):
            raise McpError("VALIDATION_ERROR", "`spp` must be an integer in [1, 1024]")
        out["samples_spp"] = spp
    if "ssaa" in args and args["ssaa"] is not None:
        ssaa = args["ssaa"]
        if type(ssaa) is not int or not (SSAA_MIN <= ssaa <= SSAA_MAX):
            raise McpError("VALIDATION_ERROR", "`ssaa` must be an integer in [1, 4]")
        out["ssaa"] = ssaa
    if "post" in args and args["post"] is not None:
        if args["post"] not in POST_PRESETS:
            raise McpError("VALIDATION_ERROR", f"`post` must be one of {', '.join(POST_PRESETS)}")
        out["post"] = args["post"]
    if "exposure" in args and args["exposure"] is not None:
        exposure = args["exposure"]
        if isinstance(exposure, bool) or not isinstance(exposure, (int, float)) or not math.isfinite(exposure) or not (0 < exposure <= 8):
            raise McpError("VALIDATION_ERROR", "`exposure` must be a finite number in (0, 8]")
        out["exposure"] = exposure
    return out


def validate_film(project: Path, cfg: Config) -> tuple[dict[str, Any], list[str], int]:
    """Validate film.json (v1 and v2) and return (film, asset_relpaths, frame_count)."""
    film_path = project / "film.json"
    if not film_path.is_file():
        raise McpError("VALIDATION_ERROR", "missing film.json", file=str(film_path))
    try:
        film = json.loads(film_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise McpError(
            "VALIDATION_ERROR",
            f"malformed film.json: {exc.msg}",
            file=str(film_path),
            line=exc.lineno,
            hint="film.json must be valid UTF-8 JSON.",
        ) from exc
    if not isinstance(film, dict):
        raise McpError("VALIDATION_ERROR", "film.json root must be an object", file=str(film_path))

    def bad(msg: str, hint: str | None = None) -> None:
        raise McpError("VALIDATION_ERROR", msg, file=str(film_path), hint=hint)

    title = film.get("title")
    if not isinstance(title, str) or not title.strip():
        bad("`title` must be a non-empty string")
    width = film.get("width")
    height = film.get("height")
    if type(width) is not int or width < 1 or width > cfg.max_width:
        bad(f"`width` must be an integer in [1, {cfg.max_width}]")
    if type(height) is not int or height < 1 or height > cfg.max_height:
        bad(f"`height` must be an integer in [1, {cfg.max_height}]")
    fps = film.get("fps")
    if type(fps) is not int or not (1 <= fps <= 240):
        bad("`fps` must be an integer in [1, 240]")
    duration = film.get("duration_s")
    if isinstance(duration, bool) or not isinstance(duration, (int, float)) or not math.isfinite(duration) or duration <= 0:
        bad("`duration_s` must be a finite positive number")
    frame_count = math.ceil(duration * fps)
    if frame_count < 1 or frame_count > cfg.max_frames:
        raise McpError(
            "LIMIT_EXCEEDED",
            f"frame_count {frame_count} outside [1, {cfg.max_frames}]",
            file=str(film_path),
            hint="Reduce duration_s or fps, or raise CHERRY3D_MCP_MAX_FRAMES.",
        )
    seed = film.get("seed")
    if type(seed) is not int or not (0 <= seed <= 2**64 - 1):
        bad("`seed` must be an unsigned 64-bit integer")
    poster = film.get("poster_time_s")
    if isinstance(poster, bool) or not isinstance(poster, (int, float)) or not math.isfinite(poster) or not (0 <= poster <= duration):
        bad("`poster_time_s` must be a finite number in [0, duration_s]")
    shots = film.get("shots")
    if not isinstance(shots, list) or not shots:
        bad("`shots` must be a non-empty array")
    prev_end = -1.0
    for idx, shot in enumerate(shots):
        if not isinstance(shot, dict):
            bad(f"shots[{idx}] must be an object")
        sid = shot.get("id")
        s0, s1 = shot.get("start_s"), shot.get("end_s")
        if not isinstance(sid, str) or not sid.strip():
            bad(f"shots[{idx}].id must be a non-empty string")
        if (
            isinstance(s0, bool) or isinstance(s1, bool)
            or not isinstance(s0, (int, float)) or not isinstance(s1, (int, float))
            or not math.isfinite(s0) or not math.isfinite(s1)
        ):
            bad(f"shots[{idx}] start_s/end_s must be finite numbers")
        if s0 < 0 or s1 <= s0 or s1 > duration + 1e-9:
            bad(f"shots[{idx}] ({sid}) range [{s0}, {s1}] outside [0, duration_s] or empty")
        if s0 + 1e-9 < prev_end:
            bad(f"shots[{idx}] ({sid}) overlaps or is out of order")
        prev_end = float(s1)
    # v1 requires `assets`; v2 validation accepts its absence as [].
    if "assets" not in film:
        film["assets"] = []
    descriptors = validate_asset_descriptors(film, project)
    validate_v2_settings(film, project)
    return film, [d["path"] for d in descriptors], frame_count


def output_ignore(project: Path, *paths: Any, film: dict[str, Any] | None = None) -> set[str]:
    """Relative paths of files/dirs written by the MCP itself inside a project."""
    candidates = [p for p in paths if p]
    if film:
        for key in ("audio_out", "exr"):
            val = film.get(key)
            if isinstance(val, str) and val:
                candidates.append(val)
    out: set[str] = set()
    for c in candidates:
        p = Path(c)
        if not p.is_absolute():
            p = project / p
        try:
            out.add(p.resolve().relative_to(project.resolve()).as_posix())
        except ValueError:
            pass
    return out
