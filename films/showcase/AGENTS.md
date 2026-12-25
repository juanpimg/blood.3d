# AGENTS · showcase («El taller del faro»)

Corto de escaparate del motor realista blood.3d: **1080×1920 vertical**,
**8 s a 24 fps (192 frames)**, `quality: final`, `backend: cpu_raster`,
`post: cinematic`, semilla `20261225`. Tres planos encadenados (`umbral`,
`mecanismo`, `farol`) en un taller de faro iluminado por una linterna de
Fresnel, contraluz lunar y polvo en suspensión.

## Piezas

- `film.json` — manifiesto v2: formato, shots, assets declarados, post,
  overlays de título/subtítulo y audio WAV sintetizado.
- `scene.blood` — `showcase.main` → `blood3d.video.run_v2(shoot)`:
  - **L5** `ctx.asset` + `import_gltf` sobre `fresnel_lantern.glb` y `keeper.glb`,
    con remapeo de handles a los stores del mundo.
  - **L2 + L10** materiales PBR de 6 mapas (`BaseColor`, `Normal`,
    `RoughnessMetalness`, `Emissive`, `Occlusion`, `Alpha`) generados con
    `generate_pbr_set` (piedra, ladrillo, madera, latón cepillado, óxido).
  - **L3** IBL `CubeTexture.room` → SH9 + prefiltrado GGX + LUT BRDF, más
    5 luces HDR (punto con sombra, spot barrido, direccional lunar, rim y fill).
  - **L4** `ShadowMap` 256² integrada en `render_scene_v2_with_scratch`.
  - **L6** `render_scene_v2_with_scratch` (G-buffer HDR, PBR v2, cluster).
  - **L1** post `cinematic` y color AgX/ACES gestionados por `run_v2`.
  - **L9** `Clip`/`Track` lineal para el rig de cámara y animación determinista
    de engranaje, polvo y guardián.
  - **L11** títulos/subtítulos declarados en `film.json` y banda sonora WAV
    generada de forma determinista.
- `generate_assets.py` — generador reproducible de los tres assets; sin descargas.

## Assets (SHA-256)

| Asset | Bytes | SHA-256 |
|---|---:|---|
| `assets/fresnel_lantern.glb` | 211 052 | `b781e183047c227eef783a3ce4fe6a2e4acf22ffc2a6e614ece12b0daf00069c` |
| `assets/keeper.glb` | 46 112 | `c80af568e1032966a8664706c50623bcfad2051b53f0fcb3200661afa30ffa42` |
| `assets/workshop_theme.wav` | 705 644 | `ee3a726408bc72ee672137e8f4dc6296333695f567542200317279a111792a6e` |

## Cómo reproducirlo

```sh
export PATH="$HOME/.blood/bin:$PATH"
cd films/showcase
python3 generate_assets.py
blood build showcase.main --release -o /tmp/opencode/showcase
/tmp/opencode/showcase --film . --frame 100 --out /tmp/opencode/showcase-qa/frame100.png \
    --raw /tmp/opencode/showcase-qa/frame100.rgba \
    --stats /tmp/opencode/showcase-qa/frame100.json
```

El mismo binario acepta `--width`/`--height` para storyboards a resolución
reducida y `--time-s`, y es el que invoca el MCP `blood3d-mcp` para el render
completo de 192 frames.
