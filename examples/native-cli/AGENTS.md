# AGENTS · native-cli

CLI nativa de blood.3d: despacha `help`, `info`, `catalog` y los demás
subcomandos de agente, además de `render`/`bench` sobre el renderer software
canónico.

## Cómo ejecutar

```sh
export PATH="$HOME/.blood/bin:$PATH"
tools/blood3d help
tools/blood3d info --json
tools/blood3d catalog "shadow" --json --limit 3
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
