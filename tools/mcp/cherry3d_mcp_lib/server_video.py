"""cherry3d-mcp: MCP render_video tool, encoding settings, cache validation and results.
"""

from __future__ import annotations

from typing import Any
from pathlib import Path
import concurrent.futures
import json
import math
import shutil
from .constants import McpError, V2_CLI_FLAGS
from .film import output_ignore, resolve_overrides, validate_asset_descriptors
from .image import canonical_json, compose_contact_sheet, sha256_file
from .policy import policy_for_backend


class ServerVideoMixin:
    def tool_render_video(self, args: dict[str, Any]) -> tuple[dict[str, Any], list[bytes]]:
        fmt = args.get("format", "mp4")
        shots = args.get("shots")
        if shots is not None:
            if not isinstance(shots, list) or not shots or any(not isinstance(s, str) for s in shots):
                raise McpError("VALIDATION_ERROR", "`shots` must be a non-empty array of shot ids")
        out_arg = args.get("out")
        if out_arg is not None and not isinstance(out_arg, str):
            raise McpError("VALIDATION_ERROR", "`out` must be a path string")
        audio_out_arg = args.get("audio_out")
        if audio_out_arg is not None and not isinstance(audio_out_arg, str):
            raise McpError("VALIDATION_ERROR", "`audio_out` must be a path string")
        exr_arg = args.get("exr")
        if exr_arg is not None and not isinstance(exr_arg, (bool, str)):
            raise McpError("VALIDATION_ERROR", "`exr` must be a boolean or a path string")
        audio_codec = args.get("audio_codec")
        overrides = resolve_overrides(args)
        enc = self.encoder_settings(fmt, shots, audio_codec=audio_codec, out=out_arg)
        project, film, frame_count, _, recipe_hash, cache, settings = self._prepare(
            args.get("project"), enc=enc, overrides=overrides,
            extra_outputs=(out_arg, audio_out_arg),
        )

        all_ids = [s["id"] for s in film["shots"]]
        if shots is not None:
            unknown = [s for s in shots if s not in all_ids]
            if unknown:
                raise McpError("VALIDATION_ERROR", f"unknown shot ids: {unknown}")
            selected = [s for s in film["shots"] if s["id"] in shots]
            indices = [
                i
                for i in range(frame_count)
                if any(float(s["start_s"]) <= i / film["fps"] < float(s["end_s"]) for s in selected)
            ]
        else:
            indices = list(range(frame_count))
        if not indices:
            raise McpError("VALIDATION_ERROR", "shot selection produced zero frames")

        video_path = self._video_path(cache, fmt, project, out_arg)
        manifest_path = cache / "manifest.json"
        poster_png = cache / "poster.png"
        contact_png = cache / "contact_sheet.png"
        audio_path = self._audio_path(cache, project, audio_out_arg, film)
        want_exr = fmt == "exr_sequence" or bool(exr_arg) or bool(film.get("exr"))
        if self._cache_valid(cache, fmt, recipe_hash, indices, video_path, manifest_path, poster_png, contact_png, audio_path=audio_path):
            try:
                self.tool_verify_artifact(
                    {"manifest": str(manifest_path), "video_path": str(video_path), "audio_path": str(audio_path) if audio_path else None}
                )
            except McpError:
                pass  # cached artifact failed verification: fall through and re-render
            else:
                manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
                return self._render_video_result(project, cache, manifest, video_path, poster_png, contact_png, cached=True)

        # Render every frame of the selected range, deterministically ordered.
        frames_dir = cache / "frames"
        if frames_dir.exists():
            shutil.rmtree(frames_dir)
        frames_dir.mkdir(parents=True, exist_ok=True)
        binary = cache / "film"
        film_dir = self.film_render_dir(project, film, settings, cache)
        exr_dir = cache / "exr"
        if want_exr and exr_dir.exists():
            shutil.rmtree(exr_dir)
        if want_exr:
            exr_dir.mkdir(parents=True, exist_ok=True)
        asset_hashes = self.compute_recipe(
            project, film, [d["path"] for d in validate_asset_descriptors(film, project)],
            enc, settings=settings, ignore=output_ignore(project, out_arg, audio_out_arg, film=film),
        )[1]

        def render_one(i: int) -> dict[str, Any]:
            return self.render_frame(
                binary=binary,
                project=project,
                film_dir=film_dir,
                out_dir=frames_dir / f"{i:06d}",
                index=i,
                expected_index=i,
                exr_path=(exr_dir / f"{i:06d}.exr") if want_exr else None,
                audio_path=None if self.should_stream(film, len(indices)) else (
                    audio_path if (i == indices[0] and audio_path) else None),
                manifest_out_path=(frames_dir / f"{i:06d}" / "frame_manifest.json") if settings["backend"] != "native-software" or want_exr else None,
                film=film,
                backend=settings["backend"],
                recipe_hash=recipe_hash,
            )

        if self.should_stream(film, len(indices)):
            manifest = self.encode_video_streaming(
                project=project, cache=cache, indices=indices, render_one=render_one,
                fmt=fmt, film=film, video_path=video_path, recipe_hash=recipe_hash,
                enc=enc, settings=settings, asset_hashes=asset_hashes,
                audio_path=audio_path, want_exr=want_exr,
            )
        else:
            results: dict[int, dict[str, Any]] = {}
            with concurrent.futures.ThreadPoolExecutor(max_workers=self.cfg.max_workers) as pool:
                futures = {pool.submit(render_one, i): i for i in indices}
                for fut in concurrent.futures.as_completed(futures):
                    i = futures[fut]
                    results[i] = fut.result()
            ordered = [(i, results[i]) for i in indices]
            manifest = self.encode_video(
                project=project, cache=cache, ordered=ordered, fmt=fmt, film=film,
                video_path=video_path, recipe_hash=recipe_hash, enc=enc, settings=settings,
                asset_hashes=asset_hashes, audio_path=audio_path, want_exr=want_exr,
                extra_manifest=results[indices[0]]["extra_manifest"],
            )
        manifest_path.write_text(canonical_json(manifest) + "\n", encoding="utf-8")
        return self._render_video_result(project, cache, manifest, video_path, poster_png, contact_png, cached=False)
    def encode_video(
        self,
        *,
        project: Path,
        cache: Path,
        ordered: list[tuple[int, dict[str, Any]]],
        fmt: str,
        film: dict[str, Any],
        video_path: Path,
        recipe_hash: str,
        enc: dict[str, Any],
        settings: dict[str, Any],
        asset_hashes: dict[str, str],
        audio_path: Path | None = None,
        want_exr: bool = False,
        extra_manifest: dict[str, Any] | None = None,
        farm_info: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        """Shared deterministic encoder/manifest assembler for render_video and render_farm."""
        # Contiguous numbering for ffmpeg / png_sequence; preserve canonical index in manifest.
        seq_dir = cache / "sequence"
        if seq_dir.exists():
            shutil.rmtree(seq_dir)
        seq_dir.mkdir(parents=True, exist_ok=True)
        manifest_frames: list[dict[str, Any]] = []
        for seq_i, (i, res) in enumerate(ordered):
            (seq_dir / f"{seq_i:06d}.rgba").write_bytes(res["raw"])
            (seq_dir / f"{seq_i:06d}.png").write_bytes(res["png"])
            if want_exr and res.get("exr"):
                (seq_dir / f"{seq_i:06d}.exr").write_bytes(res["exr"])
            entry: dict[str, Any] = {
                "index": i,
                "time_s": res["stats"]["time_s"],
                "pixel_blake3": res["stats"]["pixel_blake3"],
                "raw_sha256": res["raw_sha256"],
            }
            if want_exr and res.get("exr_sha256"):
                entry["exr_sha256"] = res["exr_sha256"]
            if res.get("extra_manifest"):
                entry["render_meta"] = res["extra_manifest"]
            manifest_frames.append(entry)

        # Poster: closest frame to poster_time_s within the selected range.
        target = float(film["poster_time_s"])
        poster_i, poster_res = min(ordered, key=lambda pair: abs(pair[1]["stats"]["time_s"] - target))
        poster_png = cache / "poster.png"
        poster_png.write_bytes(poster_res["png"])

        # Contact sheet: up to 9 evenly spaced frames.
        pick_n = min(9, len(ordered))
        picks = [ordered[round(k * (len(ordered) - 1) / max(1, pick_n - 1))] for k in range(pick_n)] if pick_n > 1 else ordered
        sw, sh, sheet_png = compose_contact_sheet(
            [(r["width"], r["height"], r["raw"]) for _, r in picks], min(3, pick_n)
        )
        contact_png = cache / "contact_sheet.png"
        contact_png.write_bytes(sheet_png)

        audio_sha256 = sha256_file(audio_path) if audio_path and audio_path.is_file() else None
        video_sha256 = self._encode(
            cache, seq_dir, video_path, fmt, film,
            audio_path=audio_path if audio_sha256 else None,
            audio_codec=enc["encoder"].get("audio_codec"),
            exr_sequence=want_exr,
        )
        policy = policy_for_backend(settings["backend"])
        poster_entry = {
            "frame_index": poster_i,
            "pixel_blake3": poster_res["stats"]["pixel_blake3"],
            "raw_sha256": poster_res["raw_sha256"],
            "sha256": sha256_file(poster_png),
        }
        contact_entry = {
            "width": sw,
            "height": sh,
            "rows": math.ceil(len(picks) / min(3, pick_n)),
            "cols": min(3, pick_n),
            "sha256": sha256_file(contact_png),
        }
        manifest_v2 = {
            "version": 2,
            "backend": settings["backend"],
            "quality": settings["quality"],
            "samples_spp": settings["samples_spp"],
            "ssaa": settings["ssaa"],
            "post": settings["post"],
            "policy": policy["level"],
            "tolerance": policy["tolerance"],
            "determinism_level": settings["determinism_level"],
            "capabilities": list(V2_CLI_FLAGS),
            "asset_hashes": asset_hashes,
            "audio_sha256": audio_sha256,
            "audio_path": str(audio_path) if audio_path and audio_path.is_file() else None,
            "exr_sequence": want_exr,
            "video_sha256": video_sha256,
            "poster": poster_entry,
            "contact_sheet": contact_entry,
            "seed": film["seed"],
            "width": film["width"],
            "height": film["height"],
            "color": {"tonemap": "Agx" if settings["post"] in ("cinematic", "film") else "Aces"},
            "adapter": (extra_manifest or {}).get("adapter"),
            "gpu_error": (extra_manifest or {}).get("gpu_error"),
            "generated_outputs": sorted(output_ignore(project, video_path, audio_path, film=film)),
        }
        manifest: dict[str, Any] = {
            "recipe_hash": recipe_hash,
            "engine_version": self.cfg.engine_version,
            "toolchain_version": self.toolchain_version(),
            "film": film,
            "backend": settings["backend"],
            "quality": settings["quality"],
            "samples_spp": settings["samples_spp"],
            "ssaa": settings["ssaa"],
            "post": settings["post"],
            "policy": policy["level"],
            "video_sha256": video_sha256,
            "video_path": str(video_path),
            "audio_sha256": audio_sha256,
            "manifest_v2": manifest_v2,
            "encoder": enc["encoder"],
            "selected_shots": enc["selected_shots"],
            "ffmpeg_version": self.ffmpeg_version() if fmt not in ("png_sequence", "exr_sequence") else None,
            "frames": manifest_frames,
            "poster": poster_entry,
            "contact_sheet": contact_entry,
            "frame_count": len(manifest_frames),
        }
        if farm_info:
            manifest["farm"] = farm_info
        return manifest

    def _render_video_result(
        self,
        project: Path,
        cache: Path,
        manifest: dict[str, Any],
        video_path: Path,
        poster_png: Path,
        contact_png: Path,
        *,
        cached: bool,
    ) -> tuple[dict[str, Any], list[bytes]]:
        payload = {
            "project": str(project),
            "video_path": str(video_path),
            "video_sha256": manifest["video_sha256"],
            "audio_sha256": manifest.get("audio_sha256"),
            "manifest_path": str(cache / "manifest.json"),
            "manifest": manifest,
            "manifest_v2": manifest.get("manifest_v2"),
            "poster": manifest["poster"],
            "poster_path": str(poster_png),
            "contact_sheet": manifest.get("contact_sheet"),
            "contact_sheet_path": str(contact_png),
            "frame_count": manifest["frame_count"],
            "recipe_hash": manifest["recipe_hash"],
            "backend": manifest.get("backend"),
            "quality": manifest.get("quality"),
            "ssaa": manifest.get("ssaa"),
            "policy": manifest.get("policy"),
            "streaming": manifest.get("streaming", False),
            "cached": cached,
        }
        return payload, [poster_png.read_bytes(), contact_png.read_bytes()]
