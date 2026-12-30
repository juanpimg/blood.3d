# MCP de vídeo · cherry3d-mcp v2

Puerta determinista para que **agentes de IA** usen cherry3d y creen vídeos por
su cuenta. cherry3d sigue siendo solo el motor: el agente escribe el vídeo en
código Blood, pide fotos de prueba, mira el resultado y obtiene un vídeo cuya
fidelidad se puede comprobar.

En v0.1.0 los disparadores automáticos de GitHub Actions están desactivados: el
MCP y todas las puertas se verifican en local. El diseño completo está en
`docs/history/superpowers/specs/2026-12-24-cherry3d-mcp-video-design.md` y el contrato
v2 en `docs/history/superpowers/plans/2026-12-25-realistic-render-engine-plan.md`
(L12/C7/C8).

## Arranque rápido

Requisitos: Blood 0.0.28 (`~/.blood/bin/blood`), Python 3 stdlib, `ffmpeg`.

Configuración del cliente MCP (stdio, protocolo `2025-03-26`):

```json
{
  "mcpServers": {
    "cherry3d": {
      "command": "python3",
      "args": ["tools/mcp/cherry3d_mcp.py"],
      "env": { "CHERRY3D_MCP_WORKSPACE": "/ruta/a/cherry3d" }
    }
  }
}
```

Variables opcionales: `BLOOD` (binario del toolchain), `CHERRY3D_MCP_FFMPEG`,
`CHERRY3D_MCP_MAX_WORKERS`, `CHERRY3D_MCP_MAX_FRAMES`, `CHERRY3D_MCP_ENGINE_VERSION`.

## Flujo de un agente

1. `engine_info` → versión, garantías, formatos, límites y `capabilities_v2`.
2. `project_create({ "name": "mi_video", "template": "pbr-showcase" })` → crea
   `films/mi_video/` desde `minimal`, `pbr-showcase` o `character`.
3. El agente edita `scene.blood` (libertad total del motor) y `film.json`
   (resolución, fps, duración, shots, calidad, backend, post, assets, overlays,
   audio, semilla).
4. `project_assets` y `project_validate` → inventario/confinamiento de assets,
   esquema v1+v2, política de determinismo y compilación; **no renderizan**.
5. `preview_frame` / `preview_storyboard` → imágenes PNG inline que el agente
   puede mirar, con `pixel_blake3`, `recipe_hash` y `comparable`.
6. `render_video` o `render_farm` → MP4/WebM/secuencia PNG/EXR (+ audio WAV),
   póster, hoja de contactos y manifiesto con `manifest_v2`.
7. `verify_artifact({ "manifest": "..." })` → aplica la política del backend
   (bit-exacta en CPU, perceptual en GPU) y detecta manipulación.

## Formato del proyecto (híbrido C, v1 + v2)

`film.json`:

```json
{
  "title": "Escaparate PBR",
  "width": 480, "height": 270, "fps": 24, "duration_s": 1.0,
  "shots": [{"id": "hero", "start_s": 0.0, "end_s": 1.0}],
  "poster_time_s": 0.5,
  "assets": [
    {"path": "assets/skinned.glb", "id": "skinned", "kind": "glb", "required": true}
  ],
  "seed": 4242,
  "quality": "final",
  "backend": "cpu_raster",
  "post": "cinematic",
  "samples_spp": 64,
  "environment": "studio",
  "overlays": [{"kind": "text", "text": "CHERRY 3D", "x": 12, "y": 14, "scale": 1.5,
                "color": [1.0, 0.95, 0.85, 1.0]}],
  "audio": "assets/score.wav",
  "audio_out": "out/score.wav",
  "exr": false
}
```

Claves v1 obligatorias: `title`, `width`, `height`, `fps`, `duration_s`, `shots`,
`poster_time_s`, `seed` (`assets` puede omitirse en v2). Claves v2 opcionales:

| Clave | Valores | Uso |
|---|---|---|
| `quality` | `draft\|preview\|final\|film` | Escalera de calidad (spp por defecto: 1/4/16/64, tabla única `QualityPreset.spp`) |
| `backend` | `cpu_raster\|cpu_pt\|webgl2\|webgpu` | Backend de render; fija la política de verificación |
| `post` | `neutral\|cinematic\|neon\|night` | Preset de post-proceso |
| `samples_spp` | entero `1..1024` | Muestras por píxel (path tracer / SSAA) |
| `environment` | preset (`studio`, `sunset`, `neon_night`, `interior`) o ruta `.hdr`/`.exr`/`.png` | IBL / cielo procedural o mapa declarado |
| `assets` | rutas relativas o `{path, id?, name?, kind?, sha256?, required?}` | glTF/GLB, texturas, fuentes, audio; confinadas al proyecto |
| `overlays` | `[{kind, text?, x?, y?, scale?, color?, to_color?, start_s?, end_s?, path?}]` | títulos (`text`), formas (`rect`, `circle`, `solid`, `gradient`, `line`) y overlays MCP (`letterbox`, `image`, `fade`) |
| `audio` | nombre de asset WAV declarado, ruta WAV relativa o `{synth: true, freq_hz?, gain?, bpm?}` / `{path, gain?, ...}` | pista WAV o síntesis determinista mezclada a WAV |
| `exr` | `bool` o ruta relativa | emite fotogramas EXR vía `--exr-out` |
| `audio_out` | ruta relativa | destino WAV vía `--audio-out` |
| `render_steps` | lista de pasos | extensión opcional de composición |

`scene.blood` v1 (`cherry3d.video.run(shoot)`) y v2 (`cherry3d.video.run_v2(shoot)`):

```blood
pub fn main() -> u8 {
    provide { std.sys.Host } { return cherry3d.video.run_v2(shoot) }
}
fn shoot(t: f32, mut ctx: cherry3d.video.VideoFrameCtxV2) -> u8 {
    // ctx.v2.settings (quality/backend/post/samples_spp), ctx.fb, ctx.hdr,
    // cherry3d.video.VideoFrameCtxV2.asset(ctx, name) / .load_gltf(...)
    return 0u8
}
```

El entorno, `audio`, `exr`, `audio_out`, `overlays`, `animation`, `camera_rig` y
`shadows` se declaran en `film.json`; el arnés v2 los resuelve antes de llamar a
`shoot` y escribe `--exr-out`, `--audio-out` y `--manifest-out` cuando procede.

Plantillas en `tools/mcp/templates/`:

- `minimal`: degradado + discos deterministas (v1, `run`).
- `pbr-showcase`: `run_v2` con `quality: final`, entorno procedural `studio`,
  dos luces, esferas metal/dieléctrico y post `cinematic`.
- `character`: `run_v2` con `assets/skinned.glb` (GLB 2.0 mínimo con skin y clip
  `IdleSway`), `animation`, `camera_rig` y `shadows`.

Las rutas `.Path` de `package.blood` usan `__WORKSPACE_ROOT__`, reescrito por
`project_create`; los ficheros binarios de las plantillas (como `skinned.glb`)
se copian sin modificar.

## Calidad, backend, post y fidelidad del preview

Orden único de resolución (de menor a mayor prioridad) para `quality`, `post`,
`color`/`exposure`, `samples_spp`, `ssaa` y `backend`: defaults de calidad
(`QualityPreset.spp` = 1/4/16/64, `ssaa` = 1) → preset de post/color (exposición
1.0/1.0/1.15/0.85 para neutral/cinematic/neon/night) → claves explícitas de
`film.json` → overrides de CLI/MCP. Lo aplican `cherry3d.video.resolve_plan_v2` y
`tools/mcp/cherry3d_mcp.py:resolve_effective_settings` con la misma tabla.

`preview_frame` y `preview_storyboard` aceptan `quality`, `backend`, `spp`,
`post`, `ssaa` y `exposure`; por defecto toman los valores de `film.json`. Un override se aplica a
una copia derivada de `film.json` dentro de la caché de la receta (con los
assets enlazados), sin añadir flags no acordados al CLI del binario.

`comparable: true` solo cuando:

1. `scale == 1` (resolución idéntica al render final),
2. `backend` es bit-exacto (`cpu_raster` o `cpu_pt`), y
3. no hay overrides de `quality`/`backend`/`spp`/`post` respecto a `film.json`.

En cualquier otro caso `comparable: false`: el preview sirve para inspeccionar
pero sus hashes no deben compararse con los del manifiesto final. En backend
bit-exacto `preview_frame(t)` y el frame correspondiente ejecutan el mismo
binario y producen el mismo `pixel_blake3` y `raw_sha256`.

## Contrato CLI y manifiesto v2

El binario compilado conserva `--out`, `--raw`, `--stats`, `--frame`/`--time-s`,
`--film`, `--width`, `--height`, `--seed`; `--stats` v1 mantiene sus claves
exactas. `run_v2` añade `--exr-out`, `--audio-out` y `--manifest-out`
opcionales; los metadatos extra viajan en `--manifest-out` o en `manifest_v2`
del servidor. Si el binario no emite EXR, el servidor escribe un OpenEXR
determinista (RGBA HALF sin comprimir) desde el RGBA8 del frame.

`render_video` y `render_farm` devuelven `video_sha256`, `audio_sha256`,
`manifest_v2`, `poster`, `contact_sheet`, `backend`, `quality`, `policy` y
`recipe_hash`. `manifest_v2` registra versión, backend, calidad, spp, post,
política, tolerancias, `asset_hashes`, `adapter`, `video_sha256`,
`audio_sha256`, `exr_sequence` y `generated_outputs` (para que los ficheros
generados por el MCP no alteren la receta).

### Formatos y audio

- `mp4` (libx264, `-c:a aac` o `-c:a pcm_s16le` si el destino acaba en `.mov`),
  `webm` (libvpx-vp9, `-c:a libopus`), `png_sequence`, `exr_sequence`.
- Codificación bitexacta: `-fflags +bitexact -flags:v +bitexact -map_metadata -1
  -map_chapters -1 -threads 1`; el audio WAV se mezcla desde stdin/ffmpeg con
  duración fija derivada de `ceil(duration_s*fps)/fps` y sin marcas de tiempo.

## Assets y confinamiento

`project_assets` lista cada asset declarado con `path`, `id`/`name`/`kind`,
`size_bytes`, `sha256` y `confined: true`; admite filtro por `asset` (ruta, id o
nombre). Todo asset, `audio` y `environment` con forma de ruta debe resolverse
dentro del proyecto: se rechazan rutas absolutas, `..` (`VALIDATION_ERROR`) y
symlinks que salgan del proyecto (`POLICY_ERROR`). Los hashes de assets entran
en `recipe_hash` y en `manifest_v2.asset_hashes`.

## Render farm

`render_farm` renderiza un rango inclusive `[start_frame, end_frame]` con
`ThreadPoolExecutor` sobre procesos compilados independientes (`workers` en
`1..CHERRY3D_MCP_MAX_WORKERS`), ordena los resultados canónicamente por índice
y reutiliza `encode_video` de `render_video`. Con `resume: true` (por defecto)
recupera frames válidos de `<project>/.cherry3d/cache/<recipe_hash>/farm/` tras
comprobar su `raw_sha256` y la receta; devuelve `farm` con `workers`,
`rendered_frames`, `reused_frames` y el mismo `video_sha256` que un render de un
solo worker.

Ejemplo:

```json
{"name": "render_farm", "arguments": {
  "project": "films/mi_video", "start_frame": 0, "end_frame": 239,
  "workers": 4, "format": "mp4", "resume": true
}}
```

## Puente GPU real (WebGL2 / WebGPU)

Cuando `film.json` (o un argumento `backend` de `preview_frame`,
`preview_storyboard`, `render_video` o `render_farm`) declara `webgl2` o
`webgpu` **y los assets GLB del proyecto son GLB 2.0 válidos**, el MCP no
ejecuta el binario CPU: lanza un arnés determinista de **Chrome headless real**
(`bench/browser/showcase-gpu.html?backend=webgl2|webgpu&frame=N&...`) sobre un
servidor HTTP local `127.0.0.1` que sirve únicamente el proyecto confinado y
los shaders de producción. Otros proyectos (incluidos los stubs de test)
mantienen el binario compilado sin cambios.

El arnés (`bench/browser/showcase-gpu.js`) usa los **hosts PBR reales**:

- **WebGL2**: `createGlHost` + `installPbr` + `attachGpuTimer` de
  `bench/browser/gl-host-bench.js`, con `GLSL_PBR_VS`/`GLSL_PBR_FS` y
  `GLSL_POST_VS`/`GLSL_POST_FS` extraídos literalmente de
  `pkg/cherry3d/host.web/gl/pbr.blood` (L8a), UBO `LightBlock` de 1040 B,
  shadow map de profundidad 1024², IBL `room` con cadena de mips y post AgX.
- **WebGPU**: `createWgpuHost` de `bench/browser/wgpu-host.js`, con
  `WGSL_PBR_VS`/`WGSL_PBR_FS`/`WGSL_SHADOW_VS` extraídos literalmente de
  `pkg/cherry3d/host.web.wgpu/pbr_wgsl.blood` (L8b), UBOs `frame`/`lights`/`env`/
  `shadow`/`skin`/`morph`, shadow CSM de 4 capas y cadena de post HDR.

Lee `film.json`, `assets/DamagedHelmet.glb` (5 mapas JPEG 2048²
albedo/normal/ORM/emisivo), `assets/Fox.glb` (24 huesos, clip `Walk`) y
`assets/studio_small_09_1k.hdr` (RGBE/RLE → cubemap 32² con mips → SH9 + LUT
BRDF) con un lector GLB 2.0 mínimo y decodificación de imágenes del navegador,
y reproduce la escena de `films/showcase/scene.blood`: pedestal de piedra con
anillo de latón, brasa emisiva, 3-point lighting + luz práctica, sombras PCF,
cámara de 5 planos, overlays de `film.json` y un único ACES. `pixel_blake3`
es BLAKE3 real sobre el RGBA8 de readback.

**Protocolo de frame**: el arnés devuelve por cada frame un JSON determinista
con `frame_index`, `time_s`, `width`, `height`, `pixel_blake3`, `raw_sha256`,
`lit_pixels`, `gpu_ms`, `adapter`, `gpu_error`, y escribe `image.png` y
`frame.rgba` en el directorio de caché de la receta. El MCP reutiliza
`encode_video_streaming` / `encode_video` para ensamblar MP4/WebM con el WAV
declarado, y `manifest_v2` etiqueta `backend`, `policy: gpu-perceptual`,
`adapter` y `gpu_error`.

Flags de Chrome por defecto (SwiftShader/Vulkan, verificados en esta máquina
con Chrome 159): `--headless=new --no-sandbox --disable-dev-shm-usage
--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader
--enable-unsafe-webgpu --enable-features=Vulkan`. Se pueden sustituir con
`CHERRY3D_MCP_CHROME` y `CHERRY3D_MCP_GPU_FLAGS`. Sin esos flags, Chrome devuelve
`--ozone-platform=wayland is not compatible with Vulkan` y no expone adaptador
WebGPU; el MCP registra `gpu_error` en lugar de inventar píxeles. Con
`--use-gl=angle --use-angle=gl --ignore-gpu-blocklist --enable-unsafe-webgpu
--enable-features=Vulkan` se usa ANGLE GL (Intel Iris Xe) y WebGPU sobre el
mismo adaptador.

**Seguridad del puente**: el perfil de Chrome se crea preferentemente en la
caché de la receta (fuera de `/tmp`, que en este entorno es un tmpfs de 7,7 GiB
compartido). Si `/tmp` se llena (`ENOSPC`), Chrome pierde su perfil y el POST
de resultados falla; antes esto se manifestaba como un timeout de 60 s por
frame y parecía un cuelgue determinista del driver. Ahora `GpuHarnessSession`
detecta la salida de Chrome y los errores de E/S del servidor HTTP, desbloquea
todos los frames pendientes con `gpu_error` tipado y lanza `RENDER_ERROR` sin
esperar el timeout; el arnés añade `webglcontextlost`, `device.lost`,
`window.onerror`/`unhandledrejection`, comprobación de valores no finitos en
cámara/luces/piel y timeouts `AbortController` en todos los `fetch`.

**Diferencias documentadas frente a `scene.blood` / CPU**: el conductor JS
replica la escena, pero no es bit-idéntico al rasterizador CPU: texturas
procedurales con ruido suave en lugar de `generate_pbr_set`, IBL `room` con
mips por caja en lugar de `prefilter_ggx_cube`+SH9 completos, skinning lineal
en WGSL frente a DQ en CPU, posición de la luz de mano aproximada, títulos
Canvas2D monospace en lugar de la fuente SDF 5×7 y cadena de post simplificada
en WebGPU. Por tanto PSNR/SSIM frente a los frames CPU de referencia **puede
quedar por debajo de los umbrales**; `verify_artifact` informa las métricas
reales y devuelve `ok: false` con la causa, nunca un `ok` inventado.

## Política de verificación

| Nivel | Backends | Comprobación |
|---|---|---|
| `bit-exact` | `cpu_raster`, `cpu_pt` (y `native-software` v1) | re-renderiza muestra o todos (`full`) y compara `pixel_blake3` + `raw_sha256`; además frames cacheados, EXR, vídeo, audio, póster, hoja de contactos y coherencia del manifiesto |
| `gpu-perceptual` | `webgl2`, `webgpu` | sin comparación byte a byte contra CPU: exige `lit_pixels > 0`, `gpu_error == null`, `adapter` declarado y PSNR ≥ 30 dB / SSIM ≥ 0,95 frente a `golden` o, si no se pasa, frente a frames CPU de referencia autodescubiertos con la **misma `recipe_hash` de escena** bajo `<project>/.cherry3d/cache/<hash>/` (solo lectura); sigue detectando manipulación de frames/vídeo/audio/manifiesto |

Ejemplos:

```json
{"name": "project_create", "arguments": {"name": "demo_pbr", "template": "pbr-showcase"}}
{"name": "project_assets", "arguments": {"project": "films/demo_pbr"}}
{"name": "preview_frame", "arguments": {"project": "films/demo_pbr", "frame": 12, "backend": "cpu_pt", "spp": 32}}
{"name": "render_video", "arguments": {"project": "films/demo_pbr", "format": "exr_sequence", "audio_codec": "aac"}}
{"name": "verify_artifact", "arguments": {"manifest": "films/demo_pbr/.cherry3d/cache/<hash>/manifest.json", "golden": "bench/goldens/pbr"}}
```

## Garantías

- **Un solo camino de render:** `preview_frame(t)` y el fotograma correspondiente
  del vídeo final ejecutan el mismo binario con `--frame i`; `pixel_blake3` es
  `std.hash.blake3` del RGBA8 del framebuffer y coincide en ambos cuando
  `comparable: true`.
- **Tiempo global:** `frame_index = 0..ceil(duration_s*fps)-1`,
  `time_s = frame_index / fps`. `shots` solo etiqueta/selecciona rangos.
- **Semilla y assets declarados:** `ctx.seed` y `ctx.film.assets`; los assets se
  resuelven dentro del proyecto y se hashean en la receta.
- **Política de determinismo:** la escena solo puede `provide { std.sys.Host }`;
  se rechazan `std.sys.*` restantes, `std.os`, `std.time`, `std.perf`, reloj,
  azar y red. `cherry3d.video` es la única excepción acotada de E/S en
  `pkg/cherry3d/*`.
- **Receta y caché:** `recipe_hash = sha256(JSON canónico)` de versiones,
  fuentes, assets, `film.json`, `backend`, `quality`, `samples_spp`, `post`,
  resolución y codificación; misma receta → mismo artefacto cacheado en
  `<project>/.cherry3d/cache/<recipe_hash>/`.
- **Límites duros del MCP:** 1920×1080, ≤900 fotogramas, timeouts de
  compilación/frame; `film.json` solo puede reducirlos. Los proyectos se crean
  bajo `<workspace>/films/<name>` para mantener las rutas y el confinamiento.

## Herramientas y recursos

Herramientas v1 (conservadas): `engine_info`, `project_create`,
`project_validate`, `preview_frame`, `preview_storyboard`, `render_video`,
`verify_artifact`.

Herramientas v2: `project_assets`, `render_farm`.

Recursos v1 (conservados): `cherry3d://docs/llms.txt`,
`cherry3d://docs/llms-full/<paquete>.md`, `cherry3d://mcp/film-schema`,
`cherry3d://mcp/examples/sample`.

Recursos v2: `cherry3d://mcp/capabilities` (backends, calidades, presets,
formatos y política de verificación) y `cherry3d://mcp/templates` (inventario de
plantillas con su `film.json`).

Errores estructurados (`isError: true`, `structuredContent`):
`VALIDATION_ERROR`, `COMPILE_ERROR`, `POLICY_ERROR`, `LIMIT_EXCEEDED`,
`RENDER_ERROR`, `ENCODE_ERROR`, `VERIFY_FAILED`, con `message`, `file`, `line`,
`hint` y, cuando aplica, `mismatches`.

## Invocación one-shot (`--call`) y fachada `stills`

Además del servidor stdio persistente, el entrypoint admite una llamada única
sin abrir Chrome salvo que la herramienta lo pida:

```sh
python3 tools/mcp/cherry3d_mcp.py --call engine_info
python3 tools/mcp/cherry3d_mcp.py --call preview_frame '{"project":"films/showcase","frame":0}' \
    --out-dir "$TMPDIR/stills"
```

`--call TOOL [JSON] [--out-dir DIR] [--json-only]` valida el nombre de la
herramienta y los campos contra `tools/list` (rechazo con exit 2 en stderr),
ejecuta `Server.tools_call` y cierra el servidor antes de salir. Escribe un
único JSON canónico en stdout con `{ok, engine, server_version, tool, result,
files:[{name,bytes,path?}]}`; los diagnósticos van a stderr. `--out-dir` vuelca
los blobs PNG (`image_0.png`, …); `--json-only` devuelve solo los metadatos sin
escribir ficheros. Un fallo de herramienta devuelve `{ok:false, error}` y
exit != 0.

`tools/cherry3d stills <project> --at f0,f180 [--out DIR] [--set k=v]...
[--width W --height H] [--json]` delega en ese puente invocando
`preview_frame` por cada entrada de `--at` (índices `f<N>` o segundos), calcula
`scale` a partir de `film.json` si se piden `--width`/`--height`, guarda
`<out>/f<N>.png` y emite `{frames:[{frame,time_s,path,pixel_blake3,raw_sha256}],
recipe_hash}` (o una línea por frame). `--dry-run` imprime el plan sin renderizar
y `--help` muestra las opciones; los errores del MCP se propagan con exit != 0.

## Código y pruebas

`tools/mcp/cherry3d_mcp.py` es un entrypoint fino que reexporta la superficie
pública de `tools/mcp/cherry3d_mcp_lib/`: constantes y configuración
(`constants.py`, `config.py`), helpers de imagen (`image.py`), política y
validación (`policy.py`, `film.py`), shaders de fuente única (`shaders.py`),
puente Chrome (`gpu_harness.py`), `Server` compuesto de mixins
(`server_core.py`, `server_{projects,video,encode,farm,verify,rpc}.py`),
transporte, CLI y `--call` (`cli.py`) y la fachada `stills`
(`cherry3d_stills.py`). Ni el protocolo ni las recetas cambian; para un
flujo JSON-RPC copiable de extremo a extremo, ver
[`skills/cherry3d/SKILL.md`](../skills/cherry3d/SKILL.md).

```sh
python3 -m unittest discover -s tools/mcp -p 'test_*.py' -v
```

Los tests cubren v1 y v2 con un harness stub del contrato `run_v2`, sin Chrome
real, y verifican el límite de tamaño de los módulos y los reexports del
entrypoint. El estado vigente del motor y las deudas abiertas están en
[`docs/state.md`](state.md).
