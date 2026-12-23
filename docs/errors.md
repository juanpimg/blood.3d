# Errores B3D

Registro estable de los códigos de error de blood.3d. Un código `B3D-XXXX`
identifica una causa, no un sitio: el mismo código puede emitirse desde varios
paquetes, pero siempre con el mismo significado.

**Regla:** todo código emitido está registrado y documentado; todo código
registrado se emite. Un código no se reutiliza ni se renumera: si una causa
desaparece, la fila se queda con `deprecated`. `tools/check-b3d.sh` verifica
las dos direcciones sobre los `.blood` del repo y este registro.

Formato de un diagnóstico: `B3D-000N: <causa> (<campo>=<valor> ...) ·
suggestion: <sugerencia>`, sin asignar más de lo que el `Bytes` del llamador
ya posee (`CoreError.describe`).

| Code | Symbol | Cause | Suggestion | First seen | Test |
|---|---|---|---|---|---|
| B3D-0001 | `CoreError.InvalidHandle` | Un `Handle` nombra un slot libre o una generación vieja. | Comprueba índice y generación, o usa `ID_NONE`. | M0 · Task 3 | `pkg/blood3d/core/error_tests.blood` · `error: every code has a stable B3D id` |
| B3D-0002 | `CoreError.NameNotFound` | Un `StrId` no pertenece a este interner (`index` fuera de rango u `owner` distinto). | Interna el nombre en este `Names` antes de resolverlo. | M0 · Task 3 | `pkg/blood3d/core/error_tests.blood` · `error: every code has a stable B3D id` |
| B3D-0003 | `CoreError.CapacityExceeded` | Un store no puede crecer a `requested` entradas. | Sube la capacidad del store o libera entradas. | M0 · Task 3 | `pkg/blood3d/core/error_tests.blood` · `error: every code has a stable B3D id` |
| B3D-0004 | `CoreError.OutOfMemory` | Falló la reserva de `requested` bytes. | Libera memoria o baja el tamaño pedido. | M0 · Task 3 | `pkg/blood3d/core/error_tests.blood` · `error: every code has a stable B3D id` |
| B3D-0005 | `GeometryError.LayoutMismatch` | Un vértice empujado no tiene el stride del layout, o se fusionaron geometrías con layouts distintos. | Empuja vértices del tamaño de `VertexLayout.stride()` y fusiona solo layouts idénticos. | M2 | `pkg/blood3d/geometry/geometry_tests.blood` · `geometry: push_vertex rejects the wrong stride` |
| B3D-0006 | `GeometryError.InvalidIndex` | Un índice nombra un vértice que no existe, o un `DrawGroup` se sale del buffer de índices. | Empuja el vértice antes de indexarlo y mantén `index_start + index_count <= index_count()`. | M2 | `pkg/blood3d/geometry/geometry_tests.blood` · `geometry: push_index rejects an out of range index` |
| B3D-0007 | `GeometryError.AttributeOverflow` | Un layout intenta llevar más de `MAX_ATTRIBUTES` atributos. | Reparte los atributos en dos sets UV o usa un formato empaquetado. | M2 | `pkg/blood3d/geometry/layout_tests.blood` · `layout: push rejects a repeated semantic and more than eight attributes` |
| B3D-0008 | `GeometryError.TopologyMismatch` | Dos geometrías no coinciden en topología donde la operación exige que coincidan. | Fusiona o compara solo geometrías de la misma `Topology`. | M2 | `pkg/blood3d/geometry/utils_tests.blood` · `geometry utils: merge rejects a topology mismatch` |
| B3D-0009 | `GeometryError.NotIndexed` | Una operación que necesita índices recibió geometría no indexada. | Indexa la geometría antes de pedir triángulos o grupos. | M2 | `pkg/blood3d/geometry/utils_tests.blood` · `geometry utils: merge rejects a topology mismatch` |

| B3D-0010 | `ShaderError.Misaligned` | El offset de un uniform no es múltiplo de su alineación WGSL. | Alinea el offset al `UniformKind.alignment(kind)` del tipo. | M2 | `pkg/blood3d/shader/uniform_tests.blood` · `shader: explicit misaligned uniform is rejected` |
| B3D-0011 | `ShaderError.DuplicateName` | Otro uniform del grupo ya usa ese nombre. | Renombra el parámetro o reutiliza el existente con `offset_of`. | M2 | `pkg/blood3d/shader/uniform_tests.blood` · `shader: a duplicate name is rejected with its length` |
| B3D-0012 | `ShaderError.TooLarge` | El grupo superaría `MAX_UNIFORM_BYTES` (64 KiB). | Divide los uniforms en dos grupos/frecuencias o reduce el tamaño. | M2 | `pkg/blood3d/shader/uniform_tests.blood` · `shader: a group over the 64 KiB binding limit fails` |
| B3D-0013 | `ShaderError.Overlap` | El rango `[offset, offset + size)` de un uniform solapa otro. | Recoloca el offset después del anterior o usa `add` para que lo calcule. | M2 | `pkg/blood3d/shader/uniform_tests.blood` · `shader: an overlapping explicit uniform is rejected` |
| B3D-0014 | `ShaderError.InvalidSource` | `pkg/shader` rechazó el módulo WGSL. | Corrige la línea que reporta `shader.Error` antes de cargar el programa. | M2 | `pkg/blood3d/shader/program_tests.blood` · `shader: a broken source fails instead of trapping` |

| B3D-0015 | `CameraError.InvalidProjection` | Los parámetros de `Perspective`/`Orthographic` no validan (`0 < fov_y < PI`, `aspect > 0`, `left < right`, `bottom < top`, `0 < z_near < z_far`). | Corrige los parámetros antes de construir o reconfigurar la cámara. | M2 | `pkg/blood3d/scene/camera_tests.blood` · `camera: invalid projections fail with a B3D code` |
| B3D-0016 | `LightError.InvalidCone` | Los conos de un spot no cumplen `0 <= inner <= outer <= PI/2`. | Ajusta `inner_cone` y `outer_cone` dentro del rango. | M2 | `pkg/blood3d/scene/light_tests.blood` · `light: fits the ceiling and validates cones` |
| B3D-0017 | `LightError.NegativeIntensity` | La intensidad de la luz es negativa. | Usa una intensidad `>= 0`; apaga la luz con 0. | M2 | `pkg/blood3d/scene/light_tests.blood` · `light: negative intensity and range are refused` |
| B3D-0018 | `LightError.InvalidRange` | El alcance de la luz es negativo. | Usa `range >= 0`; `0` ya significa infinito. | M2 | `pkg/blood3d/scene/light_tests.blood` · `light: negative intensity and range are refused` |

Los cuatro de `core` viven en `blood3d.core` y se mapean con
`CoreError.b3d_id(e)`; `CoreError.describe(e, mut out)` escribe el
diagnóstico completo. Los códigos de paquetes posteriores se añaden aquí en
el hito que los emite.

## Cómo añadir un código

1. Elige el siguiente número libre (nunca reutilices uno).
2. Añade la variante al enum de error de su paquete con doc comment `///`.
3. Mapea la variante al código en su función `b3d_id`.
4. Añade la fila a esta tabla con causa, sugerencia, primer hito y test.
5. Añade el test que afirma el código (y el `describe` donde exista).
6. `tools/check-b3d.sh` debe quedar en verde.
