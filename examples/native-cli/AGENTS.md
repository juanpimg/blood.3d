# AGENTS · native-cli

CLI nativa de blood.3d: despacha `help`, `info`, `catalog`, `pick`, `measure` y
los demás subcomandos de agente, además de `render`/`bench` sobre el renderer
software canónico.

## Cómo ejecutar

```sh
export PATH="$HOME/.blood/bin:$PATH"
tools/blood3d help
tools/blood3d info --json
tools/blood3d catalog "shadow" --json --limit 3
tools/blood3d pick examples/native-cli/fixtures/pick_2x2.png 0,0 --json
tools/blood3d measure examples/native-cli/fixtures/pick_2x2.png examples/native-cli/fixtures/pick_2x2.png --json
tools/blood3d render --out /tmp/opencode/frame.png
blood build examples/native-cli --release -o /tmp/native-cli
blood run native_cli.main -- info
```

`tools/blood3d` resuelve la raíz del workspace desde el cwd, exporta
`$HOME/.blood/bin` y delega en `blood run --release native_cli.main -- "$@"`
(o en `BLOOD3D_BIN` si está definido). Los subcomandos puros no renderizan
ni escriben en `film.json`; las órdenes aún pendientes devuelven exit 3 con
un diagnóstico en stderr.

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

Los PNG se validan con `blood3d.loaders.textures.detect_format`/`load_data` y se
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
