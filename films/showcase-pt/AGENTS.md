# AGENTS · showcase-pt («Materia y luz · path tracer»)

Corto de verificación del backend `cpu_pt` dentro del pipeline de película v2
(`blood3d.video.run_v2`, `blood3d-mcp` `render_video`/`render_farm`/
`verify_artifact`). Reutiliza la construcción de escena de `examples/pt-showcase`
(`pt_showcase.load_showcase_assets`, `helmet_setup`, `finish_showcase_scene`,
`render_showcase_rgba`) mediante una dependencia de paquete, sin duplicar el set.

## Configuración

- `film.json`: 360×640 vertical, 30 fps, 2 s (60 frames), un plano `orbita_pt`,
  `quality: final`, `backend: cpu_pt`, `post: neutral`, `samples_spp: 2`,
  `ssaa: 1`, semilla `20261225`, assets declarados copiados de `films/showcase/assets`.
- `scene.blood`: `showcase_pt.main` → `provide { std.sys.Host, std.tasks.PoolTasks }`
  → `blood3d.video.run_v2(shoot)`. Cada frame construye la escena en la pose
  determinista `(time_s, seed = film.seed + frame_index * 7919)`, orbita
  suavemente alrededor del casco, deforma `Fox.glb` en `Walk` y escribe RGBA8
  en `ctx.fb`. `samples_spp` y `width`/`height` vienen de `ctx.plan`;
  `workers` usa `ctx.plan.workers` si > 1, si no 8.
- `package.blood`: depende de `pt_showcase` (`../../examples/pt-showcase`),
  `blood3d.video`, `blood3d.render.pt` y los loaders, sin FFI ni `std.sys` en
  `render/pt`.

## Gradado y limitación de `pipeline_v2.blood`

`film.json` declara `post: neutral` y el callback produce el gradado del póster
(exposición `0.88`, ACES, balance `[1.02, 1.0, 0.97]`, dither Bayer4) con
`pt_showcase.pt_showcase_pipeline`. `pipeline_v2.blood:1052-1072` (fuera del
alcance de este proyecto) aplica `hdr_from_rgba8` → `apply_color_pipeline`
(`srgb_output: true`) → `rgba8_from_hdr` (`encode_rgba8`), lo que codifica sRGB
**dos veces** sobre `ctx.fb`. Para conservar la fidelidad del póster sin tocar
`pipeline_v2.blood`, `scene.blood` escribe `linear_u8(srgb_decode_u8(d))` en
`ctx.fb`: el segundo encode cancela el previo y `--raw`/`--stats`/`verify_artifact`
recuperan el byte display `d` exacto. Con `post != neutral` sería necesario
corregir esa doble codificación en `pipeline_v2.blood`.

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
  `video_sha256`, verificables con `verify_artifact`.
