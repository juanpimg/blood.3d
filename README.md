# blood.3d

Biblioteca de gráficos 3D en tiempo real escrita en Blood, con paridad
funcional con three.js (o más), pensada para correr como wasm en el navegador
(`wasm32-unknown-unknown`) y de forma nativa en Linux/macOS. Sin GC, sin
asignaciones en el camino caliente y con presupuestos de memoria, tamaño y draw
calls que la CI hace cumplir.

El roadmap completo está en
[`docs/superpowers/plans/2026-12-23-blood-3d-roadmap.md`](docs/superpowers/plans/2026-12-23-blood-3d-roadmap.md).

## Estado

**M0 · Fundación.** Todavía no hay render: M0 construye el workspace, los
spikes del compilador 0.0.19, el núcleo mínimo (`core`), el contrato GPU, el
arnés de testing y las puertas de calidad antes de escribir render. Los
entregables de M0 están en §6 del roadmap.

Toolchain pinneada: **Blood 0.0.19** (`workspace.blood`).

## Comandos

Requiere Blood 0.0.19 (en la máquina de desarrollo, `~/.blood/bin/blood`, que
no está en `PATH`).

```sh
blood check                 # typecheck y ownership de todo el workspace
blood test                  # tests de todos los miembros
tools/check-repo.sh         # puerta del esqueleto: ficheros, pin de toolchain y blood check
tools/ai-gates.sh <gate>     # puerta única de IA: check lint test goldens size bench docs no-gpu
```

`tools/ai-gates.sh` es la puerta única de IA y ya está cableada para
`check`, `lint`, `test`, `goldens`, `size`, `docs` y `no-gpu`; las subórdenes
no implementadas (`bench`) fallan con exit 2: no se omiten.

## Mapa del repositorio

```text
docs/            roadmap, planes y documentación base (arquitectura, determinismo, rendimiento, layouts)
tools/           puertas deterministas sin GPU que ejecuta la CI
pkg/blood3d/     paquetes de la biblioteca (M0: core, spikes, testing)
bench/           presupuestos, baselines y calibración
examples/        apps de ejemplo (wasm-smoke)
bindings/        FFI fuera del núcleo (draco, basisu)
```

La documentación de arquitectura empieza en
[`docs/architecture.md`](docs/architecture.md).

## Licencia

MIT. Ver [`LICENSE`](LICENSE) y [`NOTICE`](NOTICE).
