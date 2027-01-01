---
name: cherry3d
description: Trabajar en cherry3d (biblioteca de gráficos 3D en Blood 0.0.30, v0.1.0 pre-release, 54 paquetes, wasm y nativa). Úsala para localizar paquetes y símbolos, escribir código con TDD, añadir tests/budgets/goldens, crear y verificar vídeos con el MCP v2, y verificar con las puertas locales.
---

# cherry3d · skill de agente

Estado vigente: **v0.1.0 (pre-release)** («M28 · Release 1.0» es el nombre de un
hito, no una release publicada), 54 paquetes (incluido `films/showcase-pt`),
**1698 tests**, 51 presupuestos `B-*`, **83 códigos `C3D`**, 330/330 familias de
paridad con three.js r188 (43 huecos), deudas y derrotas medidas en
[`docs/state.md`](../../docs/state.md). Demo: <https://cherry3d-web.pages.dev/>.
Toolchain **Blood 0.0.30** pinneada (`workspace.blood`), en `~/.blood/bin/blood`
(no está en `PATH`). Arranca siempre con `export PATH="$HOME/.blood/bin:$PATH"`.

## Cuándo usarla

- Vas a tocar código, tests, docs o presupuestos del repo.
- Creas, previsualizas, renderizas o verificas un vídeo (`films/*`, MCP v2).
- Necesitas localizar una API real o verificar un cambio sin GPU.

## Contexto mínimo y mapa por tarea

Lee `AGENTS.md` (raíz), [`docs/state.md`](../../docs/state.md) (estado vigente) y
el `AGENTS.md` del paquete/proyecto que tocas. `docs/llms.txt` es el índice
generado; `docs/llms-full/<paquete>.md` tiene la API pública con firmas y doc
comments. Guía rápida: `../../docs/agent-quickstart.md`.

| Quieres… | Va en… |
|---|---|
| handles, arenas, errores | `cherry3d.core` |
| grafo, cámara, luces | `cherry3d.scene` |
| geometría, materiales, recursos | `cherry3d.geometry`, `cherry3d.material`, `cherry3d.resource` |
| render determinista, CPU/PT, post, GPU | `cherry3d.render`, `render.cpu`, `render.pt`, `render.gpu`, `render.post` |
| shaders y variantes | `cherry3d.shader` |
| glTF 2.0, GLB, OBJ/PLY/STL/FBX/USD, texturas | `cherry3d.loaders.gltf`, `loaders.formats`, `loaders.textures`, `loaders.io`, `cherry3d.assets` |
| animación, IK, controles, pick, física | `cherry3d.animation`, `cherry3d.controls`, `cherry3d.pick`, `cherry3d.physics` |
| WebGL2 / WebGPU / audio / DOM / XR / nativo | `cherry3d.host.web.gl`, `host.web.wgpu`, `host.web.*`, `host.native` |
| vídeo, arnés y escenas de showcase | `cherry3d.video`, `films/showcase`, plantillas `minimal`/`pbr-showcase`/`character` |
| tests, goldens, presupuestos | `cherry3d.testing` (test-only), `bench/*`, `pkg/cherry3d/spikes` (test-only) |
| codecs Draco / BasisU | `bindings.draco`, `bindings.basisu` (FFI opcional) |

## Descubrimiento de API (nunca inventes `std`)

```sh
blood map --sig pkg/cherry3d/core          # firmas de un path o glob
blood show --sig cherry3d.core.Arena       # una firma concreta
blood show --docs cherry3d.core.Arena      # doc comment y miembros
blood guide std                           # la std real de 0.0.30
blood --version                           # blood 0.0.30
```

`blood check` (typecheck + ownership), `blood test`, `blood test pkg/cherry3d/core -k arena`,
`blood lint`. El carril wasm es **solo compilación**: `blood test` de 0.0.30 no
acepta `--target` y no hay runtime wasm (Q-12).

## Flujo TDD y puertas

1. Test que falla (RED) en `*_tests.blood` del paquete dueño; nombre
   `test "<área>: qué fija el test"`, `assert` de la propiedad y caso negativo.
2. Cambio mínimo (GREEN). Todo item `pub` lleva `///`; layouts congelados se
   verifican con `std.mem.size_of`; error nuevo → variante + `c3d_id` + fila en
   `docs/errors.md`.
3. Verificación local:

```sh
blood check
blood test pkg/cherry3d/<paquete> -k <filtro>
tools/ai-gates.sh no-gpu        # goldens --dev/--release/--guard, check-docs, test, no-mutable-globals
tools/check-docs.sh             # C3D, ///, contexto, docs generadas, cifras y comandos
```

Las 8 subórdenes de `tools/ai-gates.sh` están cableadas (`check lint test goldens
size bench docs no-gpu`); las que no proceden no se omiten. Los disparadores
automáticos de GitHub Actions están desactivados: los carriles completos se
ejecutan en local con `tools/ci.sh native` (check, tests, lint, paridad, goldens,
budgets, MCP) y `tools/ci.sh wasm` (builds + `tools/size-check.sh`). Para paridad
y presupuestos:
`tools/parity/check.sh`, `tools/check-budgets.sh`, `tools/gen-docs.sh --check`.
Gates de disciplina en `tools/ai-gates.sh docs`/`goldens`:
`tools/check-structure.sh`, `tools/check-lexicon.sh`, `tools/check-dag.sh`,
`tools/check-copy-notices.sh`, `tools/check-perf-log.sh` y
`tools/pictures.sh --check` (canon en `docs/GLOSSARY.md` y `docs/style.md`;
ratchets solo decrecientes en los allowlists de estructura y léxico).

## CLI de agente (`tools/cherry3d`)

Entry point único desde cualquier subdirectorio; delega en `native_cli.main`
y `stills` en el puente one-shot del MCP (`docs/mcp.md`). Referencia completa:
`examples/native-cli/AGENTS.md`.

```sh
tools/cherry3d help
tools/cherry3d info --json
tools/cherry3d catalog "shadow" --json --limit 3   # 4186 entradas de docs/catalog.tsv
tools/cherry3d params films/showcase --json --set ssaa=1
tools/cherry3d verify films/showcase --json         # esquema, assets y plan_v2, sin renderizar
tools/cherry3d pick examples/native-cli/fixtures/pick_2x2.png 0,0 --json
tools/cherry3d measure a.png b.png --json           # PSNR/SSIM/max_abs_diff
tools/cherry3d stills tools/mcp/sample-film --at f0,f1 --json
tools/cherry3d proof <video> --json                 # SHA-256 del vídeo decodificado
tools/cherry3d qa <video> --json                    # flash/loop/clipping
```

`docs/catalog.tsv` se genera con `tools/gen-catalog.sh --write` desde
`docs/llms-full/*.md` y `docs/ai-recipes.md`; `tools/check-docs.sh` exige
frescura. Toda optimización de rendimiento añade una línea a
`bench/perf-log.jsonl` (esquema en `docs/performance.md`, validada por
`tools/check-perf-log.sh`); nunca se reescribe una entrada ni se sube un techo
sin acta en `bench/calibration.md`.

## Vídeo y MCP v2

Servidor: `python3 tools/mcp/cherry3d_mcp.py` (Python 3 stdlib, stdio JSON-RPC
por líneas; config de cliente y contrato completo en `docs/mcp.md`, README en
tools/mcp). Sin `pip`.

Herramientas (9): `engine_info`, `project_create` (`minimal|pbr-showcase|character`),
`project_validate`, `project_assets`, `preview_frame`, `preview_storyboard`,
`render_video`, `render_farm`, `verify_artifact`. Recursos:
`cherry3d://mcp/capabilities`, `cherry3d://mcp/templates`, `cherry3d://docs/llms.txt`.

- `film.json` v1 obligatorio: `title`, `width`, `height`, `fps`, `duration_s`,
  `shots`, `poster_time_s`, `seed`. v2 opcional: `quality` (`draft|preview|final|film`),
  `backend`, `post`, `samples_spp`, `environment`, `assets`, `overlays`, `audio`,
  `exr`, `audio_out`. `scene.blood` solo puede `provide { std.sys.Host }` y llama
  a `cherry3d.video.run` / `run_v2`; sin reloj, azar, red ni E/S directa.
- **Backends:** `cpu_raster`, `cpu_pt`, `webgl2`, `webgpu`.
  **Política:** `bit-exact` en CPU (`pixel_blake3` + `raw_sha256` idénticos;
  `preview_frame` con `scale=1` y sin overrides da `comparable: true`);
  `gpu-perceptual` en GPU (`lit_pixels > 0`, sin `gpu_error`, `adapter` declarado,
  PSNR ≥ 30 dB / SSIM ≥ 0,95 frente a golden o referencia CPU de la misma receta).
- Salida: MP4/WebM/PNG/EXR + WAV, póster, contact sheet y `manifest_v2` en
  `<project>/.cherry3d/cache/<recipe_hash>/`; `verify_artifact` aplica la política.
- Referencia PBR real: `films/showcase` (`DamagedHelmet.glb`, `Fox.glb`, HDRI
  `studio_small_09_1k.hdr`, 30 s · 900 frames). Reproducir con
  `python3 films/showcase/generate_assets.py --no-net` y `render_farm` (streaming).

### Flujo JSON-RPC copiable (stdio, una línea por mensaje)

El servidor habla JSON-RPC 2.0 por líneas en stdin/stdout; la respuesta a una
llamada de herramienta trae el payload JSON en `result.structuredContent` y los
PNG en `result.content` (`type: image`). Secuencia completa:
`initialize → tools/call engine_info → project_create → (editar scene.blood /
film.json) → project_validate → preview_frame → render_farm → verify_artifact`.

```python
import json, subprocess, sys

p = subprocess.Popen(
    [sys.executable, "tools/mcp/cherry3d_mcp.py"],
    stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, bufsize=1,
)
i = 0
def rpc(method, params=None):
    global i
    i += 1
    p.stdin.write(json.dumps({"jsonrpc": "2.0", "id": i, "method": method,
                              "params": params or {}}) + "\n")
    p.stdin.flush()
    resp = json.loads(p.stdout.readline())
    if "error" in resp:
        raise RuntimeError(resp["error"])
    return resp.get("result", {})

def tool(name, **args):
    res = rpc("tools/call", {"name": name, "arguments": args})
    if res.get("isError"):
        raise RuntimeError(res["structuredContent"])
    return res["structuredContent"]

print(rpc("initialize", {"protocolVersion": "2025-03-26"})["serverInfo"])
print(tool("engine_info")["capabilities_v2"]["version"])
proj = tool("project_create", {"name": "demo_agente", "template": "minimal"})["project"]
# Edita films/demo_agente/scene.blood y film.json antes de validar.
print(tool("project_validate", project=proj)["ok"])
shot = tool("preview_frame", project=proj, frame=0, scale=1)
print(shot["pixel_blake3"], shot["comparable"])
farm = tool("render_farm", project=proj, start_frame=0, end_frame=23,
            workers=2, format="mp4")
print(tool("verify_artifact", manifest=farm["manifest_path"], full=True)["ok"])
p.stdin.close(); p.wait()
```

Nota: `project_create` usa `CHERRY3D_MCP_WORKSPACE` (por defecto el cwd); en
`render_farm` el rango es inclusivo y `manifest_path` es relativo al workspace o
absoluto bajo `<project>/.cherry3d/cache/<recipe_hash>/`. Para un render corto de
un solo proceso usa `render_video` en lugar de `render_farm`.

## Assets y codecs

Assets declarados en `film.json`, confinados al proyecto (sin `..`, sin rutas
absolutas ni symlinks que escapen); se hashean en `recipe_hash`. Codecs C++
opcionales para `bindings.draco` y `bindings.basisu`: `tools/fetch-codecs.sh`
(descarga fijada por SHA-256 a `/tmp/opencode/codecs` o `CHERRY3D_CODEC_DIR`;
sin enlazar Draco → `C3D-0063`).

## Reglas duras

- **Determinismo:** timestep fijo (`time_s = frame_index / fps`), semilla fija,
  reloj virtual, MSAA y pipeline sRGB fijos; sin fast-math ni FMA; RNG sembrado.
- **Sin globales mutables ni singletons** en el núcleo (`tools/no-mutable-globals.sh`).
- **Frontera:** `cherry3d.core` solo nombra `std`; FFI/`std.sys`/`ui` solo en
  `host/*`, `bindings/*`, `loaders.io`, `cherry3d.video` (excepción acotada) y apps.
  `spikes` y `testing` son test-only, nunca entran en un bundle de producción.
- **Unidades:** bytes brotli (wasm), MiB (nativo/memoria), ms (tiempo), cuentas.
  Presupuesto sin unidad no entra. `provisional` → `calibrado` → `congelado`;
  cambiar techo/estado exige medición y acta en `bench/calibration.md`.
- **Layouts congelados:** `Handle` 8 B, `StrId` 8 B, `CoreError` ≤ 24 B,
  `Frame`/`EncodedFrame`/`Submitted` 8 B, `Viewport`/`ReadRect` 16 B,
  `ClearValue` 20 B, overhead de `Framebuffer` 64 B.
- **Naming:** ficheros/funciones `snake_case`, tipos `UpperCamel`, tests
  `*_tests.blood`, paquetes `cherry3d.*`, apps `kebab-case`; código en inglés,
  prosa en español. Un commit por tarea.
- **`docs/llms.txt`, `docs/llms-full.txt` y `docs/llms-full/*.md` son generados**:
  no se editan a mano; regenera con `tools/gen-docs.sh --write`.

## Límites conocidos (medidos en v0.1.0)

- 50 000 objetos en WebGPU GPU-driven: 4,2 ms frente a 1,1 ms de three.js r188
  WebGPURenderer (~3,8× más lento; camino CPU de cherry3d en WebGPU: 3,8 ms).
- TAA estático detrás de three.js por la diferencia del PBR base; SSAO gana
  en 8/9 vistas frente al AO por trazado independiente.
- Carga fría de FlightHelmet (Draco/KTX2): 1032,10 vs 981,00 ms de r188 (1,05×).
- Última build no probada en iPhone; giro del dispositivo no probado.

## Pitfalls frecuentes

| Síntoma | Causa y arreglo |
|---|---|
| `unknown blood command`, script faltante | Comprueba la ayuda del verbo (`blood map --help`, `blood test --help`) y `tools/check-doc-commands.sh`; no escribas comandos a ojo |
| `unbound_name` o API de `std` que no existe | `blood guide std` / `blood map --sig` antes de usarla |
| `tools/gen-docs.sh --check` falla | Editaste o no regeneraste las docs generadas; usa `--write` |
| `ENOSPC` / timeout de 60 s por frame en GPU | `/tmp` es tmpfs (~7,7 GiB): usa `CHERRY3D_MCP_WORKSPACE`, `TMPDIR=/tmp/opencode` o `CHERRY3D_CODEC_DIR` fuera de `/tmp` |
| Chrome sin adaptador WebGPU (`--ozone-platform=wayland is not compatible with Vulkan`) | Usa los flags SwiftShader/Vulkan de `docs/mcp.md` o `CHERRY3D_MCP_GPU_FLAGS` con `--use-angle=gl --ignore-gpu-blocklist` para GPU real |
| `preview_frame` no coincide con el manifiesto | `comparable: false` (scale ≠ 1, backend GPU o overrides); usa `scale=1` y backend `cpu_raster`/`cpu_pt` |
| `verify_artifact`: `pass project or a manifest under…` | Pasa `project` y la ruta `manifest_path` devuelta por `render_video`, relativa al workspace |
| Golden rojo | Mira `max_delta`/`affected`; regresión → arregla código; cambio correcto → regenera golden, nunca subas tolerancia |

## Qué NO hacer

- No edites `docs/llms*`, `docs/packages.md`, `docs/parity-inventory.md` ni
  el acta `ai-eval.sha256` a mano (generados / congelados).
- No subas tolerancias ni toques comparadores para pasar un golden o un budget.
- No uses reloj real, aleatoriedad del sistema ni E/S directa en `scene.blood`.
- No añadas `std.sys` ni FFI al núcleo, ni refactors oportunistas fuera de alcance.
- No asumas paridad byte a byte CPU↔GPU: GPU usa `gpu-perceptual`.

## Dónde leer

`AGENTS.md` · `docs/agent-quickstart.md` · `docs/ai-recipes.md` · `docs/mcp.md` ·
`docs/errors.md` · `docs/determinism.md` · `docs/gpu-contract.md` ·
`docs/performance.md` · `docs/parity-inventory.md` · `bench/comparison-threejs.md` ·
`docs/superpowers/plans/2026-12-23-cherry3d-roadmap.md`
