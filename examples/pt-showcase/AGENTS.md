# AGENTS · pt-showcase

Póster hero path-traced del escaparate (`films/showcase`) sin GPU, con
`blood3d.render.pt` y los assets PBR reales del corto.

## Uso

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood run pt_showcase.main -- [out.png] [w] [h] [spp] [workers] [seed] [assets_dir] [exposure] [tonemap] [filter] [look]
```

Por defecto: `1080x1920`, 16 spp, 8 workers, seed `20261225`, exposición `1.70`,
tonemap `aces` (`agx` y `linear` disponibles), `filter=mip` (mipmaps + aniso 4x;
`none` desactiva el filtrado para comparaciones A/B), `look=correct` (una sola
OETF sRGB; `frozen` activa la curva histórica display→display solo para A/B),
assets en `films/showcase/assets/` y salida en
`/home/jp/opencode-pt/poster_pt.png` (más copia en
`films/showcase/out/poster_pt.png`).

La construcción reutilizable de la escena vive en `scene_setup.blood`
(`load_showcase_assets`, `helmet_setup`, `finish_showcase_scene`,
`render_showcase_rgba`, `pt_showcase_pipeline`, `frozen_showcase_look`),
usada también por `films/showcase-pt`. `helmet_setup` toma
`mut imp_helmet` para aplicar el transform del héroe sobre la escena del
llamador (si se clona y se descarta, el casco queda enterrado en el origen).
Pruebas propias: `BLOOD_NO_VERDICT_CACHE=1 blood test examples/pt-showcase`.

Verificación determinista: `examples/pt-showcase/verify-determinism.sh`.

Para iterar rápido:

```sh
blood run pt_showcase.main -- /home/jp/opencode-pt/iter.png 360 640 4 8
```

## Escena

- `DamagedHelmet.glb` con sus 5 mapas PBR; `emissiveFactor` se anula cuando
  existe mapa emisivo (glTF multiplica, `PtScene` suma).
- `Fox.glb` deformado en pose `Walk` (`deform_batch_full` → `pt_scene_from_deformed`).
- Pedestal de piedra + anillos de latón, suelo de mármol, brasa emisiva y tres
  softboxes NEE. El HDRI `studio_small_09_1k.hdr` se decodifica a f32 lineal y
  alimenta `PtIbl` (cubemap 48² × 5 mips GGX con 48 muestras por texel + LUT
  split-sum + SH9, fondo `background_scale=0.52`), con AO de contacto de 2
  rayos coseno / 0,75 u y filtro à-trous con `firefly_k=3`.

## Color del póster y del corto `showcase-pt`

`blood3d.render.pt.pt_rgba8_from_hdr` aplica **una sola OETF sRGB** sobre el
HDR lineal (exposición `1.70`, balance `[1.02, 1.0, 0.97]`, ACES/AgX/linear y
dither Bayer4), igual que `video.pipeline_v2`. Tanto el póster como
`films/showcase-pt` usan directamente esos bytes display (sin curva de
compensación); `frozen_showcase_look` permanece como declaración explícita del
look histórico de doble encode, cableada solo al argumento opcional `look=frozen`
para comparaciones A/B. `films/showcase-pt/scene.blood` escribe los bytes
display en `ctx.fb` con `post: neutral`.

## Determinismo

Mismos argumentos `(out, w, h, spp, workers, seed, assets_dir, exposure,
tonemap, filter, look)` → mismos bytes PNG (`sha256`) y mismo `hash_fnv64`
impreso: FNV-1a 64 sobre los píxeles RGBA8 del frame, no sobre el PNG
comprimido, por lo que cambia con la resolución, `spp`, exposición o tonemap.
`verify-determinism.sh` compara dos ejecuciones de la muestra `180x320 4spp`
(`fnv64=9364724853974261587`, `sha256=71dc1544…`). El póster final
`1080x1920 24spp` tiene `sha256=078cdd6440a7cd78bcff7746d4c5dc7c40ccc4141f69d84a4de71789408f03fc`
y `hash_fnv64=4895883300356620843` (252 447,6 ms, 197,14 kspp/s, 8 workers).
Sin reloj real ni aleatoriedad del sistema en el núcleo: el reloj solo mide el
tiempo de la app.
