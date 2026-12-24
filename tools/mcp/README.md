# blood3d-mcp

Servidor MCP local para crear, previsualizar, renderizar y verificar vídeos
deterministas con `blood.3d` 0.0.19. **Python 3.14 stdlib solamente** (sin
`pip`), usa `blood` y `ffmpeg` como procesos locales.

## Transporte

`python3 tools/mcp/blood3d_mcp.py` habla **MCP sobre stdio con JSON-RPC 2.0 en
líneas delimitadas por salto de línea** (`newline-delimited JSON`: un objeto
JSON por línea en `stdin`, una respuesta por línea en `stdout`). También acepta
mensajes con cabecera `Content-Length` para clientes que usan el framing
HTTP-style. Las notificaciones (sin `id`, p. ej. `notifications/initialized`)
no producen respuesta.

Métodos: `initialize`, `ping`, `tools/list`, `tools/call`, `resources/list`,
`resources/read`.

Los errores de herramienta se devuelven como `result.isError: true` con el
objeto estructurado en `result.structuredContent` y como texto JSON en
`result.content[0].text`:

```json
{"code": "VALIDATION_ERROR", "message": "...", "file": "...", "line": 7, "hint": "..."}
```

Códigos: `VALIDATION_ERROR`, `COMPILE_ERROR`, `POLICY_ERROR`, `LIMIT_EXCEEDED`,
`RENDER_ERROR`, `ENCODE_ERROR`, `VERIFY_FAILED`. Los errores de protocolo
(método desconocido, JSON inválido) usan `error.code`/`error.message` de
JSON-RPC.

## Configuración

| Variable | Por defecto | Qué hace |
|---|---|---|
| `BLOOD3D_MCP_WORKSPACE` | cwd | Raíz del workspace blood.3d |
| `BLOOD` | `~/.blood/bin/blood` | Binario de toolchain 0.0.19 |
| `BLOOD3D_MCP_FFMPEG` | `ffmpeg` | Binario de ffmpeg |
| `BLOOD3D_MCP_ENGINE_VERSION` | `0.1.0` | Versión del motor en el recipe |
| `BLOOD3D_MCP_MAX_WIDTH` / `_HEIGHT` | `1920` / `1080` | Resolución máxima |
| `BLOOD3D_MCP_MAX_FRAMES` | `900` | Fotogramas máximos |
| `BLOOD3D_MCP_COMPILE_TIMEOUT_S` | `180` | Timeout de `blood build` y ffmpeg |
| `BLOOD3D_MCP_FRAME_TIMEOUT_S` | `60` | Timeout por fotograma |
| `BLOOD3D_MCP_MAX_WORKERS` | `4` | Procesos de frame en paralelo |

Nota: `blood build <project_dir>` resuelve el entry del proyecto cuando ese
directorio está cubierto por `members` en `workspace.blood` (p. ej. `films/*` y
`tools/mcp/sample-film` en FASE 3). Si no lo está, `blood` devuelve
`expected exactly one build entry` y el MCP lo reporta como `COMPILE_ERROR`.

Ejemplo de cliente:

```json
{"command": "python3", "args": ["/ruta/tools/mcp/blood3d_mcp.py"],
 "env": {"BLOOD3D_MCP_WORKSPACE": "/ruta/blood.3d"}}
```

## Herramientas

| Herramienta | Entrada | Salida |
|---|---|---|
| `engine_info` | — | versiones, backend `native-software`, garantías, límites, formatos |
| `project_create` | `name`, `template?` (`minimal`) | crea `<workspace>/films/<name>/`; no sobrescribe |
| `project_validate` | `project` | esquema, política, `blood build` y diagnósticos, `frame_count`, `estimated_cost`, `asset_hashes`, `recipe_hash`; **no renderiza** |
| `preview_frame` | `project`, `frame?` \| `time_s?`, `scale?` | imagen PNG (`content` tipo `image`) + `pixel_blake3`, `raw_sha256`, `stats`, `recipe_hash`, `comparable` |
| `preview_storyboard` | `project`, `times_s?`, `cols?` | hoja de contactos PNG (stdlib) + tabla `{time_s, frame_index, pixel_blake3}` |
| `render_video` | `project`, `format?`, `shots?`, `out?` | vídeo, póster + contact sheet como imágenes, manifiesto canónico y `video_sha256`; reutiliza caché si pasa `verify` |
| `verify_artifact` | `manifest`, `project?`, `full?`, `video_path?` | `{ok, checked_frames, mismatches, recipe_hash}` (o `VERIFY_FAILED` con esos campos) |

`scale == 1` en `preview_frame` garantiza `pixel_blake3`/`raw_sha256`
idénticos a los del manifiesto de `render_video`; con `scale != 1` se marcó
`comparable: false`.

### Fidelidad y caché

- `recipe_hash = sha256(canonical_json(engine_version, toolchain_version,
  project_files_hashes, asset_hashes, normalized_film, backend, width, height,
  fps, duration, encoder_settings))`.
- Caché en `<project>/.blood3d/cache/<recipe_hash>/` con el binario `film`,
  `frames/`, `sequence/`, `poster.png`, `contact_sheet.png` y `manifest.json`.
  Antes de reutilizar el binario se comprueba `recipe.json` contra el hash
  actual; si cambia, se recompila.
- `render_video` usa el mismo binario y los mismos argumentos
  (`--out/--raw/--stats --frame`) que `preview_frame`, verifica
  `len(raw) == w*h*4` y escribe un manifiesto sin timestamps.
- Codificación determinista: `rawvideo` RGBA8 por stdin →
  `-fflags +bitexact -flags:v +bitexact -map_metadata -1 -map_chapters -1
  -threads 1`, `mp4` (`libx264 -preset slow -crf 18 -pix_fmt yuv420p
  -movflags +faststart`), `webm` (`libvpx-vp9 -b:v 0 -crf 30 -pix_fmt
  yuv420p`) o copia de PNG (`png_sequence`). Se ha verificado que dos
  codificaciones consecutivas producen el mismo SHA-256.

## Política de determinismo

`scene.blood` solo puede `provide { std.sys.Host }` (lo exige el harness). Se
rechazan antes de compilar:

- cualquier capacidad `std.sys.*` distinta de esa provisión (`Fs`, `Env`,
  `Stdio`, `Clock`, …), incluidas las declaraciones `needs { ... }`;
- `std.os`, `std.time`, `std.perf`, `std.net`, `std.http`, `std.env`,
  `std.process`;
- símbolos de reloj real, aleatoriedad o red (`now_ms`, `now_ns`, `random`,
  `rand`, `Math.random`, `fetch`, `network`, `getenv`, `clock`).

Los comentarios y literales de cadena se ignoran al inspeccionar. Los assets
deben declararse en `film.json`, residir dentro del proyecto y se hashean en
el recipe; su lectura ocurre a través de `blood3d.video`, nunca por E/S directa
en `scene.blood`. El tiempo siempre es `frame_index / fps` y la semilla está en
`film.json`.

## Recursos

- `blood3d://docs/llms.txt`
- `blood3d://docs/llms-full/<paquete>.md` (listados desde `<workspace>/docs/llms-full/`)
- `blood3d://mcp/film-schema`
- `blood3d://mcp/examples/sample` (información de `tools/mcp/sample-film`)

Las rutas de recursos se resuelven y confinan al workspace.

## Plantilla y tests

`templates/minimal/` contiene `film.json` (320x180, 24 fps, 1.0 s, semilla
fija, 1 shot), `scene.blood` determinista (degradado + discos animados con
`t`) y `package.blood` con dependencias `.Path` al workspace; `project_create`
sustituye `__WORKSPACE_ROOT__` por la ruta relativa calculada.

```sh
python3 -m unittest discover -s tools/mcp -p 'test_*.py' -v
```

Los tests usan un stub de `blood`/harness que implementa el contrato fijado de
FASE 1, de modo que cubren protocolo, política, caché, formatos, ffmpeg y
verificación sin depender del paquete `pkg/blood3d/video`. Si este existe, se
ejecuta además un test de integración real contra `tools/mcp/sample-film` o
`films/mcp-smoke`.
