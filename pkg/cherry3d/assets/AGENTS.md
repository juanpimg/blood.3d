# AGENTS · cherry3d.assets

Almacén de assets en un solo hilo con presupuesto de bytes, caché LRU y acceso
sin copias (M15). Paquete de núcleo puro: solo `std` y `cherry3d.core`.

## Qué es

- `SliceSource`: `ByteSource` en memoria con `with_view(off, len)` que nunca
  devuelve una vista escapada ni copia el buffer entero.
- `LoaderKind`: enum cerrado (`Gltf`, `Obj`, `Texture`, `Raw`).
- `AssetId`: id generacional de 8 B (`ASSET_NONE`).
- `AssetStore`: arena generacional con política LRU por `last_used`, presupuesto
  de bytes (`budget_bytes`), `insert`, `get_bytes`, `release`, `evict_lru` y
  `close` con auditoría (`0` handles vivos).
- `AssetError`: códigos `B3D-0052..0055` con `offset` y `detail`.

## Invariantes

1. `insert` nunca supera `budget_bytes`: expulsa entradas LRU o rechaza con
   `AssetError.BudgetExceeded` (`B3D-0052`). Reinsertar una clave existente
   reemplaza y libera la entrada previa, manteniendo `keys` acotado.
2. `with_view` valida `[off, off + len)` contra la longitud del origen
   (`OutOfBounds`, `B3D-0053`).
3. `close()` deja `len() == 0` y `bytes_used() == 0`.

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test pkg/cherry3d/assets
```
