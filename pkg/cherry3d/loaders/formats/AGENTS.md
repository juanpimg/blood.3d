# AGENTS · cherry3d.loaders.formats

Cargadores secundarios de malla en Blood puro, fuera del core (M21).

## Qué soporta

- **OBJ + MTL** (`parse_obj`, `parse_mtl`): `v`, `vn`, `vt`, caras tri/quad/n-gon
  (fan), índices 1-based y negativos; materiales `newmtl`, `Ka`, `Kd`, `Ks`, `d`.
- **PLY** (`parse_ply`): ASCII y `binary_little_endian`, vértices `x/y/z` en
  cualquier orden de propiedades, colores RGB opcionales (`uchar`/`float`),
  caras tri/quad; los conteos del header se validan por división entera contra
  el payload antes de reservar.
- **STL** (`parse_stl`): binario (`84 + 50 * tri_count` validado) y ASCII
  (`solid` / `facet normal` / `vertex`).
- **LWO** (`parse_lwo`): `FORM` IFF con `LWO2`, chunks big-endian `PNTS` y
  `POLS` tipo 3 (abanico); `LWOB` y variantes → `UnsupportedVariant`.
- **Collada** (`parse_collada`): XML mínimo; `POSITION` `float_array` y
  `<triangles>`/`<polylist>` (`<p>` + `<vcount>`, abanico).
- **FBX** (`parse_fbx`, `decode_fbx_mesh`): binario 7.4 (terminador nulo de
  9 B) y 7.5+ (13 B), footer de ceros, triangulación en abanico con validación
  de índices y rechazo de arrays comprimidos (`C3D-0059`, LD-09).
- Aritmética checked en los parses ASCII (`u64`/`i64`/`i32`, incluido
  `i64::MIN`): desbordamientos devuelven `.None` → `FormatError`.
- **`extra/`** (`namespace cherry3d.loaders.extra`, ver `extra/AGENTS.md`): PCD,
  PDB, XYZ, VTK, NRRD, LDraw, VRML, KMZ, TTF, BVH, MDD y conversor de escena
  JSON de `ObjectLoader`/`MaterialLoader`; 14 huecos de paridad cerrados con
  tests y fixtures compartidos con la referencia de r188.
- Errores tipados `FormatError` (`C3D-0056..0059`), nunca traps ante truncamiento.

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test pkg/cherry3d/loaders/formats
```
