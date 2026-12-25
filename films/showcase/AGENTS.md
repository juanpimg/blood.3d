# AGENTS · showcase («El taller del faro»)

Corto de escaparate del motor realista blood.3d: **1080×1920 vertical**,
**30 s a 30 fps (900 frames)**, `quality: final`, `backend: cpu_raster`,
`post: cinematic`, semilla `20261225`. Cinco planos encadenados (`umbral`,
`mecanismo`, `guardian`, `giro`, `final`) en un taller de faro iluminado por
una linterna de Fresnel, contraluz lunar, polvo en suspensión y un guardián
**glTF 2.0 skinado y animado**.

## Piezas

- `film.json` — manifiesto v2: 1080×1920, 30 fps, 30 s, shots, assets declarados,
  post, overlays con ventanas `start_s`/`end_s` (título al inicio, crédito al
  final) y banda sonora WAV determinista de 30 s.
- `scene.blood` — `showcase.main` → `blood3d.video.run_v2(shoot)`:
  - **L5** `ctx.asset` + `import_gltf` sobre `fresnel_lantern.glb` y `keeper.glb`,
    con remapeo de handles a los stores del mundo.
  - **L2 + L10** materiales PBR de 6 mapas (`BaseColor`, `Normal`,
    `RoughnessMetalness`, `Emissive`, `Occlusion`, `Alpha`) generados con
    `generate_pbr_set` (piedra, ladrillo, madera, latón cepillado, óxido), más
    los 4 mapas PBR embebidos en el atlas del guardián.
  - **L3** IBL `CubeTexture.room` → SH9 + prefiltrado GGX + LUT BRDF, más
    10 luces HDR (punto con sombra, spot barrido, direccional lunar, rim, fill,
    resplandor de pared, linterna de mano animada, rebote de suelo y clave/rim
    dedicados al guardián).
  - **L4** `ShadowMap` 1024² integrada en `render_scene_v2_with_scratch`.
  - **L6** `render_scene_v2_with_scratch` (G-buffer HDR, PBR v2, cluster).
  - **L1** post `cinematic` y color AgX/ACES gestionados por `run_v2`.
  - **L9** `CameraTimeline` con 5 `CameraRig` (Crane, Dolly, Orbit, Follow),
    `Clip`/`Track` del GLB + `pose_from_clip`, `joint_palette` y
    `joint_palette_dq`, `deform_batch_full` → `deform_vertex_skin` (DQ) y
    `skin_vertex_dq_palette` para la luz de la linterna de mano; morph target
    `SaluteBreath` y clip en bucle `KeeperWalk` de 2,4 s.
  - **L11** títulos/créditos declarados en `film.json` y banda sonora WAV
    sintetizada de 30 s.
- `generate_assets.py` + `generate_keeper.py` — generadores reproducibles de
  los tres assets; sin descargas. `generate_keeper.py` amplía el GLB mínimo
  de `tools/mcp/templates/character/assets/skinned.glb` (2 huesos, cinta,
  `IdleSway`) a un personaje de 14 huesos con jerarquía acorde a las matrices
  inverse-bind, normales suaves radiales y winding saliente, `JOINTS_0`/
  `WEIGHTS_0`, morph target, 4 mapas PBR PNG de 128² (decodificados a RGBA8
  crudo por `decode_rgba_png` antes de muestrearlos en CPU) y clip `KeeperWalk`
  (16 canales, 9 claves, 2,4 s), 2904 vértices y 968 triángulos; la plantilla
  se conserva intacta.
- `out/` — MP4, audio y manifiesto producidos por `blood3d-mcp` (`render_farm`
  con streaming directo a ffmpeg y `verify_artifact`).

## Assets (SHA-256)

| Asset | Bytes | SHA-256 |
|---|---:|---|
| `assets/fresnel_lantern.glb` | 211 052 | `b781e183047c227eef783a3ce4fe6a2e4acf22ffc2a6e614ece12b0daf00069c` |
| `assets/keeper.glb` | 224 068 | `b469dce774b0b71c4e8e835a89059424f06fdf0deaeb913c47d0517abfa155a7` |
| `assets/workshop_theme.wav` | 2 646 044 | `415cebdcad4984c3f77ee2aae19740d0900b37e275a933931165f12412d6d39a` |

## Cómo reproducirlo

```sh
export PATH="$HOME/.blood/bin:$PATH"
cd films/showcase
python3 generate_assets.py
blood build showcase.main --release -o /tmp/opencode/showcase30
/tmp/opencode/showcase30 --film "$PWD" --frame 450 --out /tmp/opencode/showcase30-qa/frame450.png \
    --raw /tmp/opencode/showcase30-qa/frame450.rgba \
    --stats /tmp/opencode/showcase30-qa/frame450.json
```

Render completo y verificación a través del MCP (streaming: sin acumular los
7,5 GB de `.rgba` crudos; `render_farm` codifica por lotes a ffmpeg y conserva
`pixel_blake3`/`raw_sha256` en el manifiesto):

```sh
python3 - <<'PY'
import json, subprocess, sys
req = {"jsonrpc": "2.0", "id": 1, "method": "tools/call",
       "params": {"name": "render_farm", "arguments": {
           "project": "films/showcase", "start_frame": 0, "end_frame": 899,
           "workers": 4, "format": "mp4", "out": "films/showcase/out/showcase30.mp4"}}}
p = subprocess.run([sys.executable, "tools/mcp/blood3d_mcp.py"],
                   input=json.dumps(req) + "\n", text=True, capture_output=True, check=True)
res = json.loads(p.stdout)["result"]["structuredContent"]
print("video_sha256", res["video_sha256"], "audio_sha256", res["audio_sha256"])
PY
```

El binario acepta `--width`/`--height` para storyboards a resolución reducida
y `--time-s`, y es el que invoca el MCP `blood3d-mcp` para el render completo
de 900 frames.
