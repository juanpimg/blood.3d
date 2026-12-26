# AGENTS · showcase-pt («Materia y luz · path tracer»)

Corto de verificación del backend `cpu_pt` dentro del pipeline de película v2
(`blood3d.video.run_v2`, `blood3d-mcp` `render_video`/`render_farm`/
`verify_artifact`). Reutiliza la construcción de escena de `examples/pt-showcase`
(`pt_showcase.load_showcase_assets`, `helmet_setup`, `finish_showcase_scene`,
`render_showcase_rgba`) mediante una dependencia de paquete, sin duplicar el set.

## Configuración

- `film.json`: 360×640 vertical, 30 fps, 2 s (60 frames), un plano `orbita_pt`,
  `quality: final`, `backend: cpu_pt`, `post: neutral`, `samples_spp: 3`,
  `ssaa: 1`, semilla `20261225`, assets declarados copiados de `films/showcase/assets`.
  Cada frame traza 4 bounces con entorno estocástico MIS y denoise `tuned`.
- `scene.blood`: `showcase_pt.main` → `provide { std.sys.Host, std.tasks.PoolTasks }`
  → `blood3d.video.run_v2(shoot)`. Cada frame construye la escena en la pose
  determinista `(time_s, seed = film.seed + frame_index * 7919)`, orbita
  suavemente alrededor del casco, deforma `Fox.glb` en `Walk` y escribe RGBA8
  en `ctx.fb`. `samples_spp` y `width`/`height` vienen de `ctx.plan`;
  `workers` usa `ctx.plan.workers` si > 1, si no 8.
- `package.blood`: depende de `pt_showcase` (`../../examples/pt-showcase`),
  `blood3d.video`, `blood3d.render.pt` y los loaders, sin FFI ni `std.sys` en
  `render/pt`.

## Gradado y color del arnés v2

`film.json` declara `post: neutral` y el callback produce el gradado del póster
(exposición `1.70`, ACES, balance `[1.02, 1.0, 0.97]`, dither Bayer4, una sola
OETF sRGB) con `pt_showcase.render_showcase_rgba` y escribe esos bytes display
directamente en `ctx.fb`, sin compensación. Tanto `pt_rgba8_from_hdr` como el
arnés v2 (`hdr_from_rgba8` → `apply_color_pipeline` → `rgba8_from_hdr`)
codifican sRGB **una sola vez**, de modo que con `post: neutral` el plano RGBA8
se conserva bit a bit en `--raw`/`--stats`/`verify_artifact`. El transform
histórico display→display de doble encode queda como opción A/B en
`pt_showcase.frozen_showcase_look`; `scene.blood` no lo activa.

## Reproducir

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood check films/showcase-pt
python3 - <<'PY'
import json, subprocess, sys
req = {"jsonrpc": "2.0", "id": 1, "method": "tools/call",
       "params": {"name": "render_video", "arguments": {
           "project": "films/showcase-pt", "format": "mp4",
           "workers": 4, "out": "/home/jp/opencode-pt/film_pt.mp4"}}}
p = subprocess.run([sys.executable, "tools/mcp/blood3d_mcp.py"],
                   input=json.dumps(req) + "\n", text=True,
                   capture_output=True, check=True)
res = json.loads(p.stdout)["result"]["structuredContent"]
print(res["video_sha256"], res["manifest_path"])
PY
python3 - <<'PY'
import json, subprocess, sys
mp = "<manifest_path del paso anterior>"
req = {"jsonrpc": "2.0", "id": 1, "method": "tools/call",
       "params": {"name": "verify_artifact", "arguments": {
           "manifest": mp, "video_path": "/home/jp/opencode-pt/film_pt.mp4"}}}
p = subprocess.run([sys.executable, "tools/mcp/blood3d_mcp.py"],
                   input=json.dumps(req) + "\n", text=True,
                   capture_output=True, check=True)
print(json.loads(p.stdout)["result"]["structuredContent"])
PY
```

`render_farm` y `preview_frame` aceptan los mismos overrides (`workers`, `spp`,
`width`, `height`, `seed`) y `verify_artifact` aplica `policy: bit-exact` porque
`backend: cpu_pt` pertenece a `BIT_EXACT_BACKENDS`.

## Invariantes

- Sin reloj real ni azar del sistema en la lógica: `mathdet.cos/sin` y RNG
  PCG sembrado por `(pixel, sample, seed)`; el reloj solo mide la app del póster.
- `resume`, `workers`, `spp`, `seed`, `width`, `height`, `fps` y `frames` se
  resuelven en `pipeline_v2`/`frame.blood` y se respetan en `scene.blood`.
- Mismos `(film.json, assets, recipe_hash)` → mismo `pixel_blake3` y mismo
  `video_sha256`, verificables con `verify_artifact`. Render final 360×640, 60
  frames, 3 spp, 8 workers (~105 s): `recipe_hash=7ee77cd0…`,
  `video_sha256=ee3bb46dd55d44cbc83713db9b39f1cf353670cc34ba33ef089a299a6643fc47`,
  `verify_artifact` bit-exacto en frames 0/30/59.
