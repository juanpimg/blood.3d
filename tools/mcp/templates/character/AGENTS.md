# AGENTS · plantilla `character`

Plantilla v2 de personaje animado para `project_create` del MCP
`cherry3d-mcp`. `__WORKSPACE_ROOT__` se sustituye por la ruta relativa al
workspace al crear `films/<nombre>`.

## Piezas

- `film.json`: `assets` declara `assets/skinned.glb` (GLB 2.0 mínimo con skin
  de 2 huesos y clip `IdleSway`), `quality: preview`, `post: neutral`,
  `animation`, `camera_rig: orbit` y `shadows` (PCF 2 cascadas).
- `assets/skinned.glb`: binario CC0 generado con Python stdlib; `project_create`
  lo copia tal cual (sin sustituir `__WORKSPACE_ROOT__`).
- `scene.blood`: `cherry3d.video.run_v2(shoot)` con `VideoFrameCtxV2` y
  `cherry3d.video.VideoFrameCtxV2.asset(ctx, "assets/skinned.glb")`, cámara
  orbital y sombra de contacto deterministas; el entorno, `animation`,
  `camera_rig` y `shadows` se declaran en `film.json`.
- `package.blood`: dependencias `.Path` al workspace.

## Reglas

Los assets se leen exclusivamente vía `cherry3d.video` y se hashean en la
receta; sin `std.sys.*` salvo `provide { std.sys.Host }`, sin reloj real ni
azar. Las llamadas `run_v2`/`VideoFrameCtxV2` siguen el contrato C7 y se cablean
con la línea L12a del plan de motor realista. Ver `docs/mcp.md`.
