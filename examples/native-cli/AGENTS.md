# AGENTS · native-cli

CLI nativa de blood.3d: despacha `help`, `info` y los subcomandos de agente,
además de `render`/`bench` sobre el renderer software canónico.

## Cómo ejecutar

```sh
export PATH="$HOME/.blood/bin:$PATH"
tools/blood3d help
tools/blood3d info --json
tools/blood3d render --out /tmp/opencode/frame.png
blood build examples/native-cli --release -o /tmp/native-cli
blood run native_cli.main -- info
```

`tools/blood3d` resuelve la raíz del workspace desde el cwd, exporta
`$HOME/.blood/bin` y delega en `blood run --release native_cli.main -- "$@"`
(o en `BLOOD3D_BIN` si está definido). Los subcomandos puros no renderizan
ni escriben en `film.json`; las órdenes aún pendientes devuelven exit 3 con
un diagnóstico en stderr.
