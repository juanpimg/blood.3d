# Estado vigente · blood.3d

> **Estado vigente (26 dic 2026, Ola 8 / M28 · Release 1.0).** Foto actual del
> checkout para agentes de IA, no acta histórica: las mediciones por ola están
> en [`bench/calibration.md`](../bench/calibration.md) y el plan (29 hitos) en
> [`docs/superpowers/plans/2026-12-23-blood-3d-roadmap.md`](superpowers/plans/2026-12-23-blood-3d-roadmap.md).

## Base verificable

- **Toolchain:** Blood `0.0.23` pinneada (`workspace.blood`), en
  `~/.blood/bin/blood` (`export PATH="$HOME/.blood/bin:$PATH"`).
- **Paquetes:** 50 paquetes en `pkg/` y `examples/` + el 51.º manifiesto de
  aplicación `films/showcase-pt` (55 filas en `docs/packages.md`, 17 apps).
- **Tests:** 1438/1438 (`BLOOD_NO_VERDICT_CACHE=1`), 19 goldens PNG bit-exactos
  en `--dev`/`--release`/`--release --guard`, `blood lint` 0 findings; MCP de
  vídeo 46/46 tests (44 de contrato + 2 de layout modular), sin Chrome real.
- **Puertas:** 8 subórdenes en `tools/ai-gates.sh` (`check lint test goldens
  size bench docs no-gpu`); verificación sin GPU: `tools/ai-gates.sh no-gpu`.
- **Presupuestos y paridad:** 51 `B-*` (31 congelados, 11 calibrados, 9
  provisionales) sin cambios de techo; 318/318 familias frente a three.js r188
  (69 huecos documentados en `docs/parity-gaps.md`); 75 códigos `B3D`.

## Ola 8 (integrada en `main`: 8A / 8B / 8C / 8D)

- **8A base exacta CPU-model en GPU (pre-8B):** `bench/browser/showcase-shaders.js`
  nuevo (PBR GLSL/WGSL y post exacto CPU: SSAO r2/0,75, PCF spiral 16-tap con
  sesgo de pendiente y suelo 0,08, SH9 convolucionada, BRDF LUT f32 nearest,
  emisivo por luz, AgX+WB+sRGB) y `bench/browser/showcase-gpu.js` (cubemap GGX
  3 niveles CPU, FBO/post propios en ambos backends, sin tocar shaders de
  producción; `gl-host.js` 18 996 B, `wgpu-host.js` 24 516 B). **Regresión
  medida** frente a v7 con los goldens pre-8B `5828a1fa…`: WebGL2 PSNR
  17,82/10,67/10,97/12,22/12,78 dB y SSIM 0,140/0,009/0,030/−0,046/−0,039;
  WebGPU 17,47/10,67/11,22/12,09/12,67 dB y SSIM 0,104/−0,003/0,118/0,009/0,005
  (v7 era hasta 24,07 dB / 0,852 en GL y 22,08 dB / 0,794 en WGPU). Ambos
  backends coinciden entre sí y el fondo está casi en paridad (RMSE ~10 en
  f180), pero la radiancia directa/especular queda 3–5× baja con divergencia
  estructural de normales/specular y cadena de mips GGX CPU (dos niveles 32²)
  frente al halving de mips exigido por GL/WGPU (`prefilter(0.5)` → 16²).
  **C9 NO cerrado**, sin render GPU de 900 frames; umbral intacto ≥ 30 dB y
  SSIM ≥ 0,95. Esos goldens quedan **obsoletos por 8B**: la siguiente iteración
  debe corregir radiancia/normales/mips y re-medir con goldens post-8B.
  La carta C9 PBR frente a three.js r188 sigue intacta: **55,833 dB /
  0,999985 / ΔE 0,0957** (`ok=true`). Evidencia `/home/jp/opencode-gpu-qa/v8/`.
- **8B look del showcase (fixes visuales):** bandas diagonales de la pared
  (backdrop lineal→sRGB + Bayer4 diferido a la única cuantización
  `encode_hdr_to_fb`), parche rectangular del suelo en f405 (decals PBR opacos
  → textura sRGB mármol×radial + disco de 24 segmentos), contraste
  (key/fill/rim 3,20/0,06/1,35, ambient ÷4, exp 1,12, viñeta 0,46, suelo
  0,017/0,020/0,027; `sd` f180/f405/f540/f870 33,6/30,7/25,8/25,6 →
  34,6/32,6/27,0/26,7; contraste local f405 2,39 → 2,48; clipHi ≤ 0,029 %) y
  zorro completo en f405 (`target.x=-0,12`, x [3,926] → [110,981]; f540/f870
  intactos). 3 tests nuevos (dither sin `srgb_output` preserva la fracción
  sub-código; Bayer4 rompe bandas planas determinista; gradiente oscuro sRGB
  vs bytes lineares). **Nueva receta `e177b088aadca8ee99ffa83062f50e25aaaa801178fc733de4122b9c42f45db0`**
  (`CACHE_TAG=showcase-v8-01`), hashes CPU `ssaa:1 post neutral` f0/f180/f405/
  f540/f870: `a4c7ad14…` / `019571be…` / `8c9467c4…` / `8d051e03…` /
  `b59cb116…` (evidencia `/home/jp/opencode-showcase-v8/final/`).
- **8C color PT (deuda de doble sRGB resuelta):** `pt_rgba8_from_hdr` y
  `pt_frame_to_rgba8` aplican una sola OETF sRGB (0,5 → 188);
  `films/showcase-pt` sin compensación; `examples/pt-showcase` usa
  `frozen_showcase_look` explícito (curva display→display solo RGB) para
  conservar el look congelado bit a bit. Bit-exacto: póster
  `sha256=4ccb2b2bb…`/`fnv64=2428148059911948417`, showcase-pt f0
  `f8fe472d…`/`b57b2301…` (`recipe_hash=7e3fc960…` por cambio de escena),
  golden Cornell `d629e8d9…`. +6 tests. La deuda PT doble sRGB queda eliminada;
  el look display→display explícito del ejemplo es intencional y no deuda.
- **8D split pipeline v2:** `pkg/blood3d/video/pipeline_v2.blood` 1 159 → 265
  LOC + `pipeline_v2_plan.blood` (453), `pipeline_v2_manifest.blood` (203),
  `pipeline_v2_frame.blood` (241); 26 `pub`/firmas/doc comments idénticos;
  preview f0 de `sample-film` `pixel_blake3=ee6f708f…` /
  `video_sha256=bf3fb503…` idénticos (`recipe_hash=b8772560…`).

## Estado del corto (vigente) y pendientes de Ola 9

- **Look vigente: 8B** (`recipe_hash=e177b088…`, hashes CPU `ssaa:1` arriba).
  **El render final de 900 frames con el look 8B está PENDIENTE**; no existe
  `video_sha256` nuevo. Los renders anteriores, incluido el de 7B
  (`video_sha256=25d776fb…`, `recipe_hash=ab89cdf9…`) y `bb2a7310…`,
  `172a8e79…`, `399106c4…`, `d8a0a356…`, quedan **invalidados / históricos** y
  no deben citarse como vigentes.
- **C9 (no cerrado):** base 8A documentada con regresión conocida contra los
  goldens pre-8B `5828a1fa…`; pendiente corregir radiancia directa/especular
  (3–5× baja), normales/specular y la cadena de mips GGX, regenerar goldens
  post-8B y re-medir. Umbral intacto ≥ 30 dB y SSIM ≥ 0,95, sin `ok` falseado
  ni render GPU de 900 frames.
- **Verificación visual post-8B:** los defectos de 7B (bandas, parche,
  contraste, zorro) tienen fix aplicado y medido en previews; el QA visual del
  corto completo se rehará con el render final de Ola 9. Cualquier defecto
  residual que aparezca en ese render queda por verificar.

## Contexto histórico (Ola 7)

- **7C** IBL bilineal (fix rectángulo del suelo); **7D** color único en
  `pipeline_v2` (compensación explícita en `films/showcase/scene.blood` que 8B
  ya no necesita); **7E** split glTF; **7A** arnés GPU alineado a los goldens
  `5828a1fa…` (pre-8B, superado por 8A/8B); **7B** render final
  `25d776fb…`/`ab89cdf9…` (invalidado por el look 8B).

## Deudas conocidas

- **C9** (paridad perceptual CPU↔GPU del showcase, arriba) y **render final de
  900 frames con el look 8B** (Ola 9).
- Sin **GI en tiempo real, SSR, TAA ni DOF** en el render en vivo de la 1.0
  (la cobertura TSL de `docs/parity-inventory.md` no da esos efectos en vídeo).
- La evaluación T1–T6 y el delta T6↔T1 siguen sin ejecutarse:
  [`bench/ai_readiness.md`](../bench/ai-readiness.md) solo registra métricas
  observables, sin estimaciones.

## Seguir leyendo

[`AGENTS.md`](../AGENTS.md) · [`README.md`](../README.md) ·
[`skills/blood3d/SKILL.md`](../skills/blood3d/SKILL.md) ·
[`docs/llms.txt`](llms.txt) · [`docs/mcp.md`](mcp.md)
