# AGENTS · plantilla `pbr-showcase`

Plantilla v2 de escaparate PBR para `project_create` del MCP `cherry3d-mcp`.
`__WORKSPACE_ROOT__` se sustituye por la ruta relativa al workspace al crear
`films/<nombre>`.

## Piezas

- `film.json`: `quality: final`, `backend: cpu_raster`, `post: cinematic`,
  `samples_spp: 64`, entorno procedural `studio`, overlay de título y semilla fija.
- `scene.blood`: `cherry3d.video.run_v2(shoot)` con `VideoFrameCtxV2` (`ctx.v2`,
  `ctx.fb`), entorno `studio`, dos luces analíticas (key cálida + fill fría),
  dos esferas metal/dieléctrico con BRDF GGX y tonemap ACES + sRGB determinista.
- `package.blood`: dependencias `.Path` al workspace.

## Reglas

Sin `std.sys.*` ni `std.os.*` salvo `provide { std.sys.Host }`; sin reloj real,
red ni aleatoriedad del sistema. Las rutas de `run_v2`/`FrameCtxV2` siguen el
contrato C7 y se completan con la línea L12a del plan de motor realista; si el
si el harness compilado aún solo expone `run` v1, sustituye el punto de entrada
por `run` sin cambiar la lógica de la escena. Ver `docs/mcp.md`.
