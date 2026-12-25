# AI-readiness · registro de verificación (M28 · Release 1.0)

Fecha: 25 dic 2026 · Toolchain Blood `0.0.19 (#5e13f0cd)` · Máquina sin
necesidad de GPU para las puertas `no-gpu` (Linux x86_64).

Este fichero archiva el estado verificable de la evaluación descrita en
[`docs/ai-eval.md`](../docs/ai-eval.md). La rúbrica T1–T6 y el hash de
`docs/ai-eval.md` (`tools/ai-eval.sha256`) permanecen congelados; aquí solo se
registran métricas reproduciblemente observables en el checkout actual.

## Métricas medidas

| Magnitud | Comando | Resultado |
|---|---|---|
| Tests declarados y ejecutados | `blood test` | `picked=1384 passed=1384 failed=0` |
| Paquetes y presupuestos | `tools/check-budgets.sh` | 49 paquetes, 51 `B-*` válidos |
| Paridad three.js r188 | `tools/parity/check.sh` | 318/318 familias (71 P0 / 92 P1 / 97 P2 / 58 P3) |
| Spikes | `tools/spikes-check.sh` | 12 (11 verdes, 1 con fallback adoptado) |
| MCP de vídeo | `python3 -m unittest discover -s tools/mcp -p 'test_*.py'` | 33 tests OK |
| Goldens software | `blood test pkg/blood3d/testing -k golden` | verde en `--dev`, `--release` y `--release --guard` |
| Contexto para agentes | `tools/check-context.sh` | OK (`docs/llms.txt` 30 298 B / 32 768 B) |
| Documentación y shaders | `tools/check-docs.sh` | 75 códigos `B3D`, 95 comandos, 34 layouts, `shaders.js` sincronizado |
| Carril wasm | `tools/ci.sh wasm` | 8 artefactos compilados; `web-gltf` 83 303 B brotli (`B-WASM-GLTF` 409 600 B) |
| Puertas AI | `tools/ai-gates.sh <gate> --json` | 8 subórdenes cableados: `check`, `lint`, `test`, `goldens`, `size`, `bench`, `docs`, `no-gpu` |

## Cobertura de la verificación sin GPU

- `tools/ai-gates.sh no-gpu` encadena goldens, `check-docs.sh`, suite completa y
  `tools/no-mutable-globals.sh`; es la puerta única de una sesión de IA.
- `tools/ci.sh native` añade comprobación de scaffold, dependencias, paridad,
  cierre M0, spikes, fixtures negativos de paridad, ejecución nativa de los
  probes wasm, benchmarks, presupuestos y los 33 tests del MCP.
- Showcase CPU (`films/showcase/scene.blood`) y replay GPU
  (`bench/browser/showcase-gpu.html`, `/shaders/*` servidos por el MCP desde
  los literales `pub const` de `host.web.gl/pbr.blood` y
  `host.web.wgpu/pbr.blood`) comparten hoy HDRIs con decodificación RLE real y
  sombras PCF rasterizadas, con fuente única de GLSL/WGSL verificada por
  `tools/mcp/blood3d_mcp.py --check-shaders`.

## Deuda conocida y reproducibilidad

- Los presupuestos de tiempo (`B-SW-640`, `B-PT-SPP`) y la comparación de
  regresiones de `tools/ci.sh native` son sensibles a la carga de CPU del
  anfitrión; ante dispersiones altas, repetir la medición con load bajo antes
  de concluir una regresión real. No se modifican techos congelados para
  enmascarar ruido.
- La evaluación T1–T6 con sesiones independientes y conteo de tokens/tiempo
  sigue pendiente de archivarse como acta de ejecución; esta tabla registra
  únicamente las cifras verificadas arriba, sin estimaciones.
