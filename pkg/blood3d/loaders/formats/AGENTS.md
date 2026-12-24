# AGENTS · blood3d.loaders.formats

Cargadores secundarios de malla en Blood puro, fuera del core (M21).

## Qué soporta

- **OBJ + MTL** (`parse_obj`, `parse_mtl`): `v`, `vn`, `vt`, caras tri/quad/n-gon
  (fan), índices 1-based y negativos; materiales `newmtl`, `Ka`, `Kd`, `Ks`, `d`.
- **PLY** (`parse_ply`): ASCII y `binary_little_endian`, vértices `x/y/z`,
  colores RGB opcionales (`uchar`/`float`), caras tri/quad.
- **STL** (`parse_stl`): binario (`84 + 50 * tri_count` validado) y ASCII
  (`solid` / `facet normal` / `vertex`).
- Errores tipados `FormatError` (`B3D-0056..0059`), nunca traps ante truncamiento.

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test pkg/blood3d/loaders/formats
```

- `fbx.blood`: lector de FBX binario 7.4/7.5 (`parse_fbx`, `decode_fbx_mesh`) con
  triangulación en abanico y rechazo de arrays comprimidos (`B3D-0056..0059`, LD-09).
