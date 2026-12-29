# AGENTS · cherry3d.resource

Memoria CPU de buffers y texturas con dueño único (`ResourceStore`) y
presupuesto contable. Es núcleo puro: solo nombra `std` y `cherry3d.core`; no
toca GPU, FFI ni `std.sys`.

## Mapa de ficheros

| Fichero | Qué contiene |
|---|---|
| `ids.blood` | `BufferId`, `TextureId`, `BUFFER_ID_NONE`, `TEXTURE_ID_NONE`, `ResourceId` |
| `usage.blood` | `BufferUsage`, `TextureUsage` (bits alineados con `pkg/gpu` 0.0.19) |
| `format.blood` | `TextureFormat` con `bytes_per_pixel`, `is_depth`, `is_srgb` |
| `desc.blood` | `BufferDesc`, `TextureDesc` con `validate`, `byte_size`, `mip_count` |
| `buffer.blood` | `Buffer` y sus operaciones privadas (`buffer_new/write/retain/release`) |
| `texture.blood` | `Texture` y sus operaciones privadas |
| `budget.blood` | `MemoryBudget` (24 B) con `try_charge`/`uncharge` atómicos |
| `store.blood` | `ResourceStore`, `ResourceAudit` y el ciclo de vida |
| `source.blood` | `TextureSource`, `LoaderKind` y su MIME/extensión |

## Invariantes

- **Un solo punto de carga y uno de descarga.** `create_buffer`/`create_texture`
  son los únicos que llaman a `MemoryBudget.try_charge`; `gc` es el único que
  llama a `uncharge`. `release` **no** descarga: solo baja `users`.
- **Transaccional.** Si el presupuesto no alcanza, `create_*` devuelve `.None`
  sin mutar nada: ni `used`, ni `revision`, ni la arena.
- **Sin resurrección ni underflow.** Un id con `users == 0` sigue resolviendo
  hasta el `gc`, pero `retain` y `release` devuelven `.None`.
- **Revisión honesta.** `revision` sube con `create`, `write`, y con un `gc` que
  liberó algo. Las lecturas, `retain`/`release` y las operaciones fallidas no
  la mueven.
- **`close` es el único cierre público.** Vacía las arenas y devuelve
  `ResourceAudit`; la escena exige los cuatro contadores a 0.
- **Unidades:** bytes. `TextureDesc.byte_size` suma toda la cadena de mips y
  multiplica por `samples` cuando es multisample.
- **`LoaderKind` es un enum cerrado, no una tabla de funciones:** en 0.0.19 hay
  que enlazar la entrada antes de llamarla (spike 9). Las implementaciones
  llegan en M15–M21; aquí solo vive el vocabulario.

## Layouts

| Tipo | Tamaño | Test |
|---|---|---|
| `BufferId` / `TextureId` | 8 B | `format_tests.blood` |
| `MemoryBudget` | 24 B (`@repr(C)`) | `budget_tests.blood` |
| `BufferUsage` / `TextureUsage` | 4 B | `format_tests.blood` |

## Cómo probar
```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test pkg/cherry3d/resource
blood test pkg/cherry3d/resource -k budget
blood check
```

`store_tests.blood` fija el contrato duro de M2: `release` con `users == 0` no
libera hasta `gc`, el presupuesto excedido da `Option.None` y nunca trapa, y
`close` audita lo que quedaba vivo. La property comprueba que `used_bytes` nunca
pasa del límite en 200 secuencias de create/retain/release/gc.

- `dynamic.blood`: `CanvasTexture` y `VideoTexture` con revisiones y dirty
  tracking determinista (T-02, T-06). `fill_rect` recorta en `u64` (sin
  desbordar `x + w` ni `y + h` con `std.u32.MAX`). `push_frame` valida en u64
  con `checked_mul`/`checked_add` que `src.len() >= (h-1)*row_stride + w*4`
  **antes** de escribir ningún píxel: un frame truncado o un `row_stride`
  extremo devuelve `false` dejando `pixels`, `frame` y `dirty` intactos.
