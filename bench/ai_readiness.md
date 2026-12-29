# AI-readiness · registro de verificación (M28 · Release 1.0)

Fecha: 26 dic 2026 · Toolchain Blood `0.0.23` pinneada · Máquina sin GPU para
las puertas `no-gpu` (Linux x86_64).

Este fichero archiva el estado verificable de la evaluación descrita en
[`docs/ai-eval.md`](../docs/ai-eval.md). La rúbrica T1–T6 y el hash de
`docs/ai-eval.md` (`tools/ai-eval.sha256`) permanecen congelados; aquí solo se
registran métricas reproduciblemente observables en el checkout actual.

## Estado de la evaluación T1–T6 (sin medir)

**No se han ejecutado las seis sesiones independientes T1–T6.** Por tanto no
existen transcripts, diffs, tokens, tiempo de pared ni conteo de comandos
fallidos por tarea, y **el delta T6↔T1 prometido en `docs/ai-eval.md` no está
medido ni archivado**. No se publican estimaciones ni números sustitutos: la
rúbrica sigue pendiente de una corrida real con sesiones sin contexto previo
(una con `AGENTS.md` + `SKILL.md`, el control T6 sin ellos). Lo único verificable
hoy son las puertas del checkout, registradas abajo.

## Métricas medidas en este checkout (0.0.23, Ola 15)

| Magnitud | Comando | Resultado |
|---|---|---|
| Tests declarados y ejecutados | `BLOOD_NO_VERDICT_CACHE=1 blood test` | `picked=1501 executed=1501 passed=1501 failed=0` |
| Goldens software | `blood test pkg/cherry3d/testing -k golden` (`--dev`, `--release`, `--release --guard`) | 19/19 en las tres variantes |
| MCP de vídeo | `python3 -m unittest discover -s tools/mcp -p 'test_*.py'` | 53 tests OK (51 de contrato + 2 de layout modular) |
| Paquetes y presupuestos | `tools/check-budgets.sh` y `tools/check-docs.sh` | 50 paquetes (+ 51.º manifiesto `films/showcase-pt`), 51 `B-*` válidos |
| Paridad three.js r188 | `tools/parity/check.sh` | 330/330 familias (71 P0 / 92 P1 / 109 P2 / 58 P3), 43 huecos documentados |
| Lint y globales | `blood lint`, `tools/no-mutable-globals.sh` | 0 findings; sin globales mutables en el núcleo |
| Contexto para agentes | `tools/check-context.sh` | OK (`docs/llms.txt` 24 817 B / 32 768 B; generador a 26 KiB) |
| Documentación y shaders | `tools/check-docs.sh` | 75 códigos `C3D`, 145 comandos, 34 layouts, `shaders.js` sincronizado |
| Catálogo y bitácora | `tools/check-docs.sh`, `tools/check-perf-log.sh` | `docs/catalog.tsv` 3358 entradas; `bench/perf-log.jsonl` 1 entrada válida |
| Disciplina y avisos | `tools/check-structure.sh`, `tools/check-lexicon.sh`, `tools/check-dag.sh`, `tools/check-copy-notices.sh`, `tools/pictures.sh --check` | ≤750 LOC / ≤25 `.blood`, capas 0..4 (50 paquetes, 171 aristas), 0 avisos MIT, 19 goldens sin diff |
| Puertas AI | `tools/ai-gates.sh no-gpu` | verde (goldens ×3 + `pictures --check`, `check-docs.sh`, suite completa, `no-mutable-globals.sh`) |

Las ocho subórdenes de `tools/ai-gates.sh` siguen cableados (`check`, `lint`,
`test`, `goldens`, `size`, `bench`, `docs`, `no-gpu`), con las puertas de
estructura, léxico, DAG, avisos, bitácora y goldens visuales integradas en
`docs`/`goldens`; la CLI de agente está en `tools/cherry3d`. El estado vigente
de cifras, Ola 15 y deudas abiertas (C9 v9 validado en 5 anclas GL/WGPU; sin
render GPU 900 frames; D1/D2 pendientes y ratchet A8) está en
[`docs/state.md`](../docs/state.md).

## Acta histórica (checkpoint anterior, Blood 0.0.19)

A modo de referencia, el registro previo de este fichero verificó
`picked=1384 passed=1384`, 49 paquetes, 33 tests del MCP y `docs/llms.txt` de
30 298 B bajo `0.0.19 (#5e13f0cd)`. Esas cifras quedan superadas por la tabla
de arriba y no deben citarse como estado actual.

## Deuda conocida y reproducibilidad

- Los presupuestos de tiempo (`B-SW-640`, `B-PT-SPP`) y la comparación de
  regresiones de `tools/ci.sh native` son sensibles a la carga de CPU del
  anfitrión; ante dispersiones altas, repetir la medición con load bajo antes
  de concluir una regresión real. No se modifican techos congelados para
  enmascarar ruido.
- El delta T6↔T1 sigue pendiente de ejecución (ver «Estado de la evaluación
  T1–T6»); esta tabla registra únicamente las cifras verificadas arriba.
