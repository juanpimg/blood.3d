# AGENTS · blood3d.render.cpu

Rasterizador software **determinista** de `blood.3d`: el pipeline CPU completo de
M4. Es un paquete **opcional** (fuera del bundle wasm mínimo) y el backend de los
goldens: ninguna cifra de GPU se calibra contra él sin declararlo.

## Ficheros

| Fichero | Qué es |
|---|---|
| `framebuffer.blood` | `Framebuffer`, `ColorBuffer` (RGBA8 sRGB), `DepthBuffer` (f32 ZO) |
| `color.blood` | la transferencia sRGB compartida (`srgb_encode`, `srgb_decode`, `encode_rgba8`) |
| `raster.blood` | el rasterizador de M3: `Vertex`, `RasterState`, `raster_triangle` afín |
| `shade.blood` | el fragment trivial de M3 (`Fragment`, `shade_fragment`) |
| `clip.blood` | `ClipVertex`, `ClipSide`, Sutherland–Hodgman contra 6 planos, `to_ndc` |
| `pipeline.blood` | `ShaderVertex`, `VertexStage`, `WindowVertex`, `Winding`, `keep_face` |
| `texture.blood`, `texture_views.blood` | `SamplerState`, wrap repeat/clamp/mirror, nearest/bilinear, mips CPU, LE/f16; `TextureSampleDesc`, `sample_ex`, `sample_aniso_ex`, `AtlasGrid`, `sample_atlas`, `sample_layer` |
| `texture_codec.blood`, `texture_etc.blood`, `texture_ktx2.blood` | `TextureCodecError`, `CompressedFormat`, `DecodedKtx2`, `decode_bc`; tablas ETC/EAC y `decode_etc`; `decode_ktx2`, `ktx2_vk_format` |
| `blend.blood` | `blend_rgba`, `alpha_passes`, `write_pixel` (opaque/alpha/premultiplied/additive) |
| `shading.blood` | `ShadingModel` → rutina (8 canónicos + `Matcap`, `Shadow`, `Distance`), `normalize3`, `dot3`, `cross3` |
| `materials_ext.blood` | `apply_ao_map`, `matcap_uv`, `shade_matcap`, `shade_shadow_material` (usados por v2), `shade_material_physical` |
| `draw.blood` | `DrawState`, `DrawStats`, `draw_clip_triangle`, `draw_line`, `draw_point` |
| `vertex.blood` | `CpuDrawError`, `read_vertex` (layout declarativo), `validate_run`, `draw_geometry` |
| `scene.blood` | `SceneDraws`, `SceneCamera`, `ListOptions`, `build_scene_list` (culling + orden) |
| `scene_render.blood` | `render_list`, `render_list_with_shadows`, `SceneStats`, `normal_matrix`, la resolución de material y textura |
| `shadow.blood` | `ShadowMap`, `ShadowConfig`, pase de sombras opcional (`render_shadow_map`, `apply_shadow_pass`) |
| `band.blood` | `BandSlot`, `band_slots`, `render_bands` (binning por bandas), `slots_resolve` |
| `supersample.blood` | `Supersample`, `supersample_resolve` (RGBA8), `supersample_resolve_hdr` (HDR lineal), `supersample_resolve_aux` (depth/velocity) |
| `scene_render_v2.blood` | orquestador v2: `EnvironmentMapView`, `V2MorphInput`, `V2Deform`, `TileRange`, `RenderV2Scratch`, `v2_effective_config`, `render_v2_core`, `RenderV2Csm`, `RenderV2Input`, `render_scene_v2` |
| `scene_render_v2_gbuffer.blood` | `pbr_maps_of`, deform/vertices, `v2_geometry_pass`, clip y raster al G-buffer |
| `scene_render_v2_shading.blood` | `shade_pixel_v2`, `v2_shadow_for_light`, `shade_region_v2`, `encode_hdr_to_fb` |
| `renderer.blood`, `renderer_hdr.blood` | estado y `CpuTape`/`Renderer.Cpu` RGBA8; `HdrCpuState`, `CpuHdrTape`/`Renderer.CpuHdr` lineal HDR (mismo namespace, split literal) |

## API pública (resumen)

- `Framebuffer.new(w, h)`, `from_target(t)`, `pixel_bytes`, `pixels`, `depth_values`,
  `clear`, `read_pixels`.
- `ClipVertex`, `ClipSide`, `CLIP_PLANES`, `MAX_CLIPPED_VERTICES`, `ClipPolygon`,
  `ClipScratch`, `clip_distance`, `clip_inside`, `clip_intersect`, `clip_against`,
  `clip_polygon_into`, `clip_triangle`, `clip_triangle_into`, `to_ndc`,
  `Perspective`, `narrow`.
- `ShaderVertex` (`at`, `attr`, `with_attr`), `ATTR_UV0|COLOR|NORMAL|TANGENT`,
  `VertexStage`, `Winding`, `shade_shader_vertex`, `clip_to_window`,
  `signed_area2`, `is_front_face`, `keep_face`.
- `SamplerState` (`linear`, `nearest`), `WrapMode`, `FilterMode`,
  `level_offset|width|height`, `wrap_coord`, `texel_coord`, `decode_texel`,
  `sample`, `sample_bytes`, `select_level`, `generate_mips`.
- `blend_rgba`, `alpha_passes`, `clamp01`, `decode_pixel`, `write_pixel`.
- `ShadeMaterial.of(m)`, `Surface`, `Lighting`, `DirLight`, `BaseColorMap`,
  `shade_surface`, `blinn_highlight`, `ggx_specular`, `apply_base_color_map`.
- `DrawState`, `DrawStats`, `draw_triangle`, `draw_triangle_staged`,
  `draw_triangle_staged_into`, `draw_clip_triangle`, `draw_clip_triangle_into`,
  `draw_line`, `draw_line_into`, `clip_segment`, `draw_point`, `draw_point_into`.
- `CpuDrawError` (`B3D-0029`..`B3D-0031`), `read_attribute`, `read_vertex`,
  `validate_run`, `projected_y_range`, `draw_geometry`, `draw_geometry_into`,
  `draw_line_staged`, `draw_line_staged_into`, `draw_point_staged`,
  `draw_point_staged_into`.
- `MeshBinding`, `SceneDraws`, `SceneCamera`, `OverrideMaterial`, `ListOptions`,
  `build_scene_list`, `mul_vec4`, `transform_point`.
- `SceneStats`, `SceneRenderOptions`, `render_list`, `render_list_at`,
  `render_list_with_shadows`, `normal_matrix`, `base_color_map_of`.
- `RenderV2Scratch.new_ssaa(target, ssaa)` (`1..=4`), `RenderV2Input`,
  `RenderV2Csm`, `render_scene_v2(mut input)`, `v2_effective_config`,
  `Supersample.new`, `supersample_resolve`, `supersample_resolve_hdr`,
  `supersample_resolve_aux`.
- `ShadowMode`, `ShadowConfig`, `ShadowMap`, `ShadowRenderOptions`,
  `ShadowPassStats`, `SHADOW_IDENTITY_MAT4`, `shadow_mat4_columns`,
  `shadow_light_view_proj`, `render_shadow_map`, `apply_shadow_pass`.
- `VsmMoments`, `vsm_chebyshev_visibility`, `compute_csm_splits` (`p2_shadows.blood`).
- `BandSlot`, `band_slots`, `slots_clear`, `slots_resolve`, `render_bands`,
  `band_first_row`, `band_rows`.

## Invariantes

- **Determinismo primero.** Nada de reloj ni aleatoriedad. La ventana se
  transforma con el orden de M3 (`(x*0.5+0.5)*w + x0`), los vértices se
  redondean a 1/256 px con *half away from zero* y el recorte se decide con
  funciones de borde exactas en f64 sobre el punto de muestra (+0.5, +0.5).
- **Culling por área firmada.** `Winding` se declara en ventana (Y abajo): `Ccw`
  conserva área positiva y `Cw` negativa. Como NDC es Y arriba, la convención de
  geometría del motor (glTF 2.0 y builders: frontal CCW en NDC, `cross` hacia
  fuera) da área negativa: `render_scene_v2` usa `Winding.Cw` con `Cull.Back`,
  mientras `draw`/goldens M3 conservan su `winding` explícito. `keep_face` es el
  único oráculo de culling.
- **Interpolación perspectiva-correcta.** `sum(l_i * a_i / w_i) / sum(l_i / w_i)`
  para todo atributo; la profundidad se interpola afín en espacio de ventana
  (que es exactamente lo que el z-buffer ZO necesita). Los atributos constantes
  se devuelven sin tocar (atajo de atributo constante de M3).
- **Clipping no cambia lo visible.** Aceptación y rechazo triviales antes de
  cualquier intersección; una re-clip de un polígono ya recortado es idéntica.
- **`DrawState` es un valor.** Un draw lleva su viewport, winding, cull, blend,
  material, luz y mapa: nunca lee estado ambiente ni caches ocultas. Toda la
  cadena interna lo pasa por préstamo de lectura (`view DrawState`).
- **Cero asignaciones por draw.** `draw_clip_triangle`, `draw_line`,
  `draw_point` y `draw_geometry` no reservan: el polígono recortado, los
  vértices y los contadores viven en la pila (`B-ALLOC-HOT`).
- **Ownership del camino `_into`.** `ClipScratch` (dos `ClipPolygon` en ping-pong,
  propiedad del llamador) permite `clip_triangle_into`, `clip_polygon_into`,
  `draw_clip_triangle_into` y `draw_geometry_into` sin devolver un `ClipPolygon`
  de 728 B ni asignar. `DrawStats` se pasa por préstamo exclusivo (`mut stats`)
  en la cadena `_into`, y por valor en el bucle de fragmentos: medir en
  `canonical_640` mostró que atravesar `mut stats` hasta `shade_pixel` cuesta
  ~35 % por aliasaje con `Framebuffer`, mientras que mantenerlo como valor en
  el bucle caliente deja el rendimiento equivalente al de la ruta original.
  Las variantes `_into` y las públicas son bit-idénticas (tests de igualdad
  color + profundidad + contadores y `@budget(0 allocs, 0 copies)`).
- **Fan de recorte:** cada esquina del polígono recortado se transforma y
  redondea una sola vez; el vértice anterior se arrastra al siguiente triángulo
  del abanico en vez de recalcular `to_ndc`/`clip_to_window`.
- **Binning determinista de bandas.** `render_bands` proyecta el rango Y de cada
  draw (`projected_y_range`) y lo asigna, en orden, a las bandas que intersectan
  su bbox (margen 2 px + 1 fila); con una sola banda toma la ruta sin binning.
  `slots_resolve` suma los mismos contadores y la imagen es byte a byte idéntica.
- **`row_origin`** permite escribir un *band* en su propio framebuffer: el window
  transform lo usa como origen de filas y el framebuffer solo guarda esas filas.

## Supersampling (SSAA) del rasterizador v2

`RenderOptionsV2.ssaa` (`1..=4`) es real en el único punto de entrada
`render_scene_v2(mut input: RenderV2Input)`:

- `RenderV2Input` agrupa framebuffer, stores, cámara, luces, opciones, entorno,
  sombra y los modos opcionales `plan` (tiled), `csm` (4 cascadas), `deform`,
  `sampler` y `scratch`. Todos los llamadores usan este único entry point.
- `v2_effective_config` delega la escalera calidad→post en
  `blood3d.render.QualityPreset.post_settings`: no hay segunda tabla literal.
- `RenderV2Scratch.new_ssaa(target, s)` dimensiona el G-buffer y el HDR lineal
  a `width*s × height*s`, y mantiene `base_hdr`, `base_depth`, `base_velocity`,
  `final_hdr` y el composer de post a resolución de salida.
  `RenderV2Scratch.new(target)` equivale a `s = 1`, así que los goldens y el
  camino `ssaa = 1` son byte a byte idénticos a los de antes.
- `render_v2_core` rechaza (devolviendo estadísticas a cero, sin escribir píxeles)
  un `ssaa` fuera de `1..=4`, un scratch no aprovisionado para ese factor o un
  escalado que exceda `MAX_FRAME_TARGET_DIM`. `render_scene_v2` devuelve
  `RenderError.InvalidTarget` en esos casos de aprovisionamiento.
- **Dónde se aplica el resolve:** tras el sombreado y **antes** del post y del
  `ColorPipeline`; filtro de caja en HDR lineal `f64` en orden fijo (`sy`, `sx`),
  profundidad y velocidad con sub-muestra central para no difuminar siluetas.
  SSAO/DOF/bloom/TAA y tonemap + sRGB se ejecutan una sola vez a resolución de
  salida, idénticos con 1 o N workers.
- En `blood3d.video` (`execute_v2_session`), `ssaa > 1` amplía el target y
  resuelve antes de la pila de post/color del arnés, sin doble sRGB.

## Pase de sombras opcional (arquitectura)

`render_list_with_shadows` es la única puerta del pase de sombras y **está
desactivada por defecto** (`ShadowRenderOptions.enabled == false`): con la opción
apagada devuelve `render_list` sin tocar `ShadowMap`, así que los goldens siguen bit-idénticos.

Cuando se activa, el pase sigue dos fases sin tocar `shading.blood` ni
`draw.blood` (propiedad de otro agente):

1. **Profundidad desde la luz** (`render_shadow_map` en `shadow.blood`): limpia y
   reutiliza el `ShadowMap` del llamador, adopta `light_view_proj` y proyecta /
   rasteriza todos los triángulos del `RenderList` mediante
   `ShadowMap.raster_triangle_depth`. Devuelve `ShadowPassStats` (items, draws,
   triangles, shadowed_pixels).
2. **Atenuación post-sombreado** (`apply_shadow_pass` en `shadow.blood`): para
   cada píxel con `depth < 1`, reconstruye la posición mundial desde
   `inv(camera.view_proj)` y estima la normal con las derivadas de la base de
   esa inversa (orientada hacia la cámara), consulta
   `ShadowMap.visibility` (Basic / PCF3x3 / PCFSoft5x5) y atenúa solo los
   píxeles ocultos en espacio lineal (`srgb_decode_u8` → factor →
   `srgb_encode_u8`), manteniendo alfa y sin reescribir píxeles iluminados.

Es post-sombreado explícito porque `Framebuffer` ya guarda RGBA8 sRGB: multiplicar
la visibilidad en el shading exigiría tocar `shading.blood`/`draw.blood`. El coste
se mide con `@budget` (0 allocs, 0 copies) en `shadow_integration_tests.blood`.

## Filtrado anisotrópico del shading v2

`SamplerState.max_aniso` (`1..=MAX_ANISO_TAPS`, default `1`) y
`SamplerState.aniso(cap)` son el único knob; `RenderV2Input.sampler` lo expone
sin asignaciones. Con `1` los goldens siguen **byte a byte idénticos**. Con
`max_aniso > 1`, `v2_shade_piece` deriva `du`/`dv` de los barycéntricos y llama a
`sample_pbr_maps_deriv` → `sample_rgba8_deriv` → `sample_aniso_bytes_capped`
(0 allocs). Medido: MSE 5,22× menor en oblicuos 8:1; +5,75 dB frente a SSAA=4.
`SamplerState`: 12 → 16 B.

## Materiales de depuración/paridad en v2 (Mat-18..Mat-21)

`shade_pixel_v2` despacha sobre `MaterialKind` antes de la rama PBR, sin cambiar
los resultados de los materiales existentes. `v2_view_basis` deriva la base de
vista de `inv_vp` (ZO, Y-up) y `v2_geometry_pass` aplica `FLAG_FLAT_SHADING`
(normal de cara) para `Normal`:
- `Normal` (Mat-18): `n_view * 0.5 + 0.5`, sin luces; `FLAG_FLAT_SHADING` usa `cross(b-a, c-a)`.
- `Matcap` (Mat-19): textura en `MapSlot.BaseColor` muestreada con `matcap_uv(n_view)` y tint `color`; sin textura usa `shade_matcap`.
- `Shadow` (Mat-20): `shade_shadow_material(vis, color, opacity)` con visibilidad del `ShadowMap`/CSM (suelo 0); `alpha_mode: Blend`, sin color base.
- `Distance` (Mat-21): `blood3d.scene.DistanceMaterial.encode_depth` sobre posición mundial ZO desproyectada con `ndc.z = s.depth`; `emissive` = referencia, `roughness`/`metalness` = near/far, `MapSlot.Alpha` + `Mask` = alpha test.

## `B-SIMD` (transformación SoA→SoA)

El escalar se autovectoriza a YMM de 8 lanes. `transform_soa3_simd` usa
`std.simd.f32x8` (sin FMA): mediana 1 017 ‰ frente a 856 ‰ antes; igualdad bit a bit
fijada en `simd_tests.blood`.

Tests: `debug_materials_v2_tests.blood` (píxel esperado, UV, sombra, distancia,
flat shading, determinismo y 0 allocs).

## Captura exacta (bit-exact D2)

- `exact_capture.blood`: `ExactCapture`/`ExactCapturePlanes` (Q16.16) + `render_scene_v2_exact` captura `tri_id`/baricéntricas/depth y `hdr_q` display-linear sin tocar `render_scene_v2`.
- El camino normal (`render_scene_v2`) no cambia bytes; la captura es opt-in y `ExactCapture.disabled()` no asigna.
