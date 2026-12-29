# AGENTS · plantilla mínima de película

Plantilla para `project_create` del MCP `xerry3d-mcp`. `__WORKSPACE_ROOT__` se
sustituye por la raíz del workspace al crear un proyecto bajo `films/<nombre>`.

## Piezas

- `film.json`: formato, fps, duración, shots, assets y semilla declarada.
- `scene.blood`: `xerry3d.video.run(shoot)` con `shoot(t, ctx)` puro en `(t, seed, assets)`.
- `package.blood`: dependencias `.Path` a `xerry3d.video` y `xerry3d.core`.

## Reglas

Sin `std.sys.*` ni `std.os.*` en `scene.blood` salvo `provide { std.sys.Host }`;
sin reloj real, red ni aleatoriedad no sembrada. Ver `docs/mcp.md`.
