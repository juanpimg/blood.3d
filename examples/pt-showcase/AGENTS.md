# AGENTS · pt-showcase

Póster hero path-traced del escaparate (`films/showcase`) sin GPU, con
`cherry3d.render.pt` y los assets PBR reales del corto.

## Uso

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood run pt_showcase_cli.main -- [out.png] [w] [h] [spp] [workers] [seed] [assets_dir] [exposure] [tonemap] [filter] [look] [env] [denoise] [bounces]
```

Por defecto: `1080x1920`, 16 spp, 8 workers, seed `20261225`, exposición `1.70`,
tonemap `aces` (`agx` y `linear` disponibles), `filter=mip` (mipmaps + aniso 4x;
`none` desactiva el filtrado para comparaciones A/B), `look=correct` (una sola
OETF sRGB; `frozen` activa la curva histórica display→display solo para A/B),
`env=stoch` (entorno HDR estocástico con MIS; `analytic` activa SH9/split-sum),
`denoise=tuned` (5 escalas y presets `v2`/`v3`/`t1`..`t3`/`raw`), `bounces=4`,
assets en `films/showcase/assets/` y salida en
`dist/poster_pt.png` (más copia en
`films/showcase/out/poster_pt.png`).

La construcción reutilizable de la escena vive en este paquete biblioteca (`scene_setup.blood`) y la app de línea de órdenes en `examples/pt-showcase-cli` (`blood run pt_showcase_cli.main`)
(`load_showcase_assets`, `helmet_setup`, `finish_showcase_scene`,
`render_showcase_rgba`, `pt_showcase_pipeline`, `frozen_showcase_look`),
usada también por `films/showcase-pt`. `helmet_setup` toma
`mut imp_helmet` para aplicar el transform del héroe sobre la escena del
llamador (si se clona y se descarta, el casco queda enterrado en el origen).
Pruebas propias: `BLOOD_NO_VERDICT_CACHE=1 blood test examples/pt-showcase`.

Verificación determinista: `examples/pt-showcase/verify-determinism.sh`.

Para iterar rápido:

```sh
blood run pt_showcase_cli.main -- /home/jp/opencode-pt/iter.png 360 640 4 8
```

## Escena

- `DamagedHelmet.glb` con sus 5 mapas PBR; `emissiveFactor` se anula cuando
  existe mapa emisivo (glTF multiplica, `PtScene` suma).
- `Fox.glb` deformado en pose `Walk` (`deform_batch_full` → `pt_scene_from_deformed`).
- Pedestal de piedra + anillos de latón, suelo de mármol, brasa emisiva y tres
  softboxes NEE. El HDRI `studio_small_09_1k.hdr` se decodifica a f32 lineal
  (ganancia `0.28`, gradado con dos pools de neblina azul en azimuth) y alimenta
  `PtIbl` (cubemap 48² × 5 mips GGX con 48 muestras/texel, LUT split-sum, SH9 y
  CDF de importancia por texel, fondo `background_scale=0.52`). En `env=stoch`
  la iluminación indirecta usa NEE estocástica + MIS con sombras reales; en
  `env=analytic` usa SH9/split-sum + 2 rayos AO / 0,75 u. Filtro à-trous guiado
  con `firefly_k=3`, 4 escalas y clamp consciente de guías.

## Color del póster y del corto `showcase-pt`

`cherry3d.render.pt.pt_rgba8_from_hdr` aplica **una sola OETF sRGB** sobre el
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
(`fnv64=13692206702135032400`, `sha256=79f882a7…` en Blood 0.0.24–0.0.28;
`fnv64=16806433731208360467`, `sha256=af98f277…` en 0.0.23, con `sin`/`cos`
de `std.f32` a 1 ULP). El póster final
`1080x1920 32spp` (`--release`, `stoch`, `tuned`, `bounces=4`) tiene
`sha256=4de1c775eb5801082ad79bdaf44e948b3d215885e876b1db309021ea5b234078`
y `hash_fnv64=1606782513555139390` (157 669,0 ms, 420,85 kspp/s, 8 workers).
Sin reloj real ni aleatoriedad del sistema en el núcleo: el reloj solo mide el
tiempo de la app.
