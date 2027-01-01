# Quickstart de agente · cherry3d (5 minutos)

Guía operativa para una sesión de IA sin contexto previo. Todo comando aquí
está verificado contra el estado **v0.1.0 (pre-release)**; «M28 · Release 1.0»
es un nombre de hito, no una release publicada. Demo:
<https://cherry3d-web.pages.dev/>.

## Qué es cherry3d, en 5 líneas

1. Biblioteca de gráficos 3D en tiempo real escrita en **Blood 0.0.30**, con
   paridad funcional con three.js r188 (330/330 familias cubiertas, 43 huecos).
2. Corre nativa en Linux/macOS y compilada a `wasm32-unknown-unknown` para
   navegador; sin GC ni asignaciones en el camino caliente.
3. 54 paquetes (incluido `films/showcase-pt`), **1698 tests**,
   51 presupuestos `B-*`, **83 códigos `C3D`**, 34 layouts, determinismo bit-exacto
   (timestep fijo, semilla fija, sin reloj real ni azar del sistema); estado
   vigente y deudas/derrotas medidas en [`state.md`](state.md).
4. Render CPU (`cpu_raster`, `cpu_pt`) y GPU real (`webgl2`, `webgpu`), con
   showcase PBR (`films/showcase`) y comparativa por píxeles frente a three.js.
5. Incluye un servidor MCP de vídeo v2 (`python3 tools/mcp/cherry3d_mcp.py`)
   para crear, previsualizar, renderizar y verificar vídeos por tu cuenta.

## Contexto mínimo (presupuesto de lectura)

| Orden | Fichero | Tamaño | Para qué |
|---|---|---|---|
| 1 | [`state.md`](state.md) | 681 líneas / 45,5 KiB | estado vigente (v0.1.0), actas de olas y deudas abiertas |
| 2 | [`../AGENTS.md`](../AGENTS.md) | 295 líneas / 14,7 KiB | mapa, convenciones duras, comandos exactos |
| 3 | [`../skills/cherry3d/SKILL.md`](../skills/cherry3d/SKILL.md) | 242 líneas / 13,0 KiB | skill operativa: paquetes, CLI `tools/cherry3d`, flujo JSON-RPC del MCP, pitfalls |
| 4 | [`llms.txt`](llms.txt) | 229 líneas / 26,0 KiB (techo 32 KiB) | índice generado de 62 paquetes y comandos |
| 5 | `AGENTS.md` del paquete/proyecto que toques | ≤ 200 líneas | API, invariantes y cómo probar |
| 6 | [`ai-recipes.md`](ai-recipes.md), [`mcp.md`](mcp.md) | bajo demanda | recetas verificadas y contrato del MCP |

La API pública con firmas exactas y doc comments está en
`docs/llms-full/<paquete>.md`. **`docs/llms*` y `docs/packages.md` son
generados: no los edites a mano.**

## Árbol de decisión

```text
¿Qué quieres hacer?
├─ Tocar el motor (feature / bug / test / budget / golden)
│   → § "Tocar código" + recetas 1–7 de docs/ai-recipes.md
├─ Descubrir una API o inspeccionar PNG/vídeo sin renders
│   → § "CLI de agente" (`tools/cherry3d`) + receta 12 de docs/ai-recipes.md
├─ Hacer o verificar un vídeo
│   → § "Vídeo por MCP" + recetas 8–11 de docs/ai-recipes.md
└─ Medir paridad / rendimiento
    → tools/parity/check.sh, tools/check-budgets.sh, bench/comparison-threejs.md
```

## Comandos copiables

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood --version                        # blood 0.0.30 (#b47e811c, store vintage #0a10e4f8)
blood pkg fetch                        # primera vez: dependencias de package.lock
blood check                            # typecheck y ownership
blood test                             # toda la suite
blood test pkg/cherry3d/core -k arena   # un paquete, un filtro
blood lint                             # 0 findings en código propio
blood run data_smoke.main              # 0 si recursos/geometría/cámara/luz OK
blood run geometry_gallery.main        # 0 si todos los builders OK
```

Puertas locales (los disparadores automáticos de GitHub Actions están desactivados):

```sh
tools/ai-gates.sh no-gpu        # goldens --dev/--release/--guard + check-docs + test + no-mutable-globals
tools/check-docs.sh             # C3D, ///, contexto, docs generadas, cifras y comandos
tools/check-context.sh          # presupuestos de líneas/bytes de contexto
tools/check-doc-commands.sh AGENTS.md skills/cherry3d/SKILL.md docs/llms.txt docs/ai-recipes.md docs/agent-quickstart.md
tools/parity/check.sh           # 330 familias (71/92/109/58), 43 huecos
tools/check-structure.sh        # ≤750 LOC, ≤25 .blood/directorio, tests sin pub
tools/check-lexicon.sh          # canon de docs/GLOSSARY.md y docs/style.md
tools/check-dag.sh              # capas 0..4 en tools/layers.tsv
tools/check-copy-notices.sh     # trazabilidad MIT de cabeceras adaptadas
tools/check-perf-log.sh         # esquema de bench/perf-log.jsonl
tools/pictures.sh --check       # diff de los 19 goldens PNG
tools/ci.sh native              # carril completo nativo
tools/ci.sh wasm                # builds wasm + size-check.sh
```

CLI de agente (`tools/cherry3d`, ver `examples/native-cli/AGENTS.md`):
`catalog` busca en `docs/catalog.tsv` (4186 entradas), `params`/`verify`
inspeccionan y precomprueban una película sin renderizar, `pick`/`measure`
operan sobre PNG, `stills`/`proof`/`qa` cubren frames y vídeo decodificado:

```sh
tools/cherry3d catalog "shadow" --json --limit 3
tools/cherry3d params films/showcase --json --set ssaa=1
tools/cherry3d verify films/showcase --json
tools/cherry3d pick examples/native-cli/fixtures/pick_2x2.png 0,0 --json
```

Las 8 subórdenes de `tools/ai-gates.sh` (`check lint test goldens size bench
docs no-gpu`) están cableadas. El carril wasm es **solo compilación**:
`blood test` de 0.0.30 no acepta `--target` (Q-12).

## Tocar código: flujo mínimo

1. `blood map --sig pkg/cherry3d/<paquete>`, `blood show --sig <sym>`,
   `blood show --docs <sym>`, `blood guide std`: **no inventes APIs de `std`**.
2. Escribe el test que falla (RED) en `*_tests.blood` del paquete dueño;
   `blood test pkg/cherry3d/<paquete> -k <filtro>` y comprueba que falla por la
   razón correcta.
3. Cambio mínimo (GREEN). Todo item `pub` lleva `///`; layout congelado lleva
   `std.mem.size_of`; error nuevo lleva código `C3D` registrado en
   `docs/errors.md`.
4. `tools/ai-gates.sh no-gpu` en verde y un commit por tarea.

Reglas duras: sin globales mutables en el núcleo (`tools/no-mutable-globals.sh`),
`cherry3d.core` solo nombra `std`, FFI/`std.sys`/`ui` solo en `host/*`,
`bindings/*`, `loaders.io`, `cherry3d.video` (excepción acotada) y apps;
`spikes` y `testing` son test-only. Código en inglés, prosa en español.

## Vídeo por MCP

Servidor: `python3 tools/mcp/cherry3d_mcp.py` (Python 3 stdlib, **stdio JSON-RPC
2.0 en líneas**; ver [`mcp.md`](mcp.md) y el README en tools/mcp). Config de
cliente: `{"mcpServers": {"cherry3d": {"command": "python3", "args": ["tools/mcp/cherry3d_mcp.py"], "env": {"CHERRY3D_MCP_WORKSPACE": "/ruta/a/cherry3d"}}}}`.

Herramientas: `engine_info`, `project_create`, `project_validate`,
`project_assets`, `preview_frame`, `preview_storyboard`, `render_video`,
`render_farm`, `verify_artifact`.

Ejemplo mínimo de `film.json` (el de `tools/mcp/sample-film`, verificado):

```json
{
  "title": "cherry3d MCP minimal sample film (320x180, 24 fps, 1.0 s)",
  "width": 320,
  "height": 180,
  "fps": 24,
  "duration_s": 1.0,
  "shots": [
    { "id": "opening", "start_s": 0.0, "end_s": 0.5 },
    { "id": "finale", "start_s": 0.5, "end_s": 1.0 }
  ],
  "poster_time_s": 0.75,
  "assets": [],
  "seed": 45523
}
```

Claves v2 opcionales: `quality` (`draft|preview|final|film`), `backend`
(`cpu_raster|cpu_pt|webgl2|webgpu`), `post` (`neutral|cinematic|neon|night`),
`samples_spp`, `environment`, `assets`, `overlays`, `audio`, `exr`, `audio_out`.
`scene.blood` solo puede `provide { std.sys.Host }` y llamar a
`cherry3d.video.run` / `run_v2`: sin reloj, azar, red ni E/S directa.

**Petición/respuesta real por stdio** (`project_validate` sobre el proyecto de
muestra; una línea JSON por entrada, una por salida):

```sh
python3 - <<'PY'
import json, subprocess, sys
req = {"jsonrpc": "2.0", "id": 1, "method": "tools/call",
       "params": {"name": "project_validate",
                  "arguments": {"project": "tools/mcp/sample-film"}}}
p = subprocess.run([sys.executable, "tools/mcp/cherry3d_mcp.py"],
                   input=json.dumps(req) + "\n", text=True, capture_output=True, check=True)
res = json.loads(p.stdout)["result"]["structuredContent"]
print(res["ok"], res["recipe_hash"], res["settings_v2"]["policy"])
PY
```

Respuesta verificada (`structuredContent`, resumida a las claves impresas):
`True b87725609a62c666dcc7465f8c3a10cedf152ddfd29581d376d49f9eabe91eed bit-exact`
(además incluye `frame_count: 24`, `fps: 24`, `resolution`, `binary`,
`asset_hashes` y `estimated_cost`).

Render y verificación de un vídeo corto, también verificados:

```sh
python3 - <<'PY'
import json, subprocess, sys
def mcp(name, arguments=None):
    req = {"jsonrpc": "2.0", "id": 1, "method": "tools/call",
           "params": {"name": name, "arguments": arguments or {}}}
    p = subprocess.run([sys.executable, "tools/mcp/cherry3d_mcp.py"],
                       input=json.dumps(req) + "\n", text=True,
                       capture_output=True, check=True)
    return json.loads(p.stdout)["result"]["structuredContent"]
r = mcp("render_video", {"project": "tools/mcp/sample-film", "format": "mp4"})
print(r["video_sha256"], r["policy"])
print(mcp("verify_artifact", {"manifest": r["manifest_path"]})["ok"])
PY
```

`render_video` devuelve `video_sha256`, `manifest_path`, `policy: "bit-exact"`;
`verify_artifact` devuelve `ok: true` con `checked_frames: [0, 12, 23]` y
`mismatches: []`. Comprueba el MP4 con `ffprobe -v error -select_streams v:0
-show_entries stream=codec_name,width,height,r_frame_rate,nb_frames -of
default=noprint_wrappers=1 <video_path>` (en el ejemplo: `h264`, 320×180,
24/1, 24 frames).

## Política de verificación

| Backend | Política | Criterio |
|---|---|---|
| `cpu_raster`, `cpu_pt` | `bit-exact` | re-renderiza muestra/`full` y compara `pixel_blake3` + `raw_sha256`; `preview_frame` con `scale=1` y sin overrides da hashes idénticos (`comparable: true`) |
| `webgl2`, `webgpu` | `gpu-perceptual` | `lit_pixels > 0`, sin `gpu_error`, `adapter` declarado y PSNR ≥ 30 dB / SSIM ≥ 0,95 vs golden o referencia CPU de la misma `recipe_hash`; CPU↔GPU **no** son bit-idénticos |

Referencia PBR: `films/showcase` (DamagedHelmet/Fox/HDRI, 30 s, 900 frames);
`python3 films/showcase/generate_assets.py --no-net` verifica los hashes locales
y `render_farm` renderiza por lotes en streaming. Codecs C++ opcionales:
`tools/fetch-codecs.sh` (Draco sin enlazar → `C3D-0063`).

## Errores comunes y arreglo

| Error | Arreglo |
|---|---|
| `blood: command not found` | `export PATH="$HOME/.blood/bin:$PATH"` (toolchain pinneada 0.0.30) |
| `unknown blood command` / script faltante | `blood map --help`, `blood test --help`, `tools/check-doc-commands.sh ...` |
| `unbound_name` / API inventada de `std` | `blood guide std`, `blood map --sig <path>` antes de escribir |
| `tools/gen-docs.sh --check` falla | Docs generadas desactualizadas: `tools/gen-docs.sh --write`; nunca las edites a mano |
| Golden o presupuesto rojo | Mira el diff/medición; regresión → código, cambio correcto → regenerar con acta en `bench/calibration.md`; jamás subas tolerancia |
| `ENOSPC` o timeout de 60 s/frame en GPU | `/tmp` es tmpfs (~7,7 GiB): `TMPDIR=/tmp/opencode`, `CHERRY3D_CODEC_DIR=/tmp/opencode/codecs`, `CHERRY3D_MCP_WORKSPACE` fuera de `/tmp` |
| Chrome sin adaptador WebGPU | Ajusta `CHERRY3D_MCP_GPU_FLAGS` según `docs/mcp.md` (SwiftShader/Vulkan o ANGLE GL real); sin adaptador el MCP reporta `gpu_error` |
| `verify_artifact`: `pass project or a manifest under…` | Pasa `project` junto a `manifest_path` (relativo al workspace) |
| `preview_frame` no coincide con el vídeo | `comparable: false` por `scale ≠ 1`, backend GPU o overrides |

## Siguiente lectura

[`AGENTS.md`](../AGENTS.md) · [`SKILL.md`](../skills/cherry3d/SKILL.md) ·
[`ai-recipes.md`](ai-recipes.md) · [`mcp.md`](mcp.md) ·
[`../tools/mcp/README.md`](../tools/mcp/README.md) ·
[`../README.md`](../README.md)
