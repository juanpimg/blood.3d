# AGENTS · cherry3d

Contexto raíz para sesiones de IA (y humanos) que trabajan en este repo. Cada
paquete tiene su propio `AGENTS.md` con API, invariantes y cómo probar; este
fichero es el mapa y las reglas que valen en todo el workspace.

## Qué es cherry3d

Biblioteca de gráficos 3D en tiempo real escrita en **Blood** 0.0.30, con
paridad funcional con three.js r188. Corre como wasm en el navegador
(`wasm32-unknown-unknown`) y de forma nativa en Linux/macOS. Sin GC, sin
asignaciones en el camino caliente, determinismo bit-exacto y 51 presupuestos
`B-*` con medición y acta en `bench/calibration.md`.

La **primera versión pública es `0.1.0` (pre-release)**; «M28 · Release 1.0» es
el nombre de un hito del roadmap, no una release publicada. Estado: 56 paquetes,
1740 tests verdes, 330/330 familias de paridad cubiertas (43 del acta (16 cerrados con test, 27 exclusiones),
registrados en `docs/parity-gaps.json`; cubierto en Blood no implica expuesto
en la API web, donde `api.js` añade sus propios límites y errores claros), 84 códigos `C3D`, 34 layouts, 51 presupuestos `B-*` (31
congelados, 11 calibrados y 9 provisionales), WebGL2 y WebGPU reales desde wasm
con draw dirigido por GPU, y comparativa por píxeles igualados frente a
three.js r188 (`bench/comparison-threejs.md`).

El **estado vigente** (cifras, deudas abiertas y derrotas medidas) está en
`docs/state.md`; el acta histórica de las olas en `bench/calibration.md` y el
roadmap completo (29 hitos) en
`docs/superpowers/plans/2026-12-23-cherry3d-roadmap.md`. Demo web:
<https://cherry3d-web.pages.dev/>.

## Mapa del repositorio

```text
AGENTS.md            este fichero (≤ 300 líneas)
README.md            portada, inicio rápido y estado
docs/                vigente (índice en docs/README.md): estado, roadmap,
                     arquitectura, paridad, errores C3D, llms.txt y llms-full/
docs/history/        actas cerradas, briefs, decisiones y planes/specs terminados
tools/               puertas deterministas de CI, generadores, arnés de medición y MCP de vídeo (`tools/mcp`)
pkg/cherry3d/         56 paquetes (54 de biblioteca) (núcleo, render, assets, hosts)
pkg/bindings/        FFI opcional: basisu, draco
examples/            19 apps nativas y wasm (índice en examples/INDEX.md)
films/               3 películas deterministas y sus assets declarados
js/web/              SDK web y pruebas de navegador
bench/               presupuestos B-*, baselines, calibración, comparativa y arnés web
                     (evidencia citada en out/threejs-suite/; el resto es generado)
workspace.blood      workspace Blood: miembros y toolchain 0.0.30
package.lock         lock de dependencias (versionado)
size-budget.json     techos brotli enforceables por tools/size-check.sh
blood-lint.json      config de lint del workspace
```

Paquetes principales y su `AGENTS.md`:

| Paquete | Qué es |
|---|---|
| `core`, `scene`, `resource`, `geometry`, `material`, `shader` | núcleo puro: handles, grafo, memoria, builders, materiales, uniforms |
| `render`, `render/cpu`, `render/gpu`, `render/post` | `DrawItem` (56 B) / `RenderList` (≤ 128 B), raster determinista, `GpuCommand`/`PassGraph`, post-proceso |
| `loaders/gltf`, `loaders/io`, `loaders/formats`, `loaders/textures`, `assets` | glTF 2.0 en memoria, streaming GLB por ventanas (`loaders.io`), OBJ/PLY/STL/FBX/USD, texturas, LRU |
| `host.web`, `host.web.*`, `host.native`, `bindings.*` | puentes wasm↔JS, backend nativo y FFI opcional C++ |
| `animation`, `assets`, `controls`, `debug`, `pick`, `video` | clips/IK, caché LRU, 9 controles, helpers, BVH SAH, arnés determinista de vídeo |
| `spikes`, `testing` | test-only: spikes 0.0.23, escena canónica, goldens y bench |
| `bench`, `examples/*` | herramienta de presupuestos y aplicaciones de verificación |

## Toolchain

Blood **0.0.30**, pinneada en `workspace.blood` (`toolchain: "0.0.30"`). En la
máquina de desarrollo vive en `~/.blood/bin/blood` y no está en `PATH`:

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood --version        # blood 0.0.30
```

Tras un checkout limpio se instala con
`blood toolchain install 0.0.30` y `package.lock` se respeta con
`blood pkg lock`. Los disparadores automáticos de GitHub Actions están
desactivados: todas las puertas se ejecutan en local.

## Comandos exactos

Todos se ejecutan desde la raíz del workspace salvo que se indique.

```sh
blood check            # typecheck y ownership de todo el workspace
blood test             # tests de todos los miembros
blood lint             # avisos de estilo; 0 findings en código propio
blood test pkg/cherry3d/core -k arena     # un paquete o un filtro de test
```

CLI de agente (resuelve la raíz desde el cwd; detalles en
`examples/native-cli/AGENTS.md`):

```sh
tools/cherry3d help                       # comandos disponibles
tools/cherry3d catalog "shadow" --json --limit 3   # docs/catalog.tsv (4186 entradas)
tools/cherry3d params films/showcase --json --set ssaa=1
tools/cherry3d verify films/showcase --json
tools/cherry3d pick examples/native-cli/fixtures/pick_2x2.png 0,0 --json
tools/cherry3d measure a.png b.png --json
tools/cherry3d stills tools/mcp/sample-film --at f0,f1 --dry-run --json
tools/cherry3d proof <video> --json        # hash del vídeo decodificado
tools/cherry3d qa <video> --json           # flash/loop/clipping
tools/pictures.sh --check                 # diff de los 19 goldens PNG
```

Build wasm (el carril wasm de M0 es de compilación, no de ejecución):

```sh
cd examples/wasm-smoke
blood build --release --target wasm32-unknown-unknown -o ../../dist/wasm-smoke.wasm
```

Puertas de calidad (verificación local; sin CI automática):

```sh
tools/ai-gates.sh <gate>               # gate: check lint test goldens size bench docs no-gpu
tools/ai-gates.sh no-gpu              # la verificación sin GPU de una sesión de IA
tools/parity/check.sh                 # partición de paridad contra el manifiesto
tools/deps-check.sh                  # cada pkg/* del roadmap existe a 0.0.30
tools/size-check.sh dist/wasm-smoke.wasm   # tamaño brotli contra size-budget.json
tools/check-repo.sh                   # esqueleto: ficheros raíz, pin y blood check
tools/gen-packages.sh --check         # docs/packages.md al día (sin diff)
tools/gen-docs.sh --check             # docs/llms.txt y docs/llms-full/*.md al día
tools/spikes-check.sh                 # los 12 spikes verdes o con fallback adoptado
```

`tools/ai-gates.sh --help` lista las ocho subórdenes:
`check lint test goldens size bench docs no-gpu`. Todas están cableadas;
las no implementadas fallan con **exit 2** (`not implemented: <gate>`),
nunca se omiten. `--json` imprime una línea JSON por puerta.

## Localizar y leer código

Los símbolos se buscan con el mapa del compilador, no a ojo:

```sh
blood map --sig pkg/cherry3d/core            # firmas de un path o glob
blood show --sig cherry3d.core.Arena         # una firma concreta (cualificada)
blood show --docs cherry3d.core.Arena        # su doc comment
blood show --docs cherry3d.core.CoreError.describe
blood guide std                            # la std real de 0.0.30
```

Nunca inventes una API de `std`: compruébala con `blood guide std` o
`blood map --sig pkg/cherry3d/core` antes de usarla.

## Convenciones duras

Resumen de los Global Constraints del plan; el detalle está en el roadmap.

- **Toolchain pinneada:** Blood 0.0.30. No actualices la versión ni el lock sin
  un PR que lo explique.
- **Frontera núcleo/hosts/bindings:** solo `host/*`, `bindings/*`, `loaders.io`,
  `cherry3d.video` (excepción acotada: E/S de assets declarados, PNG/raw/stats del
  proyecto; sin reloj real, red ni entorno de negocio) y las apps nombran FFI,
  `std.sys` o `ui`. `cherry3d.core` solo nombra `std`.
  `spikes` y `testing` son test-only: no entran en un bundle de producción.
- **Unidades canónicas:** bytes brotli (wasm), MiB (nativo y memoria), ms
  (tiempo), cuentas (draw calls, allocs, variantes, pipelines). Una cifra sin
  unidad no entra en un presupuesto.
- **Presupuestos:** `provisional` → `calibrado` → `congelado`. Las puertas
  locales bloquean `calibrado` y `congelado`; los `provisional` se miden y
  publican. Cambiar un techo o un estado exige PR con medición y acta en
  `bench/calibration.md`.
- **Determinismo:** timestep fijo, semilla fija, reloj virtual, MSAA y pipeline
  sRGB fijos, cámara fija; sin fast-math, sin contracción FMA, sin reasociación
  por autovectorización; RNG sembrado. Nada de reloj real ni aleatoriedad del
  sistema en la lógica.
- **Layouts congelados en M0:** `Handle` = 8 B, `StrId` = 8 B, `CoreError` ≤
  24 B. Todo tamaño se testea con `std.mem.size_of`. En M3 se congelan además
  los tokens lineales (`Frame`, `EncodedFrame`, `Submitted` a 8 B), `Viewport`
  y `ReadRect` (16 B), `ClearValue` (20 B) y el overhead de `Framebuffer` (64 B).
- **Sin globales mutables ni singletons ocultos** en el núcleo: servicios
  explícitos (`needs`), dueños visibles y cachés declaradas.
- **Naming:** paquetes `cherry3d.*` en `pkg/cherry3d/*`, namespace igual al
  nombre del paquete; ficheros y funciones `snake_case`; tipos `UpperCamel`;
  tests en `*_tests.blood`; carpetas de apps `kebab-case` (`wasm-smoke`).
  Código y nombres en inglés; prosa y documentos en español.
- **Doc comments:** todo item `pub` lleva `///`; `tools/check-docs.sh` lo
  verifica.
- **Errores:** códigos `C3D-XXXX` estables, registrados en `docs/errors.md` y
  documentados; `tools/check-c3d.sh` verifica las dos direcciones.
- **TDD, DRY, YAGNI:** cada cambio empieza por el test que falla, incluye solo
  lo que su hito necesita y termina con `blood check`, `blood lint`, sus tests
  y un commit.
- **Bitácora de rendimiento:** toda optimización añade una entrada a
  `bench/perf-log.jsonl` (hipótesis, decisión, métricas y paridad exacta),
  validada por `tools/check-perf-log.sh` en `tools/ai-gates.sh docs`.
- **No se commitea** lo generado (`.blood/`, `.cherry3d/`, `dist/`, `*.wasm`,
  `bench/out/` ni salidas de `bench/browser/out/` salvo la evidencia citada):
  ya está en `.gitignore`.

## Cómo verificar sin GPU

Una sesión de IA debe poder comprobar su trabajo en una máquina sin GPU:

```sh
tools/ai-gates.sh no-gpu
```

Esa suborden ejecuta, en este orden: los goldens PNG software en `--dev`,
`--release` y `--release --guard` (`blood test pkg/cherry3d/testing -k golden`),
`tools/check-docs.sh` (registro C3D, doc comments, frescura de las docs
generadas, presupuestos de contexto y comandos citados), la suite completa
(`blood test`) y `tools/no-mutable-globals.sh`. El carril wasm es de
compilación (`blood check` + build wasm + size gate), no de ejecución: `blood
test` de 0.0.30 no acepta `--target` y no hay runtime wasm instalado (decisión
abierta Q-12, documentada en `docs/spikes.md`).

Los datos de M2 se verifican además de punta a punta sin GPU:

```sh
blood run data_smoke.main          # recursos, geometría, materiales, cámara, luz
blood run geometry_gallery.main    # todos los builders y utilidades
```

Ambas devuelven 0 cuando todo se cumple o el número del primer check que falla.

## Límites conocidos (medidos en 0.1.0)

- 50 000 objetos en WebGPU GPU-driven: 3,5–3,7 ms frente a 28,0 ms de three.js
  r188 WebGPURenderer con `InstancedMesh` (la cifra anterior de 1,1 ms era
  inválida por un error de material en el banco); 3,7 vs 36,1 ms en movimiento,
  3,8 vs 64,1 ms a 200 000 objetos y 11,1 ms a 1 048 576 objetos.
- TAA estático detrás de three.js por la diferencia del PBR base; SSAO gana
  en 8/9 vistas frente al AO por trazado independiente.
- Carga comprimida: gana los 9 casos medidos (0,557–0,926×), pero con 4G
  simulada en frío pierde (p. ej. `CarConcept` 5036,5 frente a 4394,1 ms).
- La última build no está probada en iPhone y el giro del dispositivo no está
  probado; sin CI automática en GitHub.

## Dónde leer

| Necesitas | Lee |
|---|---|
| qué documentación está vigente, generada o cerrada | `docs/README.md` |
| el estado vigente y las deudas conocidas | `docs/state.md` |
| el índice para IA (qué es, paquetes, comandos, enlaces) | `docs/llms.txt` |
| la API de un paquete con firmas y doc comments | `docs/llms-full/<paquete>.md` |
| el arranque rápido para una sesión de IA | `docs/agent-quickstart.md` |
| canon de nombres y estilo de código | `docs/GLOSSARY.md`, `docs/style.md` |
| una receta paso a paso (feature, loader, test, budget, golden, `C3D`) | `docs/ai-recipes.md` |
| entender el sistema | `docs/architecture.md` |
| reglas de determinismo | `docs/determinism.md` |
| medir y presupuestar | `docs/performance.md`, `bench/HARDWARE.md`, `bench/calibration.md` |
| un layout o su test | `docs/layouts.md` |
| tocar GPU | `docs/gpu-contract.md`, `docs/gpu-sim.md` |
| errores y diagnósticos | `docs/errors.md` |
| evaluar la IA | `docs/ai-eval.md` |
| paridad con three.js | `docs/parity-inventory.md`, `docs/parity-decisions.md` |
| qué NO tendrá la 1.0 | `docs/parity-gaps.md` |
| trabajar con soltura | `skills/cherry3d/SKILL.md` |
| el plan | `docs/superpowers/plans/2026-12-23-cherry3d-roadmap.md` |
| actas y planes ya cerrados | `docs/history/` (índice en `docs/README.md`) |
| un paquete concreto | su `AGENTS.md` |

`docs/llms.txt`, `docs/llms-full.txt` y `docs/llms-full/*.md` son generados:
la fuente son los doc comments `///` y se regeneran con
`tools/gen-docs.sh --write`. No se editan a mano; `tools/check-docs.sh` falla
si hay diff.

## Gates de estructura, léxico y DAG

Además de `tools/check-docs.sh` y `tools/ai-gates.sh no-gpu`, tres gates
comprueban la disciplina de ingeniería (se integran en `tools/ai-gates.sh docs`
y en `tools/check-docs.sh`, y tienen tests fixture autónomos en `tools/tests/`):

```sh
tools/check-structure.sh      # ≤750 LOC por módulo, ≤25 .blood por carpeta, tests sin pub
tools/check-lexicon.sh        # nombres canónicos (docs/GLOSSARY.md), sin let mut
tools/check-dag.sh            # capas 0..4 en tools/layers.tsv, sin aristas ascendentes ni ciclos
tools/check-copy-notices.sh   # trazabilidad MIT de cabeceras Adapted from bloodshot
tools/check-perf-log.sh       # esquema y orden de bench/perf-log.jsonl
tools/pictures.sh --check     # diff/aprobación de los 19 goldens PNG
tools/check-bit-exact.sh      # contrato D1/D2 CPU ↔ WebGL2 ↔ WebGPU (baseline en bench/bit-exact-baseline.json)
sh tools/tests/check_structure_test.sh
sh tools/tests/check_lexicon_test.sh
sh tools/tests/check_dag_test.sh
sh tools/tests/pictures_test.sh
sh tools/tests/check_bit_exact_test.sh
```

Los ficheros `structure-allowlist.txt` y `lexicon-allowlist.txt` (en `tools/`)
congelan las excepciones preexistentes como ratchet que solo puede decrecer:
al corregir un caso, elimina o baja su entrada y el techo del encabezado en el
mismo commit.

## Reglas para agentes

1. Lee el `AGENTS.md` del paquete antes de tocar su código.
2. Escribe el test que falla primero; demuestra RED y luego GREEN.
3. Cambia lo mínimo; sin refactors oportunistas ni APIs que nadie usa.
4. Registra cada error nuevo (`C3D`) en `docs/errors.md` con su test.
5. Actualiza el presupuesto con medición, nunca a ojo.
6. Antes de terminar: `tools/ai-gates.sh no-gpu` en verde y un commit por
   tarea con el mensaje que manda el plan.
7. Si un comando o una API no coincide con la documentación, compruébalo con
   la ayuda real y corrige manteniendo la intención; no inventes.
