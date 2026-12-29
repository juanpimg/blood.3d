# AGENTS · pt-showcase-cli

Entrada de línea de órdenes del póster hero path-traced del escaparate
(`films/showcase`). La construcción reutilizable de la escena vive en el
paquete biblioteca `examples/pt-showcase` (`pt_showcase`); esta app solo
parsea argumentos, orquesta el render y escribe PNG/stats.

## Uso

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood run pt_showcase_cli.main -- [out.png] [w] [h] [spp] [workers] [seed] [assets_dir] [exposure] [tonemap] [filter] [look] [env] [denoise] [bounces]
```

Por defecto: `1080x1920`, 16 spp, 8 workers, seed `20261225`, exposición `1.70`,
tonemap `aces` (`agx` y `linear` disponibles), `filter=mip`, `look=correct`,
`env=stoch`, `denoise=tuned`, `bounces=4`, assets en `films/showcase/assets/`
y salida en `dist/poster_pt.png` (más copia en
`films/showcase/out/poster_pt.png`).

Verificación determinista: `examples/pt-showcase/verify-determinism.sh`.

## Separación

- `examples/pt-showcase` es la biblioteca (`load_showcase_assets`,
  `helmet_setup`, `finish_showcase_scene`, `render_showcase_rgba`,
  `pt_showcase_pipeline`, `frozen_showcase_look`), usada también por
  `films/showcase-pt`.
- `examples/pt-showcase-cli` es la app con `main` (puede `provide` Host y
  `PoolTasks` porque es un root del workspace y no es dependencia de nadie).
