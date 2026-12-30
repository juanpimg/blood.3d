# Contribuir a cherry3d

Gracias por contribuir. El proyecto busca paridad funcional con three.js r188,
determinismo bit-exacto y un camino caliente sin asignaciones. Todo cambio
sigue TDD y se cierra con evidencia medible.

## Antes de empezar

1. Lee [`AGENTS.md`](AGENTS.md) y el `AGENTS.md` del paquete que vas a tocar.
2. Sincroniza con `origin/main` y coordina el hito o tarea antes de tocar el
   árbol: un dueño por tarea, sin dos agentes modificando el mismo árbol.
   [`docs/history/work-queue.md`](docs/history/work-queue.md) es histórico (solo lectura).
3. Instala Blood 0.0.28 (`blood toolchain install 0.0.28`) y añade
   `$HOME/.blood/bin` a `PATH`.

## Flujo de trabajo

1. **Test que falla (RED)**: añade el caso en `*_tests.blood` y comprueba que
   falla antes de tocar la implementación.
2. **Implementación mínima (GREEN)**: sin refactors oportunistas ni APIs que
   nadie usa; `blood check <pkg>` y `blood test <pkg>` en verde.
3. **Convenciones**: ficheros y funciones `snake_case`, tipos `UpperCamel`,
   todo ítem `pub` con `///`, prosa en español y código en inglés.
4. **Errores**: todo código `C3D-XXXX` nuevo se registra en
   [`docs/errors.md`](docs/errors.md) con su causa, sugerencia y test. Los
   códigos no se reutilizan entre enums (`tools/check-c3d.sh`).
5. **Presupuestos**: si un cambio altera un techo o estado `B-*`, acompáñalo
   de medición y fila en [`bench/calibration.md`](bench/calibration.md).
6. **Commit atómico** por tarea y, cuando proceda, push a `main` tras sincronizar.

## Puertas

Durante el desarrollo usa solo los checks del paquete tocado. **Antes de abrir
un PR o publicar**, ejecuta una sola pasada completa en local (los disparadores
automáticos de GitHub Actions están desactivados):

```sh
export PATH="$HOME/.blood/bin:$PATH"
tools/gen-packages.sh --write && tools/gen-docs.sh --write
tools/ai-gates.sh no-gpu       # goldens dev/release/guard, docs, test completo, globales
tools/ai-gates.sh docs         # C3D, ///, contexto, docs generadas, disciplina
tools/ai-gates.sh size         # builds wasm + techos brotli
tools/ai-gates.sh bench        # jerarquía + techos .Dura medidos + blood bench
tools/parity/check.sh          # 330 familias y test_id verificados
examples/run.sh --all-native
```

`tools/ai-gates.sh --help` lista todas las subórdenes. Una puerta no
implementada falla con exit 2, nunca se omite silenciosamente.

## Agentes de IA

Los subagentes usan `opencode-go/hy4-flash` (fijado en `.opencode/opencode.json`)
y reciben un brief con archivos propios, definición de hecho y constraints.
La documentación generada (`docs/llms.txt`, `docs/llms-full/`, `docs/packages.md`)
no se edita a mano: se regenera con `tools/gen-docs.sh --write` y
`tools/gen-packages.sh --write`.
