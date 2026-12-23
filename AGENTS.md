# AGENTS · blood.3d

Contexto raíz para sesiones de IA (y humanos) que trabajan en este repo. Cada
paquete tiene su propio `AGENTS.md` con API, invariantes y cómo probar; este
fichero es el mapa y las reglas que valen en todo el workspace.

## Qué es blood.3d

Biblioteca de gráficos 3D en tiempo real escrita en **Blood** 0.0.19, con
paridad funcional con three.js (o más). Corre como wasm en el navegador
(`wasm32-unknown-unknown`) y de forma nativa en Linux/macOS. Sin GC, sin
asignaciones en el camino caliente, y con presupuestos de memoria, tamaño y
draw calls que la CI hace cumplir.

El proyecto está en **M3 + M2 · Rasterizador CPU de referencia y datos de render**.
El núcleo (`core` con `mathdet`), el contrato backend-agnóstico `render`, el
rasterizador software determinista `render.cpu`, el grafo de escena y los datos
de render (recursos, geometría, materiales, cámaras, luces y shaders) existen.
Todavía no hay grafo de escena consumido por el render ni backend GPU: eso es
M4/M7.

El roadmap completo (29 hitos) está en
`docs/superpowers/plans/2026-12-23-blood-3d-roadmap.md`; el plan por tareas
de M0, en `docs/superpowers/plans/2026-12-23-m0-foundation-tasks.md`.

## Mapa del repositorio

```text
AGENTS.md            este fichero (≤ 300 líneas)
README.md            qué es el proyecto
docs/                roadmap, planes y documentación (arquitectura, determinismo,
                     rendimiento, layouts, contrato GPU, errores B3D, ai-eval);
                     docs/llms.txt y docs/llms-full/ son la API generada
tools/               puertas deterministas sin GPU que ejecuta la CI
pkg/blood3d/         paquetes de la biblioteca (core, scene, resource, geometry,
                     material, shader, render, render.cpu, pick, controls,
                     debug, spikes, testing)
bench/               presupuestos B-*, baselines, calibración y hardware
examples/wasm-smoke  app wasm mínima (compilación + size gate)
examples/data-smoke      app nativa: recursos, geometría, materiales, cámara, luz
examples/geometry-gallery app nativa: todos los builders y utilidades
bindings/            FFI fuera del núcleo (aún no existe en M0)
workspace.blood      workspace Blood: miembros y toolchain 0.0.19
package.lock         lock de dependencias (versionado)
size-budget.json     techos de tamaño por artefacto
blood-lint.json      config de lint del workspace
```

Paquetes y su `AGENTS.md`:

| Paquete | Qué es |
|---|---|
| `pkg/blood3d/core` | núcleo puro: `Handle`, `StrId`, `Names`, `Arena`, `CoreError`, `mathdet`, `MathUtils`, `Clock`, `Timer` |
| `pkg/blood3d/scene` | grafo de escena (`NodeId`, `Node`, `Trs`, `SceneGraph`, `Scene`) + cámara, frustum y luces |
| `pkg/blood3d/resource` | memoria CPU de buffers y texturas con `MemoryBudget` y `ResourceStore` |
| `pkg/blood3d/geometry` | geometría indexada: `Geometry`, 11 builders, utils, curvas, instancing |
| `pkg/blood3d/material` | `MaterialKind` cerrado, `Material`, `Color` lineal, `MaterialExtStore` |
| `pkg/blood3d/shader` | `Uniform`/`UniformsGroup` con layout WGSL sobre `pkg/shader` |
| `pkg/blood3d/render` | contrato de render: `Renderer`, `Frame` lineal, `FrameStats`, `RenderError` |
| `pkg/blood3d/render/cpu` | opcional: rasterizador CPU de referencia y `Renderer.Cpu` |
| `pkg/blood3d/pick` | raycast: `PickIndex` explícito, Möller–Trumbore, `PickHit` |
| `pkg/blood3d/controls` | estado puro de cámara: `Orbit`, `FirstPerson` |
| `pkg/blood3d/debug` | helpers de depuración como datos (`axes`, `grid`, `box_edges`, `arrow`) |
| `pkg/blood3d/spikes` | test-only: 12 spikes de features del compilador 0.0.19 |
| `pkg/blood3d/testing` | test-only: escena canónica, goldens PNG y arnés de bench |
| `bench` | herramienta nativa: presupuestos y comparador de baselines |
| `examples/wasm-smoke` | app wasm mínima del núcleo |
| `examples/data-smoke` | app nativa que verifica los datos de M2 sin GPU |
| `examples/geometry-gallery` | app nativa que recorre todos los builders sin render |

## Toolchain

Blood **0.0.19**, pinneada en `workspace.blood` (`toolchain: "0.0.19"`). En la
máquina de desarrollo vive en `~/.blood/bin/blood` y no está en `PATH`:

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood --version        # blood 0.0.19
```

En CI (o tras un checkout limpio) se instala con
`blood toolchain install 0.0.19` y `package.lock` se respeta con
`blood pkg lock`.

## Comandos exactos

Todos se ejecutan desde la raíz del workspace salvo que se indique.

```sh
blood check            # typecheck y ownership de todo el workspace
blood test             # tests de todos los miembros
blood lint             # avisos de estilo; 0 findings en código propio
blood test pkg/blood3d/core -k arena     # un paquete o un filtro de test
```

Build wasm (el carril wasm de M0 es de compilación, no de ejecución):

```sh
cd examples/wasm-smoke
blood build --release --target wasm32-unknown-unknown -o ../../dist/wasm-smoke.wasm
```

Puertas de calidad (las mismas que la CI):

```sh
tools/ai-gates.sh <gate>               # gate: check lint test goldens size bench docs no-gpu
tools/ai-gates.sh no-gpu              # la verificación sin GPU de una sesión de IA
tools/parity/check.sh                 # partición de paridad contra el manifiesto
tools/deps-check.sh                  # cada pkg/* del roadmap existe a 0.0.19
tools/size-check.sh dist/wasm-smoke.wasm   # tamaño brotli contra size-budget.json
tools/check-repo.sh                   # esqueleto: ficheros raíz, pin y blood check
tools/gen-packages.sh --check         # docs/packages.md al día (sin diff)
tools/gen-docs.sh --check             # docs/llms.txt y docs/llms-full/*.md al día
tools/spikes-check.sh                 # los 12 spikes verdes o con fallback adoptado
```

`tools/ai-gates.sh --help` lista las ocho subórdenes:
`check lint test goldens size bench docs no-gpu`. Las no implementadas fallan
con **exit 2** (`not implemented: <gate>`), nunca se omiten: en M0 solo
`bench` está sin cablear (el B-BENCH provisional se publica con `blood bench`
directo). `--json` imprime una línea JSON por puerta.

## Localizar y leer código

Los símbolos se buscan con el mapa del compilador, no a ojo:

```sh
blood map --sig pkg/blood3d/core            # firmas de un path o glob
blood show --sig blood3d.core.Arena         # una firma concreta (cualificada)
blood show --docs blood3d.core.Arena        # su doc comment
blood show --docs blood3d.core.CoreError.describe
blood guide std                            # la std real de 0.0.19
```

Nunca inventes una API de `std`: compruébala con `blood guide std` o
`blood map --sig pkg/blood3d/core` antes de usarla.

## Convenciones duras

Resumen de los Global Constraints del plan; el detalle está en el roadmap.

- **Toolchain pinneada:** Blood 0.0.19. No actualices la versión ni el lock sin
  un PR que lo explique.
- **Frontera núcleo/hosts/bindings:** solo `host/*`, `bindings/*`, `loaders.io`
  y las apps nombran FFI, `std.sys` o `ui`. `blood3d.core` solo nombra `std`.
  `spikes` y `testing` son test-only: no entran en un bundle de producción.
- **Unidades canónicas:** bytes brotli (wasm), MiB (nativo y memoria), ms
  (tiempo), cuentas (draw calls, allocs, variantes, pipelines). Una cifra sin
  unidad no entra en un presupuesto.
- **Presupuestos:** `provisional` → `calibrado` → `congelado`. La CI bloquea
  `calibrado` y `congelado`; los `provisional` se miden y publican. Cambiar un
  techo o un estado exige PR con medición y acta en `bench/calibration.md`.
- **Determinismo:** timestep fijo, semilla fija, reloj virtual, MSAA y pipeline
  sRGB fijos, cámara fija; sin fast-math, sin contracción FMA, sin reasociación
  por autovectorización; RNG sembrado. Nada de reloj real ni aleatoriedad del
  sistema en la lógica.
- **Layouts congelados en M0:** `Handle` = 8 B, `StrId` = 8 B, `CoreError` ≤
  24 B. Todo tamaño se testea con `std.mem.size_of`. En M3 se congelan además
  los tokens lineales (`Frame`, `EncodedFrame`, `Submitted` a 8 B), `Viewport`
  y `ReadRect` (16 B), `ClearValue` (20 B) y el overhead de `Framebuffer` (56 B).
- **Sin globales mutables ni singletons ocultos** en el núcleo: servicios
  explícitos (`needs`), dueños visibles y cachés declaradas.
- **Naming:** paquetes `blood3d.*` en `pkg/blood3d/*`, namespace igual al
  nombre del paquete; ficheros y funciones `snake_case`; tipos `UpperCamel`;
  tests en `*_tests.blood`; carpetas de apps `kebab-case` (`wasm-smoke`).
  Código y nombres en inglés; prosa y documentos en español.
- **Doc comments:** todo item `pub` lleva `///`; `tools/check-docs.sh` lo
  verifica.
- **Errores:** códigos `B3D-XXXX` estables, registrados en `docs/errors.md` y
  documentados; `tools/check-b3d.sh` verifica las dos direcciones.
- **TDD, DRY, YAGNI:** cada cambio empieza por el test que falla, incluye solo
  lo que su hito necesita y termina con `blood check`, `blood lint`, sus tests
  y un commit.
- **No se commitea** `.blood/` ni `dist/` (ya están en `.gitignore`).

## Cómo verificar sin GPU

Una sesión de IA debe poder comprobar su trabajo en una máquina sin GPU:

```sh
tools/ai-gates.sh no-gpu
```

Esa suborden ejecuta, en este orden: los goldens PNG software en `--dev`,
`--release` y `--release --guard` (`blood test pkg/blood3d/testing -k golden`),
`tools/check-docs.sh` (registro B3D, doc comments, frescura de las docs
generadas, presupuestos de contexto y comandos citados), la suite completa
(`blood test`) y `tools/no-mutable-globals.sh`. El carril wasm es de
compilación (`blood check` + build wasm + size gate), no de ejecución: `blood
test` de 0.0.19 no acepta `--target` y no hay runtime wasm instalado (decisión
abierta Q-12, documentada en `docs/spikes.md`).

Los datos de M2 se verifican además de punta a punta sin GPU:

```sh
blood run data_smoke.main          # recursos, geometría, materiales, cámara, luz
blood run geometry_gallery.main    # todos los builders y utilidades
```

Ambas devuelven 0 cuando todo se cumple o el número del primer check que falla.

## Dónde leer

| Necesitas | Lee |
|---|---|
| el índice para IA (qué es, paquetes, comandos, enlaces) | `docs/llms.txt` |
| la API de un paquete con firmas y doc comments | `docs/llms-full/<paquete>.md` |
| una receta paso a paso (feature, loader, test, budget, golden, `B3D`) | `docs/ai-recipes.md` |
| entender el sistema | `docs/architecture.md` |
| reglas de determinismo | `docs/determinism.md` |
| medir y presupuestar | `docs/performance.md`, `bench/HARDWARE.md`, `bench/calibration.md` |
| un layout o su test | `docs/layouts.md` |
| tocar GPU | `docs/gpu-contract.md`, `docs/gpu-sim.md` |
| errores y diagnósticos | `docs/errors.md` |
| evaluar la IA | `docs/ai-eval.md` |
| paridad con three.js | `docs/parity-inventory.md`, `docs/parity-decisions.md` |
| qué NO tendrá la 1.0 | `docs/parity-gaps.md` |
| trabajar con soltura | `skills/blood3d/SKILL.md` |
| el plan | `docs/superpowers/plans/2026-12-23-blood-3d-roadmap.md` |
| un paquete concreto | su `AGENTS.md` |

`docs/llms.txt`, `docs/llms-full.txt` y `docs/llms-full/*.md` son generados:
la fuente son los doc comments `///` y se regeneran con
`tools/gen-docs.sh --write`. No se editan a mano; `tools/check-docs.sh` falla
si hay diff.

## Reglas para agentes

1. Lee el `AGENTS.md` del paquete antes de tocar su código.
2. Escribe el test que falla primero; demuestra RED y luego GREEN.
3. Cambia lo mínimo; sin refactors oportunistas ni APIs que nadie usa.
4. Registra cada error nuevo (`B3D`) en `docs/errors.md` con su test.
5. Actualiza el presupuesto con medición, nunca a ojo.
6. Antes de terminar: `tools/ai-gates.sh no-gpu` en verde y un commit por
   tarea con el mensaje que manda el plan.
7. Si un comando o una API no coincide con la documentación, compruébalo con
   la ayuda real y corrige manteniendo la intención; no inventes.
