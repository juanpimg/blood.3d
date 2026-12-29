# AGENTS · native-cli

CLI nativa de cherry.3d: despacha `help`, `info`, `catalog`, `params`, `verify`,
`pick`, `measure` y los demás subcomandos de agente, además de `render`/`bench`
sobre el renderer software canónico.

## Cómo ejecutar

```sh
export PATH="$HOME/.blood/bin:$PATH"
tools/cherry3d help
tools/cherry3d info --json
tools/cherry3d catalog "shadow" --json --limit 3
tools/cherry3d params films/showcase --json --set ssaa=1 --set samples_spp=4
tools/cherry3d verify films/showcase --json
tools/cherry3d pick examples/native-cli/fixtures/pick_2x2.png 0,0 --json
tools/cherry3d measure examples/native-cli/fixtures/pick_2x2.png examples/native-cli/fixtures/pick_2x2.png --json
tools/cherry3d stills tools/mcp/sample-film --at f0,f1 --dry-run --json
tools/cherry3d proof /tmp/opencode/sample.mp4 --json
tools/cherry3d render --out /tmp/opencode/frame.png
blood build examples/native-cli --release -o /tmp/native-cli
blood run native_cli.main -- info
```

`tools/cherry3d` resuelve la raíz del workspace desde el cwd, exporta
`$HOME/.blood/bin` y delega en `blood run --release native_cli.main -- "$@"`
(o en `CHERRY3D_BIN` si está definido). Los subcomandos puros no renderizan
ni escriben en `film.json`; las órdenes aún pendientes devuelven exit 3 con
un diagnóstico en stderr.

## Contrato D1/D2 (`bit_exact_cli.blood`)

`bit-exact <a.rgba|png> <b.rgba|png> [--json] [--require d1|d2]` compara dos
planos RGBA8 (PNG decodificado a RGBA8 o buffer crudo) sobre los canales RGB y
devuelve `{max,mean,p99,identical_pct,psnr_db,ssim,d1_ok,d2_ok}`:

- `d1_ok`: `max <= 1` LSB, `identical_pct >= 99,9 %` y `psnr_db >= 60 dB`
  (`psnr_db: null` = PSNR infinito, planos idénticos).
- `d2_ok`: `max == 0` (0 bytes RGB distintos).
- `p99` se calcula con histograma de 256 cubos; `mean`, `identical_pct`,
  `psnr` (MSE f64) y `ssim` global (`C1=650,25`, `C2=5852,25`) recorren RGB.
- Exit 0 si cumple `--require` (o sin requisito), 1 si no lo cumple emitiendo
  igualmente las métricas, 2 por error de uso o entrada ilegible; el diagnóstico
  va siempre a stderr. Se despacha en `cli_args.blood` sin entrar en `COMMANDS`
  para no alterar `info --json` ni `help`.

`tools/check-bit-exact.sh` orquesta la comparación CPU ↔ WebGL2 ↔ WebGPU
(vía MCP `preview_frame` o con fixtures `--cpu`/`--gl`/`--wgpu`), nunca imprime
`ok` si falta un backend y devuelve exit 3 en ese caso. Baseline en
`bench/bit-exact-baseline.json`; test autónomo en `tools/tests/check_bit_exact_test.sh`.

## Catálogo de API y recetas

`catalog.blood` consulta `docs/catalog.tsv` (6 columnas tabuladas:
`kind`, `package`, `name`, `signature`, `summary`, `source`) y devuelve
`{query, matches:[{kind,package,name,signature,summary,source}], count}`
con `--json`. Orden por relevancia: nombre exacto > prefijo de nombre >
tokens en nombre > tokens en firma/summary/paquete; empate por nombre,
paquete y firma. `--limit N` (por defecto 10) acota los resultados; una
query vacía o un `--limit` inválido devuelven exit 2 con el diagnóstico en
stderr y stdout vacío.

`tools/gen-catalog.sh --write` regenera `docs/catalog.tsv` de forma
determinista desde `docs/llms-full/*.md` y `docs/ai-recipes.md`;
`tools/gen-catalog.sh --check` (llamado por `tools/check-docs.sh`) falla
si el TSV está desactualizado. El test de fixture autónomo es
`sh tools/tests/gen_catalog_test.sh`.

## Inspección de PNG (`image_cli.blood`)

Los PNG se validan con `cherry3d.loaders.textures.detect_format`/`load_data` y se
decodifican a RGBA8 con `image.decode_into`; cada plano se libera explícitamente
con `defer release_image`. `/dev/stdout` solo recibe JSON o la línea compacta;
los diagnósticos van a stderr y los errores de uso o imagen devuelven exit 2.

- `pick <png> <x,y> [--json]` → `{x,y,r,g,b,a}` (0–255) o `x=… y=… r=… g=… b=… a=…`.
  Coordenadas fuera de rango, sintaxis inválida o PNG ilegible devuelven exit 2.
- `measure <a.png> <b.png> [--json]` → `{width,height,psnr_db,ssim,max_abs_diff,mean_abs_diff,pixels}`
  o `psnr=… ssim=… max=…`. `psnr_db` es `null` cuando las dos imágenes son
  idénticas (PSNR infinito; `psnr=inf` en texto plano), igual que en
  `bench/compare-material-chart.py`. `ssim` es la media de ventanas 8×8 con
  bordes recortados, luma Rec. 601 y `C1=650.25`, `C2=5852.25`; `max_abs_diff` y
  `mean_abs_diff` recorren los cuatro canales RGBA. Dimensiones distintas o PNG
  ilegible devuelven exit 2.

La fixture `fixtures/pick_2x2.png` contiene los cuatro píxeles RGBA
`[10,20,30,255, 40,50,60,255, 70,80,90,255, 200,210,220,128]`.

## Parámetros y preflight de película (`project_cli.blood`)

`<project>` es una ruta relativa al raíz del workspace (directorio con
`film.json` o fichero `film.json` directo); las rutas absolutas o que escapan
del repo devuelven exit 2 con diagnóstico en stderr. Ni `params` ni `verify`
renderizan, lanzan Chrome ni escriben en `film.json`.

- `params <project> [--json] [--set key=value]...` → `{project, width, height,
  fps, frame_count, quality, post, samples_spp, ssaa, backend, seed, overrides,
  effective, recipe_inputs}` o una línea compacta `params: project=… width=…`.
  Las claves de `--set` (`quality`, `backend`, `post`, `samples_spp`/`spp`,
  `ssaa`, `width`, `height`, `seed`) se validan con la misma tabla de nombres y
  rangos que `cherry3d.video.resolve_plan_v2` vía `apply_override_v2` y
  `resolve_plan_v2_with_overrides`; `effective` y `recipe_inputs` reflejan los
  overrides sin mutar el proyecto. `recipe_inputs` incluye `film_sha256` y no
  contiene marcas de tiempo ni rutas absolutas. Clave desconocida, tipo
  inválido o valor fuera de rango (p. ej. `--set ssaa=9`) → exit 2.
- `verify <project> [--json]` → comprueba `film_schema` (sintaxis RFC 8259
  estricta con claves v2 desconocidas permitidas, dimensions/fps/frames > 0 y
  `decode_film_v2`), `assets` (cada asset declarado existe, tiene tamaño > 0 y
  coincide con su SHA-256 si se declara en `asset_sha256` o en el descriptor)
  y `plan_v2` (`resolve_plan_v2` no falla). Imprime `CLEAN` (exit 0) o
  `ERROR code=CLI-… <check>: <detail>` (exit 1); `--json` devuelve
  `{ok, project, checks:[{name,ok,detail}]}`.

Fixtures: `fixtures/bad_film.json` (dimensión negativa y `fps=0`),
`fixtures/missing_asset_film.json` (asset inexistente) y
`fixtures/sha256_film.json` (SHA-256 declarado y válido).

## Stills y prueba de vídeo decodificado

- `stills` se despacha en `tools/cherry3d` antes del binario Blood y delega en
  `python3 tools/mcp/cherry3d_stills.py`, que invoca
  `python3 tools/mcp/cherry3d_mcp.py --call preview_frame` por cada frame. Con
  `--at f0,f180` (o tiempos en segundos), `--out DIR`, `--set k=v`,
  `--width`/`--height` y `--json` guarda `<out>/f<N>.png` y devuelve
  `{frames:[{frame,time_s,path,pixel_blake3,raw_sha256}], recipe_hash}`.
  `--dry-run` y `--help` no renderizan ni abren Chrome; los errores del MCP se
  propagan con exit != 0.
- `proof <video> [--out slice.jpg] [--frames N] [--json]` (`proof_cli.blood`)
  consulta dimensiones y fps con `ffprobe` y decodifica el vídeo completo con
  `ffmpeg` a `rgb24` por Streaming (`std.sys.spawn_io` + `read_stdout_some`),
  alimentando el hasher incremental `cherry3d.video.sha256_new`/
  `sha256_update`/`sha256_finish` en memoria constante. Devuelve
  `{ok,video,frames,width,height,fps,decoded_rgb_sha256}` o una línea compacta;
  con `--out` extrae el primer frame y con `--frames N` acota la decodificación.
  Si `ffmpeg` falla o no se decodifica ningún frame devuelve exit 1; los errores
  de uso devuelven exit 2. Diagnósticos siempre en stderr.

## QA de vídeo (`qa_cli.blood`)

`qa <video> [--checks flash,loop,clipping] [--loop-threshold N]
[--flash-delta N] [--json]` decodifica con `ffprobe` + `ffmpeg`
(`scale=64:-1,format=gray`) en streaming, sin retener píxeles de frame: guarda
solo la luminancia media por frame y cuenta píxeles extremos. Los umbrales por
defecto son `loop-threshold=24` y `flash-delta=96` (0–255).

- `flash`: falla si hay un pico arriba/abajo en 1 s deslizante o >2 cambios
  grandes en esa ventana (`flash_fail`); reporta `{ok,violations}`.
- `loop`: `delta = |luma[0] − luma[last]|`, falla si supera `--loop-threshold`;
  reporta `{ok,delta}`.
- `clipping`: global, cuenta píxeles ≥250 (`high_pct`) y ≤5 (`low_pct`);
  falla si alguno supera el 99,5 % (menos del 0,5 % de píxeles no extremos);
  reporta `{ok,high_pct,low_pct}`.

`--json` emite `{ok,video,frames,checks:{flash,loop,clipping}}` con orden de
claves estable; la salida de texto es una línea compacta con `loop_delta`,
`max_luma`, `high_pct` y `low_pct`. Exit 0 si pasan todos los checks activos,
1 si falla alguno o falla la decodificación, 2 por error de uso. Diagnósticos
siempre en stderr. Los tests generan fixtures MKV gray sin pérdida con `ffmpeg`
en `/tmp/opencode/b3d-cli-qa-tests` (sin Chrome ni GPU).

```sh
tools/cherry3d qa /tmp/opencode/b3d-cli-qa-tests/loop3.mkv --json
tools/check-perf-log.sh
sh tools/tests/check_perf_log_test.sh
```

## Bitácora de rendimiento

`bench/perf-log.jsonl` guarda cada experimento de optimización (hipótesis,
decisión `baseline`/`keep`/`discard`, `metrics`, `parity` y `notes`); toda
optimización añade una entrada. El esquema y el protocolo están en
`docs/performance.md`, y `tools/check-perf-log.sh` valida la bitácora en
`tools/ai-gates.sh docs`.
