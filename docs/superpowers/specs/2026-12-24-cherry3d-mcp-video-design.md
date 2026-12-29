# Diseño · `cherry3d-mcp` (vídeos deterministas para agentes de IA)

Estado: aprobado por el usuario («Empieza») el 2026-12-24.

## Intención y por qué

cherry.3d sigue siendo **solo un motor**. Queremos que cualquier agente de IA pueda
crear vídeos usándolo por su cuenta: escribe el vídeo como código, recibe imágenes
de prueba para mirar lo que ha hecho, obtiene el vídeo final y puede demostrar que
el resultado es **fiel y predecible**. No se construye una productora ni un servicio
remoto: se da al agente una forma determinista de hablar con el motor.

## Objetivos

- Cualquier agente con acceso a un cliente MCP puede crear un vídeo desde cero sin
  intervención humana, usando toda la potencia del motor sin limitaciones creativas.
- El mismo código + mismos assets + mismos ajustes produce siempre los mismos
  fotogramas y el mismo vídeo (dentro del entorno declarado en el manifiesto).
- El fotograma que el agente vio en la previsualización es **byte a byte** el que
  acaba en el vídeo final.
- Errores de código, assets o límites se devuelven de forma estructurada y legible
  para el agente, nunca como un vídeo silenciosamente equivocado.

## No objetivos

- Editor de vídeo, interfaz gráfica, servicio remoto/hosting, audio sintetizado en
  el motor, render interactivo en tiempo real ni garantía bit-exacta entre GPU de
  distintos fabricantes (v1 usa el backend software nativo).
- Reemplazar la CLI ni las pruebas existentes: el MCP es una puerta adicional.

## Restricciones

- Blood 0.0.19 pinneada; sin globales mutables en `pkg/cherry3d/*`; frontera
  núcleo/hosts intacta; `spikes` y `testing` siguen siendo test-only.
- Determinismo: tiempo fijo (`frame_index / fps`), sin reloj real ni aleatoriedad
  del sistema en la lógica del proyecto; assets declarados y hasheados.
- Sin dependencias Python externas en el servidor MCP (stdlib + `blood` + `ffmpeg`).
- Techos y estados `B-*` sin cambios; nuevos ficheros pasan `tools/ai-gates.sh no-gpu`.

## Enfoques considerados

1. **Guion declarativo únicamente** (descartado): fácil y fiable, pero coarta la
   libertad creativa del agente para geometría procedural, shaders o animación.
2. **Solo código Blood sin MCP** (descartado): el agente tendría que descubrir la
   CLI y el protocolo de fotogramas por su cuenta; sin previsualización como
   imagen ni manifiesto verificable.
3. **MCP local + híbrido (elegido)**: `film.json` declara formato/línea de tiempo y
   `scene.blood` da libertad total del motor. El MCP compila, previsualiza,
   renderiza y verifica. Es lo que el usuario pidió («código mcp cherry.3d (A) con
   total libertad creativa, híbrido C»).

## Arquitectura

### Proyecto de vídeo (hybrid C)

Directorio con:

- `film.json`: `title`, `width`, `height`, `fps`, `duration_s` (o `frames`),
  `shots` (`{id, start_s, end_s}`), `poster_time_s`, `assets` (rutas relativas).
  Solo formato y línea de tiempo.
- `scene.blood`: programa Blood con contrato estándar:
  ```blood
  namespace film
  pub fn main() -> u8 {
      provide { std.sys.Host } { return cherry3d.video.run(shoot) }
  }
  fn shoot(t: f32, mut ctx: cherry3d.video.FrameCtx) -> u8 { ... }
  ```
  `FrameCtx` ofrece `time_s`, `frame_index`, `width`, `height`, `fb` y utilidades
  de render; el agente puede usar cualquier paquete del motor (geometría, glTF,
  animación, cámara, luces, post, sombras, materiales, IK, BVH...).
- `package.blood` generado por la plantilla con dependencias `cherry3d.video` y
  paquetes del motor vía `.Path` al workspace.

### Paquete `pkg/cherry3d/video` (parte del motor)

- `Job`: parseo de argumentos deterministas (`--time-s`, `--frame`, `--out`,
  `--meta`, `--width`, `--height`), resolución de `film.json` y assets del proyecto.
- `FrameCtx`, `run(shoot)`: calcula el tiempo por fotograma, prepara el
  `Framebuffer`, invoca `shoot` y escribe PNG + JSON de stats; devuelve códigos
  estables de error.
- Escritura PNG determinista y huella de píxeles (reutilizando/moviendo el
  codificador PNG de `pkg/cherry3d/testing/frame_golden.blood` a una dependencia de
  producción, sin que `video` dependa de `testing`).
- `FilmSpec`, validación de límites y helpers de línea de tiempo (`frame_time`,
  `shot_at`).

### Servidor MCP `tools/mcp/cherry3d_mcp.py`

Python 3 stdlib, transporte **stdio JSON-RPC MCP**, configurado con
`CHERRY3D_MCP_WORKSPACE` (raíz del workspace) y `BLOOD` (binario 0.0.19). Compila
el proyecto una vez por receta y cachea en `<project>/.cherry3d/cache/<recipe_hash>/`.

Herramientas:

| Herramienta | Entrada | Salida |
|---|---|---|
| `engine_info` | — | versiones, backend, garantías, ffmpeg, límites |
| `project_create` | `name`, `template` | ficheros creados |
| `project_validate` | `project` | diagnósticos `archivo:línea`, nº fotogramas, coste, hashes de assets; **no renderiza** |
| `preview_frame` | `project`, `time_s` (o `frame`), `scale` por defecto 1 | imagen PNG (contenido MCP), hash RGBA8, stats, `recipe_hash` |
| `preview_storyboard` | `project`, `times_s` o automático por shot, `cols` | hoja de contactos PNG + hashes |
| `render_video` | `project`, `format` (`mp4`, `webm`, `png_sequence`), `shots`? | vídeo, póster, contact sheet, manifiesto JSON |
| `verify_artifact` | `manifest_path` | `ok` o discrepancias de hashes |

Recursos: `cherry3d://docs/llms.txt`, `cherry3d://docs/llms-full/<paquete>.md`,
`cherry3d://mcp/film-schema`, `cherry3d://mcp/examples/<ejemplo>`.

Errores estructurados: `{code, message, file?, line?, hint?}`; fallo de compilación
o policy → error, nunca resultado parcial.

### Fidelidad y determinismo

- Un único camino de render: `preview_frame` y `render_video` ejecutan el mismo
  binario compilado con el mismo `--time-s`/`--frame`; el hash SHA-256 de los
  bytes RGBA8 del fotograma se guarda en el manifiesto por cada frame. Previsualizar
  a resolución final garantiza hash idéntico; si `scale != 1`, el manifiesto lo
  declara y no se compara con el fotograma final.
- `recipe_hash`: SHA-256 sobre JSON canónico de versión cherry.3d, toolchain,
  hashes de ficheros del proyecto y assets, `film.json` normalizado, backend,
  resolución, fps, duración y parámetros de ffmpeg. Cache idempotente.
- Política de determinismo: `cherry3d.video` no expone reloj real/red; el MCP
  rechaza proyectos con capacidades o símbolos no permitidos antes de compilar
  (whitelist de imports `std`, `cherry3d.*`, `math`; `std.sys` restringido a E/S
  de assets declarados a través del harness). Semillas explícitas en `film.json`.
- Backend por defecto `native-software`. WebGPU/WebGL solo opt-in experimental
  marcado en el manifiesto y fuera de la garantía de fidelidad v1.
- Codificación: frames RGBA8 → `ffmpeg` con `-fflags +bitexact -flags:v +bitexact
  -map_metadata -1`, códec fijado; manifiesto registra versión de ffmpeg y
  SHA-256 del archivo; `verify_artifact` valida hashes de fotogramas siempre y
  bytes del vídeo cuando coinciden versión y plataforma.

### Límites y seguridad

Resolución máxima, duración máxima y timeout por compilación/frame/vídeo
configurables en `film.json`/MCP con valores por defecto razonables; el proyecto
se ejecuta como binario local sin elevación, con política de imports y assets
confinados al directorio del proyecto.

## Fases de implementación

1. **Fase 1 · Motor**: `pkg/cherry3d/video` + PNG/hashing + proyecto mínimo que
   renderiza fotogramas deterministas; tests Blood (contrato, tiempo, límites,
   hash), `blood check`/`blood test`, `geometry_gallery`/`data_smoke` sin regresión.
2. **Fase 2 · MCP**: `tools/mcp/cherry3d_mcp.py` con las 7 herramientas y recursos,
   compilación cacheada, render por lotes, ffmpeg bitexact, manifiesto,
   `verify_artifact`; tests Python de protocolo, errores, caché y determinismo
   (dos ejecuciones → mismos hashes, preview == frame final).
3. **Fase 3 · Plantillas, docs y CI**: proyecto de ejemplo vistoso, `docs/mcp.md`,
   configuración de cliente MCP, cableado en `tools/ci.sh`/`check-docs.sh`, acta
   en `bench/calibration.md` si procede, y `tools/ai-gates.sh no-gpu` en verde.

## Queda a criterio del constructor

Nombres concretos de campos en `FrameCtx`/`FilmSpec`, algoritmo de hash de píxeles
(BLAKE3 ya presente en el repo o SHA-256 std), estructura exacta del JSON de
manifiesto y del esquema `film.json`, y flag de códec de ffmpeg por plataforma,
siempre que respeten los contratos y garantías anteriores.

## Decisiones de cierre (revisión del diseño, 2026-12-24)

1. **Frontera núcleo/hosts:** se enmienda `AGENTS.md` para añadir `cherry3d.video`
   como única excepción controlada bajo `pkg/cherry3d/*` que nombra `std.sys.Fs` y
   `std.os.args`, limitada a E/S del proyecto (assets declarados, PNG/raw/stats) y
   sin reloj real, red ni variables de entorno de negocio. No abre la frontera a
   otros paquetes del núcleo.
2. **Política de determinismo:** doble barrera — análisis estático en Python del
   `scene.blood` del agente (whitelist: `std` sin `std.sys`/`std.os`/`std.time`,
   `cherry3d.*`, `math`; prohibidos `now_ms`, `random`, `fetch`, red, `Fs` directo)
   más el harness de capacidades Blood (solo `provide { std.sys.Host }`, sin
   acceso a `Fs`/`Env` en la escena). No se promete sandbox a nivel de SO: el
   proyecto se ejecuta localmente con el binario compilado bajo esa política.
3. **Assets y semillas:** `FrameCtx.seed` expone la semilla declarada; `FrameCtx`
   ofrece acceso de solo lectura a los assets declarados (`ctx.asset(name) ->
   [u8]` o equivalente), cargados y hasheados por el harness. Las rutas se
   resuelven siempre relativas al directorio del proyecto y se comprueban contra
   `film.json.assets`.
4. **Protocolo MCP:** versión `2025-03-26`, `initialize` con `protocolVersion`
   negociada/eco, capacidades `tools` y `resources`, framing JSON por línea
   (newline-delimited) sobre stdio, códigos de error JSON-RPC estándar.
5. **Entrega de artefactos:** previsualizaciones (fotograma y hoja de contactos)
   como contenido `image` PNG inline; vídeo como ruta absoluta + `file://` URI +
   `sha256` + póster/contacto inline (MP4/WebM nunca inline). `verify_artifact`
   recibe `manifest_path`.
6. **Ubicación y límites:** `project_create` crea siempre bajo
   `<workspace>/films/<name>`; `project` acepta ruta relativa al workspace o
   absoluta dentro de él. Los techos del MCP (1920×1080, ≤900 fotogramas,
   timeouts de compilación/frame) son **duros**; `film.json` solo puede reducirlos.
7. **Modelo de ejecución:** un proceso por fotograma (`--frame i`), `shoot` es
   función pura de `(time_s, frame_index, seed, assets)`; permite paralelismo
   determinista por índice y aísla fallos. El estado entre fotogramas solo vive
   en datos derivados de `t`, no en globals ni memoria persistente.
8. **Línea de tiempo y `shots`:** base temporal **global**; `frame_count =
   ceil(duration_s * fps)` y `time_s = frame_index / fps`. `shots` solo etiqueta
   rangos `[start_s, end_s)` y selecciona subrangos de frames globales, de modo
   que `preview_frame(t)` y el fotograma correspondiente del vídeo final son
   byte-idénticos.
9. **`verify_artifact`:** re-renderiza una muestra determinista (0, mitad,
   último; `full: true` = todos) desde el proyecto/receta del manifiesto y
   compara `pixel_blake3` y `raw_sha256`, además de recalcular `sha256` del
   vídeo cuando la versión de ffmpeg y la plataforma coinciden. El manifiesto
   guarda `project`, `recipe_hash`, hashes de fuentes/assets y versión del motor
   para poder localizar los orígenes.
