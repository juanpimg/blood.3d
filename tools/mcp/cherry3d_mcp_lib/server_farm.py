"""cherry3d-mcp: Render-farm parallel resume and CPU reference frame generation.
"""

from __future__ import annotations

from typing import Any
from pathlib import Path
import concurrent.futures
import json
import shutil
from .constants import BIT_EXACT_BACKENDS, McpError
from .film import output_ignore, resolve_overrides, validate_asset_descriptors
from .image import canonical_json, png_decode_rgba, sha256_bytes


class ServerFarmMixin:
    def tool_render_farm(self, args: dict[str, Any]) -> tuple[dict[str, Any], list[bytes]]:
        """Render a frame range in parallel over independent film processes."""
        fmt = args.get("format", "mp4")
        workers = args.get("workers", self.cfg.max_workers)
        if type(workers) is not int or not (1 <= workers <= self.cfg.max_workers):
            raise McpError(
                "VALIDATION_ERROR",
                f"`workers` must be an integer in [1, {self.cfg.max_workers}]",
            )
        resume = args.get("resume", True)
        if not isinstance(resume, bool):
            raise McpError("VALIDATION_ERROR", "`resume` must be a boolean")
        out_arg = args.get("out")
        if out_arg is not None and not isinstance(out_arg, str):
            raise McpError("VALIDATION_ERROR", "`out` must be a path string")
        audio_codec = args.get("audio_codec")
        overrides = resolve_overrides(args)
        exact = bool(args.get("exact", False))
        if exact:
            overrides = dict(overrides)
            overrides["backend"] = "cpu_raster"
        enc = self.encoder_settings(fmt, None, audio_codec=audio_codec, out=out_arg)
        project, film, frame_count, _, recipe_hash, cache, settings = self._prepare(
            args.get("project"), enc=enc, overrides=overrides,
            extra_outputs=(out_arg, args.get("audio_out")),
        )
        start = args.get("start_frame", 0)
        end = args.get("end_frame", frame_count - 1)
        if type(start) is not int or type(end) is not int or not (0 <= start <= end < frame_count):
            raise McpError(
                "VALIDATION_ERROR",
                f"`start_frame`/`end_frame` must satisfy 0 <= start <= end < {frame_count}",
            )
        indices = list(range(start, end + 1))
        video_path = self._video_path(cache, fmt, project, out_arg)
        audio_path = self._audio_path(cache, project, args.get("audio_out"), film)
        want_exr = fmt == "exr_sequence" or bool(args.get("exr")) or bool(film.get("exr"))
        manifest_path = cache / "manifest.json"
        poster_png = cache / "poster.png"
        contact_png = cache / "contact_sheet.png"
        if resume and self._cache_valid(cache, fmt, recipe_hash, indices, video_path, manifest_path, poster_png, contact_png, audio_path=audio_path):
            try:
                self.tool_verify_artifact(
                    {"manifest": str(manifest_path), "video_path": str(video_path), "audio_path": str(audio_path) if audio_path else None}
                )
            except McpError:
                pass
            else:
                manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
                payload, imgs = self._render_video_result(project, cache, manifest, video_path, poster_png, contact_png, cached=True)
                farm = dict(manifest.get("farm") or {})
                farm.update({"reused_frames": len(indices), "rendered_frames": 0, "cached": True})
                payload["farm"] = farm
                payload["reused_frames"] = len(indices)
                payload["rendered_frames"] = 0
                return payload, imgs

        streaming = self.should_stream(film, len(indices))
        farm_dir = cache / "farm" / f"{start:06d}-{end:06d}"
        stamp = farm_dir / "farm.json"
        frames_dir = farm_dir / "frames"
        if resume and stamp.is_file():
            try:
                if json.loads(stamp.read_text(encoding="utf-8")).get("recipe_hash") != recipe_hash:
                    shutil.rmtree(farm_dir)
            except (OSError, ValueError):
                shutil.rmtree(farm_dir)
        elif not resume and farm_dir.exists():
            shutil.rmtree(farm_dir)
        frames_dir.mkdir(parents=True, exist_ok=True)
        exr_dir = farm_dir / "exr"
        if want_exr:
            exr_dir.mkdir(parents=True, exist_ok=True)
        film_dir = self.film_render_dir(project, film, settings, cache)
        binary = cache / "film"

        manifest_out = (args.get("manifest_out") is not None) or settings["backend"] != "native-software"
        asset_hashes = self.compute_recipe(
            project, film, [d["path"] for d in validate_asset_descriptors(film, project)],
            enc, settings=settings,
            ignore=output_ignore(project, out_arg, args.get("audio_out"), film=film),
        )[1]
        counters = {"rendered": 0, "reused": 0}

        def cached_result(i: int) -> dict[str, Any] | None:
            if not resume:
                return None
            entry_dir = frames_dir / f"{i:06d}"
            meta_path = entry_dir / "frame_meta.json"
            png_path = entry_dir / "frame.png"
            if not (meta_path.is_file() and png_path.is_file()):
                return None
            try:
                meta = json.loads(meta_path.read_text(encoding="utf-8"))
                png = png_path.read_bytes()
                w, h, raw = png_decode_rgba(png)
                if (meta.get("recipe_hash") == recipe_hash
                        and meta.get("raw_sha256") == sha256_bytes(raw)
                        and len(raw) == film["width"] * film["height"] * 4
                        and meta["stats"]["frame_index"] == i):
                    exr_file = exr_dir / f"{i:06d}.exr" if want_exr else None
                    exr_bytes = exr_file.read_bytes() if exr_file and exr_file.is_file() else None
                    counters["reused"] += 1
                    return {
                        "stats": meta["stats"],
                        "raw": raw,
                        "raw_sha256": meta["raw_sha256"],
                        "png": png,
                        "width": w,
                        "height": h,
                        "exr": exr_bytes,
                        "exr_sha256": sha256_bytes(exr_bytes) if exr_bytes else None,
                        "audio_sha256": meta.get("audio_sha256"),
                        "extra_manifest": meta.get("extra_manifest"),
                    }
            except (OSError, ValueError, KeyError):
                pass
            return None

        def farm_render_one(i: int) -> dict[str, Any]:
            hit = cached_result(i)
            if hit is not None:
                return hit
            res = self.render_frame(
                binary=binary,
                project=project,
                film_dir=film_dir,
                out_dir=frames_dir / f"{i:06d}",
                index=i,
                expected_index=i,
                exr_path=(exr_dir / f"{i:06d}.exr") if want_exr else None,
                audio_path=None if streaming else (
                    audio_path if (i == indices[0] and audio_path) else None),
                manifest_out_path=(frames_dir / f"{i:06d}" / "frame_manifest.json") if manifest_out else None,
                film=film,
                keep_png_file=resume,
                backend=settings["backend"],
                recipe_hash=recipe_hash,
            )
            meta = {
                "recipe_hash": recipe_hash,
                "raw_sha256": res["raw_sha256"],
                "png_sha256": sha256_bytes(res["png"]),
                "stats": res["stats"],
                "audio_sha256": res["audio_sha256"],
                "extra_manifest": res["extra_manifest"],
            }
            (frames_dir / f"{i:06d}" / "frame_meta.json").write_text(canonical_json(meta) + "\n", encoding="utf-8")
            counters["rendered"] += 1
            return res

        if streaming:
            # Bounded batches: frames are hashed and piped to ffmpeg in canonical
            # order, never materialising a 900-frame raw RGBA sequence on disk.
            manifest = self.encode_video_streaming(
                project=project, cache=cache, indices=indices, render_one=farm_render_one,
                fmt=fmt, film=film, video_path=video_path, recipe_hash=recipe_hash,
                enc=enc, settings=settings, asset_hashes=asset_hashes,
                audio_path=audio_path, want_exr=want_exr,
                farm_info={
                    "start_frame": start, "end_frame": end, "workers": workers,
                    "rendered_frames": 0, "reused_frames": 0,
                },
                max_workers=workers,
            )
        else:
            results: dict[int, dict[str, Any]] = {}
            pending: list[int] = []
            for i in indices:
                hit = cached_result(i)
                if hit is not None:
                    results[i] = hit
                else:
                    pending.append(i)
            with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
                futures = {pool.submit(farm_render_one, i): i for i in pending}
                for fut in concurrent.futures.as_completed(futures):
                    i = futures[fut]
                    results[i] = fut.result()
            ordered = [(i, results[i]) for i in indices]
            manifest = self.encode_video(
                project=project, cache=cache, ordered=ordered, fmt=fmt, film=film,
                video_path=video_path, recipe_hash=recipe_hash, enc=enc, settings=settings,
                asset_hashes=asset_hashes, audio_path=audio_path, want_exr=want_exr,
                extra_manifest=results[indices[0]]["extra_manifest"],
                farm_info={
                    "start_frame": start, "end_frame": end, "workers": workers,
                    "rendered_frames": 0, "reused_frames": 0,
                },
            )
        stamp.write_text(canonical_json({"recipe_hash": recipe_hash, "start_frame": start, "end_frame": end}) + "\n", encoding="utf-8")

        farm_info = {
            "start_frame": start,
            "end_frame": end,
            "workers": workers,
            "rendered_frames": counters["rendered"],
            "reused_frames": counters["reused"],
            "streaming": streaming,
        }
        manifest["farm"] = farm_info
        manifest_path.write_text(canonical_json(manifest) + "\n", encoding="utf-8")
        payload, imgs = self._render_video_result(project, cache, manifest, video_path, poster_png, contact_png, cached=False)
        payload["farm"] = farm_info
        payload["rendered_frames"] = farm_info["rendered_frames"]
        payload["reused_frames"] = farm_info["reused_frames"]
        return payload, imgs

    def cpu_reference_frames(self, project: Path, scene_recipe_hash: str, indices: list[int]) -> dict[int, bytes]:
        """Read RGBA8 CPU reference frames for the same scene recipe (read-only).

        Supports streaming manifests (`sequence/<seq:06d>.png`) and farm caches
        (`farm/<range>/frames/<index:06d>/frame.png`). Never mutates the cache.
        """
        scene_cache = project / ".cherry3d" / "cache" / scene_recipe_hash
        if not scene_cache.is_dir():
            return {}
        index_to_seq: dict[int, int] = {}
        manifest_path = scene_cache / "manifest.json"
        if not manifest_path.is_file():
            return {}
        try:
            cpu_manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {}
        if (cpu_manifest.get("backend") not in BIT_EXACT_BACKENDS
                or cpu_manifest.get("recipe_hash") != scene_recipe_hash):
            return {}
        for seq_i, f in enumerate(cpu_manifest.get("frames", [])):
            index_to_seq[int(f["index"])] = seq_i
        out: dict[int, bytes] = {}
        for idx in indices:
            candidates: list[Path] = []
            if idx in index_to_seq:
                candidates.append(scene_cache / "sequence" / f"{index_to_seq[idx]:06d}.png")
            candidates.append(scene_cache / "sequence" / f"{idx:06d}.png")
            candidates.extend(sorted(scene_cache.glob(f"farm/*/frames/{idx:06d}/frame.png")))
            for cand in candidates:
                if cand.is_file():
                    try:
                        data = cand.read_bytes()
                        out[idx] = png_decode_rgba(data)[2] if data.startswith(b"\x89PNG") else data
                        break
                    except (OSError, ValueError):
                        continue
        return out
