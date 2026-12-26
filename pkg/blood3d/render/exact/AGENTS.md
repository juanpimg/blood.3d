# AGENTS · render.exact

Snapshot binario `B3DX` y visibilidad exacta para el modo bit-exact CPU↔GPU (D2).

## Contrato

- `scene.blood`: `ExactScene`/material/luz/cámara + `encode_exact_scene`/`decode_exact_scene`/`exact_scene_hash`. Formato `B3DX` v1, little-endian, sin padding, longitudes `u64`.
- `visibility.blood`: `ExactVisibility` (`tri_id` u32, `bary` 3×u32 Q16.16 sumando 65536, `depth` u32 Q16.16) + encode/decode/hash.
- `codec.blood`: cursor LE, helpers Q16.16, `ExactError` (`B3D-0077` bad magic, `B3D-0078` bad version, `B3D-0079` truncado).
- La captura CPU vive en `pkg/blood3d/render/cpu/exact_capture.blood` y se activa con `render_scene_v2_exact` (opt-in; `render_scene_v2` queda byte-idéntico).

## Invariantes

- Sin `float`/transcendentales en el camino exacto; solo enteros/Q16.16 y LUTs.
- `tri_id == 0xFFFF_FFFF` = fondo.
- Baricéntricas Q16.16 normalizadas a suma exacta 65536.
- Nada de globales mutables ni E/S.

## Probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test pkg/blood3d/render/exact
blood test pkg/blood3d/render/cpu -k "exact capture"
```
