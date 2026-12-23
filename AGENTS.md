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

El proyecto está en **M2 · Datos de render**: todavía no hay render. M0 construyó
el workspace, la toolchain pinneada, los spikes del compilador, el núcleo mínimo
(`core`), el contrato GPU y las puertas de calidad. M1 añade el grafo de escena.
M2 modela todo lo que se dibuja y lo que lo describe: recursos CPU con
presupuesto, geometría indexada con builders, materiales, cámaras, luces y
descriptores de shader, sin rasterizar un píxel.

El roadmap completo (29 hitos) está en
`docs/superpowers/plans/2026-12-23-blood-3d-roadmap.md`; el plan por tareas
de M0, en `docs/superpowers/plans/2026-12-23-m0-foundation-tasks.md`.

## Mapa del repositorio

```text
AGENTS.md            este fichero (≤ 300 líneas)
README.md            qué es el proyecto
docs/                roadmap, planes y documentación (arquitectura, determinismo,
                     rendimiento, layouts, contrato GPU, errores B3D, ai-eval)
tools/               puertas deterministas sin GPU que ejecuta la CI
pkg/blood3d/         paquetes de la biblioteca (M2: core, scene, resource,
                     geometry, material, shader, spikes, testing)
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
| `pkg/blood3d/core` | núcleo puro: `Handle`, `StrId`, `Names`, `Arena`, `CoreError`, `MathUtils`, `Clock`, `Timer` |
| `pkg/blood3d/scene` | grafo de escena (M1) + cámara, frustum, luces y sus stores (M2) |
| `pkg/blood3d/resource` | memoria CPU de buffers y texturas con `MemoryBudget` y `ResourceStore` |
| `pkg/blood3d/geometry` | geometría indexada: `Geometry`, 11 builders, utils, curvas, shape utils, instancing |
| `pkg/blood3d/material` | `MaterialKind` cerrado, `Material` (≤112 B), `Color` lineal, `MaterialExtStore` |
| `pkg/blood3d/shader` | `Uniform`/`UniformsGroup` con layout WGSL y `Program` sobre `pkg/shader` |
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
  24 B. Todo tamaño se testea con `std.mem.size_of`.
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

Esa suborden ejecuta, en este orden: los goldens PNG software
(`blood test pkg/blood3d/testing -k golden`), `tools/check-docs.sh` (registro
B3D, doc comments, presupuestos de contexto y comandos citados), la suite
completa (`blood test`) y `tools/no-mutable-globals.sh`. El carril wasm es de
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
| entender el sistema | `docs/architecture.md` |
| reglas de determinismo | `docs/determinism.md` |
| medir y presupuestar | `docs/performance.md`, `bench/HARDWARE.md`, `bench/calibration.md` |
| un layout o su test | `docs/layouts.md` |
| tocar GPU | `docs/gpu-contract.md`, `docs/gpu-sim.md` |
| errores y diagnósticos | `docs/errors.md` |
| evaluar la IA | `docs/ai-eval.md` |
| paridad con three.js | `docs/parity-inventory.md`, `docs/parity-decisions.md` |
| trabajar con soltura | `skills/blood3d/SKILL.md` |
| el plan | `docs/superpowers/plans/2026-12-23-blood-3d-roadmap.md` |
| un paquete concreto | su `AGENTS.md` |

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
