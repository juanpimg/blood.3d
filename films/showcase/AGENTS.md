# AGENTS · showcase («Materia y luz»)

Corto de escaparate PBR del motor realista blood.3d: **1080×1920 vertical**,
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
- `scene.blood` — `showcase.main` → `blood3d.video.run_v2(shoot)`:
  - **L5** `ctx.asset` + `import_gltf` sobre `DamagedHelmet.glb` (5 mapas
    JPEG PBR 2048²: albedo/normal/ORM/emisivo/oclusión) y `Fox.glb` (PNG
    1024², 24 huesos, clip `Walk`); `attach_gltf` copia los RGBA8 reales que
    ya decodificó `blood3d.loaders.gltf.texture_for` con `image.decode_into`,
    remapea los 6 slots de `Maps` y anula `mat.emissive` cuando hay mapa
    emisivo (glTF multiplica factor × textura; el rasterizador suma).
  - **L2** materiales PBR de set (suelo de mármol oscuro 512², pedestal de
    piedra pulida, fondo con gradiente y halo, brasa emisiva).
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
    viñeta 0,46, grano 0,010, un único AgX con exposición 1,12, balance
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
- `out/` — MP4, audio y manifiesto producidos por `blood3d-mcp`.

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

## Caché estática y estado del look (v8)

`scene.blood` usa `blood3d.video.RecipeAssetCache` vía `RecipeCacheIo` con
`CACHE_TAG = "showcase-v8-01"` para persistir, bajo
`.blood3d/asset-cache/<recipe_key>/`, los 6 mapas RGBA8 decodificados de los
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

Receta contextual de previews 8B
`recipe_hash=e177b088aadca8ee99ffa83062f50e25aaaa801178fc733de4122b9c42f45db0`
(`CACHE_TAG=showcase-v8-01`; en `5c79879` el real es `e36ae9ba…` en `ssaa:1` y
`aaf92982…` en `ssaa:2`) y anclas `pixel_blake3` (f0/f180/f405/f540/f870):
`a4c7ad14…`, `019571be…`, `8c9467c4…`, `8d051e03…`, `b59cb116…` en
`/home/jp/opencode-showcase-v8/final/`. El render final vigente es 9B
(`video_sha256=ab2a6963…`, `recipe_hash=aaf92982…`, `ssaa:2`, 63,0 min, 6
workers, `verify_artifact ok=true`); el de 7B (`25d776fb…`) y anteriores quedan
invalidados. Reconciliación en `bench/calibration.md` (Ola 9 `(d)`).

## Cómo reproducirlo

```sh
export PATH="$HOME/.blood/bin:$PATH"
python3 films/showcase/generate_assets.py --no-net   # verifica hashes locales
blood check
```

Previsualización y render completo a través de `blood3d-mcp` (streaming: sin
acumular los 7,5 GB de `.rgba` crudos; `render_farm` codifica por lotes a
ffmpeg y guarda `pixel_blake3`/`raw_sha256` en el manifiesto):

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
