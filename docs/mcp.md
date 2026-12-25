# MCP de vídeo · blood3d-mcp

Puerta determinista para que **agentes de IA** usen blood.3d y creen vídeos por
su cuenta. blood.3d sigue siendo solo el motor: el agente escribe el vídeo en
código Blood, pide fotos de prueba, mira el resultado y obtiene un vídeo cuya
fidelidad se puede comprobar.

El diseño completo está en
`docs/superpowers/specs/2026-12-24-blood3d-mcp-video-design.md`.

## Arranque rápido

Requisitos: Blood 0.0.19 (`~/.blood/bin/blood`), Python 3.14 stdlib, `ffmpeg`.

Configuración del cliente MCP (stdio, protocolo `2025-03-26`):

```json
{
  "mcpServers": {
    "blood3d": {
      "command": "python3",
      "args": ["tools/mcp/blood3d_mcp.py"],
      "env": { "BLOOD3D_MCP_WORKSPACE": "/ruta/a/blood.3d" }
    }
  }
}
```

Variables opcionales: `BLOOD` (binario del toolchain), `BLOOD3D_MCP_FFMPEG`.

## Flujo de un agente

1. `engine_info` → versión, garantías, formatos y límites.
2. `project_create({ "name": "mi_video" })` → crea `films/mi_video/` desde la
   plantilla (`film.json`, `scene.blood`, `package.blood`).
3. El agente edita `scene.blood` (libertad total del motor) y `film.json`
   (resolución, fps, duración, shots, assets, semilla).
4. `project_validate({ "project": "films/mi_video" })` → esquema, política de
   determinismo y compilación; devuelve diagnósticos `archivo:línea` y nº de
   fotogramas. **No renderiza.**
5. `preview_frame` / `preview_storyboard` → imágenes PNG inline que el agente
   puede mirar, con `pixel_blake3` y `recipe_hash`.
6. `render_video` → MP4/WebM/secuencia PNG, póster, hoja de contactos y
   manifiesto JSON.
7. `verify_artifact({ "manifest": "..." })` → re-renderiza una muestra y
   comprueba hashes de fotogramas y vídeo.

## Formato del proyecto (híbrido C)

`film.json`:

```json
{
  "title": "Mi vídeo",
  "width": 320, "height": 180, "fps": 24, "duration_s": 1.0,
  "shots": [{"id": "apertura", "start_s": 0.0, "end_s": 0.5}],
  "poster_time_s": 0.25, "assets": [], "seed": 45523
}
```

`scene.blood`:

```blood
pub fn main() -> u8 {
    provide { std.sys.Host } { return blood3d.video.run(shoot) }
}
fn shoot(t: f32, mut ctx: blood3d.video.FrameCtx) -> u8 {
    // escena, cámara, luces, geometría, glTF, animación, post...
    // ctx.fb / ctx.pixels_mut(), ctx.time_s, ctx.frame_index, ctx.seed, ctx.film
    return 0u8
}
```

El proyecto de ejemplo `tools/mcp/sample-film` muestra degradado, ondas, molino
y cometa animados de forma determinista. Hay un cortometraje 3D completo de 4 s
(`360×640`, 24 fps, 96 frames, casa *cutaway* + trampilla + túnel subterráneo con
sombras PCF) en `films/secret-tunnel`, generado y verificado con este MCP.

## Garantías

- **Un solo camino de render:** `preview_frame(t)` y el fotograma correspondiente
  del vídeo final ejecutan el mismo binario con `--frame i`; `pixel_blake3` es
  `std.hash.blake3` del RGBA8 del framebuffer y coincide en ambos.
- **Tiempo global:** `frame_index = 0..ceil(duration_s*fps)-1`,
  `time_s = frame_index / fps`. `shots` solo etiqueta/selecciona rangos.
- **Semilla y assets declarados:** `ctx.seed` y `ctx.film.assets`; los assets se
  resuelven dentro del proyecto y se hashean en la receta.
- **Política de determinismo:** la escena solo puede `provide { std.sys.Host }`;
  se rechazan `std.sys.*` restantes, `std.os`, `std.time`, `std.perf`, reloj,
  azar y red. `blood3d.video` es la única excepción acotada de E/S en
  `pkg/blood3d/*`.
- **Receta y caché:** `recipe_hash = sha256(JSON canónico)` de versiones,
  fuentes, assets, `film.json`, backend y codificación; misma receta → mismo
  artefacto cacheado en `<project>/.blood3d/cache/<recipe_hash>/`.
- **Codificación bitexacta:** frames RGBA8 por `stdin` a `ffmpeg` con
  `-fflags +bitexact -flags:v +bitexact -map_metadata -1 -map_chapters -1 -threads 1`;
  el manifiesto registra `ffmpeg`, `video_sha256` y los hashes de todos los frames.
- **Límites duros del MCP:** 1920×1080, ≤900 fotogramas, timeouts de
  compilación/frame; `film.json` solo puede reducirlos. Los proyectos se crean
  bajo `<workspace>/films/<name>` para mantener las rutas y el confinamiento.

## Herramientas y recursos

Herramientas: `engine_info`, `project_create`, `project_validate`,
`preview_frame`, `preview_storyboard`, `render_video`, `verify_artifact`.

Recursos: `blood3d://docs/llms.txt`, `blood3d://docs/llms-full/<paquete>.md`,
`blood3d://mcp/film-schema`, `blood3d://mcp/examples/sample`.

Errores estructurados (`isError: true`, `structuredContent`):
`VALIDATION_ERROR`, `COMPILE_ERROR`, `POLICY_ERROR`, `LIMIT_EXCEEDED`,
`RENDER_ERROR`, `ENCODE_ERROR`, `VERIFY_FAILED`, con `message`, `file`, `line`,
`hint`.

## Pruebas

```sh
python3 -m unittest discover -s tools/mcp -p 'test_*.py' -v
```
