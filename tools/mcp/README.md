# cherry3d-mcp

Servidor MCP local para crear, previsualizar, renderizar y verificar vídeos
deterministas con la toolchain `blood` 0.0.28. **Python 3 stdlib solamente** (sin
`pip`), usa `blood` y `ffmpeg` como procesos locales.

v2 añade calidad/backend/post/spp, assets/glTF, overlays, audio WAV, EXR,
render en paralelo por rangos y verificación por política de backend, sin romper
los 7 nombres de herramientas ni los 4 recursos v1.

## Transporte

`python3 tools/mcp/cherry3d_mcp.py` habla **MCP sobre stdio con JSON-RPC 2.0 en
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
| `CHERRY3D_MCP_WORKSPACE` | cwd | Raíz del workspace cherry3d |
| `BLOOD` | `~/.blood/bin/blood` | Binario de toolchain 0.0.28 |
| `CHERRY3D_MCP_FFMPEG` | `ffmpeg` | Binario de ffmpeg |
| `CHERRY3D_MCP_ENGINE_VERSION` | `0.1.0` | Versión del motor en el recipe |
| `CHERRY3D_MCP_MAX_WIDTH` / `_HEIGHT` | `1920` / `1080` | Resolución máxima |
| `CHERRY3D_MCP_MAX_FRAMES` | `900` | Fotogramas máximos |
| `CHERRY3D_MCP_COMPILE_TIMEOUT_S` | `180` | Timeout de `blood build` y ffmpeg |
| `CHERRY3D_MCP_FRAME_TIMEOUT_S` | `60` | Timeout por fotograma |
| `CHERRY3D_MCP_MAX_WORKERS` | `4` | Procesos de frame en paralelo (`render_farm`) |

Nota: `blood build <project_dir>` resuelve el entry del proyecto cuando ese
directorio está cubierto por `members` en `workspace.blood` (p. ej. `films/*` y
`tools/mcp/sample-film` en FASE 3). Si no lo está, `blood` devuelve
`expected exactly one build entry` y el MCP lo reporta como `COMPILE_ERROR`.

Ejemplo de cliente:

```json
{"command": "python3", "args": ["/ruta/tools/mcp/cherry3d_mcp.py"],
 "env": {"CHERRY3D_MCP_WORKSPACE": "/ruta/cherry3d"}}
```

## Herramientas

| Herramienta | Entrada | Salida |
|---|---|---|
| `engine_info` | — | versiones, backend `native-software`, garantías, límites, `formats` v1 y `capabilities_v2` |
| `project_create` | `name`, `template?` (`minimal\|pbr-showcase\|character`) | crea `<workspace>/films/<name>/`; no sobrescribe; copia binarios sin reescribir |
| `project_validate` | `project` | esquema v1+v2, política, `blood build`, `settings_v2`, `recipe_hash`, `asset_hashes`; **no renderiza** |
| `project_assets` | `project`, `asset?` | inventario de assets declarados con rutas, `size_bytes`, `sha256` y `confined`, con control de escape |
| `preview_frame` | `project`, `frame?` \| `time_s?`, `scale?`, `quality?`, `backend?`, `spp?`, `post?` | PNG + `pixel_blake3`, `raw_sha256`, `stats`, `recipe_hash`, `comparable`, `policy` |
| `preview_storyboard` | `project`, `times_s?`, `cols?`, v2 opts | hoja de contactos PNG (stdlib) + tabla `{time_s, frame_index, pixel_blake3}` |
| `render_video` | `project`, `format?`, `shots?`, `out?`, `audio_out?`, `audio_codec?`, `exr?`, v2 opts | vídeo (mp4/webm/png_sequence/exr_sequence), póster + contact sheet, `video_sha256`, `audio_sha256`, `manifest_v2`, `backend`, `quality`, `policy` |
| `render_farm` | `project`, `start_frame?`, `end_frame?`, `workers?`, `resume?`, `format?`, v2 opts | render paralelo determinista por rangos con reanudación desde caché y `farm` (`workers`, `rendered_frames`, `reused_frames`) |
| `verify_artifact` | `manifest`, `project?`, `full?`, `video_path?`, `audio_path?`, `golden?` | `{ok, checked_frames, mismatches, recipe_hash, backend, policy, tolerance, metrics?}` según el backend |

`scale == 1`, backend bit-exacto y sin overrides en `preview_frame` garantizan
`pixel_blake3`/`raw_sha256` idénticos a los del manifiesto de `render_video`
(`comparable: true`); en cualquier otro caso `comparable: false`.

### Fidelidad, receta y caché

- `recipe_hash = sha256(canonical_json(engine_version, toolchain_version,
  project_files_hashes, asset_hashes, normalized_film, backend, quality,
  samples_spp, post, width, height, fps, duration, encoder_settings))`.
  Los ficheros producidos por el propio MCP (`audio_out`, `exr`, `out`) se
  registran en `manifest_v2.generated_outputs` y se excluyen de la receta.
- Caché en `<project>/.cherry3d/cache/<recipe_hash>/` con el binario `film`,
  `frames/`, `sequence/`, `exr/`, `poster.png`, `contact_sheet.png`,
  `manifest.json` y `farm/<rango>/`. Antes de reutilizar el binario se
  comprueba `recipe.json`; antes de reutilizar frames de farm se comprueba
  `raw_sha256` y la receta.
- CLI del binario: conserva `--out/--raw/--stats --frame|--time-s --film` y
  `--stats` v1 intacto. `run_v2` añade `--exr-out`, `--audio-out` y
  `--manifest-out` opcionales (solo se pasan cuando `film.json` declara claves
  v2; si el binario no escribe EXR, el servidor genera un OpenEXR HALF RGBA
  determinista con stdlib). Los overrides de preview se aplican en un
  `film.json` derivado bajo la caché de la receta, sin inventar flags CLI.
- Codificación determinista: `rawvideo` RGBA8 por stdin →
  `-fflags +bitexact -flags:v +bitexact -map_metadata -1 -map_chapters -1
  -threads 1`, `mp4` (`libx264 -preset slow -crf 18 -pix_fmt yuv420p
  -movflags +faststart`, audio `-c:a aac` o `pcm_s16le` para `.mov`),
  `webm` (`libvpx-vp9 -b:v 0 -crf 30 -pix_fmt yuv420p`, audio `libopus`),
  `png_sequence`, `exr_sequence` o copia de PNG. El audio se mezcla con
  duración fija `ceil(duration_s*fps)/fps`.

## Política de determinismo y assets

`scene.blood` solo puede `provide { std.sys.Host }` (lo exige el harness). Se
rechazan antes de compilar:

- cualquier capacidad `std.sys.*` distinta de esa provisión (`Fs`, `Env`,
  `Stdio`, `Clock`, …), incluidas las declaraciones `needs { ... }`;
- `std.os`, `std.time`, `std.perf`, `std.net`, `std.http`, `std.env`,
  `std.process`;
- símbolos de reloj real, aleatoriedad o red (`now_ms`, `now_ns`, `random`,
  `rand`, `Math.random`, `fetch`, `network`, `getenv`, `clock`).

Los comentarios y literales de cadena se ignoran al inspeccionar. Los assets
pueden declararse como rutas (v1) o como objetos `{path, id?, name?, kind?,
sha256?, required?}` (v2); todos deben residir dentro del proyecto y se
hashean en la receta (rutas absolutas/`..` → `VALIDATION_ERROR`, symlinks que
escapan → `POLICY_ERROR`). Su lectura ocurre a través de `cherry3d.video`, nunca
por E/S directa en `scene.blood`. El tiempo siempre es `frame_index / fps` y la
semilla está en `film.json`.

### Verificación por backend

- `bit-exact` (`cpu_raster`, `cpu_pt`, `native-software`): re-renderiza muestra
  (o `full`) y compara `pixel_blake3` + `raw_sha256`, además de frames/EXR
  cacheados, vídeo, audio, póster, contact sheet y coherencia de `manifest_v2`.
- `gpu-perceptual` (`webgl2`, `webgpu`): comprueba `lit_pixels`, ausencia de
  `gpu_error`, `adapter` declarado y tolerancia PSNR ≥ 30 dB / SSIM ≥ 0,95
  frente a `golden` (PNG/RAW o directorio `<índice:06d>.rgba`) si se aporta;
  detecta manipulación de frames, vídeo, audio y manifiesto.

## Recursos

- `cherry3d://docs/llms.txt`
- `cherry3d://docs/llms-full/<paquete>.md` (listados desde `<workspace>/docs/llms-full/`)
- `cherry3d://mcp/film-schema` (esquema v1+v2 y política)
- `cherry3d://mcp/examples/sample` (información de `tools/mcp/sample-film`)
- `cherry3d://mcp/capabilities` (JSON de `capabilities_v2`: backends, calidades, presets, formatos y política)
- `cherry3d://mcp/templates` (JSON con `minimal`, `pbr-showcase` y `character`)

Las rutas de recursos se resuelven y confinan al workspace.

## Plantillas y tests

`templates/minimal/` (v1), `templates/pbr-showcase/` (`run_v2` con
`VideoFrameCtxV2`, `quality: final`, entorno `studio`, 2 luces, post
`cinematic`) y `templates/character/` (`run_v2`, `assets/skinned.glb`,
`VideoFrameCtxV2.asset`, `animation`, `camera_rig`, `shadows`). Cada una
lleva `package.blood`, `film.json`, `scene.blood` y `AGENTS.md` con rutas
`.Path` parametrizables `__WORKSPACE_ROOT__` reescritas por `project_create`.

```sh
python3 -m unittest discover -s tools/mcp -p 'test_*.py' -v
```

Los 53 tests cubren el protocolo v1/v2, `--call` one-shot, la fachada `stills`,
confinamiento, previews comparables,
EXR/audio/overlays, `render_farm` paralelo y reanudación, política CPU vs GPU,
manipulación de manifiesto, plantillas, shaders de fuente única, ciclo de vida
de `GpuHarnessSession` (`MAX_LIVE=1`, sin fuga de Chrome) y el layout modular.
Usan un stub de `blood`/harness (sin Chrome real); si el harness real está
presente, se ejecuta además la integración contra `tools/mcp/sample-film` o
`films/mcp-smoke`.

## Estructura del código

`cherry3d_mcp.py` es el entrypoint fino (reexporta la superficie pública y
arranca `main()`). El cuerpo vive en `cherry3d_mcp_lib/`, con módulos ≤ 600
líneas: `constants`, `config`, `image`, `policy`, `film`, `shaders`,
`gpu_harness`, `server_core` (`class Server` compuesta de mixins),
`server_projects`, `server_video`, `server_encode`, `server_farm`,
`server_verify`, `server_rpc` y `cli`. Los contratos JSON-RPC y las recetas no
cambian.
