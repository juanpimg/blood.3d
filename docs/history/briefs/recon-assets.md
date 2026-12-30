# Recon · assets, texturas, formatos (M15, M16, M17, M21, M22)

> **Qué es.** Reconocimiento previo a implementar M15 (asset I/O), M16 (texturas
> y decodificadores), M17 (glTF 2.0), M21 (formatos secundarios) y el andamiaje
> de concurrencia que M22 necesita. No es un plan: es el inventario de las APIs
> **reales** de Blood 0.0.19 que esos hitos van a tocar, verificado por
> experimento y no de memoria.
>
> **Cómo se verificó.** Workspace desechable en `/tmp/opencode/recon-assets/ws`
> (fuera del repo). Cada fila tiene el comando que la prueba. Toolchain
> `blood 0.0.19 (#5e13f0cd, store vintage #c0ae8ad1)`, Linux x86-64,
> `/tmp` en tmpfs y `/home` en btrfs (importa para mmap, ver §7).
>
> **Fecha.** 2026-12-24. **Estado del repo cuando se escribió:** M1 en curso.

---

## 0. Resumen ejecutivo

| # | Hallazgo | Impacto |
|---|---|---|
| 1 | `std.sys.Fs.mmap_ro_fd` es un **mmap real del kernel** (`RssFile` 257 MiB, `RssAnon` 120 kB sobre un fichero de 256 MiB) | El presupuesto `B-ASSET-PEAK` «0 copias completas» es alcanzable en nativo |
| 2 | `Fs.read()` carga el fichero **entero en el heap** (`RssAnon` +256 MiB); `read_at` es `pread` real y no toca `RssAnon` | El camino streaming existe, pero hay que elegirlo explícitamente |
| 3 | `std.json.Doc` es un **DOM de cinta zero-copy** sobre el `[u8]` de entrada, con sobrecoste de cinta ≈ **2,6× el tamaño del JSON** | M17 debe presupuestar la cinta, no solo el texto |
| 4 | `DocNode.at(arr, i)` es **O(n) por acceso** (1 M elementos → **234 s**); `DocNode.elems` es O(1) (1 M → **1 ms**) | Un walk ingenuo de un accessor o de `nodes` es cuadrático: trampa de rendimiento grave |
| 5 | `[f64; 3]` y las **tuplas no tienen impl de `std.Json`**; `Vec<f64>` sí | Los `min`/`max`/`translation` de glTF se decodifican con `Vec`, no con arrays fijos |
| 6 | Las **closures son estrictamente second-class**: no se guardan en un campo ni en una tabla | El registro de loaders de M15 **no puede ser una tabla de fn pointers**; va con `match` sobre `LoaderKind` |
| 7 | Un `[u8]` devuelto por `view_of()` **escapa de su dueño compilando sin error** y lee memoria liberada (0xAA de un buffer ya liberado, cero avisos, también con `--asan`) | El `ByteSource`/`SliceSource` de M15 necesita dueño explícito; el compilador no lo protege |
| 8 | `pkg/image` **no tiene KTX2, EXR, HDR, DDS ni TGA**; sí PNG, JPEG, WebP, GIF, BMP, QOI, PPM | M16 tiene que escribir esos contenedores; el roadmap asume que existen |
| 9 | Una **decodificación PNG sola cuesta 222 KiB brotli**, más de la mitad del techo `B-WASM-GLTF ≤ 400 KiB` | Un bundle wasm con glTF + PNG no cabe en el presupuesto si el PNG entra en el core |
| 10 | `provide { std.sys.Fs }` no compila; hay que nombrar la capa (`SystemFs`, `MemFs`) y declarar `caps` en `package.blood` | Detalle de cableado que todo paquete de M15+ va a encontrar |
| 11 | `std.bytes.Reader` da acceso binario LE/BE sin alloc (`u32_le`, `take`, `seek`), pero **no tiene LEB128**; `pkg/binfmt` sí (`read_uleb128`/`read_sleb128`) | `EXT_meshopt_compression` (M19) necesita `binfmt` o un decodificador propio |
| 12 | `std.compress` **sí descomprime a buffer del llamante** (`inflate_into`, `decompress_into` con `max_out`) | El streaming de M15/M16 con techo de memoria es viable |

---

## 1. `std.json`

### 1.1 Superficie verificada

| Symbol/pattern | Exists | Real signature | Evidence |
|---|---|---|---|
| `Doc.parse_bytes` (whole-buffer, zero-copy) | sí | `Doc.parse_bytes(bytes: [u8]) -> Doc fails { std.json.Bad }` | `blood test probe/json_tests.blood` → `ok … 6 passed` |
| `Doc.parse_bytes_into` (copia a buffer retenido) | sí | `Doc.parse_bytes_into(mut doc: Doc, bytes: [u8]) fails { Bad }` | `blood show --docs std.json.Doc` |
| `Doc.root` / `DocNode.get` / `DocNode.at` | sí | `Doc.root(doc: Doc) -> DocNode from { doc }`; `DocNode.get(n, key: str) -> Option<DocNode>`; `DocNode.at(n, index: u64) -> Option<DocNode>` | ídem |
| `DocNode.elems` / `DocElems.next` (iterador) | sí | `DocNode.elems(n: DocNode) -> DocElems`; `DocElems.next(mut it: DocElems, n: DocNode) -> Option<DocNode>` | `probe` iter 1 M en **1 ms** |
| `Cursor.new` + `field`/`index`/`kind` | sí | `Cursor.new(src: [u8]) -> Cursor`; `Cursor.field(c, key: str) -> Cursor fails { Bad }`; `Cursor.index(c, i: u64) -> Cursor fails { Bad }`; `Cursor.kind(c) -> Kind fails { Bad }` | `probe/json_tests.blood` |
| `Pull` (single-pass, sin copia) | sí | `Pull.new(src: [u8]) -> Pull`; `next_doc(mut p) -> Option<Kind> fails { Bad }`; `enter_object`/`enter_array`; `next_field_key → Option<[u8]>`; `read_u64/read_str/read_raw` | `probe/json_stream_tests.blood` |
| `Framer` (framing incremental por chunks) | sí | `Framer.new() -> Framer`; `feed(mut f, chunk: [u8]) -> FeedResult`; `feed_eof`; `finish`; `FramerOptions { max_depth, max_value_bytes }` | ídem: `NeedMore` → `Value` con 2 chunks |
| Límite de profundidad | sí | `std.json.MAX_DEPTH = 128`; `ParseOptions { max_depth, surrogates }` | `blood show --docs std.json.ParseOptions` |
| Límite de valores numéricos | parcial | `u64` máx (`18446744073709551615`), `i64` mín y `1e308` decodifican; no hay límite por documento salvo `max_value_bytes` del `Framer` | `probe/json_tests.blood` («numeric limits») |
| Error tipado | sí | `std.json.Bad { at: u64, field: Option<str>, expected: str, found: Token }` | `blood show std.json.Bad` |
| `@derive(std.Json)` sobre struct | sí | `std.json.decode<T: std.Json>(str) -> T fails { Bad }` | `probe/json_arrays2_tests.blood` → 9 passed |
| `Vec<f64>`, `Vec<u64>`, `Vec<f32>`, `Vec<Vec<f64>>` | sí | vía `@derive(std.Json)` | ídem |
| `Map<str, u64>` (atributos de primitiva) | sí | — | ídem |
| `Option<Vec<f64>>` con default | sí | `min: Option<Vec<f64>> = .None` | ídem |
| `[f64; 3]` en un struct derivado | **no** | `[expand] rejected derive_attr: values: its type has no Json impl (Json_for_WithFixed)` | probe temprano, ya fusionado; mismo error en §14.8 |
| Tupla `(f64, f64, f64)` | **no** | `no Json impl` | `probe/json_arrays2_tests.blood` |
| Struct de 3 campos `{x,y,z}` desde un **array** | **no** | devuelve `std.json.Bad` (espera objeto) | ídem |

### 1.2 ¿Streaming o buffer completo?

Las dos cosas, con matices que importan:

- **`Doc` / `Cursor` / `Pull` son de buffer completo.** Los tres piden `[u8]` del
  documento entero. `Framer` solo *enmarca* valores completos; no da acceso a un
  valor a medias. Para glTF eso es aceptable: la spec prohíbe JSON que no sea un
  único valor.
- **`Doc` es zero-copy sobre la entrada**: `Doc.raw(doc)` devuelve el mismo
  almacenamiento. Pero la **cinta** (un nodo por valor y por clave) se paga aparte:

  ```text
  input_bytes=19688927
  VmRSS antes:  RssAnon 40544 kB
  VmRSS después: RssAnon 91836 kB   →  ~51 MB de cinta para 19,7 MB de JSON (~2,6×)
  parse_ms=17
  ```

  Es una medición de proceso (`/proc/self/status`), no de `blood profile`, que
  reporta `peak 1.0MiB` porque su instrumentación no ve estas reservas.

- **`Pull` es la única vía de recorrer sin materializar la cinta.** Para un
  `nodes[]` de 100 k elementos con campos mayormente ignorados, `Pull` +
  `skip_value` es la opción con menos memoria.

### 1.3 La trampa cuadrática (crítica para M17)

`DocNode.at(arr, i)` recorre la cinta desde delante. Un walk secuencial con
`at(i)` es O(n²):

```text
N=100000    doc_ms=1   walk_ms=2319
N=1000000   doc_ms=7   walk_ms=234118     ← 234 s para 1 M de floats
```

El mismo recorrido con el iterador:

```text
N=100000    doc_ms=1   iter_ms=0
N=1000000   doc_ms=8   iter_ms=1
```

**Regla para M17:** todo acceso a arrays (`nodes`, `meshes`, `primitives`,
`accessors`, `bufferViews`, `min`, `max`) se escribe con `DocNode.elems` +
`DocElems.next`, nunca con `at` dentro de un bucle. `at` solo para índices
sueltos (`scenes[0]`, `scene`).

---

## 2. `std.bytes.Bytes` y el préstamo de vistas

| Symbol/pattern | Exists | Real signature | Evidence |
|---|---|---|---|
| `Bytes.view_of()` | sí | `Bytes.view_of(b: Bytes) -> [u8]` | `probe/bytes_tests.blood` |
| `Bytes.view_range(from, to)` | sí | vista sobre un rango del buffer | ídem |
| `Bytes.slice_mut(from, to)` | sí | `-> [u8]` escribible | ídem |
| `Bytes.from_vec` / `into_vec` | sí | transferencia sin copia | ídem |
| Auto-borrow `Bytes`/`Vec<u8>` → `[u8]` | sí | parámetro `[u8]` acepta ambos sin `.view_of()` | `blood guide bytes` |
| `Bytes.zeroed(n)` / `with_capacity(n)` | sí | `zeroed` deja `len == n`; `with_capacity` deja `len == 0` | ídem |
| `std.bytes.Reader` (acceso binario, cero alloc) | sí | `u{16,32,64}_{le,be}`, `i*`, `take(n) -> Option<[u8]>`, `skip`, `seek`, `pos`, `remaining` | `probe/bin_tests.blood` |
| Vista que escapa del dueño | **sí compila, y es UB** | `fn leak_view(b: Bytes) -> [u8] { b.view_of() }` compila y devuelve bytes colgantes | ver abajo |

### 2.1 El riesgo «que una vista sobreviva a un push» es peor de lo que dice el roadmap

El roadmap (M15, Riesgos) teme que una vista sobreviva a un `push`. Medido:

```blood
fn leak_view(b: std.bytes.Bytes) -> [u8] { b.view_of() }

let v = leak_view(filled(256 MiB, 0xAA));   // el dueño muere al salir de la expresión
let fresh = filled(256 MiB, 0xBB);          // el asignador reutiliza el bloque
// v[0] == 170 (0xAA), v[mid] == 170, fresh[0] == 187 (0xBB)
// VmRSS vuelve a 1888 kB: no había nada vivo
```

Es decir: **Blood no rastrea la vida de una vista devuelta**. Ni el compilador ni
`--asan` dicen nada; la lectura da datos de memoria ya liberada. La conclusión
para M15 no es «cuidado con `push`» sino algo más fuerte:

- `ByteSource`/`SliceSource` **no pueden devolver `[u8]` prestado** salvo que el
  dueño viva en el llamante. La forma segura es que el dueño (`Bytes` del
  fichero, o `std.ReadMap`) viva en el mismo sitio que la vista y que la API
  exponga un `with_view(|| ...)` o que el `AssetStore` sea el único que presta.
- Un `AssetStore` que guarde `{ data: Bytes, view: [u8] }` en el mismo struct no
  se puede construir (ver §2.2).

### 2.2 Un struct no puede contener bytes y una vista a sus propios bytes

```blood
pub struct Store { data: std.bytes.Bytes, cached: Option<[u8]> }
let s = Store { data: std.bytes.of_str("hello"), cached: .None }   // type_mismatch
```

Sin `Pin` ni auto-referencias, la caché de vistas tiene que ser
«índice + longitud» (`{ off: u64, len: u64 }`) o resolverse en cada uso. Eso
choca con la promesa de «vistas `[u8]` sin copia» del roadmap: se puede cumplir
por *scope*, no por *campo almacenado*.

---

## 3. `std.compress`

| Symbol/pattern | Exists | Real signature | Evidence |
|---|---|---|---|
| deflate crudo → buffer del llamante | sí | `deflate.inflate_into(input: [u8], options: Options, mut out: Vec<u8>) -> u64 fails { Error }` | `probe/compress_tests.blood` (4 passed) |
| deflate zlib → buffer del llamante | sí | `deflate.inflate_zlib_into(input, options, mut out) -> u64` | ídem |
| deflate «exacto» con tamaño esperado | sí | `deflate.inflate_into_exact(input: [u8], expected: u64, max_blocks: u64) -> Vec<u8>` | `blood map --sig std/compress/deflate.blood` |
| deflate con techo de salida y ventana | sí | `inflate_prefix_into(input, options, max_window, mut out) -> InflatePrefix` | ídem |
| gzip one-shot → buffer del llamante | sí | `gzip.decompress_into(input: [u8], max_out: u64, mut out: Vec<u8>) -> u64 fails { Error }` | `probe/compress_tests.blood` |
| gzip incremental | sí | `gzip.Decoder.push_bounded(mut d, chunk, max_step_out, mut out) -> (u64, u64)`; `Decoder.finish` | `blood map --sig std/compress/gzip.blood` |
| zstd → buffer del llamante | sí | `zstd.decompress_into(input: [u8], max_out: u64, mut out: Vec<u8>) -> u64`; `decompress_with_scratch_into` | `probe/compress_tests.blood` |
| zstd con política de ventana | sí | `zstd.DecodeOptions.strict_window(max_out, max_window)`; `MAX_DECODE_WINDOW` | `blood map --sig std/compress/zstd.blood` |
| zstd con diccionario | sí | `zstd.Dict.parse(raw: [u8]) -> Dict`; `decompress_with_dict` | ídem |
| Escritura/compresión | sí | `deflate.deflate*`, `gzip.compress(input) -> Vec<u8>` (infalible), `zstd.compress(input) -> Vec<u8>` | ídem |
| Techo respetado | sí | `max_out` menor que la salida → `Error`, sin trap | `probe/compress_tests.blood` («respects max_out and fails») |
| Scratch reutilizable | sí | `deflate.CompressScratch.new()`, `InflateScratch.new()`, `zstd.DecompressScratch.new()` | `blood map --sig std/compress` |
| Brotli en `std` | **no** | está en `pkg/brotli` (solo decodifica) | `blood guide packages` |
| LZ4/Snappy/xz/tar | **no** en `std` | `pkg/lz4`, `pkg/snappy`, `pkg/xz`, `pkg/tar` | ídem |

Conclusión: **el roadmap acierta al decir que deflate/gzip/zstd están en
`std.compress`**, y además todos tienen variante `_into` con `max_out`, que es
justo lo que M15/M16 necesitan para no reservar la salida dos veces. `pkg/zip`
usa deflate por debajo, y para 3MF basta.

---

## 4. `pkg/cache`

| Symbol/pattern | Exists | Real signature | Evidence |
|---|---|---|---|
| LRU por entradas | sí | `Lru.new<K: Eq+Hash, V>(max_entries: u64) -> Lru<K, V> fails { Error }` | `probe/cache_zip_xml_tests.blood` (6 passed) |
| LRU con presupuesto de **bytes** (pesos) | sí | `Cache.new<K, V>(config: Config) -> Cache<K, V> fails { Error }`; `put_weighted(mut c, k, v, weight: u64)`; `weight(c) -> u64` | ídem |
| Política LRU o TinyLFU | sí | `cache.Policy.{Lru, TinyLfu}`; `Config { max_entries, max_weight, ttl_ns, tti_ns, policy }` | `blood show cache.Config` |
| Evicción explícita | sí | `pop_victim(mut c) -> Option<(K, V)>` | `blood map --sig cache` |
| Acceso prestado sin clonar | sí | `peek_view_at(c, k, now_ns) -> Option<view V>` | ídem |
| Mutar in situ | sí | `with_get_mut_at(mut c, k, now_ns, f: \|mut V\| -> R) -> Option<R>` | ídem |
| Estadísticas | sí | `stats(c) -> Stats`; `reset_stats` | ídem |
| Expiración (TTL/TTI) | sí | `purge_expired(mut c, now_ns) -> u64`; `next_expiry_ns(c)` | ídem |
| Sharding para hilos | sí | `ShardedCache`/`ShardedLru` con `shard_for`/`shard_for_str` | ídem |
| Claves `str` sin copiar | sí | `Lru.get_str(c: Lru<str, V>, key: view str)`; `put_str` | ídem |
| Tope de entradas por defecto | sí | `cache.MAX_ENTRIES` | ídem |

Punto para M15: `pkg/cache` cubre **exactamente** lo que el roadmap pide («caché
LRU con presupuesto de bytes»), incluido el peso por entrada. Lo que **no** hace
es gestionar la *vida* de lo evicted: devuelve el `V` y el llamante decide. Eso
encaja con un `AssetStore` que audita handles vivos al cerrar, pero implica que
el `V` no puede ser un handle GPU sin un `release` explícito en la evicción.

---

## 5. `pkg/image`

| Symbol/pattern | Exists | Real signature | Evidence |
|---|---|---|---|
| Decodificar a RGBA8 | sí | `image.decode(bytes: [u8], caps: Caps) -> Image fails { Error }` | `probe/img_tests.blood` (3 passed) |
| Decodificar a buffer del llamante | sí | `image.decode_into(bytes, caps, mut out: Vec<u8>) -> Header fails { Error }` | ídem |
| JPEG a buffer del llamante | sí | `image.decode_jpeg_into(bytes, caps, options: JpegOptions, mut out) -> (u32, u32)` | `blood map --sig image` |
| `Image` | sí | `pub struct Image { w: u32, h: u32, pixels: Vec<u8> }` (RGBA8 empaquetado) | `pkg/image/types.blood` |
| Formatos | sí | `Format.{Png, Jpeg, Gif, Webp, Bmp, Qoi, Ppm}` | `pkg/image/types.blood` |
| Límite de píxeles | sí | `Caps { max_pixels = 32_000_000, max_chunks = 4096 }`; `MAX_RASTER_PIXELS = 67_108_864` | ídem |
| Cabecera sin decodificar | sí | `image.inspect(bytes, caps) -> Header` | `blood map --sig image/probe.blood` (vía `inspect`) |
| Redimensionar / mips | sí | `image.resample(source, w, h, filter: Filter)`; `image.resize(source, out_w, out_h)`; `resize_with_cap(...)` | `probe/img2_tests.blood` |
| Caché de LOD con presupuesto de bytes | sí | `LodCache.new(limits: LodLimits)`; `LodLimits { max_bytes, max_entries }`; `LodCache.load(...)`; `used_bytes` | ídem |
| GIF animado incremental | sí | `gif_open(data, caps) -> GifReader`; `gif_next(data, mut r) -> Option<GifFrame>` | `blood map --sig image` |
| **KTX2** | **no** | — | `blood map --sig image \| grep -i ktx` → vacío |
| **EXR / HDR (RGBE) / DDS / TGA** | **no** | — | ídem |
| BasisU / transcodificación | **no** | — | ídem |
| Delta E 2000 | **no** (tampoco `pkg/color`) | `pkg/color` tiene `Transfer`, `ColorSpace`, `ColorMatrix`, `.cube` LUT; no hay ΔE | `blood map --sig color` |
| LEB128 / ZigZag | **no** en `std.bytes.Reader` | sí en `pkg/binfmt`: `read_uleb128(mut c: SpanCursor) -> Option<u64>`, `push_uleb128(mut s: ByteSink, v: u64)` | `probe/varint_tests.blood` |

### 5.1 Comportamiento de memoria con una textura 4K

4K = 4096×4096 = 16 777 216 px = **64 MiB** RGBA8.

- `Caps.max_pixels` por defecto = **32 M px** > 16,7 M: una 4K **entra** sin tocar
  `Caps`. Una 8K (67,1 M px) **no** entra por defecto y hay que subir el cap o
  esperar `Error.PixelLimit`.
- `MAX_RASTER_PIXELS = 268_435_456 / 4 = 67_108_864` px: es un techo absoluto
  que ni subiendo `Caps` se cruza.
- Memoria por decodificación: `decode` reserva un `Vec<u8>` de `w*h*4` (64 MiB
  para 4K); `decode_into` **añade** al `Vec` del llamante, así que reutilizar el
  buffer es la única forma de no reservar dos veces.
- **Cadena de mips de una 4K, medida** (base 4K + 13 niveles con
  `image.resample(_, _, _, .Box)`): los niveles suman **85 MiB** de datos
  finales, y el **pico de `RssAnon` es 143,9 MiB**. El exceso es el nivel
  anterior todavía vivo mientras se genera el siguiente más las copias internas
  de `resample`. Es decir, construir los mips de una 4K cuesta ≈2,25× el tamaño
  de la textura en CPU, no 1,33×.
- `LodCache` con `LodLimits { max_bytes }` es la pieza que evita ese pico, pero
  su API pide **bytes PNG**, no un `Image` ya decodificado: redecodifica al
  hacer `load`. Eso es streaming de verdad, y es lo que M16 debería usar.

### 5.2 Sesgo de conversión

`image.png_encode`/`decode` usan `PngConversion.{Libpng, Pillow}` documentado en
`pkg/image/png.blood`. Para goldens de M16 conviene fijarlo explícitamente; el
decodificador aplica `.Fancy` (no `.Fast`) por defecto en `decode`/`decode_into`.

---

## 6. `pkg/zip` y `pkg/xml` (3MF)

| Symbol/pattern | Exists | Real signature | Evidence |
|---|---|---|---|
| Abrir un ZIP desde memoria | sí | `Archive.from_bytes(data: [u8]) -> Archive fails { Error }` | `probe/cache_zip_xml_tests.blood` |
| Listar entradas | sí | `Archive.entries(archive) -> [Entry]` | ídem |
| Buscar por ruta | sí | `Archive.find(archive, path: str) -> Option<u64>` | ídem |
| Extraer a buffer del llamante | sí | `Archive.bytes_into(archive, path, options, mut scratch: DecodeScratch, mut out: Vec<u8>) -> u64` | ídem |
| Extraer por índice | sí | `Archive.bytes_at_into(archive, index, options, mut scratch, mut out) -> u64` | ídem (2 MB verificado) |
| Métodos | sí | `zip.Method.{Stored, Deflated}` | ídem |
| Techos de recursos | sí | `Options { max_entries, max_archive_bytes, max_entry_bytes, max_inflated_bytes, max_inflate_bytes }` | `blood show zip.Options` |
| Escribir un ZIP (export M20) | sí | `Archive.put(mut a, path, plain, method)`; `Archive.to_bytes(a) -> Vec<u8>` | ídem |
| XML por chunks (streaming) | sí | `Scanner.new()`; `Scanner.push(mut s, chunk: [u8])`; `Scanner.next(mut s) -> Step fails { Error }`; `Scanner.offset`; `Scanner.finish` | `probe/xml2_tests.blood` (4 passed) |
| `Step` | sí | `Step.{Token { token: Token }, NeedMore, Eof}` | `blood show xml.Step` |
| Atributos y namespaces sin copiar | sí | `Token.attr(t, buf, name)`, `Token.attr_qualified`, `Token.named`, `Attribute.value(a, buf) -> str` | `blood map --sig xml` |
| Documento truncado | sí, error | `finish`/`next` devuelven `Error`, no trap | `probe/xml2_tests.blood` |

3MF queda cubierto por estas dos piezas sin escribir parser propio. Ojo: `zip`
mantiene el archivo entero (`from_bytes` pide `[u8]`), así que el pico de un 3MF
grande es tamaño del ZIP + entrada descomprimida; no hay lectura por rangos.

---

## 7. `std.sys.Fs` y mmap

| Symbol/pattern | Exists | Real signature | Evidence |
|---|---|---|---|
| Leer fichero entero a `Vec<u8>` | sí | `Fs.read(path: str) -> Vec<u8> fails { IoError }` | `probe/fs_probe_tests.blood` (64 MiB) |
| Leer a un buffer reutilizable | sí | `Fs.read_into(path: str, mut into: Bytes) fails { IoError }` | ídem |
| Abrir descriptor | sí | `Fs.open(path: str, how: OpenHow) -> std.os.Fd fails { IoError }` | ídem |
| Leer por rangos (`pread`) | sí | `Fs.read_at(fd, at: u64, len: u64, mut into: Bytes) -> u64 fails { IoError }` | `probe/readat_tests.blood` |
| Leer exacto por rango | sí | `Fs.read_exact_at(fd, at, len) -> Vec<u8>` | `probe/fs_probe_tests.blood` |
| Tamaño de descriptor | sí | `Fs.size(fd) -> u64` | ídem |
| **mmap de solo lectura por descriptor** | **sí** | `Fs.mmap_ro_fd(fd: std.os.Fd) -> std.ReadMap fails { IoError }` | ídem + `/proc/self/status` |
| mmap por ruta | sí | `Fs.mmap_ro_os(path: std.path.OsPath) -> std.ReadMap` | `blood show --docs std.sys.Fs` |
| mmap compartido (aliasing seguro) | sí | `Fs.mmap_shm_ro_fd(fd) -> std.SharedReadMap` | ídem |
| `ReadMap` | sí (linear) | `pub linear struct std.ReadMap`; `view_of() -> [u8]`, `len()`, `byte(at)`, `read_le(off, w)`, `read_into`, `read_slice`, `close(move m)` | `blood show --docs std.ReadMap` |
| `OpenHow` | sí (15 variantes) | `Read`, `ReadNonBlock`, `ReadNonBlockNoFollow`, `ReadWrite`, `ReadWriteCreate`, `ReadWriteCreateNoFollow`, `ReadWriteNoFollow`, `ReadWriteCreateNew`, `ReadWriteCreateTrunc`, `WriteOnly`, `WriteOnlyNoFollow`, `ReadCreate`, `Truncate`, `Append`, `CreateNew` | error del compilador al pasar `.ReadOnly` |
| Constantes | sí | `READ_SPARE = 4096`, `COPY_CHUNK = 65_536`, `MAX_FILE_LEN = i64::MAX` | `std/sys/fs.blood` |
| Borrar / listar / stat | sí | `Fs.remove`, `Fs.list`, `Fs.stat` (campo `len`, no `size`) | ídem |

### 7.1 mmap es real, y hay que demostrarlo con `RssFile`

`/tmp` en esta máquina es **tmpfs**, así que un mmap de un fichero en `/tmp`
cuenta como anónimo y falsea la medida (`RssAnon` sube igual). Repitiendo sobre
btrfs (`/home`), con un fichero de 256 MiB y tocando una página cada 64 KiB:

```text
mmap_ro_fd + view_of + touch:
  después del mmap:  VmRSS 1908 kB   RssAnon 120 kB    RssFile 1656 kB
  después del touch: VmRSS 264052 kB RssAnon 120 kB    RssFile 263800 kB

Fs.read() + touch:
  después de read():  VmRSS 264016 kB RssAnon 262272 kB RssFile 1620 kB
```

Conclusión: **`mmap_ro_fd` no copia** (todo el coste aparece en `RssFile`, que es
page cache mapeada), y **`Fs.read()` sí copia al heap**. `B-ASSET-PEAK` «0 copias
completas» es alcanzable con `MmapSource`, y solo con él.

### 7.2 wasm

`SystemFs` en wasm no puede mapear (no hay `mmap`); `mmap_ro_fd` sobre capas
virtuales (`MemFs`/`SimFs`) devuelve **un snapshot propiedad del llamante**, es
decir sí copia. El roadmap lo dice («mmap no existe en wasm») y `FetchSource`
tiene que ser el camino: `[u8]` del `ArrayBuffer` de la respuesta, con el mismo
contrato que `SliceSource`.

---

## 8. Concurrencia (andamiaje de M22)

| Symbol/pattern | Exists | Real signature | Evidence |
|---|---|---|---|
| `scope` + `fork` + `Task.join` | sí | `scope { … }`; `fork { expr } -> Task<T, E>`; `Task.join(move t) -> Result<T, E>`; `Task.join_ok(move t) -> T` | `probe/tasks_tests.blood` (6 passed) |
| `all { … }` con cancelación de hermanos | sí | `let (a, b) = all { f()?, g()? }` | ídem |
| `par_map` (preserva orden) | sí | `std.tasks.par_map(items, f) -> Vec<U>` | ídem |
| `par_for` / `par_for_chunks_mut` | sí | `par_for_chunks_mut(mut data.view_of_mut(), chunk_len, { (ci, chunk) -> () => … })` | ídem |
| `par_map_dynamic` | sí | work-stealing | `blood guide concurrency` |
| Cancelación | sí | `scope_token() -> CancelToken` (solo dentro de `scope`); `CancelSource`; `Task.cancel` | ídem |
| Fibra determinista para tests | sí | `provide { std.tasks.Tasks.Deterministic }` | ídem |
| Pool de hilos | sí | `provide { std.tasks.PoolTasks }` (requiere `caps: [.Scheduler]`); `Tasks.width()` | `probe/tasks2_tests.blood` |
| Canales MPMC lineales | sí | `Channel.new(cap)`; `try_send`/`try_recv`/`send`/`recv`; `release`/`close_drain`/`into_vec` | ídem |
| `Mutex`/`Atomic`/`Shared` sin heap | sí | `Mutex.new(v)`; `m.with { mut v => … }`; `Atomic.new(v)`; `fetch_add` | ídem |
| `with_timeout` / `race` | sí | — | `blood guide concurrency` |

Matices que M22 va a sufrir:

- `scope_token()` **solo** compila dentro de un `scope { }`; no sirve como campo
  de config.
- `par_for_chunks_mut` pide `mut` en el call site: `mut data.view_of_mut()`.
- Los workers solo ven servicios `shareable`; `std.sys.Fs` **no** se puede usar
  desde un `fork` de `PoolTasks` (mensaje del compilador: «Workers reach only
  `shareable` services and state»). El patrón de M22 será leer en el hilo
  principal (o mmap) y decodificar en workers sobre `[u8]`.
- `Channel.release`/`close_drain`/`into_vec` son obligatorios: un `Channel` no
  consumido es un error de compilación (linear).

---

## 9. Arrays numéricos en JSON (los accessors de glTF)

La conclusión práctica, con lo medido:

| Necesidad glTF | Forma que funciona | Forma que no |
|---|---|---|
| `min`/`max` de un accessor (`[f64]` de 3 o 16) | `Vec<f64>` con default `= []` | `[f64; 3]`, tupla |
| `translation`/`rotation`/`scale` de un nodo | `Vec<f64>` (o tres campos `f64` con nombre, si el JSON fuera objeto — no lo es) | struct de 3 campos leyendo un array |
| `matrix` 4×4 | `Vec<Vec<f64>>` (verificado) | `[[f64; 4]; 4]` |
| `attributes` de una primitiva | `Map<str, u64>` (verificado) | — |
| Índices de un accessor (`[u32]`) | `Vec<u64>` | `[u32; N]` |
| Datos de un accessor (floats binarios) | **no pasan por JSON**: `std.bytes.Reader` sobre el `bufferView` | cualquier derivación JSON |

Es decir: **los arrays numéricos de JSON se decodifican con `Vec<T>`, y los datos
de accessor se leen del binario con `std.bytes.Reader`**. La vía JSON solo toca
`min`/`max`/`count`/`byteOffset`, no los millones de floats. Esto reduce mucho el
riesgo de M17: no hace falta un decodificador JSON a `[f32; N]`.

---

## 10. Presupuesto de tamaño: lo que cuesta cada subsistema en wasm

Medido con `blood build --release --target wasm32-unknown-unknown` y
`brotli -q 11`. Base vacía = 81 B crudo / 75 B brotli.

| Qué enlaza | crudo | **brotli** | Δ brotli |
|---|---|---|---|
| base (nada) | 81 B | 75 B | — |
| `std.json` (Doc + parse) | 199 426 B | **58 824 B** | +58,7 KiB |
| inflate (deflate) | 67 857 B | **20 872 B** | +20,8 KiB |
| zstd decode | — | **30 490 B** | +30,4 KiB |
| `pkg/zip` (leer) | 2 502 B | **1 028 B** | +1,0 KiB |
| zip + extraer (inflate) | 2 731 B | **1 079 B** | +1,1 KiB |
| **PNG decode** | 778 338 B | **222 615 B** | **+222,5 KiB** |
| PNG encode | 216 890 B | 76 593 B | +76,5 KiB |
| JSON + deflate + zip (juntos) | 485 082 B | **158 396 B** | +158,3 KiB |

Lectura para `B-WASM-GLTF ≤ 400 KiB brotli`:

- `std.json` (58,7 KiB) + zip (1 KiB) + un lector binario de accessors es barato;
  el techo de 400 KiB **no** lo amenaza el parser.
- **PNG decode solo son 222,5 KiB**: un glTF que enlace PNG para decodificar en
  wasm se come más de la mitad del presupuesto antes de escribir una línea de
  loader. JPEG no se pudo medir aislado (el linker eliminó el símbolo), pero
  `image.decode` con dispatch a todos los formatos es al menos el coste de PNG
  más el resto.
- Conclusión: M16 debe hacer que **cada decodificador sea un paquete opcional**
  (`loaders.textures.png`, `…jpeg`), no un único `image.decode`. Si no, el
  import mínimo incumple el presupuesto del propio hito.

---

## 11. Restricciones duras que M15–M21 deben respetar

1. **Dueño explícito de las vistas.** `[u8]` no lleva vida consigo: una vista
   devuelta por una función sobrevive a su dueño y lee memoria liberada sin
   aviso. `ByteSource`/`SliceSource` prestan dentro de un scope o no prestan.
2. **Nada de `{ bytes, view }` en un struct.** No hay auto-referencias; guardar
   `{ off, len }` o rebanar en cada uso.
3. **Arrays de JSON con `Vec<T>`.** `[T; N]` y tuplas no derivan `std.Json`. Los
   datos de accessor van por `std.bytes.Reader`, no por JSON.
4. **Recorrer arrays con `DocNode.elems`, nunca con `at` en bucle.** `at` es O(n)
   y convierte un walk de 1 M elementos en 234 s.
5. **Presupuestar la cinta del DOM**: ≈2,6× el tamaño del JSON medido en un
   documento de valores pequeños (nodos con arrays de 3-4 números). Para un JSON
   de glTF de 50 MB eso son ~130 MB de cinta; el factor baja con documentos de
   pocos valores grandes y sube con muchos valores pequeños. Medirlo por corpus.
6. **mmap solo en nativo y solo por `Fs.mmap_ro_fd`/`mmap_ro_os`.** En wasm la
   misma llamada copia (snapshot). Medir `RssFile` vs `RssAnon`, no `VmRSS`.
7. **Descomprimir siempre `_into` con `max_out`.** Todas las variantes existen;
   usar las que no reservan la salida es lo que mantiene el pico acotado.
8. **Un decodificador de imagen = un paquete opcional.** PNG solo son 222,5 KiB
   brotli; un `image.decode` monolítico rompe `B-WASM-GLTF`.
9. **Registro de loaders por `match` sobre `LoaderKind`, no por tabla de fn
   pointers.** Las closures son second-class y no se almacenan.
10. **Enumerar todo con `@derive(Eq)`.** Comparar enums sin `Eq` no compila; los
    tests de M15+ lo van a necesitar constantemente.
11. **`provide { std.sys.Fs }` no existe**: se nombra la capa (`SystemFs`,
    `MemFs`) y el paquete declara `caps: [.Fs, …]`. Sin `caps`, `Fs.write` falla
    en tiempo de ejecución con `IoError` en vez de fallar al compilar.
12. **Linealidad obligatoria.** `Fd`, `ReadMap`, `Mutex`, `Channel` se consumen en
    todas las salidas (`defer close_quiet(move fd)`); un `Channel` sin
    `release`/`close_drain` no compila. El `AssetStore` de M15 tendrá que
    declarar quién cierra cada recurso.
13. **`scope_token()` solo dentro de `scope { }`.** La cancelación de M15 no
    puede ser un campo de configuración.
14. **Trabajo en workers sobre `[u8]`, no sobre `Fs`.** Los workers de
    `PoolTasks` no ven `std.sys.Fs`; el I/O se queda en el hilo que lo posee.

---

## 12. Lo que NO funcionará como el roadmap asume

| Roadmap dice | Realidad medida | Qué hacer |
|---|---|---|
| M15: «vistas `[u8]` sin copia» en el `AssetStore` | Una vista no puede vivir en el mismo struct que su dueño, y una vista devuelta escapa sin diagnóstico | API por scope (`with_view`) y `{off,len}` si hay que cachear |
| M15: «registro de loaders… (o fn pointers si el spike lo confirma)» | Las closures son **second-class**: `unsupported closure: … rather than storing a closure`. `fn(...)` como tipo de campo/array no compila (`not_built_yet`) | `LoaderKind` cerrado + `match`, que es lo que O14 ya prefiere |
| M15: «mmap no existe en wasm» | Correcto, pero **sí existe en nativo** y es zero-copy de verdad | `MmapSource` en `loaders.io`; `FetchSource` en `host.web` |
| M16: «decode con `pkg/image` (PNG, JPEG, WebP, GIF, BMP, QOI, PPM)» | Correcto para esos 7. Faltan KTX2, EXR, HDR, DDS, TGA | Escribir KTX2/HDR/EXR como loaders propios; no hay nada que reutilizar |
| M16: «ΔE2000 medio < 1 frente a la referencia de `pkg/color`» | `pkg/color` **no tiene ΔE**: tiene `Transfer`, `ColorSpace`, `ColorMatrix`, `.cube` | Implementar ΔE2000 en `cherry3d.testing` y usarlo como oráculo |
| M16: «KTX2… zstd/BasisLZ» | zstd está (`decompress_into` con ventana estricta); **BasisLZ no** | BasisLZ va con `bindings.basisu` (FFI), como ya prevé el roadmap; el contenedor KTX2 sí es escribible con `Reader` |
| M16: «Una textura 4K usa ≤ 1,05× su tamaño en GPU» | La decodificación sola ya pide 64 MiB en CPU; la cadena de mips de una 4K pide **143,9 MiB de pico** medidos para 85 MiB de datos | Construir mips con `LodCache`/`resize` liberando el nivel anterior; medir el pico, no el final |
| M17: «parser sobre `std.json`» | `Doc` cuesta ≈2,6× el JSON en cinta, y `at(i)` es cuadrático | `Pull` para el esqueleto + `DocNode.elems` para arrays; presupuestar la cinta |
| M17: «`B-ASSET-GLTF`: 50 MB < 300 ms» | Parsear JSON a ~50 MB son ~41 ms (medido: 49,4 MB → 41 ms). El margen se va en la cinta y en la decodificación de accessors, no en el parser | El presupuesto es alcanzable; el riesgo es la memoria, no el tiempo |
| M21: «3MF (`pkg/zip` + `pkg/xml`)» | Correcto: ambos existen y funcionan, `xml` incluso por chunks | Nada que corregir |
| M21: «OBJ/PLY/STL/FBX/Collada/USDZ» | No hay paquete oficial de ninguno (`pkg: official package 'obj' not found`) | Todos son código nuevo en `loaders.formats` |
| M19: «`EXT_meshopt_compression` (port puro)» | `std.bytes.Reader` **no tiene LEB128**; `pkg/binfmt` sí (`read_uleb128`/`read_sleb128` con `SpanCursor`, `push_*` con `ByteSink`), verificado | Usar `pkg/binfmt` o escribir el decodificador; no inventar sobre `Reader` |
| M22: «Pool de workers nativo (`std.tasks`)» | Existe (`PoolTasks`, `par_map`, `par_for_chunks_mut`, `Channel`, `Mutex`, `cancelación`) | El andamiaje está; falta decidir `Q-08` (hilos wasm) |

---

## 13. Apéndice: cómo reproducir

```sh
export PATH="$HOME/.blood/bin:$PATH"
mkdir -p /tmp/opencode/recon-assets/ws && cd /tmp/opencode/recon-assets/ws
blood new --workspace . && blood new probe
cd probe && blood pkg add cache image zip xml color
# package.blood: caps: [.Fs, .Env, .Stdio, .Scheduler, .Clock]
blood test probe/json_tests.blood          # 6 passed
blood test probe/json_arrays2_tests.blood  # 9 passed
blood test probe/json_stream_tests.blood   # 3 passed (incl. Framer)
blood test probe/bytes_tests.blood         # 5 passed
blood test probe/bin_tests.blood           # 4 passed
blood test probe/compress_tests.blood      # 4 passed
blood test probe/cache_zip_xml_tests.blood # 6 passed
blood test probe/xml2_tests.blood          # 4 passed
blood test probe/img_tests.blood           # 3 passed
blood test probe/img2_tests.blood          # 4 passed
blood test probe/tasks_tests.blood         # 6 passed
blood test probe/tasks2_tests.blood        # 3 passed
blood test probe/fs_probe_tests.blood      # 4 passed (necesita /home, no tmpfs)
blood test probe/leak_tests.blood          # 1 passed (documenta el escape de vistas)
blood test probe/varint_tests.blood        # 1 passed (ULEB128 por binfmt)
blood test probe/                          # 74 passed, 0 failed  ← suite completa
```

Medidas de memoria: compilar un `main` que abre el fichero de 256 MiB y leer
`/proc/self/status` dentro del proceso (`VmRSS`, `RssAnon`, `RssFile`). No usar
`blood profile --heap-live`: reporta `peak 1.0MiB` aunque el proceso tenga 256
MiB anónimos, porque no instrumenta estas reservas.

Medidas de tamaño: `blood build <entry> --release --target
wasm32-unknown-unknown -o x.wasm` y
`brotli -q 11 -c x.wasm | wc -c`.

Resultado de la suite completa al cerrar este recon (workspace desechable en
`/tmp/opencode/recon-assets/ws`, podado después de tomar las medidas; los
recuentos de abajo son los observados al ejecutar cada fichero):

```text
ok listed=0 picked=74 executed=29 passed=74 failed=0 skipped=0 refused=0 cached=45
```

---

## 14. Apéndice: salidas crudas

Las que sostienen las afirmaciones más fuertes del documento.

### 14.1 mmap vs `read()` sobre 256 MiB (btrfs, no tmpfs)

```text
mmap_ro_fd:
  después del mmap:  VmRSS 1908 kB   RssAnon 120 kB    RssFile 1656 kB
  después del touch: VmRSS 264052 kB RssAnon 120 kB    RssFile 263800 kB

Fs.read():
  después de read(): VmRSS 264016 kB RssAnon 262272 kB RssFile 1620 kB
```

### 14.2 La trampa cuadrática de `DocNode.at`

```text
# DocNode.at(arr, i) en bucle
N=10000     doc_ms=0   walk_ms=30
N=50000     doc_ms=0   walk_ms=576
N=100000    doc_ms=1   walk_ms=2319
N=1000000   doc_ms=7   walk_ms=234118

# DocNode.elems + DocElems.next
N=100000    doc_ms=1   iter_ms=0
N=1000000   doc_ms=8   iter_ms=1
```

### 14.3 Cinta del DOM contra el texto de entrada

```text
input_bytes=19688927
RssAnon antes de parsear:   40544 kB
RssAnon después de parsear: 91836 kB
parse_ms=17
```

### 14.4 El escape de vistas

```blood
fn leak_view(b: std.bytes.Bytes) -> [u8] { b.view_of() }

let v = leak_view(filled(268_435_456, 170))   // 0xAA; el dueño muere aquí
VmRSS: 264024 kB  RssAnon: 262252 kB          // el buffer SÍ está vivo
let fresh = filled(268_435_456, 187)          // 0xBB en el mismo bloque
v[0]=170  v[mid]=170  fresh[0]=187            // la vista lee memoria liberada
VmRSS: 264040 kB  RssAnon: 262268 kB
```

Compila sin diagnóstico, también con `blood test … --asan`.

### 14.5 Tamaños wasm por subsistema (brotli -q 11)

```text
base           raw=      81 brotli=      75
json_only      raw=  199426 brotli=   58824
inflate_only   raw=   67857 brotli=   20872
zstd_decode    raw=       — brotli=   30490
zip3 (leer)    raw=    2502 brotli=    1028
zip4 (extraer) raw=    2731 brotli=    1079
png_encode     raw=  216890 brotli=   76593
png_decode     raw=  778338 brotli=  222615
json+deflate+zip raw=485082 brotli=  158396
```

### 14.6 Cadena de mips de una textura 4K

```text
levels=13  sum_of_levels_MiB=85
RssAnon peak (muestreado de /proc cada 2 ms): 143.9 MiB
```

Los 13 niveles de una 4K con `image.resample(_, _, _, .Box)` suman 85 MiB, pero
el proceso llega a 143,9 MiB de `RssAnon`: el nivel anterior sigue vivo mientras
se genera el siguiente y `resample` mantiene sus propias copias.

### 14.7 Firmas concretas que el compilador confirmó

```text
Fn std.sys.Fs.mmap_ro_fd(fd: std.os.Fd) -> std.ReadMap from {} fails { IoError }
Fn std.sys.Fs.read_at(fd: std.os.Fd, at: u64, len: u64, mut into: std.bytes.Bytes) -> u64 fails { IoError }
Fn std.json.Cursor.new(src: [u8]) -> std.json.Cursor
Fn std.json.Pull.next_doc(mut p: std.json.Pull) -> Option<std.json.Kind> fails { std.json.Bad }
Fn std.json.Framer.feed(mut f: std.json.Framer, chunk: [u8]) -> std.json.FeedResult
Fn std.json.DocNode.at(n: std.json.DocNode, index: u64) -> Option<std.json.DocNode> from { n }
Fn std.json.DocNode.elems(n: std.json.DocNode) -> std.json.DocElems
Fn std.compress.deflate.inflate_into(input: [u8], options: Options, mut out: Vec<u8>) -> u64 fails { Error }
Fn std.compress.zstd.decompress_into(input: [u8], max_out: u64, mut out: Vec<u8>) -> u64 fails { Error }
Fn image.decode_into(bytes: [u8], caps: Caps, mut out: Vec<u8>) -> Header fails { Error }
Fn image.resample(source: view Image, w: u32, h: u32, filter: Filter) -> Image fails { Error }
Fn zip.Archive.bytes_at_into(archive: Archive, index: u64, options: Options, mut scratch: DecodeScratch, mut out: Vec<u8>) -> u64 fails { Error }
Fn xml.Scanner.next(mut s: Scanner) -> Step fails { Error }
Fn cache.Cache.put_weighted<K: Eq + Hash, V>(mut c: Cache<K, V>, move k: K, move v: V, weight: u64) -> Option<V>
Fn std.tasks.par_for_chunks_mut(...)            // pide `mut` en el call site
Fn binfmt.read_uleb128(mut c: SpanCursor) -> Option<u64>
```

### 14.8 Lo que el compilador rechazó (evidencia negativa)

```text
[expand] rejected derive_attr: values: its type has no `Json` impl (Json_for_WithFixed)   // [f64; 3]
[expand] rejected derive_attr: values: its type has no `Json` impl (Json_for_WithTuple)   // (f64, f64, f64)
[check] rejected unsupported closure: a closure is second-class: … rather than storing a closure
[load] rejected not_built_yet: construct: malformed        // let table: [fn([u8]) -> Loaded; 2]
[check] rejected type_mismatch                            // struct { data: Bytes, cached: Option<[u8]> }
[load] rejected unbound_name: std.bytes.with_capacity is not bound   // es Bytes.with_capacity
[check] rejected unknown_field: no `size` field on std.sys.Stat: it has `kind`, `len`, …  // es st.len
[check] rejected unknown_field: no variant `ReadOnly` on std.sys.OpenHow   // es .Read/.Truncate
[check] rejected unknown_field: no variant `Store` on zip.Method            // es .Stored
[check] rejected dot_call: no method `write_text` on std.sys.Fs             // es Fs.write_text(path, str)
[check] rejected unsupported construct: provide                            // es provide { std.sys.SystemFs }
[check] rejected service_wiring: cannot provide `std.tasks.PoolTasks`: package does not declare capability `.Scheduler`
```

