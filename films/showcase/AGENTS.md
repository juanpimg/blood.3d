# AGENTS · showcase («Materia y luz»)

Corto de escaparate PBR del motor realista cherry.3d: **1080×1920 vertical**,
**30 s a 30 fps (900 frames)**, `quality: final`, `backend: cpu_raster`,
`post: neutral` (todo el gradado se hace una sola vez en `scene.blood`, sin
doble ACES), semilla `20261225`. Cinco planos encadenados (`umbral`,
`mecanismo`, `guardian`, `giro`, `final`) en un estudio oscuro con
`DamagedHelmet.glb` como héroe sobre pedestal, `Fox.glb` skinado y animado
caminando en arco, IBL real de un HDRI de estudio y una brasa cálida de
atmósfera.

## Piezas

- `film.json` — manifiesto v2: 1080×1920, 30 fps, 30 s, shots, assets PBR
  declarados, overlays SDF con ventanas `start_s`/`end_s` (título al inicio,
  crédito al final) y banda sonora WAV determinista de 30 s.
- `scene.blood` — `showcase.main` → `cherry3d.video.run_v2(shoot)`:
  - **L5** `ctx.asset` + `import_gltf` sobre `DamagedHelmet.glb` (5 mapas
    JPEG PBR 2048²: albedo/normal/ORM/emisivo/oclusión) y `Fox.glb` (PNG
    1024², 24 huesos, clip `Walk`, sin `NORMAL` y 3 vértices por triángulo:
    `ImportOptions.smooth_normal_angle_deg = 60.0` suelda por posición y
    promedia normales dentro del pliegue sin alterar la silueta);
    `attach_gltf` copia los RGBA8 reales que
    ya decodificó `cherry3d.loaders.gltf.texture_for` con `image.decode_into`,
    remapea los 6 slots de `Maps` y anula `mat.emissive` cuando hay mapa
    emisivo (glTF multiplica factor × textura; el rasterizador suma).
  - **L2** materiales PBR de set (suelo de mármol oscuro 512², pedestal de
    piedra pulida, fondo sRGB uniforme, brasa emisiva).
  - **L3** IBL real: `decode_rgbe_hdr` decodifica el RLE moderno
    (`02 02 hi lo`) de `studio_small_09_1k.hdr` (1024×512) →
    `equirect_to_cube(32)` → `cube_to_sh9` + `prefilter_ggx_cube(3,16)` +
    `ggx_brdf_lut(16,16)`, atenuado ×0,075 al rango del set; pedestal y
    moldura con rugosidad 0,62/0,38 para suavizar los reflejos de los
    softboxes del HDRI. Iluminación de tres puntos (key cálido 1,85 con
    sombra, fill frío 0,30, rim 0,75) más luz práctica de la brasa.
  - **L4** `render_shadow_map` rasteriza la profundidad real de todos los
    occluders del `RenderList` en un `ShadowMap` 1024² con la `light_view_proj`
    de la key light; `render_scene_v2_with_scratch` aplica PCF con bias
    automático y suelo ambiental 0,08.
  - **L6** G-buffer HDR + PBR v2 de múltiples luces; bloom 0,18, SSAO, FXAA,
    viñeta 0,46, grano 0,010 con roll-off por luminancia en `film_grain_pass`
    (`(luma+0,02)/(luma+0,20)`), un único AgX con exposición 1,12, balance
    `[1,05, 1,0, 0,94]` y dithering Bayer4 en la cuantización sRGB8 final.
    Key/fill/rim 3,20/0,06/1,35 con key cálido y fill frío para más contraste
    sin recortes; suelo y fondo más profundos. Sombra de contacto suave mediante
    dos discos PBR (`decal_geometry`, 24 segmentos, normal +Y, excluidos del
    shadow map) con textura sRGB de mármol × radial gaussiano: en el borde el
    albedo coincide con el suelo y no deja parche rectangular.
  - **L9** `CameraTimeline` de 5 `CameraRig` (Crane/Orbit/Dolly),
    `pose_from_clip`, `joint_palette` con rotaciones de reposo y
    `deform_batch_full` → `deform_vertex_skin` (LBS) para el zorro.
  - **L11** títulos/créditos declarados en `film.json` y WAV sintetizado.
- `generate_assets.py` — fija URLs + SHA-256 de los assets externos, verifica
  o descarga exactamente esos bytes y sintetiza `workshop_theme.wav`.
- `out/` — MP4, audio y manifiesto producidos por `cherry3d-mcp`.

## Assets, licencias y atribución

| Asset | Bytes | SHA-256 | Origen y licencia |
|---|---:|---|---|
| `assets/DamagedHelmet.glb` | 3 773 916 | `a1e3b04de97b11de564ce6e53b95f02954a297f0008183ac63a4f5974f6b32d8` | [Khronos glTF-Sample-Assets · DamagedHelmet](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/DamagedHelmet), **CC BY 4.0** (modelo de Leonard Ritter / PBR trademark de Microsoft; atribución a Khronos Group y autores del sample) |
| `assets/Fox.glb` | 162 852 | `d97044e701822bac5a62696459b27d7b375aada5de8574ed4362edbba94771f7` | [Khronos glTF-Sample-Assets · Fox](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/Fox), **CC0 1.0** (modelo de PixelMannen, publicado por Khronos) |
| `assets/studio_small_09_1k.hdr` | 1 615 248 | `e7cfda5f4e98e623db12b8bfd0184e048488e4855d9c83e2751fb44a32e80c45` | [Poly Haven · studio_small_09](https://polyhaven.com/a/studio_small_09), **CC0 1.0** (HDRI de Greg Zaal / Poly Haven) |
| `assets/workshop_theme.wav` | 2 646 044 | `415cebdcad4984c3f77ee2aae19740d0900b37e275a933931165f12412d6d39a` | Generado deterministicamente por `generate_assets.py` (sin licencia externa) |

URLs exactas de descarga (fijadas en `generate_assets.py`):

- `https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/DamagedHelmet/glTF-Binary/DamagedHelmet.glb`
- `https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/Fox/glTF-Binary/Fox.glb`
- `https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/studio_small_09_1k.hdr`

**Decisión sobre `Lantern.glb`** (CC0 1.0, 9 564 264 B,
SHA-256 `a79458c4b02d695187a952f23a63b8bf278e7bc3d316a3c2a314f2d6974181f1`,
URL `https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/Lantern/glTF-Binary/Lantern.glb`):
se descargó y evaluó, pero sus 4 PNG 2K (≈64 MiB RGBA8 decodificados por
fotograma) elevan el coste CPU por encima del objetivo de ~10 min para 900
frames. Se descarta del corto y se sustituye por una brasa PBR emisiva sobre
zócalo; el pin y la licencia quedan registrados en `generate_assets.py`.

## Caché estática y estado del look (v9)

`scene.blood` usa `cherry3d.video.RecipeAssetCache` vía `RecipeCacheIo` con
`CACHE_TAG = "showcase-v9-02"` para persistir, bajo
`.cherry3d/asset-cache/<recipe_key>/`, los 6 mapas RGBA8 decodificados de los
GLB, el mármol 512², el fondo sRGB 64×128, la textura radial de contacto
sobre mármol y el IBL (SH9 + mips GGX + LUT). En acierto de caché el GLB se
importa con `decode_textures: false` y los mapas se remapean desde el blob.
Cambiar `CACHE_TAG`, un asset o la semilla invalida la caché.

Correcciones de fidelidad v8 (previews `cpu_raster`, `ssaa:1`, `post neutral`):

- **Bandas diagonales del fondo:** `backdrop_material` guardaba valores lineares
  como bytes en una textura `Rgba8UnormSrgb`, colapsando el gradiente oscuro a
  3–4 códigos; ahora codifica sRGB con dithering Bayer4 (`srgb_encode_u8_dithered`)
  y `dither: true` aplica Bayer4 también en la cuantización sRGB8 final
  (`encode_hdr_to_fb`, sin cronometrar antes de la OETF).
- **Parche rectangular del suelo:** los decals opacos usaban albedo plano
  `tint × radial` frente al `tint × mármol` del suelo (media 217/255 ≈ 0,69
  lineal). Ahora la textura sRGB del decal modula el mármol cacheado con el
  radial y la geometría es un disco de 24 segmentos, sin aristas rectas.
- **Contraste:** key/fill/rim 3,20/0,06/1,35, ambient reducido, exp 1,12 y
  viñeta 0,46; `sd` +3..+7 % y `clipHi ≤ 0,029 %` en f180/f405/f540/f870.
- **Zorro f405:** `target.x = -0,12` en el plano `guardian` (shot 3), sin tocar
  el arco del zorro; cola completa `x=[110,981]` en f405, f540/f870 intactos.

Correcciones de acabado v9 (previews `cpu_raster`, `ssaa:1`, `post neutral`;
mismas luces, exposición y encuadre que v8):

- **Facetas del zorro:** `Fox.glb` no trae `NORMAL` y es no indexado (1728
  vértices = 576 triángulos, 290 posiciones únicas), así que `derive_normals`
  asignaba la normal de cara a cada vértice → sombreado plano. El nuevo
  `ImportOptions.smooth_normal_angle_deg` (activado a 60° solo para el zorro)
  suelda por posición cuantizada a `1e-4` y promedia normales ponderadas por
  área solo entre caras dentro del ángulo de pliegue; la silueta no cambia
  (`bbox` idéntico en f0/f405/f540/f870) y los pliegues >60° siguen nítidos.
- **Moteado del suelo:** `film_grain_pass` sumaba ruido lineal constante antes
  de AgX, amplificado desproporcionadamente en sombras por la OETF sRGB. Ahora
  la amplitud sigue `(luma+0,02)/(luma+0,20)`: el grano filmico permanece en
  medios/altos y los planos oscuros quedan limpios (hp_sd del suelo −22..−28 %).
- **Gradiente diagonal tenue de la pared (f870):** el fondo era una textura
  sRGB 64×128 con un gradiente muy oscuro (~6 códigos), cuyos iso-contornos de
  cuantización se proyectaban en diagonal sobre el plano oblicuo (confirmado por
  A/B: grano, dither, bloom, FXAA, SSAO y shadow map no lo eliminaban; un
  albedo uniforme sí). `backdrop_material` usa ahora albedo uniforme
  `0,0070/0,0085/0,0120` lineal sRGB; la profundidad la dan IBL, key y viñeta.
- **Resultado medido:** media y `sd` cuadro a cuadro conservados (±0,7 / +0,4),
  `clipHi ≤ 0,055 %`, `clipLo` reducido a 0 en f405, hp_sd de pared −40..−45 %.

Receta de previews v9 (`CACHE_TAG=showcase-v9-02`, `ssaa:1` override)
`recipe_hash=195cac7baf59a27834f68702e0624251df66eae488072ecfc4be4a6293ee2f01`
(y sin overrides de `film.json`:
`ea63da6b04b201c0e6d168854ccbaa0e2e269b02a8f6746a25fe090f4ad170e0`) y anclas
`pixel_blake3` (f0/f180/f405/f540/f870):
`128cfa85…`, `8e0a66fb…`, `1a886cd9…`, `bf5674ba…`, `71cbf44b…` en
`/home/jp/opencode-showcase-v13/v9b/`. El render final de 900 frames de 9B
(`video_sha256=ab2a6963…`, `recipe_hash=aaf92982…`, `ssaa:2`) queda invalidado
por v9 y aún no se ha vuelto a renderizar; `video_sha256` de v9 se registrará
tras integrar y ejecutar el render completo. Reconciliación histórica en
`bench/calibration.md` (Ola 9 `(d)`).

## Cómo reproducirlo

```sh
export PATH="$HOME/.blood/bin:$PATH"
python3 films/showcase/generate_assets.py --no-net   # verifica hashes locales
blood check
```

Previsualización y render completo a través de `cherry3d-mcp` (streaming: sin
acumular los 7,5 GB de `.rgba` crudos; `render_farm` codifica por lotes a
ffmpeg y guarda `pixel_blake3`/`raw_sha256` en el manifiesto):

```sh
python3 - <<'PY'
import json, subprocess, sys
req = {"jsonrpc": "2.0", "id": 1, "method": "tools/call",
       "params": {"name": "render_farm", "arguments": {
           "project": "films/showcase", "start_frame": 0, "end_frame": 899,
           "workers": 4, "format": "mp4", "out": "films/showcase/out/showcase30.mp4"}}}
p = subprocess.run([sys.executable, "tools/mcp/cherry3d_mcp.py"],
                   input=json.dumps(req) + "\n", text=True, capture_output=True, check=True)
res = json.loads(p.stdout)["result"]["structuredContent"]
print("video_sha256", res["video_sha256"], "audio_sha256", res["audio_sha256"])
PY
```
