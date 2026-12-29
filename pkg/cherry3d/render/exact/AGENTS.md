# AGENTS · render.exact

Snapshot binario `B3DX` y visibilidad exacta para el modo bit-exact CPU↔GPU (D2).

## Contrato

- `scene.blood`: `ExactScene`/material/luz/cámara + `encode_exact_scene`/`decode_exact_scene`/`exact_scene_hash`. Formato `B3DX` v1, little-endian, sin padding, longitudes `u64`.
- `visibility.blood`: `ExactVisibility` (`tri_id` u32, `bary` 3×u32 Q16.16 sumando 65536, `depth` u32 Q16.16) + encode/decode/hash.
- `codec.blood`: cursor LE, helpers Q16.16, `ExactError` (`B3D-0077` bad magic, `B3D-0078` bad version, `B3D-0079` truncado).
- `shade.blood`: `exact_shade_lambert` (normal por baricéntricas + Lambert + color sobre `ExactVisibility`), `exact_shade_pbr` (normal + `q16_pbr_direct` escalado por sombra por píxel + ambiente `q16_sh9_eval` modulado por base) `exact_shade_pbr_textured` (interpola UV, muestrea `base_tex` RGBA8 bilineal repeat y modula la base) `exact_shade_pbr_ibl` (directo con sombra + indirecto difuso + especular IBL cubemap/BRDF LUT + emisivo + combine) y `exact_shade_pbr_mapped` (añade tangentes interpoladas, TBN, normal map y ORM).
- `math.blood` PBR: `q16_rcp`/`q16_div`, `q16_f0`, `q16_fresnel`, `q16_ggx_d`, `q16_smith_g1`, `q16_pbr_direct` (Cook-Torrance + Lambert) y `q16_sh9_eval` (irradiancia SH9 3 canales).
- `math.blood` post: `q16_sqrt`, `q16_luma`, `q16_film_grain` (hash + roll-off), `q16_vignette` (smoothstep radial), `q16_agx_apply` (LUTs `AGX_CURVE_LUT`/`POW22_LUT` de `tables.blood`).
- `math.blood` texturas: `q16_floor16`, `q16_wrap`, `q16_from_u8`, `q16_lerp`, `q16_bilinear4` y `q16_sample_rgba8` (bilineal Q16.16 repeat).
- `math.blood` sombras: `q16_shadow_tap` y `q16_shadow_pcf4` (PCF 4 taps, clamp-to-edge, bias).
- `math.blood` normal mapping: `q16_cross3`, `q16_tbn_tangent`, `q16_tbn_bitangent`, `q16_normal_map` (decodifica 2·rgb−1, escala xy, clamp z≥0, TBN) y `q16_apply_orm` (rugosidad/metalness por canales G/B).
- `math.blood` IBL: `q16_cube_face_uv` (selección de cara + UV Q16.16), `q16_ibl_mip` (LOD GGX), `q16_cube_sample_face` y `q16_ibl_sample` (bilineal clamp-to-edge por cara); split-sum `q16_reflect3`, `q16_brdf_lut_sample` (índice floor/clamp) y `q16_ibl_specular` (`env * (f0*ab0 + ab1)`); indirecto `q16_pbr_indirect` (diffuse IBL con Fresnel/metal/AO) y `q16_pbr_combine` (directo + indirecto + spec + emisivo); grade `q16_exposure_balance` y `q16_agx_graded` (exposición + balance de blancos antes de AgX); luz puntual `q16_point_light` (dirección + ventana de rango + caída 1/(d²+1)).
- `stages.blood` etapas post: `q16_blend_over` (overlay alpha), `q16_ssao_factor`/`q16_ssao_apply` (SSAO 8 vecinos), `q16_bright_pass`/`q16_bloom_combine` (bloom) y `q16_fxaa_cross` (FXAA-lite 5 taps).
- `wire.blood`: `exact_shade_table(list, scene, geometries, materials)` extrae normales (mundo, Q16.16) y base/metal/rough por triángulo en el mismo orden que la captura de visibilidad.
- La captura CPU vive en `pkg/cherry3d/render/cpu/exact_capture.blood` y se activa con `render_scene_v2_exact` (opt-in; `render_scene_v2` queda byte-idéntico).
- `tools/gen-exact-shaders.sh --write|--check` genera `bench/browser/exact-tables.js` desde `tables.blood`/`math.blood`: LUT sRGB, Q16.16 en JS, GLSL ES 3.00 y WGSL (mul con emulación 64-bit en 32-bit). `math.blood` añade `q16_dot3`, `q16_bary3`, `q16_rsqrt` (Newton), `q16_normalize3` y `q16_lambert`. `shade.blood` compone esas primitivas en `exact_shade_lambert`. `bench/browser/exact-render.js` expone `renderExactGL2`/`renderExactWGPU`/`renderExact(backend, fx)` y `sceneBytesJs`; `bench/browser/exact-scene.html` y `showcase-gpu.html?exact=1` (ruta `exactMain` del arnés) renderizan el fixture exacto en GPU con bytes idénticos a la referencia Blood. `bench/browser/exact-probe.html` compara CPU/WebGL2/WebGPU bit a bit (8 ops × 64 vectores + plano HDR 16×16 con dither Bayer4 = `encode_rgba8_plane` + 33 ops de shading/post × 64 vectores incl. `shade_pixel`, `pbr_pixel`, `sh9_pixel`, `pbr_full_pixel`, `grain_pixel`, `vignette_pixel`, `agx_pixel`, `tex_pixel`, `shadow_pixel`, `ibl_pixel`, `mip_pixel`, `overlay_pixel`, `ssao_pixel`, `bloom_pixel`, `fxaa_pixel`, `reflect_pixel`, `brdf_pixel`, `ibl_spec_pixel`, `indirect_pixel`, `combine_pixel`, `grade_pixel`, `point_pixel`, `normal_map_pixel` y `orm_pixel`) y un plano multi-píxel 16×16 real (`bench/browser/exact-scene-fixture.js`, generado por `tools/cherry3d exact-fixture`: visibilidad capturada + `exact_shade_table` + `exact_shade_pbr_mapped` con tangentes/normal/ORM + cadena post completa FXAA/SSAO/bloom/overlay/grano/viñeta/AgX graduado + encode): CPU Blood == CPU JS == WebGL2 == WebGPU, 0 mismatches (multi-pass: pase de sombreado a HDR Q16.16 y pase de post). `tools/tests/gen_exact_shaders_test.sh` prueba frescura.

## Invariantes

- Sin `float`/transcendentales en el camino exacto; solo enteros/Q16.16 y LUTs.
- `tri_id == 0xFFFF_FFFF` = fondo.
- Baricéntricas Q16.16 normalizadas a suma exacta 65536.
- Nada de globales mutables ni E/S.

## Probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test pkg/cherry3d/render/exact
blood test pkg/cherry3d/render/cpu -k "exact capture"
```
