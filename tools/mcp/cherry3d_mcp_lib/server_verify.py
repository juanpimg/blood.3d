"""cherry3d-mcp: Backend-aware artifact verification (bit-exact CPU / perceptual GPU).
"""

from __future__ import annotations

from typing import Any
from pathlib import Path
import json
import re
import shutil
from .constants import BACKEND, BIT_EXACT_BACKENDS, GPU_TOLERANCES, McpError
from .film import validate_film, validate_v2_settings
from .image import png_decode_rgba, psnr_ssim, sha256_bytes, sha256_file
from .policy import check_determinism_policy, policy_for_backend


class ServerVerifyMixin:
    def tool_verify_artifact(self, args: dict[str, Any]) -> dict[str, Any]:
        manifest_arg = args.get("manifest")
        if manifest_arg is None:
            manifest_arg = args.get("manifest_path")
        full = args.get("full", False)
        if not isinstance(full, bool):
            raise McpError("VALIDATION_ERROR", "`full` must be a boolean")
        if isinstance(manifest_arg, dict):
            manifest = manifest_arg
            manifest_path = None
        elif isinstance(manifest_arg, str):
            mp = Path(manifest_arg)
            if not mp.is_absolute():
                mp = self.cfg.workspace / mp
            manifest_path = mp.resolve()
            try:
                manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            except (OSError, ValueError) as exc:
                raise McpError("VERIFY_FAILED", f"cannot read manifest: {exc}") from exc
        else:
            raise McpError("VALIDATION_ERROR", "`manifest` must be a manifest path or object")

        project_arg = args.get("project")
        if project_arg is not None:
            project = Path(project_arg)
            project = project if project.is_absolute() else self.cfg.workspace / project
            project = project.resolve()
        elif (
            manifest_path is not None
            and len(manifest_path.parents) >= 4
            and manifest_path.parent.parent.name == "cache"
            and manifest_path.parent.parent.parent.name == ".cherry3d"
        ):
            project = manifest_path.parents[3]
        else:
            raise McpError("VALIDATION_ERROR", "pass `project` or a manifest under <project>/.cherry3d/cache/<hash>/")

        if not isinstance(manifest, dict):
            raise McpError("VERIFY_FAILED", "manifest root must be an object")
        required = {"recipe_hash", "engine_version", "toolchain_version", "film", "backend", "encoder", "frames", "poster", "video_sha256", "frame_count"}
        missing = required - set(manifest)
        if missing:
            raise McpError("VERIFY_FAILED", f"corrupt manifest: missing keys {sorted(missing)}")
        frames = manifest["frames"]
        if not isinstance(frames, list) or len(frames) != manifest["frame_count"] or not frames:
            raise McpError("VERIFY_FAILED", "corrupt manifest: frames list / frame_count mismatch")
        for f in frames:
            if not isinstance(f, dict) or not {"index", "time_s", "pixel_blake3", "raw_sha256"} <= set(f):
                raise McpError("VERIFY_FAILED", "corrupt manifest: malformed frame entry")
        if not isinstance(manifest["video_sha256"], str) or not re.fullmatch(r"[0-9a-f]{64}", manifest["video_sha256"]):
            raise McpError("VERIFY_FAILED", "corrupt manifest: invalid video_sha256")

        backend = manifest.get("backend", BACKEND)
        policy = policy_for_backend(backend)
        manifest_v2 = manifest.get("manifest_v2")
        if manifest_v2 is not None:
            if not isinstance(manifest_v2, dict):
                raise McpError("VERIFY_FAILED", "corrupt manifest: manifest_v2 must be an object")
            for key in ("video_sha256", "backend", "policy"):
                if key in manifest_v2 and manifest_v2[key] != manifest.get(key):
                    raise McpError(
                        "VERIFY_FAILED",
                        f"corrupt manifest: manifest_v2.{key} disagrees with manifest",
                        extra={"mismatches": [{"field": key, "manifest_v2": manifest_v2[key], "manifest": manifest.get(key)}]},
                    )
            if policy["level"] != policy_for_backend(manifest_v2.get("backend", backend))["level"]:
                raise McpError("VERIFY_FAILED", "corrupt manifest: verification policy disagrees with backend",
                               extra={"mismatches": [{"field": "policy", "expected": policy["level"]}]})
            if manifest_v2.get("audio_sha256") != manifest.get("audio_sha256"):
                raise McpError("VERIFY_FAILED", "corrupt manifest: audio_sha256 disagrees with manifest_v2",
                               extra={"mismatches": [{"field": "audio_sha256"}]})

        try:
            disk_film, assets, _ = validate_film(project, self.cfg)
            # El manifiesto guarda `film` normalizado con los overrides de backend/quality;
            # recomputar la receta con `disk_film` fabricaría un recipe mismatch falso.
            film = manifest.get("film") or disk_film
            check_determinism_policy(project / "scene.blood")
            enc = {
                "encoder": manifest["encoder"],
                "selected_shots": manifest.get("selected_shots"),
            }
            settings = validate_v2_settings(film, project)
            for key in ("quality", "backend", "samples_spp", "ssaa", "post"):
                if key in manifest:
                    settings[key] = manifest[key]
                if manifest_v2 and key in manifest_v2 and manifest_v2[key] != manifest.get(key):
                    raise McpError(
                        "VERIFY_FAILED",
                        f"corrupt manifest: manifest_v2.{key} disagrees with manifest",
                        extra={"mismatches": [{"field": key, "manifest_v2": manifest_v2[key], "manifest": manifest.get(key)}]},
                    )
            ignore = set(manifest_v2.get("generated_outputs", [])) if isinstance(manifest_v2, dict) else set()
            recipe_hash, _ = self.compute_recipe(project, film, assets, enc, settings=settings, ignore=ignore)
            if recipe_hash != manifest["recipe_hash"]:
                raise McpError(
                    "VERIFY_FAILED",
                    "recipe mismatch: project files or encoder settings changed since the manifest was created",
                )
        except McpError as exc:
            if exc.code == "VERIFY_FAILED":
                raise
            raise McpError("VERIFY_FAILED", f"invalid project for manifest: {exc.message}") from exc

        cache = self.ensure_compiled(project, recipe_hash, backend=backend)
        fmt = manifest["encoder"]["format"]
        video_arg = args.get("video_path")
        if video_arg:
            video_path = Path(video_arg)
        elif manifest.get("video_path") and (self._video_path(cache, fmt, project, None)).exists() is False:
            video_path = Path(manifest["video_path"])
            if not video_path.is_absolute():
                video_path = (self.cfg.workspace / video_path).resolve()
        else:
            video_path = self._video_path(cache, fmt, project, None)
        audio_arg = args.get("audio_path")
        audio_path = Path(audio_arg) if audio_arg else None
        if audio_path is None and manifest.get("audio_sha256"):
            declared = manifest_v2.get("audio_path") if isinstance(manifest_v2, dict) else None
            audio_path = Path(declared) if declared and Path(declared).is_file() else (cache / "audio.wav")
        sample = list(range(len(frames))) if full else sorted({0, len(frames) // 2, len(frames) - 1})
        mismatches: list[dict[str, Any]] = []
        metrics: list[dict[str, Any]] = []
        verify_dir = cache / "verify"
        if verify_dir.exists():
            shutil.rmtree(verify_dir)
        bit_exact = policy["level"] == "bit-exact"
        golden_path = args.get("golden") or (manifest_v2.get("golden") if isinstance(manifest_v2, dict) else None)
        golden_dir: Path | None = None
        golden_single: bytes | None = None
        if golden_path:
            gp = Path(golden_path)
            if not gp.is_absolute():
                gp = self.cfg.workspace / gp
            if gp.is_dir():
                golden_dir = gp
            elif gp.is_file():
                try:
                    data = gp.read_bytes()
                    golden_single = png_decode_rgba(data)[2] if data.startswith(b"\x89PNG") else data
                except ValueError as exc:
                    mismatches.append({"field": "golden", "error": str(exc)})
            else:
                mismatches.append({"field": "golden", "error": f"missing golden reference {gp}"})

        def golden_for(index: int) -> bytes | None:
            if golden_single is not None:
                return golden_single
            if golden_dir is None:
                return None
            for name in (f"{index:06d}.rgba", f"{index:06d}.png"):
                cand = golden_dir / name
                if cand.is_file():
                    data = cand.read_bytes()
                    return png_decode_rgba(data)[2] if data.startswith(b"\x89PNG") else data
            return None

        settings_from_file = json.loads((project / "film.json").read_text(encoding="utf-8"))
        film_dir = self.film_render_dir(project, settings_from_file, settings, cache)
        # gpu-perceptual: auto-discover CPU reference frames produced with the
        # same scene recipe hash (film.json with its declared CPU backend).
        scene_recipe_hash: str | None = None
        cpu_refs: dict[int, bytes] = {}
        if policy["level"] == "gpu-perceptual":
            try:
                scene_settings = validate_v2_settings(settings_from_file, project)
                scene_enc = {"encoder": manifest["encoder"], "selected_shots": manifest.get("selected_shots")}
                candidates = sorted((project / ".cherry3d" / "cache").glob("*/manifest.json"))
                for cand in candidates:
                    try:
                        cpu_manifest = json.loads(cand.read_text(encoding="utf-8"))
                    except (OSError, ValueError):
                        continue
                    if cpu_manifest.get("backend") not in BIT_EXACT_BACKENDS:
                        continue
                    cpu_ignore = set((cpu_manifest.get("manifest_v2") or {}).get("generated_outputs", []))
                    h = self.compute_recipe(
                        project, settings_from_file, assets, scene_enc, settings=scene_settings,
                        ignore=cpu_ignore,
                    )[0]
                    if h == cpu_manifest.get("recipe_hash"):
                        scene_recipe_hash = h
                        cpu_refs = self.cpu_reference_frames(project, h, sample)
                        break
            except McpError:
                pass
            # A GPU error declared at manifest level is a hard rejection.
            if isinstance(manifest_v2, dict) and manifest_v2.get("gpu_error"):
                mismatches.append({"field": "gpu_error", "actual": manifest_v2["gpu_error"]})
        for i in sample:
            entry = frames[i]
            try:
                res = self.render_frame(
                    binary=cache / "film",
                    project=project,
                    film_dir=film_dir,
                    out_dir=verify_dir / f"{i:06d}",
                    index=entry["index"],
                    expected_index=entry["index"],
                    manifest_out_path=verify_dir / f"{i:06d}" / "frame_manifest.json",
                    film=settings_from_file,
                    backend=backend,
                    recipe_hash=recipe_hash,
                )
                stats = res["stats"]
                if bit_exact:
                    if stats["pixel_blake3"] != entry["pixel_blake3"]:
                        mismatches.append({"index": entry["index"], "field": "pixel_blake3", "expected": entry["pixel_blake3"], "actual": stats["pixel_blake3"]})
                    if res["raw_sha256"] != entry["raw_sha256"]:
                        mismatches.append({"index": entry["index"], "field": "raw_sha256", "expected": entry["raw_sha256"], "actual": res["raw_sha256"]})
                else:
                    # gpu-perceptual: no byte comparison against the CPU/manifest hash,
                    # but reject GPU errors and missing adapter / unlit frames.
                    meta = entry.get("render_meta") if isinstance(entry.get("render_meta"), dict) else {}
                    err = (stats.get("gpu_error") or (res.get("extra_manifest") or {}).get("gpu_error")
                           or meta.get("gpu_error") or (manifest_v2 or {}).get("gpu_error"))
                    if err:
                        mismatches.append({"index": entry["index"], "field": "gpu_error", "actual": err})
                    adapter = None
                    if isinstance(manifest_v2, dict) and "adapter" in manifest_v2:
                        adapter = manifest_v2["adapter"]
                    else:
                        adapter = stats.get("adapter") or (res.get("extra_manifest") or {}).get("adapter") or meta.get("adapter")
                    if not adapter:
                        mismatches.append({"index": entry["index"], "field": "adapter", "error": "GPU adapter not declared in manifest or stats"})
                    lit = stats.get("lit_pixels")
                    if lit is None:
                        lit = sum(1 for k in range(0, len(res["raw"]), 4) if max(res["raw"][k : k + 3]) > 8)
                    if lit <= 0:
                        mismatches.append({"index": entry["index"], "field": "lit_pixels", "actual": lit, "error": "frame has no lit pixels"})
                    elif (meta.get("lit_pixels") is not None
                          and lit < meta["lit_pixels"] * (1.0 - GPU_TOLERANCES["lit_pixels_fraction"])):
                        mismatches.append({"index": entry["index"], "field": "lit_pixels", "expected": meta["lit_pixels"], "actual": lit})
                    golden_raw = golden_for(entry["index"]) or cpu_refs.get(entry["index"])
                    golden_src = "explicit_golden" if golden_for(entry["index"]) is not None else (
                        "cpu_reference" if entry["index"] in cpu_refs else None)
                    if golden_raw is not None:
                        if len(golden_raw) != len(res["raw"]):
                            mismatches.append({"index": entry["index"], "field": "golden", "error": "golden size mismatch"})
                        else:
                            m = psnr_ssim(res["raw"], golden_raw)
                            if golden_src:
                                m["source"] = golden_src
                            if golden_src == "cpu_reference":
                                m["reference_recipe_hash"] = scene_recipe_hash
                            metrics.append(m)
                            if m["psnr_db"] < policy["tolerance"]["psnr_db"] or m["ssim"] < policy["tolerance"]["ssim"]:
                                mismatches.append({
                                    "index": entry["index"], "field": "perceptual_tolerance",
                                    "cause": (f"PSNR {m['psnr_db']} dB < {policy['tolerance']['psnr_db']} dB "
                                              f"or SSIM {m['ssim']} < {policy['tolerance']['ssim']} "
                                              f"against {golden_src}"),
                                    "metrics": m, "tolerance": policy["tolerance"],
                                })
            except McpError as exc:
                mismatches.append({"index": entry["index"], "field": "render", "error": exc.message})

        # Also detect tampering with the cached rendered frames on disk.
        seq_dir = cache / "sequence"
        for seq_i, entry in enumerate(frames):
            cached_raw = seq_dir / f"{seq_i:06d}.rgba"
            if cached_raw.is_file():
                actual_raw_sha = sha256_file(cached_raw)
                if actual_raw_sha != entry["raw_sha256"]:
                    mismatches.append({"index": entry["index"], "field": "cached_frame_raw_sha256",
                                       "expected": entry["raw_sha256"], "actual": actual_raw_sha})
            else:
                cached_png = seq_dir / f"{seq_i:06d}.png"
                if cached_png.is_file():
                    try:
                        actual_raw_sha = sha256_bytes(png_decode_rgba(cached_png.read_bytes())[2])
                    except (OSError, ValueError) as exc:
                        mismatches.append({"index": entry["index"], "field": "cached_frame_png_sha256",
                                           "error": str(exc)})
                    else:
                        if actual_raw_sha != entry["raw_sha256"]:
                            mismatches.append({"index": entry["index"], "field": "cached_frame_raw_sha256",
                                               "expected": entry["raw_sha256"], "actual": actual_raw_sha})
            if "exr_sha256" in entry:
                cached_exr = seq_dir / f"{seq_i:06d}.exr"
                if not cached_exr.is_file():
                    mismatches.append({"index": entry["index"], "field": "cached_frame_exr_sha256", "error": "missing EXR frame"})
                elif sha256_file(cached_exr) != entry["exr_sha256"]:
                    mismatches.append({"index": entry["index"], "field": "cached_frame_exr_sha256",
                                       "expected": entry["exr_sha256"], "actual": sha256_file(cached_exr)})
        poster_png = cache / "poster.png"
        if poster_png.is_file() and "sha256" in manifest["poster"] and sha256_file(poster_png) != manifest["poster"]["sha256"]:
            mismatches.append({"field": "poster_sha256", "expected": manifest["poster"]["sha256"], "actual": sha256_file(poster_png)})
        contact_png = cache / "contact_sheet.png"
        if contact_png.is_file() and isinstance(manifest.get("contact_sheet"), dict) and "sha256" in manifest["contact_sheet"]:
            if sha256_file(contact_png) != manifest["contact_sheet"]["sha256"]:
                mismatches.append({"field": "contact_sheet_sha256", "expected": manifest["contact_sheet"]["sha256"], "actual": sha256_file(contact_png)})

        if not video_path.exists():
            mismatches.append({"field": "video", "error": f"missing artifact {video_path}"})
        else:
            actual_video = self._hash_video(video_path, fmt)
            if actual_video != manifest["video_sha256"]:
                mismatches.append({"field": "video_sha256", "expected": manifest["video_sha256"], "actual": actual_video})
        if manifest.get("audio_sha256") is not None:
            if audio_path is None or not audio_path.is_file():
                mismatches.append({"field": "audio_sha256", "error": f"missing audio artifact {audio_path}"})
            elif sha256_file(audio_path) != manifest["audio_sha256"]:
                mismatches.append({"field": "audio_sha256", "expected": manifest["audio_sha256"], "actual": sha256_file(audio_path)})

        result = {
            "ok": not mismatches,
            "checked_frames": sample,
            "mismatches": mismatches,
            "recipe_hash": recipe_hash,
            "backend": backend,
            "policy": policy["level"],
            "tolerance": policy["tolerance"],
        }
        if metrics:
            result["metrics"] = metrics
        if scene_recipe_hash:
            result["cpu_reference_recipe_hash"] = scene_recipe_hash
            result["cpu_reference_checked"] = sorted(cpu_refs)
        if golden_path:
            result["golden"] = str(golden_path)
        if mismatches:
            raise McpError(
                "VERIFY_FAILED",
                f"artifact verification failed with {len(mismatches)} mismatch(es)",
                extra=result,
            )
        return result
