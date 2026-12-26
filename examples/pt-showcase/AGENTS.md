# AGENTS · pt-showcase

Póster hero path-traced del escaparate (`films/showcase`) sin GPU, con
`blood3d.render.pt` y los assets PBR reales del corto.

## Uso

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood run pt_showcase.main -- [out.png] [w] [h] [spp] [workers] [seed] [assets_dir] [exposure] [tonemap] [filter]
```

Por defecto: `1080x1920`, 16 spp, 8 workers, seed `20261225`, exposición `0.88`,
tonemap `aces` (`agx` y `linear` disponibles), `filter=mip` (mipmaps + aniso 4x;
`none` desactiva el filtrado para comparaciones A/B), assets en
`films/showcase/assets/` y salida en `/home/jp/opencode-pt/poster_pt.png` (más
copia en `films/showcase/out/poster_pt.png`).

La construcción reutilizable de la escena vive en `scene_setup.blood`
(`load_showcase_assets`, `helmet_setup`, `finish_showcase_scene`,
`render_showcase_rgba`, `pt_showcase_pipeline`, `frozen_showcase_look`),
usada también por `films/showcase-pt`. Pruebas propias:
`BLOOD_NO_VERDICT_CACHE=1 blood test examples/pt-showcase`.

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
  alimenta `PtIbl` (mips GGX prefiltrados + LUT split-sum + SH9), sin cúpula
  emisiva cuantizada a 8 bits.

## Color del póster y del corto `showcase-pt`

`blood3d.render.pt.pt_rgba8_from_hdr` aplica **una sola OETF sRGB** sobre el
HDR lineal (exposición `0.88`, balance `[1.02, 1.0, 0.97]`, ACES/AgX/linear y
dither Bayer4), igual que `video.pipeline_v2`. El póster y `films/showcase-pt`
conservan bit a bit su look congelado histórico (que codificaba sRGB dos veces)
mediante `frozen_showcase_look`: una curva **explícita display→display solo
sobre RGB**, sin tocar HDR ni alfa, aplicada a los códigos RGBA8 ya
display-referred. Es una decisión de look del ejemplo/película, no una
compensación del pipeline de color de la biblioteca: `render_showcase_rgba`
no decodifica ni re-codifica HDR, y `films/showcase-pt/scene.blood` escribe
esos bytes display directamente en `ctx.fb`.

## Determinismo

Mismos argumentos `(out, w, h, spp, workers, seed, assets_dir, exposure, tonemap)`
→ mismos bytes PNG (`sha256`) y mismo `hash_fnv64` impreso: FNV-1a 64 sobre los
píxeles RGBA8 del frame, no sobre el PNG comprimido, por lo que cambia con la
resolución, `spp`, exposición o tonemap. `verify-determinism.sh` compara dos
ejecuciones de la muestra `180x320 4spp` (su `fnv64` no es el del póster
`1080x1920 16spp`, cuyo `hash_fnv64=4287741930047353973`). Sin reloj real ni
aleatoriedad del sistema en el núcleo: el reloj solo mide el tiempo de la app.
