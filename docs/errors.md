# Errores C3D

Registro estable de los códigos de error de cherry3d. Un código `C3D-XXXX`
identifica una causa, no un sitio: el mismo código puede emitirse desde varios
paquetes, pero siempre con el mismo significado.

**Regla:** todo código emitido está registrado y documentado; todo código
registrado se emite. Un código no se reutiliza ni se renumera: si una causa
desaparece, la fila se queda con `deprecated`. `tools/check-c3d.sh` verifica
las dos direcciones sobre los `.blood` del repo y este registro.

Formato de un diagnóstico: `C3D-000N: <causa> (<campo>=<valor> ...) ·
suggestion: <sugerencia>`, sin asignar más de lo que el `Bytes` del llamador
ya posee (`CoreError.describe`).

| Code | Symbol | Cause | Suggestion | First seen | Test |
|---|---|---|---|---|---|
| C3D-0001 | `CoreError.InvalidHandle` | Un `Handle` nombra un slot libre o una generación vieja. | Comprueba índice y generación, o usa `ID_NONE`. | M0 · Task 3 | `pkg/cherry3d/core/error_tests.blood` · `error: every code has a stable C3D id` |
| C3D-0002 | `CoreError.NameNotFound` | Un `StrId` no pertenece a este interner (`index` fuera de rango u `owner` distinto). | Interna el nombre en este `Names` antes de resolverlo. | M0 · Task 3 | `pkg/cherry3d/core/error_tests.blood` · `error: every code has a stable C3D id` |
| C3D-0003 | `CoreError.CapacityExceeded` | Un store no puede crecer a `requested` entradas. | Sube la capacidad del store o libera entradas. | M0 · Task 3 | `pkg/cherry3d/core/error_tests.blood` · `error: every code has a stable C3D id` |
| C3D-0004 | `CoreError.OutOfMemory` | Falló la reserva de `requested` bytes. | Libera memoria o baja el tamaño pedido. | M0 · Task 3 | `pkg/cherry3d/core/error_tests.blood` · `error: every code has a stable C3D id` |
| C3D-0005 | `SceneError.NodeNotFound` | El `NodeId` no resuelve (slot libre o generación vieja). | Comprueba el id o usa `Scene.node` antes de mutar. | M1 | `pkg/cherry3d/scene/error_tests.blood` · `error: every scene code has a stable C3D id` |
| C3D-0006 | `SceneError.ParentNotFound` | El padre de un alta o reparent no resuelve. | Usa un `NodeId` vivo de la misma escena. | M1 | `pkg/cherry3d/scene/error_tests.blood` · `error: every scene code has a stable C3D id` |
| C3D-0007 | `SceneError.WouldCycle` | El reparent/attach crearía un ciclo. | Elige un padre fuera del subárbol del nodo. | M1 | `pkg/cherry3d/scene/error_tests.blood` · `error: every scene code has a stable C3D id` |
| C3D-0008 | `SceneError.DegenerateTransform` | `attach` no puede descomponer una matriz con escala 0 o no finita. | Usa escala distinta de 0 y finita. | M1 | `pkg/cherry3d/scene/error_tests.blood` · `error: every scene code has a stable C3D id` |
| C3D-0009 | `SceneError.RootImmutable` | La raíz no se puede detach/reparent/attach/destroy. | Crea un hijo o cierra la escena con `Scene.close`. | M1 | `pkg/cherry3d/scene/error_tests.blood` · `error: every scene code has a stable C3D id` |
| C3D-0024 | `GeometryError.LayoutMismatch` | Un vértice empujado no tiene el stride del layout, o se fusionaron geometrías con layouts distintos. | Empuja vértices del tamaño de `VertexLayout.stride()` y fusiona solo layouts idénticos. | M2 | `pkg/cherry3d/geometry/geometry_tests.blood` · `geometry: push_vertex rejects the wrong stride` |
| C3D-0025 | `GeometryError.InvalidIndex` | Un índice nombra un vértice que no existe, o un `DrawGroup` se sale del buffer de índices. | Empuja el vértice antes de indexarlo y mantén `index_start + index_count <= index_count()`. | M2 | `pkg/cherry3d/geometry/geometry_tests.blood` · `geometry: push_index rejects an out of range index` |
| C3D-0026 | `GeometryError.AttributeOverflow` | Un layout intenta llevar más de `MAX_ATTRIBUTES` atributos. | Reparte los atributos en dos sets UV o usa un formato empaquetado. | M2 | `pkg/cherry3d/geometry/layout_tests.blood` · `layout: push rejects a repeated semantic and more than eight attributes` |
| C3D-0027 | `GeometryError.TopologyMismatch` | Dos geometrías no coinciden en topología donde la operación exige que coincidan. | Fusiona o compara solo geometrías de la misma `Topology`. | M2 | `pkg/cherry3d/geometry/utils_tests.blood` · `geometry utils: merge rejects a topology mismatch` |
| C3D-0028 | `GeometryError.NotIndexed` | Una operación que necesita índices recibió geometría no indexada. | Indexa la geometría antes de pedir triángulos o grupos. | M2 | `pkg/cherry3d/geometry/utils_tests.blood` · `geometry utils: merge rejects a topology mismatch` |

Los cuatro viven en `cherry3d.core` y se mapean con
`CoreError.c3d_id(e)`; `CoreError.describe(e, mut out)` escribe el
diagnóstico completo. Los códigos de paquetes posteriores se añaden aquí en
el hito que los emite.

## Cómo añadir un código

1. Elige el siguiente número libre (nunca reutilices uno).
2. Añade la variante al enum de error de su paquete con doc comment `///`.
3. Mapea la variante al código en su función `c3d_id`.
4. Añade la fila a esta tabla con causa, sugerencia, primer hito y test.
5. Añade el test que afirma el código (y el `describe` donde exista).
6. `tools/check-c3d.sh` debe quedar en verde.

## `cherry3d.render` · `RenderError` (M3)

Los catorce códigos del contrato de `Renderer`, en el orden del enum y
consecutivos desde `C3D-0010`. `RenderError.describe` emite el diagnóstico
completo y `RenderError.c3d_id` el código.

| Code | Symbol | Cause | Suggestion | First seen | Test |
|---|---|---|---|---|---|
| C3D-0010 | `RenderError.UnknownFrame` | El id del token no es un frame vivo de este scope `Renderer`: obsoleto, forjado o de otro scope. | Usa un token de `begin_frame` de este scope, o aborta. | M3 | `pkg/cherry3d/render/error_tests.blood` · `render: every RenderError variant has a stable consecutive C3D id` |
| C3D-0011 | `RenderError.FramePoisoned` | El frame falló mientras estaba prestado; `finish` no puede cerrarlo. | Llama a `Renderer.abort` sobre el frame envenenado. | M3 | `pkg/cherry3d/render/error_tests.blood` · `render: every RenderError variant has a stable consecutive C3D id` |
| C3D-0012 | `RenderError.PassOpen` | Ya hay un pass abierto: solo puede haber uno a la vez. | Cierra el pass abierto con `Renderer.end_pass`. | M3 | `pkg/cherry3d/render/error_tests.blood` · `render: every RenderError variant has a stable consecutive C3D id` |
| C3D-0013 | `RenderError.NoPass` | No hay pass abierto que cerrar. | Abre un pass con `Renderer.begin_pass`. | M3 | `pkg/cherry3d/render/error_tests.blood` · `render: every RenderError variant has a stable consecutive C3D id` |
| C3D-0014 | `RenderError.InvalidTarget` | El target está vacío, supera `MAX_TARGET_DIM` o no tiene `samples == 1`. | Usa `1..=MAX_TARGET_DIM` en ambas dimensiones y `samples == 1`. | M3 | `pkg/cherry3d/render/error_tests.blood` · `render: every RenderError variant has a stable consecutive C3D id` |
| C3D-0015 | `RenderError.UnsupportedTarget` | El id del target no es el que implementa este backend. | Usa `DEFAULT_TARGET` (id 0) en M3. | M3 | `pkg/cherry3d/render/error_tests.blood` · `render: every RenderError variant has a stable consecutive C3D id` |
| C3D-0016 | `RenderError.InvalidViewport` | El viewport está vacío o no cabe en el target. | Mantén el viewport no vacío y dentro del target. | M3 | `pkg/cherry3d/render/error_tests.blood` · `render: every RenderError variant has a stable consecutive C3D id` |
| C3D-0017 | `RenderError.TargetMismatch` | El pass nombra otro target que el frame. | Pasa a `begin_pass` el target del propio frame. | M3 | `pkg/cherry3d/render/error_tests.blood` · `render: every RenderError variant has a stable consecutive C3D id` |
| C3D-0018 | `RenderError.InvalidClear` | Un valor de clear está fuera de rango (`depth` fuera de `[0, 1]`) o no es finito. | Mantén `clear.depth` en `[0, 1]` y el color finito. | M3 | `pkg/cherry3d/render/error_tests.blood` · `render: every RenderError variant has a stable consecutive C3D id` |
| C3D-0019 | `RenderError.NothingToLoad` | El primer pass del frame pidió cargar contenido que no existe. | Haz que el primer pass use `LoadOp.Clear`. | M3 | `pkg/cherry3d/render/error_tests.blood` · `render: every RenderError variant has a stable consecutive C3D id` |
| C3D-0020 | `RenderError.InvalidReadRect` | El rect de lectura está vacío, desborda `u32` o se sale del target. | Recorta el rect al target con `ReadRect.new`. | M3 | `pkg/cherry3d/render/error_tests.blood` · `render: every RenderError variant has a stable consecutive C3D id` |
| C3D-0021 | `RenderError.DestinationTooSmall` | El slice destino es menor que `rect.byte_count()`. | Dimensiona `dst` a `rect.byte_count()`. | M3 | `pkg/cherry3d/render/error_tests.blood` · `render: every RenderError variant has a stable consecutive C3D id` |
| C3D-0022 | `RenderError.NotWaited` | `read_pixels` se llamó antes de `wait`. | Llama a `Renderer.wait` antes de `Renderer.read_pixels`. | M3 | `pkg/cherry3d/render/error_tests.blood` · `render: every RenderError variant has a stable consecutive C3D id` |
| C3D-0023 | `RenderError.TargetDiscarded` | El último pass usó `StoreOp.Discard`: el contenido no existe. | Usa `StoreOp.Store` en el último pass para leerlo. | M3 | `pkg/cherry3d/render/error_tests.blood` · `render: every RenderError variant has a stable consecutive C3D id` |
## `cherry3d.render.cpu` · `CpuDrawError` (M4)

Los tres códigos de la lectura de un run de geometría. `CpuDrawError.c3d_id`
emite el código; `validate_run` es la única puerta y devuelve el número de
primitivas del run cuando pasa.

| Code | Symbol | Cause | Suggestion | First seen | Test |
|---|---|---|---|---|---|
| C3D-0029 | `CpuDrawError.IndexOutOfRange` | Un índice del run nombra un vértice que no existe en la geometría. | Valida la malla antes de dibujarla; `Geometry.push_index` ya rechaza un índice fuera de rango al construirla. | M4 | `pkg/cherry3d/render/cpu/scene_tests.blood` · `scene: an out-of-range index is a typed error, not a trap` |
| C3D-0030 | `CpuDrawError.RunOutOfRange` | El run `[index_start, index_start + index_count)` se sale del buffer de índices. | Recorta el run a `index_count()` o usa `index_count = 0` para dibujar la geometría entera. | M4 | `pkg/cherry3d/render/cpu/scene_tests.blood` · `scene: an out-of-range index is a typed error, not a trap` |
| C3D-0031 | `CpuDrawError.ShortVertexStream` | El stream interleaved es más corto que `vertex_count * stride`. | Vuelve a subir los vértices completos o recalcula `vertex_count` con `Geometry.vertex_count`. | M4 | `pkg/cherry3d/render/cpu/scene_tests.blood` · `scene: an out-of-range index is a typed error, not a trap` |
| C3D-0033 | `GpuRenderError.BufferTooLarge` | Un buffer supera el límite del dispositivo. | Divide la malla o súbela por trozos. | M7 | `pkg/cherry3d/render/gpu/record_tests.blood` · `gpu: every error has a distinct stable C3D code` |
| C3D-0034 | `GpuRenderError.TextureTooLarge` | Una textura supera el lado máximo del dispositivo. | Redimensiona antes de subir. | M7 | `pkg/cherry3d/render/gpu/record_tests.blood` · `gpu: every error has a distinct stable C3D code` |
| C3D-0035 | `GpuRenderError.TooManyDraws` | El frame pide más draws que el ring. | Sube el ring o parte el frame. | M7 | `pkg/cherry3d/render/gpu/record_tests.blood` · `gpu: every error has a distinct stable C3D code` |
| C3D-0036 | `GpuRenderError.Device` | Falló una llamada al dispositivo. | Recrea el device y resube los recursos. | M7 | `pkg/cherry3d/render/gpu/record_tests.blood` · `gpu: every error has a distinct stable C3D code` |
| C3D-0037 | `GlError.NoContext` | El canvas no dio contexto WebGL2. | Comprueba que el navegador soporta WebGL2 o pide un adaptador con GPU. | M13 | `pkg/cherry3d/host.web/gl/gl.blood` · `GlError.c3d_id` |
| C3D-0038 | `GlError.BadProgram` | Un shader o programa no compiló ni enlazó. | Revisa el log del driver; el id del programa identifica el fallo. | M13 | `pkg/cherry3d/host.web/gl/gl.blood` · `GlError.c3d_id` |
| C3D-0039 | `GlError.BadBuffer` | Una subida de buffer falló. | Comprueba tamaño y que el contexto sigue vivo. | M13 | `pkg/cherry3d/host.web/gl/gl.blood` · `GlError.c3d_id` |
| C3D-0040 | `GltfError.NotGltf` | El fichero no es un GLB válido ni su JSON decodifica. | Comprueba la magia `glTF`, la versión 2 y que el chunk JSON sea UTF-8. | M17 | `pkg/cherry3d/loaders/gltf/glb_tests.blood` · `glb: a non-GLB file is refused with a stable code` |
| C3D-0041 | `GltfError.BadVersion` | La versión del contenedor no es 2. | Usa glTF 2.0; la 1.0 tiene otro formato de accessors. | M17 | `pkg/cherry3d/loaders/gltf/glb_tests.blood` · `glb: a wrong version is refused` |
| C3D-0042 | `GltfError.MissingField` | Falta un campo obligatorio (un accessor, un `bufferView`). | Valida el fichero con el validador oficial de glTF. | M17 | `pkg/cherry3d/loaders/gltf/glb_tests.blood` · `gltf: the corpus decodes its geometry, material and light` |
| C3D-0043 | `GltfError.AccessorOutOfRange` | El accessor apunta fuera del BIN. | Reexporta el asset; el GLB está truncado o corrupto. | M17 | `pkg/cherry3d/loaders/gltf/glb_tests.blood` · `gltf: an accessor past the end of the BIN is refused, not clamped` |
| C3D-0044 | `GltfError.UnsupportedComponent` | El `componentType` no es float, u16 o u32. | Convierte los accessors a `5126`/`5123`/`5125`. | M17 | `pkg/cherry3d/loaders/gltf/glb_tests.blood` · `gltf: the corpus decodes its geometry, material and light` |
| C3D-0045 | `GltfError.NoPosition` | Una malla no tiene `POSITION`. | Toda primitiva necesita posiciones; revisa el exportador. | M17 | `pkg/cherry3d/loaders/gltf/glb_tests.blood` · `gltf: the corpus decodes its geometry, material and light` |
| C3D-0046 | `AnimError.EmptyTrack` | Un track no tiene claves. | Añade al menos una clave o quita el track. | M18 | `pkg/cherry3d/animation/clip_tests.blood` · `anim: validate rejects bad shapes` |
| C3D-0047 | `AnimError.KeyCountMismatch` | `times` y `values` no coinciden en número de claves. | Recuenta los valores (3 por clave lineal, 12 por spline cúbico). | M18 | `pkg/cherry3d/animation/clip_tests.blood` · `anim: validate rejects bad shapes` |
| C3D-0048 | `AnimError.UnsortedTimes` | Las claves no están en orden creciente. | Ordena las claves antes de exportar. | M18 | `pkg/cherry3d/animation/clip_tests.blood` · `anim: validate rejects bad shapes` |
| C3D-0049 | `AnimError.BadCubicLayout` | Un spline cúbico no tiene el layout `(in, value, out)` por clave. | Usa 3 valores por componente y por clave. | M18 | `pkg/cherry3d/animation/clip_tests.blood` · `anim: validate rejects bad shapes` |
| C3D-0050 | `SkinError.DeadJoint` | Un joint referenciado por una skin ya no existe en el grafo de escena. | Conserva los joints vivos mientras la skin se actualice o recrea la skin; la paleta cae a bind pose. | M18 | `pkg/cherry3d/scene/deform_stores_tests.blood` · `scene: dead joint error code is C3D-0050` |
| C3D-0051 | `PassGraphError.Cycle` | Dos o más passes forman un ciclo por sus `input_target`/`output_target`. | Usa targets ping-pong distintos en lugar de leer y escribir el mismo target en ciclo. | M8 | `pkg/cherry3d/render/gpu/pass_graph_tests.blood` · `m8: pass graph cycle fails with C3D-0051` |
| C3D-0052 | `AssetError.BudgetExceeded` | Insertar el asset supera `budget_bytes` incluso tras expulsar entradas LRU. | Sube el presupuesto, libera o despinea assets sin usar. | M15 | `pkg/cherry3d/assets/store_tests.blood` · `assets: oversize insert fails with C3D-0052 and leaves store intact` |
| C3D-0053 | `AssetError.OutOfBounds` | Una lectura con `with_view` se sale del rango de `SliceSource`. | Valida `[offset, offset + len)` contra `src.len()`. | M15 | `pkg/cherry3d/assets/store_tests.blood` · `assets: SliceSource.with_view returns exact slice and rejects out-of-bounds` |
| C3D-0054 | `AssetError.NotFound` | El `AssetId` ya fue liberado o expulsado por LRU. | Comprueba `AssetStore.find` o pina el asset mientras esté en uso. | M15 | `pkg/cherry3d/assets/store_tests.blood` · `assets: all AssetError codes are stable C3D-0052..0055` |
| C3D-0055 | `AssetError.Canceled` | La carga solicitada fue cancelada por el llamador. | Reintenta la carga o limpia el estado de la tarea cancelada. | M15 | `pkg/cherry3d/assets/store_tests.blood` · `assets: all AssetError codes are stable C3D-0052..0055` |
| C3D-0056 | `FormatError.BadHeader` | La cabecera o los bytes mágicos no coinciden con OBJ/PLY/STL. | Verifica el formato real del archivo antes de invocar al parser. | M21 | `pkg/cherry3d/loaders/formats/formats_tests.blood` · `m21: FormatError codes are stable C3D-0056..0059` |
| C3D-0057 | `FormatError.Truncated` | El archivo terminó antes de completar los datos declarados. | Reexporta el modelo; el buffer está truncado. | M21 | `pkg/cherry3d/loaders/formats/formats_tests.blood` · `m21: STL parses ASCII and binary, and rejects truncated inputs cleanly` |
| C3D-0058 | `FormatError.InvalidData` | Un índice o token numérico es inválido o está fuera de rango. | Comprueba los índices de cara y los números en la línea indicada por `offset`. | M21 | `pkg/cherry3d/loaders/formats/formats_tests.blood` · `m21: FormatError codes are stable C3D-0056..0059` |
| C3D-0059 | `FormatError.UnsupportedVariant` | El formato usa una variante o propiedad aún no soportada (p. ej. PLY big-endian). | Convierte la malla a ASCII o `binary_little_endian`. | M21 | `pkg/cherry3d/loaders/formats/formats_tests.blood` · `m21: FormatError codes are stable C3D-0056..0059` |
| C3D-0060 | `TextureError.BadHeader` | Cabecera RGBE HDR o PPM P6 inválida. | Verifica la firma (`#?RADIANCE`/`#?RGBE` o `P6`) y las dimensiones. | M16 | `pkg/cherry3d/loaders/textures/decode_tests.blood` · `m16: TextureError codes are stable C3D-0060..0062` |
| C3D-0061 | `TextureError.Truncated` | Imagen truncada antes de completar los píxeles. | Reexporta la textura; el buffer está incompleto. | M16 | `pkg/cherry3d/loaders/textures/decode_tests.blood` · `m16: TextureError codes are stable C3D-0060..0062` |
| C3D-0062 | `TextureError.UnsupportedFormat` | Bits o compresión TGA/PPM no soportada. | Exporta como TGA 24/32-bit sin comprimir o PPM `P6` 8-bit. | M16 | `pkg/cherry3d/loaders/textures/decode_tests.blood` · `m16: TextureError codes are stable C3D-0060..0062` |
| C3D-0063 | `GltfCompError.DracoNotLinked` | La malla usa `KHR_draco_mesh_compression` pero no se enlazó `bindings.draco`. | Enlaza `bindings.draco` o exporta el GLB con `EXT_meshopt_compression` / sin Draco. | M19 | `pkg/cherry3d/loaders/gltf/compression_tests.blood` · `m19: LEB128/zigzag meshopt deltas, quantization, instancing, variants and Draco guard` |
| C3D-0064 | `GltfCompError.CorruptStream` | Stream LEB128/meshopt truncado o corrupto en `offset`. | Reexporta el GLB; el buffer comprimido está truncado. | M19 | `pkg/cherry3d/loaders/gltf/compression_tests.blood` · `m19: LEB128/zigzag meshopt deltas, quantization, instancing, variants and Draco guard` |
| C3D-0065 | `LoadError.InvalidSource` | Cabecera inválida o caras de cubo != 6. | Comprueba la firma del contenedor y entrega exactamente 6 caras iguales. | M16/LD-02 | `pkg/cherry3d/loaders/textures/load_tests.blood` · `LD-02: load_cube requires six matching faces` |
| C3D-0066 | `LoadError.Unsupported` | Formato sin soporte en esta compilación. | Usa PNG/JPEG/TGA/PPM o habilita el códec correspondiente. | M16/LD-02 | `pkg/cherry3d/loaders/textures/load_tests.blood` · `LD-02: C3D-0065 and C3D-0066 are stable` |
| C3D-0067 | `LoadError.BadDimensions` | Dimensiones cero o desbordamiento, o tamaño de píxeles distinto de `w*h*4`. | Ajusta ancho, alto y longitud del búfer de píxeles. | M16/LD-02 | `pkg/cherry3d/loaders/textures/load_tests.blood` · `LD-02: load_data rejects zero dimensions and mismatched size` |
| C3D-0068 | `LightError.InvalidRange` | Rango de luz negativo o no finito. | Usa un rango >= 0 y finito. | M2 | `pkg/cherry3d/scene/light_tests.blood` · `m2: LightError codes are stable C3D-0016..0018` |
| C3D-0069 | `CameraError.InvalidProjection` | Parámetros de proyección no finitos o inválidos. | Usa fov en `(0, pi)`, aspecto y planos finitos con `near < far`. | M2 | `pkg/cherry3d/scene/camera_tests.blood` · `m2: CameraError codes are stable` |
| C3D-0070 | `LightError.InvalidCone` | Ángulo de cono de spot fuera de rango. | Usa `0 < angle < pi/2`. | M2 | `pkg/cherry3d/scene/light_tests.blood` · `m2: LightError codes are stable C3D-0016..0018` |
| C3D-0071 | `LightError.NegativeIntensity` | Intensidad de luz negativa o no finita. | Usa intensidad >= 0 finita. | M2 | `pkg/cherry3d/scene/light_tests.blood` · `m2: LightError codes are stable C3D-0016..0018` |
| C3D-0072 | `ShaderError.Misaligned` | Uniform 或 descriptor no alineado a su requisito. | Corrige la declaración o el layout de uniforms. | M2/M7 | `pkg/cherry3d/shader/uniform_tests.blood` · `m2: ShaderError codes are stable` |
| C3D-0073 | `ShaderError.DuplicateName` | Dos uniforms o bindings comparten nombre. | Corrige la declaración o el layout de uniforms. | M2/M7 | `pkg/cherry3d/shader/uniform_tests.blood` · `m2: ShaderError codes are stable` |
| C3D-0074 | `ShaderError.TooLarge` | Bloque de uniformes/superdición por encima del límite. | Corrige la declaración o el layout de uniforms. | M2/M7 | `pkg/cherry3d/shader/uniform_tests.blood` · `m2: ShaderError codes are stable` |
| C3D-0075 | `ShaderError.Overlap` | Dos rangos de uniformes se solapan. | Corrige la declaración o el layout de uniforms. | M2/M7 | `pkg/cherry3d/shader/uniform_tests.blood` · `m2: ShaderError codes are stable` |
| C3D-0076 | `ShaderError.InvalidSource` | Fuente GLSL/WGSL inválida o vacía. | Corrige la declaración o el layout de uniforms. | M2/M7 | `pkg/cherry3d/shader/uniform_tests.blood` · `m2: ShaderError codes are stable` |
| C3D-0077 | `ExactError.BadMagic` | Un snapshot `C3DX` no empieza por la magic `C3DX`. | Usa un buffer emitido por `encode_exact_scene`/`encode_visibility` versión 1. | B1 · bit-exact | `pkg/cherry3d/render/exact/exact_scene_tests.blood` · `exact scene: bad magic, bad version and truncation are rejected` |
| C3D-0078 | `ExactError.BadVersion` | La versión del snapshot `C3DX` no es la soportada (1). | Regenera el snapshot con la versión actual del encoder. | B1 · bit-exact | `pkg/cherry3d/render/exact/exact_scene_tests.blood` · `exact scene: bad magic, bad version and truncation are rejected` |
| C3D-0079 | `ExactError.Truncated` | El snapshot `C3DX` está truncado o malformado. | Vuelve a emitir el snapshot completo; no recortes bytes. | B1 · bit-exact | `pkg/cherry3d/render/exact/exact_scene_tests.blood` · `exact scene: bad magic, bad version and truncation are rejected` |
| C3D-0080 | `WebGltfError.Capacity` | Tabla web llena. | Reduce el activo o amplía los límites de `gltf_abi.blood` antes de cargarlo en el navegador. | Web SDK · GLB | `examples/web-runtime/gltf_tests.blood` · `gltf: invalid GLB returns a typed C3D code instead of trapping` |
| C3D-0081 | `WebGltfError.DracoCorrupt` | Draco corrupto. | Reexporta el GLB con un codificador Draco estándar; el runtime no produce geometría parcial. | Web SDK · compresión | `examples/web-runtime/codec_tests.blood` · `codec: C3D-0081/0082 are stable and corrupt KTX2/Draco fail without traps` |
| C3D-0082 | `WebGltfError.Ktx2Invalid` | KTX2 no válido. | Reexporta la textura con KTX-Software o usa PNG/JPEG para el fallback. | Web SDK · compresión | `examples/web-runtime/codec_tests.blood` · `codec: gltf_load reports codec missing and corrupt KTX2 with clear codes` |
| C3D-0083 | `WebMesh.Full` | Escena web llena | Son 1 048 704 mallas (128 del estado clásico y 1 048 576 del almacén); la nueva se rechaza (`u32.MAX`). Oculta y reutiliza mallas, o instancia menos. | M28 · web-runtime | `examples/web-runtime/scene_tests.blood` · `web_runtime scene: a full store is reported, whichever API filled it` |
| C3D-0084 | `WebMesh.BadRef` | Malla sin geometría o material | El id no existe (con la tabla de 32 llena, `state_add_*` devuelve `u32.MAX`): comprueba lo que devolvió. | M28 · web-runtime | `examples/web-runtime/scene_tests.blood` · `web_runtime scene: an unknown geometry or material is reported once` |
| C3D-0085 | `WebLight.ShadowSlots` | Más luces con sombra que huecos del atlas (4 focos, 1 puntual; 2 cascadas). | Usa como máximo 4 focos con sombra y 1 luz puntual con sombra; las demás se dibujan sin sombra y la API lanza un error claro. | Web SDK · luces | `examples/web-runtime/lights_tests.blood` · `web_runtime: four spot shadows get separate slots and overflow reports C3D-0085` |
