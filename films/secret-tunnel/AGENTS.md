# AGENTS · secret_tunnel

Cortometraje 3D de prueba del MCP `cherry3d-mcp`, inspirado en el concepto de un
túnel secreto bajo una casa. Vertical `360×640`, 24 fps, 4,0 s (96 frames),
semilla `20261225`.

## Piezas

- `film.json`: formato, shots (`casa`, `trampilla`, `tunel`) y póster.
- `scene.blood`: escena 3D pura en `(t, seed)` con `cherry3d.scene`, `geometry`,
  `material`, `render.cpu` (`build_scene_list`, `render_list_with_shadows` con
  PCF suave, `SceneCamera.perspective`), cámara animada por waypoints y fondo
  nocturno determinista. Sin `std.sys.*` salvo `provide { std.sys.Host }`.
- `package.blood`: `secret_tunnel.main`, deps `.Path` al workspace.

## Cómo reproducirlo

Con el MCP (`docs/mcp.md`): `project_validate`, `preview_storyboard`,
`render_video({ "project": "films/secret-tunnel", "format": "mp4" })` y
`verify_artifact`. La caché de render se escribe en `.cherry3d/` (ignorada).
