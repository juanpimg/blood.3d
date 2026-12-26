# Estado vigente · blood.3d

> **Estado vigente (26 dic 2026, Ola 6 / M28 · Release 1.0).** Foto actual del
> checkout para agentes de IA, no acta histórica: las mediciones por ola están
> en [`bench/calibration.md`](../bench/calibration.md) y el plan (29 hitos) en
> [`docs/superpowers/plans/2026-12-23-blood-3d-roadmap.md`](superpowers/plans/2026-12-23-blood-3d-roadmap.md).

## Base verificable

- **Toolchain:** Blood `0.0.23` pinneada (`workspace.blood`), en
  `~/.blood/bin/blood` (`export PATH="$HOME/.blood/bin:$PATH"`).
- **Paquetes:** 50 paquetes en `pkg/` y `examples/` + el 51.º manifiesto de
  aplicación `films/showcase-pt` (55 filas en `docs/packages.md`, 17 apps).
- **Tests:** 1425/1425 (`BLOOD_NO_VERDICT_CACHE=1`), 19 goldens PNG bit-exactos
  en `--dev`/`--release`/`--release --guard`, `blood lint` 0 findings; MCP de
  vídeo 46/46 tests (44 de contrato + 2 de layout modular), sin Chrome real.
- **Puertas:** 8 subórdenes en `tools/ai-gates.sh` (`check lint test goldens
  size bench docs no-gpu`); verificación sin GPU: `tools/ai-gates.sh no-gpu`.
- **Presupuestos y paridad:** 51 `B-*` (31 congelados, 11 calibrados, 9
  provisionales) sin cambios de techo; 318/318 familias frente a three.js r188
  (69 huecos documentados en `docs/parity-gaps.md`); 75 códigos `B3D`.

## Ola 6

- **Culling CPU (6E, correctivo):** `v2_clip_triangle` usa `Winding.Cw` para
  que `keep_face` (área firmada en ventana Y-abajo) conserve el exterior de los
  glTF frontales CCW en NDC; casco y zorro correctos sin tocar layouts ni
  importador. Showcase f180 `e623cbaf…→ed165be0…`, f405 `920609d8…→9b112c19…`.
- **Render 900 frames (6B):** completado y verificado en copia congelada de
  `a4e34c9` con look 5C y `ssaa: 2` (63,4 min, 6 workers, `recipe
  399106c4…`, `video_sha256=172a8e79…`), **pero invalidado por 6E** (casco
  hueco pre-fix): el render final de 900 frames con exterior sólido queda
  **pendiente para Ola 7** y no se publica ningún hash nuevo.
- **GPU showcase y C9 (6A):** arnés WebGL2/WebGPU alineado al look 5C con
  emisión/sRGB una sola vez; goldens CPU regenerados **pre-6E**
  (`recipe=cce05ae5…`, 13,6–16,4 dB WebGL2 / 12,7–17,8 dB WebGPU). Esas
  métricas quedan **obsoletas por 6E**: C9 no está cerrado y habrá que
  regenerar goldens CPU post-6E y revisar las compensaciones de culling del
  arnés en Ola 7. La carta C9 PBR sigue intacta (55,833 dB / 0,999985).
- **MCP modular y paridad (6C/6D):** servidor partido en `blood3d_mcp_lib/`
  (≤ 578 LOC por módulo, 46/46 tests); `detect_format` reconoce TGA 24/32-bit
  y `load_image` llega a `decode_tga` (`LD-02`), huecos 75→69 sin tocar el
  manifiesto de 318 familias.

## Ola 5 (contexto histórico)

- **Wasm:** `examples/web-gltf` = **40 554 B brotli** bajo 0.0.23, por debajo
  de three.js r188; `B-WASM-GLTF` (98 304 B, congelado) con 57 750 B de margen.
- **Showcase CPU:** look AgX, receta
  `d8a0a35625db17eb98c98e242432082c25c420d90a509d8e46f8700a94d785f6`; su
  `video_sha256=bb2a7310…` quedó invalidado por cambio de receta.
- **PT:** `cpu_pt` integrado en `render_video`/`render_farm`/`preview_frame`/
  `verify_artifact`, con cono filtrado y mips; corto en `films/showcase-pt`
  (360×640, 60 frames, 2 spp, `full` bit-exacto). IBL PT **analítica** (sin
  mips anisotrópicos ni multiple-scattering completo).

## Deudas conocidas

- Rectángulo claro acotado en el suelo del showcase tras 6E (posible frontera
  frustum de `v2_shadow_for_light` o tile post): pendiente de Ola 7.
- `pkg/blood3d/video/pipeline_v2.blood:1052-1072` codifica **sRGB dos veces**;
  `films/showcase-pt/scene.blood` lo compensa con
  `linear_u8(srgb_decode_u8(d))` para `post: neutral`. No se toca el pipeline
  compartido para no invalidar los goldens de `showcase`.
- Sin **GI en tiempo real, SSR, TAA ni DOF** en el render en vivo de la 1.0
  (la cobertura TSL de `docs/parity-inventory.md` no da esos efectos en vídeo).
- La evaluación T1–T6 y el delta T6↔T1 siguen sin ejecutarse:
  [`bench/ai_readiness.md`](../bench/ai_readiness.md) solo registra métricas
  observables, sin estimaciones.

## Seguir leyendo

[`AGENTS.md`](../AGENTS.md) · [`README.md`](../README.md) ·
[`skills/blood3d/SKILL.md`](../skills/blood3d/SKILL.md) ·
[`docs/llms.txt`](llms.txt) · [`docs/mcp.md`](mcp.md)
