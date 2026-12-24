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
| `texture.blood` | `SamplerState`, wrap repeat/clamp/mirror, nearest/bilinear, mips CPU |
| `blend.blood` | `blend_rgba`, `alpha_passes`, `write_pixel` (opaque/alpha/premultiplied/additive) |
| `shading.blood` | `ShadingModel` → rutina (`Unlit`, `Normal`, `Depth`, `Lambert`, `Phong`, `Pbr`, `Line`, `Points`) |
| `draw.blood` | `DrawState`, `DrawStats`, `draw_clip_triangle`, `draw_line`, `draw_point` |
| `vertex.blood` | `CpuDrawError`, `read_vertex` (layout declarativo), `validate_run`, `draw_geometry` |
| `scene.blood` | `SceneDraws`, `SceneCamera`, `ListOptions`, `build_scene_list` (culling + orden) |
| `scene_render.blood` | `render_list`, `SceneStats`, `normal_matrix`, la resolución de material y textura |
| `band.blood` | `BandSlot`, `band_slots`, `render_bands` (camino de 4 hilos), `slots_resolve` |

## API pública (resumen)

- `Framebuffer.new(w, h)`, `from_target(t)`, `pixel_bytes`, `pixels`, `depth_values`,
  `clear`, `read_pixels`.
- `ClipVertex`, `ClipSide`, `CLIP_PLANES`, `MAX_CLIPPED_VERTICES`, `ClipPolygon`,
  `clip_distance`, `clip_inside`, `clip_intersect`, `clip_against`, `clip_triangle`,
  `to_ndc`, `Perspective`, `narrow`.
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
  `draw_clip_triangle`, `draw_line`, `clip_segment`, `draw_point`.
- `CpuDrawError` (`B3D-0029`..`B3D-0031`), `read_attribute`, `read_vertex`,
  `validate_run`, `draw_geometry`, `draw_line_staged`, `draw_point_staged`.
- `MeshBinding`, `SceneDraws`, `SceneCamera`, `OverrideMaterial`, `ListOptions`,
  `build_scene_list`, `mul_vec4`, `transform_point`.
- `SceneStats`, `SceneRenderOptions`, `render_list`, `render_list_at`,
  `normal_matrix`, `base_color_map_of`.
- `BandSlot`, `band_slots`, `slots_clear`, `slots_resolve`, `render_bands`,
  `band_first_row`, `band_rows`.

## Invariantes

- **Determinismo primero.** Nada de reloj ni aleatoriedad. La ventana se
  transforma con el orden de M3 (`(x*0.5+0.5)*w + x0`), los vértices se
  redondean a 1/256 px con *half away from zero* y el recorte se decide con
  funciones de borde exactas en f64 sobre el punto de muestra (+0.5, +0.5).
- **Culling por área firmada.** `Winding` se declara en NDC (Y arriba); el
  transform a ventana invierte el signo, así que la cara frontal tiene área de
  ventana **positiva** para `Ccw`. `keep_face` es el único oráculo de culling.
- **Interpolación perspectiva-correcta.** `sum(l_i * a_i / w_i) / sum(l_i / w_i)`
  para todo atributo; la profundidad se interpola afín en espacio de ventana
  (que es exactamente lo que el z-buffer ZO necesita). Los atributos constantes
  se devuelven sin tocar (atajo de atributo constante de M3).
- **Clipping no cambia lo visible.** Aceptación y rechazo triviales antes de
  cualquier intersección; una re-clip de un polígono ya recortado es idéntica.
- **`DrawState` es un valor.** Un draw lleva su viewport, winding, cull, blend,
  material, luz y mapa: nunca lee estado ambiente ni caches ocultas.
- **Cero asignaciones por draw.** `draw_clip_triangle`, `draw_line`,
  `draw_point` y `draw_geometry` no reservan: el polígono recortado, los
  vértices y los contadores viven en la pila (`B-ALLOC-HOT`).
- **`row_origin`** permite escribir un *band* en su propio framebuffer: el
  viewport sigue siendo el del frame y el índice de fila se desplaza. Es lo que
  hace que `render_bands` sea bit-idéntico al render secuencial.
- **Errores tipados, nunca traps.** `validate_run` es la puerta de un run de
  índices; `CpuDrawError` tiene códigos `B3D` registrados y testeados.

## Cómo probar

```sh
BLOOD="$HOME/.blood/bin/blood"
"$BLOOD" test pkg/blood3d/render/cpu                 # ~90 tests
"$BLOOD" test pkg/blood3d/render/cpu -k clip         # un bloque
"$BLOOD" test pkg/blood3d/render/cpu --release       # el camino optimizado
tools/ai-gates.sh no-gpu                             # la puerta completa
```

Los goldens de imagen viven en `blood3d.testing` (`cpu_golden_tests.blood`): el
hash BLAKE3 del framebuffer es el golden, y un byte de deriva lo rompe.

## Frontera

`render.cpu` es núcleo opcional. Depende de `render`, `core`, `math`, `scene`,
`geometry`, `material` y `resource`; **no** nombra `gpu`, `ui`, FFI ni `std.sys`.
Los tipos de cámara y luz son un vocabulario local (`SceneCamera`, `Lighting`)
marcado `TODO(M2/M9)` hasta que el payload de escena los lleve.
