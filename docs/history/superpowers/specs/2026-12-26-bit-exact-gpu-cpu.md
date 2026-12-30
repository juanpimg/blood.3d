# Bit-exact CPU ↔ WebGL2 ↔ WebGPU (D2)

**Fecha:** 26 dic 2026
**Estado base:** `main` `2aab136` (Ola 15) · Blood `0.0.23` · 1501 tests · C9 v9 cerrado (GL mín. 32,897 dB / 0,9706; WGPU 32,952 / 0,9781) · render CPU v9 `c458aa20…`/`ccaa6ee8…` · carta C9 55,833 dB / ΔE 0,0957.
**Medición actual (frame 405, look v9):** WebGL2 vs CPU PSNR 38,59 dB / SSIM 0,9960 / max 140 LSB / 31,3 % bytes idénticos; WebGPU vs CPU 38,13 dB / 0,9955 / max 119 / 45,0 %.

## Objetivo

Llevar el render del showcase (y fixtures canónicos) a **D2 real**: los bytes RGBA8 de `cpu_raster`, WebGL2 y WebGPU son **idénticos** (0 diferencias) en los 5 anclas (0/180/405/540/870) y después en los 900 frames (`video_sha256` idéntico). D1 (≤1 LSB, ≥99,9 % idénticos, PSNR ≥60 dB) es el hito intermedio obligatorio.

## Decisión de arquitectura

No se intenta hacer que el rasterizador hardware coincida bit a bit con el CPU (reglas de subpíxel, interpolación, filtrado de texturas y transcendentales de hardware no son portables). En su lugar se introduce un **modo exacto opt-in** con dos hitos:

- **M1 · Exacto híbrido determinista (objetivo D2):** el CPU calcula la **visibilidad exacta** (G-buffer: triangle id, baricéntricas, profundidad) y emite un **snapshot binario de escena** por frame; CPU y GPU ejecutan **el mismo shading/post exacto** sobre ese G-buffer, con la misma aritmética y las mismas LUTs (sin `pow/log2/exp/sin/cos` de hardware, sin FMA implícito, redondeos explícitos). La GPU hace todo el shading y post; el CPU usa el mismo código de shading para la referencia. WebGL2 y WebGPU ejecutan el mismo shader generado. Así la rasterización no puede divergir y el único riesgo es la aritmética, que se prueba operación por operación.
- **M2 · Rasterización GPU completa (opcional, tras D2):** portar el rasterizador por tiles (edge functions enteras, top-left, z-buffer) a WebGPU compute/WebGL2 fragment para eliminar la dependencia de visibilidad CPU; debe conservar D2 y medir coste.

El modo exacto es **opt-in** (`exact=1` / `--exact`): no cambia el look v9, C9, goldens, corpus ni el render CPU vigente. La salida exacta debe ser visualmente equivalente al look v9 (C9 ≥ umbral) y, cuando D2 se logre, se convierte en la ruta de verificación y entrega GPU.

## Principios

1. **Una sola fuente de verdad:** escena, geometría deformada, materiales, luces, cámara, IBL, sombra, overlays, G-buffer y tablas salen del CPU/Blood; el JS no reimplementa escena ni matemáticas.
2. **Aritmética determinista compartida:** operaciones y LUTs definidas una vez en Blood y generadas a GLSL/WGSL; nada de transcendentales de hardware; redondeo explícito; sin FMA/reasociación; pruebas de op bit a bit.
3. **Medición primero:** diff stats (max/media/p99/% idénticos/PSNR/SSIM), hashes por etapa (escena, G-buffer, HDR, post, RGBA8) y gate `tools/check-bit-exact.sh`; no se declara D2 sin 0 bytes distintos.
4. **Sin regresiones:** 1501+ tests, goldens 19/19 ×3, MCP 53+, 328/328 paridad, 51 presupuestos, C9 v9 y hashes vigentes; todo opt-in hasta el acta final.
5. **Ahorro de tokens:** coding a ciegas con métricas; máximo 2–3 frames finales y 1–2 lecturas de imagen por tarea; sin Chrome salvo pruebas GPU acotadas (1 Chrome, RAM vigilada).

## Fases / plan

`docs/history/superpowers/plans/2026-12-26-bit-exact-gpu-cpu.md`:

| Tarea | Resultado |
|---|---|
| B0 · Contrato y arnés de diff D1/D2 | `tools/check-bit-exact.sh`, `bench/browser/exact-diff.js`/CLI, métricas por etapa, baseline |
| B1 · Snapshot exacto de escena + G-buffer CPU | `pkg/cherry3d/render/exact/{scene,visibility}.blood`, formato `C3DX`, hash BLAKE3, MCP sirve snapshot |
| B2 · Matemática y LUTs compartidas | `pkg/cherry3d/render/exact/{math,tables}.blood`, `tools/gen-exact-shaders.sh`, shader probes bit-exactos CPU/GL/WGPU |
| B3 · Shading/post exacto en CPU | `pkg/cherry3d/render/exact/shade.blood`, render desde G-buffer, tests y comparación C9 vs v9 |
| B4 · Shading/post exacto en GPU | `bench/browser/exact-shaders.js` generado, `exact-render.js`, modo `exact=1` en WebGL2/WebGPU, D2 en 5 anclas |
| B5 · D2 en 900 frames + gate + acta | `video_sha256` idéntico CPU/GL/WGPU, `tools/check-bit-exact.sh` en CI, rendimiento, docs/estado |
| B6 · Rasterización GPU completa (opcional) | tiles/edge functions enteras en GPU, D2 conservado, presupuesto de rendimiento |

## Criterios de aceptación

- D1 en 5 anclas (CPU/GL/WGPU): max ≤1 LSB, ≥99,9 % bytes idénticos, PSNR ≥60 dB.
- D2 en 5 anclas y 900 frames: 0 bytes distintos entre CPU, WebGL2 y WebGPU; `video_sha256` idéntico; `verify_artifact` bit-exacto.
- C9 v9 y look visual conservados (PSNR/SSIM ≥ umbral C9 contra v9; sin cambios de receta salvo acta).
- `tools/check-bit-exact.sh` en `tools/ai-gates.sh` (gate no-gpu/GPU según disponibilidad) y documentado en `docs/state.md`/`bench/calibration.md`.
- Coste medido y documentado; sin subir techos congelados sin acta.

## No-objetivos

- Hacer bit-exacto el path tracer GPU (no existe backend GPU PT).
- Sustituir el rasterizador CPU normal por el modo exacto sin acta; el modo exacto es opt-in hasta B5.
- Garantizar D2 en todas las escenas/plataformas GPU del mercado: el contrato se verifica en los adaptadores de referencia (Intel Iris Xe/ANGLE GL y NVIDIA Lovelace/WebGPU) y en CPU; otras GPUs pueden reportar diferencias y se documentan.
