# Ola 15 · CLI de agente, catálogo y gates de ingeniería — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dar a cherry3d una CLI agente-first (`tools/cherry3d`) con catálogo, params/overrides, pick/measure/verify/qa/proof, y puertas de estructura, lexicon, DAG, copias MIT, goldens aprobables y bitácora de rendimiento, tomando lo mejor de Bloodshot sin perder wasm/ligereza.

**Architecture:** La CLI nativa vive en el ejemplo ya existente `native_cli` (sin paquete nuevo ni cambio de conteos); `tools/cherry3d` es un wrapper fino que ejecuta `blood run --release native_cli.main -- ...` y delega `stills` al puente one-shot del MCP Python (hasta su migración en Fase 3). Los subcomandos puros (catálogo, params, verify, pick, measure, qa, proof) son Blood y se testean sin GPU. Los gates nuevos son scripts shell con autotest y allowlist ratchet; se integran en `tools/ai-gates.sh docs/check`.

**Tech Stack:** Blood 0.0.23, `native_cli` (Blood nativo), `cherry3d.video`/`loaders.gltf`/`loaders.textures`/`render.cpu`, MCP Python existente, shell POSIX, `ffmpeg`/`ffprobe`.

**Spec:** `docs/history/superpowers/specs/2026-12-26-bloodshot-adoption.md`

## Global Constraints

- Toolchain Blood `0.0.23` pinneada; `export PATH="$HOME/.blood/bin:$PATH"`.
- Base no regresiva: 1466 tests, goldens 19/19 ×3, MCP 46/46, 328/328 paridad, 51 presupuestos, C9 v9, hashes del render CPU v9 `c458aa20…`/`ccaa6ee8…` y `docs/llms.txt` ≤26 KiB.
- Código adaptado de Bloodshot (`6d06c60`, MIT): cabecera `// Adapted from bloodshot <ruta> (MIT, Anomaly, commit 6d06c60)` + entrada en `THIRD-PARTY-NOTICES.md`; `tools/check-copy-notices.sh` debe pasarlo.
- `core`/`scene` sin FFI/I/O; `pkg/cherry3d/*` compila para wasm o queda fuera del bundle; nada de globales mutables (`tools/no-mutable-globals.sh`).
- Todo `pub` con doc comment `///`; errores nuevos `C3D-XXXX` registrados en `docs/errors.md`; naming `bloodshot`-style sin `*_tests_*.blood`, sin `pub` en tests.
- TDD: test RED → run → implementar → GREEN → commit. Sin capturas durante coding; solo al final ≤1–2 frames y ≤1–2 lecturas de imagen.
- No bajar techos congelados ni tolerancias/goldens sin acta; no falsear `ok`; no tocar `docs/ai-eval.md` ni `tools/ai-eval.sha256`.

## Review Focus

- **Rutas/workspace**: la CLI invocada desde otro cwd debe resolver la raíz del workspace (no asumir `.`) y reportar error tipado si no está dentro del repo.
- **JSON estable**: `--json` nunca mezcla logs de `blood`/warnings en stdout; los diagnósticos van a stderr y el exit code es 0/2/3 predecible.
- **Overrides `--set`**: no deben escribir en `film.json` ni cambiar la receta del proyecto; prioridad `quality → preset → film.json → CLI/MCP` ya definida.
- **Catálogo stale**: un doc comment nuevo sin regenerar `docs/catalog.tsv` debe hacer fallar `tools/check-docs.sh`, no servir datos viejos.
- **Privacidad de tests**: los subcomandos no deben ejecutar Chrome/GPU ni un render completo por defecto (máximo un frame pequeño en fixture).

---

### Task A1: Licencia, procedencia y gate de copias

**Files:**
- Create: `THIRD-PARTY-NOTICES.md`
- Create: `tools/check-copy-notices.sh`
- Modify: `tools/ai-gates.sh` (añadirlo a la puerta `docs`)
- Test: `tools/tests/check_copy_notices_test.sh` (script shell autónomo con fixture temporal)

**Interfaces:**
- Consumes: nada.
- Produces: `tools/check-copy-notices.sh` → exit 0 si toda línea `Adapted from bloodshot <ruta>` en `pkg/|examples/|bench/|tools/` tiene fila `<ruta>` en `THIRD-PARTY-NOTICES.md` y el texto MIT de Anomaly está presente.

- [ ] **Step 1: Escribir el test shell que falla** con un fichero temporal que contiene `// Adapted from bloodshot src/x.blood (MIT, Anomaly, commit 6d06c60)` sin fila en notices; el script debe salir 1 y nombrar fichero+ruta.
- [ ] **Step 2: Ejecutar** `sh tools/tests/check_copy_notices_test.sh` y ver FAIL (script inexistente).
- [ ] **Step 3: Crear `THIRD-PARTY-NOTICES.md`** con la licencia MIT de Bloodshot (`Copyright (c) 2026 Anomaly`) y tabla vacía de momento; crear `tools/check-copy-notices.sh` (POSIX sh, `grep -RIn 'Adapted from bloodshot'` sobre `pkg examples bench tools`, extrae ruta y comprueba `grep -Fq "<ruta>" THIRD-PARTY-NOTICES.md`; ignora `*.md`). Añadirlo en `tools/ai-gates.sh docs` y actualizar `docs/history/superpowers/specs/2026-12-26-bloodshot-adoption.md` solo si hace falta.
- [ ] **Step 4: Ejecutar** `sh tools/tests/check_copy_notices_test.sh` y `tools/check-copy-notices.sh` → PASS (0 copias aún, exit 0); `tools/ai-gates.sh docs --json` → pass.
- [ ] **Step 5: Commit** `chore(legal): add bloodshot MIT notice and copy-provenance gate`.

### Task A2: Wrapper `tools/cherry3d` y CLI nativa (help/info)

**Files:**
- Modify: `examples/native-cli/main.blood` (dispatch de subcomandos)
- Create: `examples/native-cli/cli_args.blood` (parseo posicional/flags, errores)
- Create: `examples/native-cli/cli_tests.blood`
- Create: `tools/cherry3d` (ejecutable POSIX sh)
- Modify: `examples/native-cli/package.blood` (deps `cherry3d.video`, `cherry3d.loaders.gltf`, `cherry3d.loaders.textures`, `cherry3d.render`, `cherry3d.scene`)
- Modify: `examples/native-cli/AGENTS.md`

**Interfaces:**
- Consumes: `native_cli.main() -> u8` actual.
- Produces: `pub fn dispatch(argv: [str], out: str) -> u8` en `native_cli.cli_args` (o `run` con `needs Stdio`); subcomandos `help`, `info`; `info --json` devuelve `{toolchain, workspace, version, commands: ["catalog","params","verify","pick","measure","stills","qa","proof"]}`; `tools/cherry3d <cmd> [args...]` ejecuta `blood run --release native_cli.main -- "$@"` (o `CHERRY3D_BIN` si está definido) y devuelve su exit code.

- [ ] **Step 1: Test RED** en `cli_tests.blood`: `info --json` contiene las claves `toolchain` y `commands`; subcomando desconocido devuelve exit 2 y mensaje en stderr.
- [ ] **Step 2: Run** `blood test examples/native-cli -k cli` → FAIL (dispatch no existe).
- [ ] **Step 3: Implementar** `cli_args.blood` (sin `fails`/alloc caliente; parseo simple), adaptar `main.blood` para `needs { std.sys.Fs, std.sys.Stdio, std.sys.Env, std.sys.Process }` (o los que exija Blood) y escribir `tools/cherry3d` con `set -eu`, resolución de `ROOT`, `export PATH="$HOME/.blood/bin:$PATH"` y `exec`. `help` lista subcomandos en texto corto.
- [ ] **Step 4: Run** `blood test examples/native-cli -k cli`, `tools/cherry3d info --json`, `tools/cherry3d help`, `blood check`, `blood lint` → PASS.
- [ ] **Step 5: Commit** `feat(cli): add cherry3d wrapper and native CLI dispatcher`.

### Task A3: `catalog` de API/recetas desde docs generadas

**Files:**
- Create: `tools/gen-catalog.sh` (genera `docs/catalog.tsv` desde `docs/llms-full/*.md` + `docs/ai-recipes.md`)
- Create: `docs/catalog.tsv` (generado)
- Create: `examples/native-cli/catalog.blood`
- Modify: `examples/native-cli/cli_tests.blood`
- Modify: `tools/check-docs.sh` (frescura de `docs/catalog.tsv` y recuento)
- Modify: `examples/native-cli/AGENTS.md`

**Interfaces:**
- Consumes: formato de `docs/llms-full/<pkg>.md` (encabezados `### \`pub fn ...\`` + párrafo doc) y `docs/ai-recipes.md` (secciones).
- Produces: `docs/catalog.tsv` con columnas tabuladas `kind\tpackage\tname\tsignature\tsummary\tsource` (sin tabs en campos; `source` = `docs/llms-full/<pkg>.md`); `native_cli.catalog.search(query, limit, out_json)` → resultados ordenados por relevancia simple (match exacto de nombre > prefijo > tokens en firma/summary; empate por nombre), JSON `{query, matches:[{kind,package,name,signature,summary,source}], count}`; subcomando `catalog <query> [--json] [--limit N]` (default 10).

- [ ] **Step 1: Test RED** en `cli_tests.blood`: `catalog "shadow" --json --limit 3` devuelve ≤3 matches con `source` existente; `catalog "nope-xyz" --json` devuelve `count: 0`; query vacía → exit 2. Añadir además test shell en `tools/tests/gen_catalog_test.sh` que un `docs/llms-full` fixture genera TSV esperado.
- [ ] **Step 2: Run** tests → FAIL.
- [ ] **Step 3: Implementar** `tools/gen-catalog.sh` (POSIX/awk o `python3` existente si es más claro; determinista, ordena por `package,name`), generar `docs/catalog.tsv`, implementar `catalog.blood` (lectura de TSV con `std.sys.Fs`, parseo por tabs, filtro case-insensitive) y añadir comprobación de frescura en `tools/check-docs.sh` (regenerar a tmp y `cmp`).
- [ ] **Step 4: Run** `tools/gen-catalog.sh --write`, `tools/check-docs.sh`, `tools/cherry3d catalog "shadow" --json --limit 3`, `blood test examples/native-cli -k cli` → PASS.
- [ ] **Step 5: Commit** `feat(cli): add searchable catalog generated from API docs`.

### Task A4: `pick` y `measure` sobre PNG

**Files:**
- Create: `examples/native-cli/image_cli.blood`
- Modify: `examples/native-cli/cli_tests.blood`
- Create: `examples/native-cli/fixtures/pick_2x2.png` (4 píxeles RGBA conocidos, generado por test con bytes fijos o fixture binario pequeño)
- Modify: `examples/native-cli/package.blood` (si falta dep `cherry3d.loaders.textures`)
- Modify: `examples/native-cli/AGENTS.md`

**Interfaces:**
- Consumes: `cherry3d.loaders.textures` decode PNG (`load_image`/`decode`), `cherry3d.testing.perceptual`/`ssim`/`psnr` si ya están públicos; si no, fórmula local en `image_cli.blood`.
- Produces: `pick <png> <x,y> [--json]` → `{x,y,r,g,b,a}` (0–255) o exit 2 si fuera de rango/PNG inválido; `measure <a.png> <b.png> [--json]` → `{width,height,psnr_db,ssim,max_abs_diff,mean_abs_diff,pixels}`; sin `--json` imprime una línea `psnr=… ssim=… max=…`; consume la memoria de una imagen en buffers con `defer`/liberación explícita.

- [ ] **Step 1: Test RED** en `cli_tests.blood`: fixture 2×2 (p. ej. `[10,20,30,255, 40,50,60,255, 70,80,90,255, 200,210,220,128]`): `pick (0,0)` → r=10,g=20,b=30,a=255; `pick (2,0)` → exit 2; `measure fichero fichero` → psnr infinito/`max_abs_diff=0`, ssim=1.0; comparar contra copia con un píxel cambiado → `max_abs_diff=1`.
- [ ] **Step 2: Run** `blood test examples/native-cli -k cli` → FAIL.
- [ ] **Step 3: Implementar** `image_cli.blood` reutilizando el decoder PNG de `loaders/textures` y la fórmula SSIM/PSNR de `pkg/cherry3d/testing` si es pública (si no, implementar PSNR y SSIM 8×8 en ventana global en la misma fórmula que `bench/compare-material-chart.py`, documentado); registrar errores de uso con exit 2.
- [ ] **Step 4: Run** tests, `tools/cherry3d pick examples/native-cli/fixtures/pick_2x2.png 0,0 --json`, `blood check` → PASS.
- [ ] **Step 5: Commit** `feat(cli): add pixel pick and PNG measure commands`.

### Task A5: `params` y `verify` de proyectos de película

**Files:**
- Create: `examples/native-cli/project_cli.blood`
- Modify: `examples/native-cli/cli_tests.blood`
- Create: `examples/native-cli/fixtures/bad_film.json`
- Modify: `examples/native-cli/AGENTS.md`

**Interfaces:**
- Consumes: `cherry3d.video.decode_film_v2` y `cherry3d.video.resolve_plan_v2` (o `FramePlan`/decoders v1/v2), `film.json` de `films/showcase` y `tools/mcp/sample-film`.
- Produces:
  - `params <project> [--json]` → `{project, width, height, fps, frame_count, quality, post, samples_spp, ssaa, backend, seed, overrides:[...]}` con defaults resueltos; `--set key=value` (repetible) valida tipo/rango con la misma tabla que `resolve_plan_v2` y **no modifica `film.json`**; `--json` incluye `effective` con los overrides aplicados y `recipe_inputs` estables.
  - `verify <project> [--json]` → comprueba sintaxis `film.json`, claves v2 desconocidas permitidas, dimensiones/fps/frames > 0, `assets` declarados existen y tamaño > 0 (SHA-256 opcional si está declarado), y que `resolve_plan_v2` no falla; imprime `CLEAN` (exit 0) o lista `ERROR code=…` (exit 1); `--json` `{ok, project, checks:[{name,ok,detail}]}`. Sin renderizar.

- [ ] **Step 1: Test RED** en `cli_tests.blood`: `params films/showcase --json` devuelve `width=1080,height=1920,fps=30,frame_count=900`; `params films/showcase --json --set ssaa=1 --set samples_spp=4` refleja overrides y film.json intacto (leer bytes antes/después); `--set ssaa=9` → exit 2; `verify films/showcase --json` → `ok=true`; `verify` con `bad_film.json` (fps 0/dimensión negativa) → exit 1 con check `film_schema` false; `verify` con asset inexistente → check `assets` false.
- [ ] **Step 2: Run** `blood test examples/native-cli -k cli` → FAIL.
- [ ] **Step 3: Implementar** `project_cli.blood` sobre los decodificadores de `cherry3d.video` (no duplicar la escalera de calidad); errores tipados en salida JSON con `code` estable (`CLI-…` interno o mensaje corto, sin inventar C3D si no es API pública de biblioteca). Documentar en AGENTS.
- [ ] **Step 4: Run** tests + `tools/cherry3d params films/showcase --json` + `tools/cherry3d verify films/showcase --json` + `blood check` → PASS.
- [ ] **Step 5: Commit** `feat(cli): add film params overrides and CPU preflight verify`.

### Task A6: `stills` vía puente MCP one-shot y `proof` de vídeo decodificado

**Files:**
- Modify: `tools/mcp/cherry3d_mcp_lib/cli.py` y `tools/mcp/cherry3d_mcp.py` (añadir `--call TOOL [JSON] [--out-dir DIR] [--json-only]`)
- Modify: `tools/mcp/test_cherry3d_mcp.py` (test `--call engine_info` sin Chrome, y rechazo de tool desconocida/campos inválidos)
- Create: `examples/native-cli/proof_cli.blood`
- Modify: `examples/native-cli/cli_tests.blood`
- Modify: `tools/cherry3d` (dispatch: `stills` delega a `python3 tools/mcp/cherry3d_mcp.py --call preview_frame …`; `proof` va a nativo)
- Modify: `docs/mcp.md` y `examples/native-cli/AGENTS.md`

**Interfaces:**
- Consumes: MCP tools `preview_frame` (args actuales `project`, `time_s`/`index`, `width`, `height`, `ssaa`, `samples_spp`, `post`, `quality`, `backend`, `out_dir`…), `ffmpeg`/`ffprobe` vía `std.sys.Process` o helper shell.
- Produces:
  - `cherry3d stills <project> --at f0,f180 [--out DIR] [--set k=v]... [--width W --height H] [--json]` → ejecuta `preview_frame` por frame, guarda `<out>/f<N>.png` y JSON `{frames:[{frame,time_s,path,pixel_blake3,raw_sha256}], recipe_hash}`; sin `--json` una línea por frame; propaga errores MCP con exit != 0.
  - `cherry3d proof <video> [--out slice.jpg] [--frames N] [--json]` → decodifica el vídeo completo con `ffmpeg` a `rgb24` (streaming, sin ficheros gigantes si se puede) y calcula `sha256` de todos los bytes RGB, `frames_decoded`, `width`, `height`, `fps`; con `--out` extrae un frame; JSON `{ok, video, frames, width, height, fps, decoded_rgb_sha256}`; exit 1 si `ffmpeg` falla o frames=0.
  - `--call` del MCP: una invocación sin servidor persistente, `--out-dir` escribe blobs y devuelve JSON con `{ok, result, files:[{name,bytes}]}`; no abre Chrome si el tool no lo pide.

- [ ] **Step 1: Tests RED**: en `test_cherry3d_mcp.py`, `--call engine_info` (subprocess o función main con argv) devuelve `ok=true` y contiene `"engine"`; `--call no_existe` → exit 2; en `cli_tests.blood`, `proof` sobre un `npz`/mp4 fixture muy pequeño generado por el test (p. ej. 2 frames 16×16 con `ffmpeg -f lavfi color` si disponible, o skip con mensaje si no hay ffmpeg en el entorno; CI lo tiene) devuelve `frames_decoded=2` y hash estable en dos ejecuciones; `stills` se prueba con `--dry-run`/`help` para no gastar render en test unitario.
- [ ] **Step 2: Run** tests → FAIL.
- [ ] **Step 3: Implementar** `--call` en `cli.py` (sin tocar el bucle JSON-RPC existente), `proof_cli.blood` (proceso ffmpeg/ffprobe + hash SHA-256 reutilizando `cherry3d.video` si expone función pública; si no, exponer `pub fn sha256_hex` con test en video) y dispatch en `tools/cherry3d`; documentar comandos y salida.
- [ ] **Step 4: Run** MCP unittest (46→48+), `blood test examples/native-cli -k cli`, `blood check`, `tools/cherry3d help` → PASS. No lanzar renders GPU/Chrome.
- [ ] **Step 5: Commit** `feat(cli): add one-shot MCP call, stills facade and decoded-video proof`.

### Task A7: `qa` de vídeo (parpadeo, loop, clipping) y bitácora de perf

**Files:**
- Create: `examples/native-cli/qa_cli.blood`
- Modify: `examples/native-cli/cli_tests.blood`
- Create: `bench/perf-log.jsonl`
- Create: `tools/check-perf-log.sh`
- Modify: `tools/ai-gates.sh docs` (check-perf-log + check-structure/lexicon/dag de A8)
- Modify: `docs/performance.md` (esquema y uso de la bitácora)
- Modify: `examples/native-cli/AGENTS.md`

**Interfaces:**
- Consumes: `ffmpeg` para muestrear frames a baja resolución (`scale=64:-1,format=gray`), `std.sys.Process`; esquema Bloodshot `{ts,id,hypothesis,decision:"keep"|"discard"|"baseline",metrics:{...},parity:{...},notes}`.
- Produces:
  - `qa <video> [--checks flash,loop,clipping] [--json]` → calcula luminancia media/máxima por frame decodificado (downsample determinista), detecta flashes (>2 cambios grandes en 1 s deslizante → `flash_fail`), saltos de loop (|luma[0]−luma[last]| > umbral configurable), clipping global (>99.5 % o <0.5 % píxeles extremos); salida `{ok, video, frames, checks:{flash:{ok,violations}, loop:{ok,delta}, clipping:{ok,high_pct,low_pct}}}`; exit 1 si algún check falla.
  - `bench/perf-log.jsonl` con una línea baseline actual; `tools/check-perf-log.sh` valida JSON por línea, campos obligatorios, `decision` en el conjunto, `metrics` no vacío y orden temporal no decreciente; test shell con fixture válido/inválido.
- [ ] **Step 1: Tests RED** en `cli_tests.blood`: `qa` sobre vídeo fixture con 3 frames (luma conocida) detecta loop delta esperado; fixture con flash sintético (luma 0→255→0) devuelve `flash.ok=false`; `tools/tests/check_perf_log_test.sh` falla con línea sin `hypothesis` y pasa con la real.
- [ ] **Step 2: Run** tests → FAIL.
- [ ] **Step 3: Implementar** `qa_cli.blood`, generar `bench/perf-log.jsonl` con baseline (entrada de la Ola 14 con cifras verificadas: 1466 tests, 328 paridad, C9 v9, render CPU v9), `tools/check-perf-log.sh`; documentar en `docs/performance.md` y `AGENTS.md` que toda optimización añade entrada.
- [ ] **Step 4: Run** tests, `tools/check-perf-log.sh`, `tools/cherry3d qa <fixture> --json` → PASS.
- [ ] **Step 5: Commit** `feat(cli): add video qa checks and perf experiment log`.

### Task A8: Gates de estructura, lexicon, DAG y splits de ficheros grandes

**Files:**
- Create: `tools/check-structure.sh` + `tools/tests/check_structure_test.sh` + `tools/structure-allowlist.txt`
- Create: `tools/check-lexicon.sh` + `tools/tests/check_lexicon_test.sh`
- Create: `tools/check-dag.sh` + `tools/layers.tsv` + `tools/tests/check_dag_test.sh`
- Create: `docs/GLOSSARY.md`, `docs/style.md`
- Modify: `tools/ai-gates.sh`, `tools/check-docs.sh`, `AGENTS.md` (referencias); si la constante WGSL de `host.web.wgpu/pbr.blood` se mueve de fichero, actualizar `tools/mcp/cherry3d_mcp_lib/shaders.py` (extracción) y regenerar `bench/browser/shaders.js` con `python3 tools/mcp/cherry3d_mcp.py --emit-shaders` / `--check-shaders`
- Split (≤750 LOC prod, tests exentos): `pkg/cherry3d/render/pt/bvh_scene.blood` (1223), `pkg/cherry3d/loaders/gltf/raw_json.blood` (1185), `pkg/cherry3d/host.web.wgpu/pbr.blood` (1046, WGSL puede ir a `pbr_wgsl.blood` o const data), `pkg/cherry3d/render/cpu/renderer.blood` (943), `pkg/cherry3d/video/text.blood` (922), `pkg/cherry3d/loaders/gltf/decode.blood` (870); actualizar AGENTS de paquetes y `docs/llms-full` generado.
- Modify: `bench/calibration.md`? No: los splits no cambian hashes; si algún layout cambia, acta del integrador.

**Interfaces:**
- Consumes: `blood map --sig`/`blood map --deps` (JSON/salida estable), `docs/GLOSSARY.md`, `docs/style.md`.
- Produces:
  - `check-structure.sh [--list]`: falla si algún `.blood` de producción en `pkg/`/`bench/`/`tools/` (excluye `*_tests.blood`, `examples/*`, `films/*`, `pkg/cherry3d/spikes`) >750 LOC, o carpeta con >25 `.blood` de producción (excluye tests), o test con `pub`, o fichero `*_tests_*.blood`; allowlist temporal `tools/structure-allowlist.txt` con `path max_loc` que solo puede decrecer (el script falla si una entrada permitida ya cumple el límite). Línea de error `path:line: …`.
  - `check-lexicon.sh`: falla con nuevos símbolos `pub` que empiecen por `get_`, `of_`, `make_` o terminen en `Opts|Cfg|Err|Problem|Info|Bank` (allowlist ratchet inicial con los actuales); `*_tests_*.blood` y `*_tests.blood` exportando `pub`; `.None` variantes nuevas prohibidas; ejecuta también `tools/lexicon.blood` adaptado de Bloodshot si se copia (con cabecera MIT) o una implementación shell/awk equivalente.
  - `check-dag.sh`: `tools/layers.tsv` con columnas `package\tlayer` (orden `0 core`, `1 data/loaders`, `2 render`, `3 host`, `4 video/apps`; los paquetes `std`/`.Blood` externos libres); usando `blood map --deps` falla si una arista `pkg → pkg` va de layer menor a mayor; verifica que los 50 paquetes tienen fila y que no hay ciclos.
- [ ] **Step 1: Tests RED** (shell/temp fixtures): structure falla con fichero 751 LOC y carpeta 26 ficheros, pasa con 750/25, allowlist no puede crecer con línea ya conforme; lexicon falla con `pub fn get_x`, `struct FooOpts`, `pub` en test; dag falla con arista layer 0→2 y pasa con 2→0.
- [ ] **Step 2: Run** tests y los gates sobre el repo actual → FAIL con la lista real de violaciones (documentar en `tools/*-allowlist.txt` solo las preexistentes justificadas).
- [ ] **Step 3: Implementar** scripts, `LAYERS`, `GLOSSARY` (canon oficial: `Frame`, `Shot`, `Film`, `Scene`, `Post`, `Grade`, `Proof`, `Take`, `Publish`, `Catalog`, `Measure`, `Qa`, `Pick`, `Descriptor` vs `Spec`, `Options` vs `Config`, `Id`…), `docs/style.md` (sufijos cerrados, aridad <6, sin `let mut`, `///` en pub, errores `C3D`, test naming plural, copias MIT). Integrar los tres en `tools/ai-gates.sh docs` y `tools/check-docs.sh`.
- [ ] **Step 4: Splits**: parte los 6 ficheros que excedan 750 con copia literal + tests/goldens/corpus/showcase hash (`1a886cd9…` look v9 ssaa1) intactos; actualiza AGENTS. Tras ellos, allowlist de estructura vacía (o solo excepciones documentadas).
- [ ] **Step 5: Run** `tools/check-structure.sh`, `tools/check-lexicon.sh`, `tools/check-dag.sh`, `blood check`, `BLOOD_NO_VERDICT_CACHE=1 blood test` (1466+), goldens 19/19 ×3, `blood lint` 0, `tools/no-mutable-globals.sh`, `tools/check-docs.sh`, `tools/gen-docs.sh --write` → PASS.
- [ ] **Step 6: Commit** `chore(gates): add structure, lexicon and DAG checks; split oversized modules`.

### Task A9: `pictures --approve` para goldens visuales

**Files:**
- Create: `tools/pictures.sh` + `tools/tests/pictures_test.sh`
- Modify: `pkg/cherry3d/testing/golden*.blood` (solo si hace falta exponer ruta/diff; no cambiar tolerancias)
- Modify: `tools/ai-gates.sh goldens` (opcionalmente invocar `pictures --check` tras los 19 goldens; mantener 19/19)
- Modify: `docs/ai-recipes.md` (receta de actualización de golden con diff aprobado)

**Interfaces:**
- Consumes: goldens PNG y generador existente de `pkg/cherry3d/testing` (localizar `golden` tests/`update`).
- Produces: `tools/pictures.sh [--approve] [NAMES...]` → ejecuta los tests golden seleccionados; si difieren escribe `target/pictures/<name>.diff.png` (amplificación ×8 de la diferencia absoluta) y `target/pictures/<name>.json` (`{name,max_abs_diff,changed_pixels,total_pixels,psnr_db}`); `--check` (default) exit 1 si hay diff; `--approve` regenera solo los goldens seleccionados **tras** mostrar max/changed pixels y exige `--reason "<motivo>"` (se registra en `target/pictures/approvals.log`), nunca modifica tolerancias del comparador.
- [ ] **Step 1: Test RED** shell: con fixture de dos PNGs 2×2 con un píxel distinto, `pictures.sh --check` sale 1 y escribe JSON con `max_abs_diff=1`, `changed_pixels=1`; `--approve` sin `--reason` sale 2 y no sobrescribe; con `--reason` actualiza el golden y deja log.
- [ ] **Step 2: Run** `sh tools/tests/pictures_test.sh` → FAIL.
- [ ] **Step 3: Implementar** `tools/pictures.sh` (reutiliza `tools/cherry3d pick/measure` o python stdlib PNG? preferir CLI Blood para diff/PNG o `cherry3d.testing` generador; si usa `python3`, documentar que es transitorio hasta Fase 3). Actualizar `docs/ai-recipes.md` con flujo “diff → razón → approve”.
- [ ] **Step 4: Run** test shell, `tools/pictures.sh --check` (19/19 goldens sin diff), `tools/ai-gates.sh goldens --json` → PASS.
- [ ] **Step 5: Commit** `feat(dev): add pictures diff/approve workflow for visual goldens`.

### Integración de Fase 1

- [ ] `tools/ai-gates.sh <check|lint|test|goldens|size|bench|docs|no-gpu> --json` 8/8; `tools/ci.sh native` y `wasm`; MCP tests (48+); 51 presupuestos; 328/328 paridad; spikes 12; `tools/check-context.sh`; `tools/check-docs.sh`; `docs/llms.txt` ≤26 KiB.
- [ ] Actualizar `docs/state.md` (Ola 15: CLI/catálogo/gates/perf-log/glossary; conteos reales), `bench/calibration.md` (acta Ola 15), `README.md`/`AGENTS.md`/`skills/cherry3d/SKILL.md` (nuevos comandos y flujo agente), docs generadas; commit `docs: wave 15 agent tooling and gates acta` y push.
