# Estado vigente · blood.3d

> **Estado vigente (26 dic 2026, Ola 9 / M28 · Release 1.0).** Foto actual del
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

## Ola 9 (integrada en `main`: 9A / 9B / 9C)

- **9A arnés GPU v7 + deltas de look 8B (decisión: revertir 8A exacto):**
  `bench/browser/showcase-gpu.js` y `bench/browser/wgpu-host.js` vuelven al
  arnés de shaders de producción v7 con los deltas de 8B (key/fill/rim
  3,20/0,06/1,35, exp 1,12, viñeta 0,46, `be=1`, ambient WGPU v7); se elimina
  `bench/browser/showcase-shaders.js` (código muerto sin referencias). Tamaños:
  `gl-host.js` **18 996 B**, `wgpu-host.js` **24 516 B ≤ 24 576 B**. Motivo:
  los shaders exactos CPU-model de 8A renderizaban el casco/suelo iluminados
  ~10× oscuros frente al golden CPU pese a reproducir el algoritmo. Medición
  PSNR (dB) / SSIM global **antes (8A exacto) → después (v7 + 8B)** sobre
  goldens CPU post-8B (`cpu_raster`, `post:neutral`, `ssaa:1`,
  `recipe_hash=91a580ca…`; `pixel_blake3` f0/f180/f405/f540/f870
  `a4c7ad14…`/`019571be…`/`8c9467c4…`/`8d051e03…`/`b59cb116…`, idénticos a
  las anclas 8B):
  WebGL2 f0 17,79/0,083 → **18,53/0,380**; f180 10,86/0,017 →
  **17,02/0,627**; f405 10,93/−0,015 → **18,20/0,611**; f540 12,29/−0,050 →
  **20,99/0,692**; f870 12,84/−0,054 → **24,27/0,847**. WebGPU f0 17,43/0,047
  → **20,41/0,570**; f180 10,78/−0,014 → **13,53/0,243**; f405 11,19/0,083 →
  **16,97/0,543**; f540 12,15/0,003 → **20,33/0,677**; f870 12,67/0,005 →
  **22,88/0,806**. **C9 NO cerrado** (umbral intacto ≥ 30 dB y SSIM ≥ 0,95,
  sin render GPU de 900 frames ni `ok` falseado): divergencia estructural de
  especular/normales en DamaskHelmet (RMSE casco 25,4–48,9 GL / 31,2–80,7 WGPU)
  y suelo f180 (57,8/59,0); fondo casi paridad (2–7 salvo f405 13,9/25,9);
  los shaders de producción difieren del BRDF/SH9/IBL CPU. Carta C9 PBR frente
  a three.js r188 intacta: **55,833 dB / 0,999985 / ΔE 0,0957** (`ok=true`).
  Evidencia `/home/jp/opencode-gpu-qa/v9/` (`sbs_v9_f180.png`, `report.json`,
  `status.json`, `final_*_metrics.json`). Validado: `blood check`, host
  web/wgpu 27/27, 1438/1438 tests, goldens 19/19 ×3, lint 0, MCP 46/46,
  `--check-shaders`.
- **9B render final del corto con look 8B (final vigente actual):** copia
  congelada `5c79879`, `films/showcase` 900 frames 1080×1920, `ssaa: 2`,
  `quality final`, `post neutral`, `cpu_raster`, 6 workers (`nice -n 10`),
  timeout 300 s desde el primer intento, **3780,1 s (63,0 min)**, **4,20
  s/frame** de pared (**25,20 worker-s/frame**), 900 renderizados / 0
  reutilizados. `recipe_hash=aaf9298214928d267780cd97da26ccf3e7b6aa285f59aeb87a0fab47bb48eb19`
  (`ssaa: 2`), `video_sha256=ab2a6963d410757af0bdd145e84dce4fdad82be749e2a025905058db2790b452`,
  `audio_sha256=415cebdcad4984c3f77ee2aae19740d0900b37e275a933931165f12412d6d39a`,
  **13 604 614 B (13,0 MiB)**, 3,63 Mb/s. `verify_artifact ok=true`,
  `[0,450,899]`, `mismatches:[]`, `bit-exact`, `tolerance:null`; `ffprobe`
  h264 1080×1920 30/1 900 frames 30,000000 s + AAC 44100 Hz mono 30 s.
  Evidencia `/home/jp/opencode-render-v9/{render,verify,ffprobe,manifest}.json`
  y `qa/{storyboard,key_f0405_t13.5s,key_f0870_t29.0s}.png`; MP4 ignorado en
  `films/showcase/out/showcase30.mp4` (no commiteado).
- **9C split `render/cpu`:** `scene_render_v2.blood` 1 182 → **448 LOC** +
  `scene_render_v2_gbuffer.blood` (**496**) + `scene_render_v2_shading.blood`
  (**242**); `texture.blood` 1 068 → **463 LOC** + `texture_views.blood`
  (**117**), `texture_codec.blood` (**187**), `texture_etc.blood` (**256**),
  `texture_ktx2.blood` (**50**). API, `pub`, firmas y doc comments `///`
  idénticos, cuerpo literal; `pkg/blood3d/render/cpu/AGENTS.md` actualizado y
  docs generadas regeneradas (`docs/llms-full/blood3d.render.cpu.md`,
  `docs/llms-full.txt`). Corpus intactos
  (`HASH_L6_PBR_SCENE=5a562a75…`, `HASH_L2_MATERIAL_CHART=b768bbe3…`,
  `HASH_L10_PROCEDURAL_CHART=5c671c08…`); showcase f405
  `pixel_blake3=8c9467c4b78d58705efe67e4469de954f21ea542b59c2a0602578a155c9ce2e0`.
  `blood check`, 1438/1438 tests, `render/cpu` 317/317, goldens 19/19 ×3,
  lint 0.

## Ola 8 (integrada en `main`: 8A / 8B / 8C / 8D)

- **8A base exacta CPU-model en GPU (pre-8B; revertida en 9A):**
  `bench/browser/showcase-shaders.js` nuevo (PBR GLSL/WGSL y post exacto CPU:
  SSAO r2/0,75, PCF spiral 16-tap con sesgo de pendiente y suelo 0,08, SH9
  convolucionada, BRDF LUT f32 nearest, emisivo por luz, AgX+WB+sRGB) y
  `bench/browser/showcase-gpu.js` (cubemap GGX 3 niveles CPU, FBO/post propios
  en ambos backends, sin tocar shaders de producción; `gl-host.js` 18 996 B,
  `wgpu-host.js` 24 516 B). **Regresión medida** frente a v7 con los goldens
  pre-8B `5828a1fa…`: WebGL2 PSNR
  17,82/10,67/10,97/12,22/12,78 dB y SSIM 0,140/0,009/0,030/−0,046/−0,039;
  WebGPU 17,47/10,67/11,22/12,09/12,67 dB y SSIM 0,104/−0,003/0,118/0,009/0,005
  (v7 era hasta 24,07 dB / 0,852 en GL y 22,08 dB / 0,794 en WGPU). Ambos
  backends coinciden entre sí y el fondo está casi en paridad (RMSE ~10 en
  f180), pero la radiancia directa/especular queda 3–5× baja con divergencia
  estructural de normales/specular y cadena de mips GGX CPU (dos niveles 32²)
  frente al halving de mips exigido por GL/WGPU (`prefilter(0.5)` → 16²).
  **C9 NO cerrado**, sin render GPU de 900 frames; umbral intacto ≥ 30 dB y
  SSIM ≥ 0,95. Esos goldens quedan **obsoletos por 8B**. La carta C9 PBR frente
  a three.js r188 sigue intacta: **55,833 dB / 0,999985 / ΔE 0,0957**
  (`ok=true`). Evidencia `/home/jp/opencode-gpu-qa/v8/`. **9A revirtió esta
  base al arnés v7 + 8B y eliminó `showcase-shaders.js` por código muerto.**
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
  vs bytes lineares). **Receta documentada por 8B
  `e177b088aadca8ee99ffa83062f50e25aaaa801178fc733de4122b9c42f45db0`**
  (`CACHE_TAG=showcase-v8-01`, **contextual/histórico, no vigente**; ver
  reconciliación abajo), hashes CPU `ssaa:1 post neutral` f0/f180/f405/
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

## Estado del corto (vigente)

- **Render final vigente (9B, look 8B):** `video_sha256=ab2a6963…` /
  `recipe_hash=aaf92982…` (`ssaa:2`), **63,0 min**, 6 workers, **4,20 s/frame**
  (25,20 worker-s/frame), `verify_artifact ok=true` bit-exacto con audio
  (`415cebda…`, 13,0 MiB). Todos los renders anteriores (`25d776fb…` /
  `ab89cdf9…` de 7B, `172a8e79…`, `bb2a7310…`, `399106c4…`, `d8a0a356…` y sus
  recetas) quedan **históricos / invalidados** y no deben citarse como vigentes.
- **Reconciliación de hashes de receta:** el `e177b088…` documentado por 8B se
  calculó con `CACHE_TAG=showcase-v8-01`/contexto distinto y queda
  **histórico/contextual**; en `5c79879` los hashes reales del mismo look 8B son
  `e36ae9ba…` (`ssaa:1`) y `aaf92982…` (`ssaa:2`), y los goldens CPU de 9A
  sobre la copia aislada registran `91a580ca…` (`ssaa:1`, `post:neutral`), otra
  instantánea/contexto con los mismos píxeles: las 5 anclas `pixel_blake3`
  CPU `ssaa:1` f0/f180/f405/f540/f870 (`a4c7ad14…`/`019571be…`/`8c9467c4…`/
  `8d051e03…`/`b59cb116…`) coinciden **bit-exacto** entre 8B, 9A y el
  `ssaa:1` de `5c79879` (9B renderiza con `ssaa:2`).
- **QA visual del corto final (9B):** casco exterior opaco y sólido; sin
  bandas diagonales duras en pared ni parche rectangular en suelo f405; zorro
  completo con cola dentro de cuadro en f405 y f540; contraste/luz más ricos,
  sin recortes, acne ni banding evidente; títulos y créditos legibles.
  **Defectos menores residuales:** facetas low-poly propias del zorro, leve
  moteado suave del suelo y gradiente diagonal muy tenue en pared f870 (difuso,
  no las bandas de 7B).
- **C9 (no cerrado):** tras 9A la mejor medición es WebGL2 18,53–24,27 dB /
  SSIM 0,380–0,847 y WebGPU 13,53–22,88 dB / SSIM 0,243–0,806 frente a los
  goldens post-8B; causa residual: divergencia estructural de
  especular/normales en DamaskHelmet y suelo f180, porque los shaders de
  producción difieren del BRDF/SH9/IBL CPU. Umbral intacto ≥ 30 dB y SSIM
  ≥ 0,95, sin `ok` falseado ni render GPU de 900 frames. Carta C9 PBR frente a
  three.js r188 intacta: 55,833 dB / 0,999985 / ΔE 0,0957 (`ok=true`).

## Contexto histórico (Ola 7) y splits

- **7C** IBL bilineal (fix rectángulo del suelo); **7D** color único en
  `pipeline_v2` (compensación explícita en `films/showcase/scene.blood` que 8B
  ya no necesita); **7E** split glTF; **7A** arnés GPU alineado a los goldens
  `5828a1fa…` (pre-8B, superado por 8A/8B); **7B** render final
  `25d776fb…`/`ab89cdf9…` (invalidado por el look 8B).
- **Splits completados:** 7E (`loaders/gltf`), 8D (`video/pipeline_v2.blood`) y
  9C (`render/cpu`: `scene_render_v2.blood` y `texture.blood`), sin cambios de
  API ni de píxeles. **Deuda PT de doble sRGB resuelta en 8C** (una sola OETF
  sRGB; `frozen_showcase_look` explícito en `examples/pt-showcase`, intencional).

## Deudas conocidas

- **C9** (paridad perceptual CPU↔GPU del showcase, arriba); el render final de
  900 frames con el look 8B ya **no está pendiente** (9B, `ab2a6963…`).
- Sin **GI en tiempo real, SSR, TAA ni DOF** en el render en vivo de la 1.0
  (la cobertura TSL de `docs/parity-inventory.md` no da esos efectos en vídeo).
- La evaluación T1–T6 y el delta T6↔T1 siguen sin ejecutarse:
  [`bench/ai_readiness.md`](../bench/ai-readiness.md) solo registra métricas
  observables, sin estimaciones.

## Seguir leyendo

[`AGENTS.md`](../AGENTS.md) · [`README.md`](../README.md) ·
[`skills/blood3d/SKILL.md`](../skills/blood3d/SKILL.md) ·
[`docs/llms.txt`](llms.txt) · [`docs/mcp.md`](mcp.md)
