# Plan: limpieza de three.js, cierre funcional y verificación única al final

Estado base: `origin/main` sincronizado, 660 tests verdes, 39 268 líneas de Blood,
16 paquetes, 212/318 familias de paridad cubiertas.

## Alcance decidido: A

No existe código de three.js en el repo (`54ca398` retiró los ficheros vendidos).
Quedan tres clases de referencias:

1. **Especificación**: `docs/parity-*`, `tools/parity/p23.tsv`, `docs/migration-threejs.md`.
2. **Mediciones históricas**: `bench/comparison-threejs.md`, `bench/browser/result.json`, `bench/browser/*.wasm`.
3. **Menciones en `///`** de `pkg/cherry3d/*` y `docs/llms-full/` (generado).

Alcance **A**: cero código, cero binarios, cero descargas y cero menciones a
three.js como API a imitar en los `///`; conservar `docs/parity-*` y
`docs/migration-threejs.md` como documentación de especificación sin dependencia
externa. Alcance B (borrar también la especificación y sus gates) queda
descartado porque destruye la vara con la que se demuestra superioridad.

## Fase 0 · Reparto

- `git fetch && git pull --rebase origin main`.
- `docs/history/work-queue.md`: un dueño por hito, worktree propio, commit + push por hito.

## Fase 1 · Limpieza (1 commit, sin gates)

- Borrar de `bench/browser/` los artefactos trackeados: `*.wasm`, `result.json`.
- Eliminar `--three-src` y cualquier descarga de `tools/parity/gen.sh`.
- Sustituir las menciones a three.js en `///` de `pkg/cherry3d/*` por
  descripciones funcionales propias.
- Regenerar `docs/llms-full/` una sola vez al cerrar la fase.

## Fase 2 · Funcionalidad, de mayor a menor impacto

| Orden | Trabajo | Estado base |
|---|---|---|
| 1 | `LD-02` (Image/Texture/CubeTexture/Compressed/DataTexture loaders) | único P0 pendiente |
| 2 | `T-02`, `T-06`, `LD-04`, `LD-09`, `R-03` | 5 P1 pendientes |
| 3 | 54 P2 + 46 P3 | 106 pendientes |
| 4 | Cerrar 745 draws sueltos (~11 %) y textura+sombra (~7 %) sobre el motor actual | sin re-medir |

Bucle: test que falla → implementación → commit. Sin `blood test` completo ni
`ai-gates` por cambio; solo `blood check <pkg>` si el compilador lo exige.

## Fase 3 · Consistencia

- Calibrar y congelar los 43 presupuestos de `bench/budgets.blood` con acta en `bench/calibration.md`.
- Revisar `docs/history/release-1.0.md`.

## Fase 4 · Verificación única al final

Una sola pasada, sin repetir ni lanzar en paralelo:

1. `blood check && blood lint`
2. `blood test` + goldens `--dev`, `--release`, `--release --guard` (18/18)
3. `tools/gen-docs.sh --write` + `tools/check-docs.sh`
4. `tools/parity/check.sh`
5. `tools/size-check.sh dist/wasm-smoke.wasm` + `examples/run.sh --all-native`
6. `tools/ai-gates.sh no-gpu` una sola vez como sello
7. Comparativa final con `lit_pixels > 0` e igualados en ambos motores

## Definición de hecho

318/318 familias cubiertas, 0 tests fallidos, 0 lint, goldens bit-exactos en los
3 perfiles, 100 % de `///`, códigos `C3D` registrados en las dos direcciones,
presupuestos congelados y comparativa válida por píxel sobre `main`.
