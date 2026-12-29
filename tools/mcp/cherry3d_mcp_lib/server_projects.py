"""cherry3d-mcp: MCP tools for engine info, project creation/validation/assets and previews.
"""

from __future__ import annotations

from typing import Any
from pathlib import Path
import json
import math
import os
import re
from .constants import BACKEND, BINARY_TEMPLATE_SUFFIXES, BIT_EXACT_BACKENDS, McpError, SERVER_NAME, SERVER_VERSION, TOOL_NAMES
from .film import output_ignore, resolve_effective_settings, resolve_in_project, resolve_overrides, resolve_project_path, validate_asset_descriptors, validate_audio, validate_film, validate_v2_settings
from .image import compose_contact_sheet, sha256_file
from .policy import capabilities_v2, check_determinism_policy


class ServerProjectsMixin:
    def tool_engine_info(self, args: dict[str, Any]) -> dict[str, Any]:
        return {
            "name": SERVER_NAME,
            "server_version": SERVER_VERSION,
            "engine_version": self.cfg.engine_version,
            "toolchain_version": self.toolchain_version(),
            "ffmpeg_version": self.ffmpeg_version(),
            "backend": BACKEND,
            "workspace": str(self.cfg.workspace),
            "guarantees": [
                "fixed timestep time_s = frame_index / fps; no wall clock or system RNG",
                "same code + assets + recipe produce byte-identical RGBA8 frames and video",
                "preview_frame at scale=1 hashes match render_video manifest frames",
                "determinism policy enforced on scene.blood before compiling",
                "ffmpeg bitexact encoding, no metadata/timestamps in manifest",
                "v2: bit-exact verification for CPU backends, perceptual policy for GPU backends",
            ],
            "limits": self.cfg.limits(),
            "formats": ["mp4", "webm", "png_sequence"],
            "tools": list(TOOL_NAMES),
            "capabilities_v2": capabilities_v2(),
        }

    def tool_project_create(self, args: dict[str, Any]) -> dict[str, Any]:
        name = args.get("name")
        if not isinstance(name, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]*", name):
            raise McpError(
                "VALIDATION_ERROR",
                "`name` must match [A-Za-z0-9][A-Za-z0-9_-]*",
            )
        template = args.get("template", "minimal")
        if template not in ("minimal", "pbr-showcase", "character"):
            raise McpError(
                "VALIDATION_ERROR",
                f"unknown template `{template}`",
                hint="Available: minimal, pbr-showcase, character",
            )
        tpl = self.cfg.templates / template
        if not tpl.is_dir():
            raise McpError("VALIDATION_ERROR", f"template directory not found: {tpl}")
        project = self.cfg.workspace / "films" / name
        if project.exists():
            raise McpError("VALIDATION_ERROR", f"project already exists: {project}")
        rel_root = Path(os.path.relpath(self.cfg.workspace, project.resolve())).as_posix()
        project.mkdir(parents=True)
        created: list[str] = []
        for src in sorted(tpl.rglob("*")):
            if not src.is_file():
                continue
            dst = project / src.relative_to(tpl)
            dst.parent.mkdir(parents=True, exist_ok=True)
            raw = src.read_bytes()
            if src.suffix.lower() in BINARY_TEMPLATE_SUFFIXES or b"\x00" in raw:
                dst.write_bytes(raw)
            else:
                dst.write_text(raw.decode("utf-8").replace("__WORKSPACE_ROOT__", rel_root), encoding="utf-8")
            created.append(dst.relative_to(self.cfg.workspace).as_posix())
        return {
            "name": name,
            "template": template,
            "project": str(project),
            "files": created,
            "workspace_root_dep": rel_root,
            "next": f"Call project_validate with project={str(project)}",
        }

    def _prepare(
        self,
        project_arg: Any,
        *,
        enc: dict[str, Any] | None = None,
        overrides: dict[str, Any] | None = None,
        extra_outputs: tuple[Any, ...] = (),
    ) -> tuple[Path, dict[str, Any], int, list[str], str, Path, dict[str, Any]]:
        """Return (project, film, frame_count, assets, recipe_hash, cache, settings).

        Note: v1 internal callers may unpack the first 6 fields; `_prepare_v1`
        preserves that exact arity.
        """
        project = resolve_project_path(project_arg, self.cfg.workspace)
        film, assets, frame_count = validate_film(project, self.cfg)
        settings = validate_v2_settings(film, project)
        if overrides:
            # Overrides are applied once, through the same precedence function.
            settings = resolve_effective_settings(film, overrides)
            film = dict(film)
            film.update(overrides)
            if "spp" in overrides:
                film["samples_spp"] = overrides["spp"]
        check_determinism_policy(project / "scene.blood")
        enc = enc or self.encoder_settings("mp4", None)
        ignore = output_ignore(project, *extra_outputs, film=film)
        recipe_hash, _asset_hashes = self.compute_recipe(project, film, assets, enc, settings=settings, ignore=ignore)
        cache = self.ensure_compiled(project, recipe_hash, backend=settings["backend"])
        return project, film, frame_count, assets, recipe_hash, cache, settings

    def _prepare_v1(
        self, project_arg: Any, *, enc: dict[str, Any] | None = None
    ) -> tuple[Path, dict[str, Any], int, list[str], str, Path]:
        project, film, frame_count, assets, recipe_hash, cache, _ = self._prepare(project_arg, enc=enc)
        return project, film, frame_count, assets, recipe_hash, cache

    def tool_project_validate(self, args: dict[str, Any]) -> dict[str, Any]:
        project = resolve_project_path(args.get("project"), self.cfg.workspace)
        film, assets, frame_count = validate_film(project, self.cfg)
        settings = validate_v2_settings(film, project)
        check_determinism_policy(project / "scene.blood")
        enc = self.encoder_settings("mp4", None)
        recipe_hash, asset_hashes = self.compute_recipe(
            project, film, assets, enc, settings=settings,
            ignore=output_ignore(project, film=film),
        )
        cache = self.ensure_compiled(project, recipe_hash, backend=settings["backend"])
        frames = frame_count * film["width"] * film["height"]
        return {
            "ok": True,
            "project": str(project),
            "frame_count": frame_count,
            "duration_s": film["duration_s"],
            "fps": film["fps"],
            "resolution": {"width": film["width"], "height": film["height"]},
            "recipe_hash": recipe_hash,
            "asset_hashes": asset_hashes,
            "binary": str(cache / "film"),
            "settings_v2": settings,
            "estimated_cost": {
                "frames": frame_count,
                "total_pixels": frames,
                "rgba_bytes": frames * 4,
                "estimated_render_s": round(frame_count * (0.01 + film["width"] * film["height"] / 4_000_000), 3),
            },
        }

    def tool_project_assets(self, args: dict[str, Any]) -> dict[str, Any]:
        project = resolve_project_path(args.get("project"), self.cfg.workspace)
        film_path = project / "film.json"
        if not film_path.is_file():
            raise McpError("VALIDATION_ERROR", "missing film.json", file=str(film_path))
        try:
            film = json.loads(film_path.read_text(encoding="utf-8"))
        except ValueError as exc:
            raise McpError("VALIDATION_ERROR", f"malformed film.json: {exc}", file=str(film_path)) from exc
        if not isinstance(film, dict):
            raise McpError("VALIDATION_ERROR", "film.json root must be an object", file=str(film_path))
        descriptors = validate_asset_descriptors(film, project)
        audio = validate_audio(film, project)
        if audio and "path" in audio:
            # Audio WAVs are assets too, but keep them under `audio` in the response.
            _, audio_target = resolve_in_project(project, audio["path"], "audio.path")
            if not audio_target.is_file():
                raise McpError("VALIDATION_ERROR", f"audio `{audio['path']}` does not exist")
        entries: list[dict[str, Any]] = []
        for desc in descriptors:
            rel, target = resolve_in_project(project, desc["path"], "assets.path")
            entry = dict(desc)
            entry["path"] = rel
            entry["size_bytes"] = target.stat().st_size
            entry["sha256"] = sha256_file(target)
            entry["confined"] = True
            if "sha256" in desc and desc["sha256"] != entry["sha256"]:
                raise McpError(
                    "VERIFY_FAILED",
                    f"asset `{rel}` sha256 mismatch with film.json declaration",
                    extra={"path": rel, "expected": desc["sha256"], "actual": entry["sha256"]},
                )
            entries.append(entry)
        wanted = args.get("asset")
        if wanted is not None:
            if not isinstance(wanted, str):
                raise McpError("VALIDATION_ERROR", "`asset` must be a path or asset id string")
            entries = [
                e for e in entries
                if e["path"] == wanted or e.get("id") == wanted or e.get("name") == wanted
            ]
            if not entries:
                raise McpError("VALIDATION_ERROR", f"declared asset not found: `{wanted}`")
        return {
            "project": str(project),
            "assets": entries,
            "count": len(entries),
            "total_bytes": sum(e["size_bytes"] for e in entries),
            "confined": True,
            "audio": audio,
        }

    def tool_preview_frame(self, args: dict[str, Any]) -> tuple[dict[str, Any], list[bytes]]:
        scale = args.get("scale", 1)
        if isinstance(scale, bool) or not isinstance(scale, (int, float)) or scale <= 0:
            raise McpError("VALIDATION_ERROR", "`scale` must be a positive number")
        frame = args.get("frame")
        time_s = args.get("time_s")
        if frame is not None and time_s is not None:
            raise McpError("VALIDATION_ERROR", "pass either `frame` or `time_s`, not both")
        if frame is not None and (type(frame) is not int or frame < 0):
            raise McpError("VALIDATION_ERROR", "`frame` must be a non-negative integer")
        if time_s is not None and (isinstance(time_s, bool) or not isinstance(time_s, (int, float)) or time_s < 0):
            raise McpError("VALIDATION_ERROR", "`time_s` must be a non-negative number")
        overrides = resolve_overrides(args)
        exact = bool(args.get("exact", False))
        if exact:
            overrides = dict(overrides)
            overrides["backend"] = "cpu_raster"
        project, film, frame_count, _, recipe_hash, cache, settings = self._prepare(args.get("project"), overrides=overrides)
        idx = frame if frame is not None else None
        if idx is None and time_s is None:
            idx = 0
        if idx is not None and idx >= frame_count:
            raise McpError(
                "LIMIT_EXCEEDED",
                f"frame {idx} out of range [0, {frame_count - 1}]",
            )
        if time_s is not None and time_s > film["duration_s"] + 1e-9:
            raise McpError("LIMIT_EXCEEDED", f"time_s {time_s} > duration_s {film['duration_s']}")
        comparable = scale == 1 and settings["backend"] in BIT_EXACT_BACKENDS and not overrides
        if comparable:
            w, h = film["width"], film["height"]
        else:
            w = max(1, round(film["width"] * scale))
            h = max(1, round(film["height"] * scale))
            if w > self.cfg.max_width or h > self.cfg.max_height:
                raise McpError("LIMIT_EXCEEDED", f"scaled resolution {w}x{h} exceeds max {self.cfg.max_width}x{self.cfg.max_height}")
        tag = f"preview_{'exact_' if exact else ''}{'f' + str(idx) if idx is not None else 't' + str(float(time_s))}_{w}x{h}"
        film_dir = self.film_render_dir(project, film, settings, cache)
        res = self.render_frame(
            binary=cache / "film",
            project=project,
            film_dir=film_dir,
            out_dir=cache / "previews" / tag,
            index=idx,
            time_s=time_s,
            width=w if not comparable else None,
            height=h if not comparable else None,
            expected_index=idx,
            backend=settings["backend"],
            recipe_hash=recipe_hash,
        )
        payload = {
            "project": str(project),
            "recipe_hash": recipe_hash,
            "scale": scale,
            "comparable": comparable or exact,
            "exact": exact,
            "width": res["width"],
            "height": res["height"],
            "frame_index": res["stats"]["frame_index"],
            "time_s": res["stats"]["time_s"],
            "pixel_blake3": res["stats"]["pixel_blake3"],
            "raw_sha256": res["raw_sha256"],
            "stats": res["stats"],
            "backend": settings["backend"],
            "quality": settings["quality"],
            "samples_spp": settings["samples_spp"],
            "ssaa": settings["ssaa"],
            "post": settings["post"],
            "policy": settings["policy"],
            "overrides": overrides,
            "note": (
                "exact CPU-authoritative D2 mode: bytes are bit-exact and identical across backend requests"
                if exact
                else "scale=1, bit-exact backend and final settings: pixel_blake3 and raw_sha256 are comparable with the final video manifest"
                if comparable
                else "preview is scaled, uses overrides or uses a perceptual GPU backend; hashes are NOT comparable with the final video manifest"
            ),
        }
        return payload, [res["png"]]

    def tool_preview_storyboard(self, args: dict[str, Any]) -> tuple[dict[str, Any], list[bytes]]:
        overrides = resolve_overrides(args)
        exact = bool(args.get("exact", False))
        if exact:
            overrides = dict(overrides)
            overrides["backend"] = "cpu_raster"
        project, film, frame_count, _, recipe_hash, cache, settings = self._prepare(args.get("project"), overrides=overrides)
        times = args.get("times_s")
        if times is None:
            chosen = [float(film["poster_time_s"])]
            for shot in film["shots"]:
                chosen.append((float(shot["start_s"]) + float(shot["end_s"])) / 2.0)
            times = sorted(set(round(min(t, film["duration_s"]), 6) for t in chosen))
        elif not isinstance(times, list) or not times:
            raise McpError("VALIDATION_ERROR", "`times_s` must be a non-empty array of numbers")
        else:
            for t in times:
                if isinstance(t, bool) or not isinstance(t, (int, float)) or t < 0 or t > film["duration_s"] + 1e-9:
                    raise McpError("VALIDATION_ERROR", f"invalid time_s entry: {t}")
            times = [float(t) for t in times]
        cols = args.get("cols", min(3, len(times)))
        if type(cols) is not int or cols < 1 or cols > 12:
            raise McpError("VALIDATION_ERROR", "`cols` must be an integer in [1, 12]")
        rows: list[dict[str, Any]] = []
        frames: list[tuple[int, int, bytes]] = []
        film_dir = self.film_render_dir(project, film, settings, cache)
        for pos, t in enumerate(times):
            res = self.render_frame(
                binary=cache / "film",
                project=project,
                film_dir=film_dir,
                out_dir=cache / "previews" / f"story_{pos}_{str(t).replace('.', '_')}",
                time_s=t,
                backend=settings["backend"],
                recipe_hash=recipe_hash,
            )
            frames.append((res["width"], res["height"], res["raw"]))
            rows.append(
                {
                    "time_s": res["stats"]["time_s"],
                    "frame_index": res["stats"]["frame_index"],
                    "pixel_blake3": res["stats"]["pixel_blake3"],
                    "raw_sha256": res["raw_sha256"],
                }
            )
        sw, sh, sheet_png = compose_contact_sheet(frames, cols)
        return {
            "project": str(project),
            "recipe_hash": recipe_hash,
            "cols": cols,
            "rows": math.ceil(len(frames) / cols),
            "sheet_size": {"width": sw, "height": sh},
            "frames": rows,
            "backend": settings["backend"],
            "quality": settings["quality"],
            "samples_spp": settings["samples_spp"],
            "ssaa": settings["ssaa"],
            "post": settings["post"],
            "comparable": settings["backend"] in BIT_EXACT_BACKENDS and not overrides,
        }, [sheet_png]
