# Estado vigente · blood.3d

> **Estado vigente (26 dic 2026, Ola 7 / M28 · Release 1.0).** Foto actual del
> checkout para agentes de IA, no acta histórica: las mediciones por ola están
> en [`bench/calibration.md`](../bench/calibration.md) y el plan (29 hitos) en
> [`docs/superpowers/plans/2026-12-23-blood-3d-roadmap.md`](superpowers/plans/2026-12-23-blood-3d-roadmap.md).

## Base verificable

- **Toolchain:** Blood `0.0.23` pinneada (`workspace.blood`), en
  `~/.blood/bin/blood` (`export PATH="$HOME/.blood/bin:$PATH"`).
- **Paquetes:** 50 paquetes en `pkg/` y `examples/` + el 51.º manifiesto de
  aplicación `films/showcase-pt` (55 filas en `docs/packages.md`, 17 apps).
- **Tests:** 1429/1429 (`BLOOD_NO_VERDICT_CACHE=1`), 19 goldens PNG bit-exactos
  en `--dev`/`--release`/`--release --guard`, `blood lint` 0 findings; MCP de
  vídeo 46/46 tests (44 de contrato + 2 de layout modular), sin Chrome real.
- **Puertas:** 8 subórdenes en `tools/ai-gates.sh` (`check lint test goldens
  size bench docs no-gpu`); verificación sin GPU: `tools/ai-gates.sh no-gpu`.
- **Presupuestos y paridad:** 51 `B-*` (31 congelados, 11 calibrados, 9
  provisionales) sin cambios de techo; 318/318 familias frente a three.js r188
  (69 huecos documentados en `docs/parity-gaps.md`); 75 códigos `B3D`.

## Ola 7 (integrada en `main`: 7C / 7D / 7E / 7A / 7B)

- **7C IBL cubemap (fix del rectángulo del suelo):** `CubeTexture.sample` en
  `pkg/blood3d/render/cpu/ibl.blood` pasa de nearest a interpolación bilineal
  determinista intra-cara (4 taps en orden fijo, `s == 0` seguro, 0 allocs):
  los mips GGX 16²/32² proyectaban texels como paralelogramos con saltos
  ~30/255. Test `ibl_tests.blood` (salto < 0,08; RED 0,25 → GREEN). Hashes
  showcase `cpu_raster ssaa:1` f180/f405/f870:
  `326a9864…` / `8f8aaa37…` / `3c9f5656…` (antes `ed165be0…` /
  `9b112c19…` / `7b147055…`). Evidencia visual
  `/home/jp/opencode-shadowfix/before_f405.png` y `after_f405.png`.
- **7D color único:** `pkg/blood3d/video/pipeline_v2.blood` aplica exposición,
  tonemap y OETF sRGB una sola vez (`apply_color_pipeline` / último paso de
  `execute_post_stack`); `rgba8_from_hdr` solo cuantiza con `linear_u8`.
  Se elimina la compensación de `films/showcase-pt/scene.blood` y se deja
  explícita en `films/showcase/scene.blood` (solo RGB) para conservar bit a bit
  el look congelado. Test `video/color_pipeline_tests.blood` (gris 0,5 → 188
  no 223, roundtrip 256, OETF única tras ACES/AgX). Hashes idénticos antes y
  después: showcase f180 `ed165be0…`, f405 `9b112c19…`, showcase-pt f0
  `f8fe472d…`.
- **7E split glTF:** `loaders/gltf/scene_import.blood` (1244 LOC / 17 `pub`)
  partido en `scene_import.blood` (336), `scene_import_materials.blood` (264),
  `scene_import_geometry.blood` (235) y `scene_import_hierarchy.blood` (412),
  todos ≤ 600 LOC, mismos 17 `pub`, doc comments y namespace; hash showcase
  f405 `9b112c19…` idéntico en copia aislada.
- **7A arnés GPU alineado a goldens CPU frescos:** 4 ficheros
  (`bench/browser/showcase-gpu.js`, `wgpu-host.js`, `shaders.js`,
  `pkg/blood3d/host.web.wgpu/pbr.blood`): culling exterior del casco
  (`cullFace(BACK)` / `cullMode:'back'`), OETF sRGB doble en post GL y WGSL
  (`k==3`), albedo sRGB-decodeado de backdrop/mármol, SH9 convolucionada
  (`λ=1, ⅔, ¼`) en mip 5 CPU y `WGSL sh9_irradiance`, y `be=0,5`. Goldens
  `cpu_raster`, `post:neutral`, `ssaa:1`, frames 0/180/405/540/870,
  `recipe_hash=5828a1fa…` (post-6E/7C/7D, casco exterior sólido). Sustituye
  las métricas preliminares obsoletas de 6A.
- **7B render final vigente:** `films/showcase`, 900 frames 1080×1920,
  `ssaa: 2`, `quality final`, `post neutral`, `cpu_raster bit-exact`, 6 workers
  (`nice -n 10`), 4062,5 s total (4,514 s/frame; 706 renderizados + 194
  reutilizados). `recipe_hash=ab89cdf92ec766332670104597b84b1d406534074713d234e0ca5e92a9c4393b`,
  `video_sha256=25d776fb5fcc8b34c61cb5976fe9d21e28b945bdb2fb2caad89c4caec8e8d6d9`,
  `audio_sha256=415cebdcad4984c3f77ee2aae19740d0900b37e275a933931165f12412d6d39a`,
  13 414 033 B (12,79 MiB); `verify_artifact ok=true`
  (`checked_frames=[0,450,899]`, `mismatches=[]`), `ffprobe` h264 1080×1920
  30/1 900 frames 30,000000 s + AAC 44100 Hz mono; acta en
  `bench/calibration.md` (Ola 7 f). `bb2a7310…`, `172a8e79…`, `399106c4…` y
  `d8a0a356…` son **históricos y superados**. El MP4 copiado en
  `films/showcase/out/showcase30.mp4` es artefacto ignorado (no commitear).

## Pendientes de Ola 7

- **C9 (no cerrado, 7A integrado):** umbral intacto **≥ 30 dB y SSIM global
  ≥ 0,95**, sin render GPU de 900 frames ni `ok` falseado. PSNR dB / SSIM
  antes→después contra los goldens frescos `5828a1fa…` (f0/f180/f405/f540/f870):
  WebGL2 **17,84 / 17,30 / 18,61 / 21,58 / 24,07 dB** y SSIM **0,364 / 0,652 /
  0,652 / 0,734 / 0,852**; WebGPU **18,95 / 14,14 / 17,38 / 20,37 / 22,08 dB**
  y SSIM **0,468 / 0,353 / 0,584 / 0,709 / 0,794**. Causas dominantes
  residuales (f180 RMSE fondo/casco/suelo: GL 4,7/32,7/56,2; WGPU
  11,8/71,0/56,8): falta SSAO CPU (`0,75`, `r=2`), PCF sin suelo ambiental
  `0,08` ni bias de pendiente, IBL especular prefiltrado 4 niveles vs
  `roughnessToMip`, `evaluate_pbr` con `(1-fv)(1-fl)·ao` y emisivo por luz
  (5×), y divergencia PBR WGSL en el casco. La carta C9 PBR frente a three.js
  r188 sigue intacta: **55,833 dB / 0,999985 / ΔE 0,0957** (`ok=true`).
- **QA visual 7B y defectos abiertos:** casco **exterior sólido** en f405/f870
  (visor/paneles PBR, detalle cyan, sin interior hueco ni transparencia),
  **7C resuelto** (sin rectángulos IBL luminosos en suelo/fondo), f540 zorro en
  cuadro con contacto/sombra visibles, títulos/créditos legibles («MATERIA Y
  LUZ», «GEOMETRÍA, LUZ Y DETALLE»), sin sobreexposición ni acne. Defectos
  restantes para siguientes iteraciones: **bandas diagonales sutiles en la
  pared de fondo**, **parche rectangular tenue en el suelo en f405**,
  **iluminación algo plana/deslavada** y **cola del zorro cortada en el borde
  izquierdo en f405**. **C9 no cerrado**, pendiente de las próximas iteraciones
  (umbral intacto ≥ 30 dB y SSIM ≥ 0,95).

## Ola 6 (contexto histórico)

- **6E culling CPU:** `v2_clip_triangle` usa `Winding.Cw` para conservar el
  exterior de los glTF frontales CCW en NDC; casco y zorro correctos. Placa
  residual del suelo corregida después por 7C.
- **6C/6D MCP y paridad:** servidor partido en `blood3d_mcp_lib/` (46/46 tests);
  `detect_format` reconoce TGA 24/32-bit y `load_image` llega a `decode_tga`
  (`LD-02`), huecos 75→69 sin tocar el manifiesto de 318 familias.
- **6B/6A:** render 900 frames y arnés GPU de 6A quedaron invalidados por 6E
  (y las mediciones de C9 también por 7C); ver estado pendiente arriba.

## Deudas conocidas

- `pkg/blood3d/video/pipeline_v2.blood` ya no codifica sRGB dos veces, pero
  `render.pt.exr.pt_rgba8_from_hdr` **sigue codificando dos veces**: deuda
  abierta, documentada y fuera del alcance de 7D.
- Sin **GI en tiempo real, SSR, TAA ni DOF** en el render en vivo de la 1.0
  (la cobertura TSL de `docs/parity-inventory.md` no da esos efectos en vídeo).
- La evaluación T1–T6 y el delta T6↔T1 siguen sin ejecutarse:
  [`bench/ai_readiness.md`](../bench/ai_readiness.md) solo registra métricas
  observables, sin estimaciones.

## Seguir leyendo

[`AGENTS.md`](../AGENTS.md) · [`README.md`](../README.md) ·
[`skills/blood3d/SKILL.md`](../skills/blood3d/SKILL.md) ·
[`docs/llms.txt`](llms.txt) · [`docs/mcp.md`](mcp.md)
