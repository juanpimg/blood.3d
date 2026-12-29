# AGENTS · film_sample

Proyecto de vídeo mínimo de ejemplo para el MCP `cherry3d-mcp` (contrato híbrido
C: `film.json` declara formato/línea de tiempo y `scene.blood` contiene el código
creativo).

## Piezas

- `film.json`: 320×180, 24 fps, 1,0 s, semilla `45523`, dos shots y póster.
- `scene.blood`: `cherry3d.video.run(shoot)`; `shoot(t, ctx)` pinta un degradado,
  ondas, molino y cometa en función de `t` y `ctx.seed`, sin reloj real ni azar.
- `package.blood`: `film_sample`, dependencias `.Path` al workspace.

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood build tools/mcp/sample-film --release -o /tmp/opencode/cherry3d-sample-film
/tmp/opencode/cherry3d-sample-film --film tools/mcp/sample-film \
  --out /tmp/opencode/f0.png --raw /tmp/opencode/f0.rgba \
  --stats /tmp/opencode/f0.json --frame 0
```
