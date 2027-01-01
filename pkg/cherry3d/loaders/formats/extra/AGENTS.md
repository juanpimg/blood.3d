# AGENTS · cherry3d.loaders.extra

Parsers puros y deterministas para formatos de intercambio que cerraron huecos
de paridad frente a three.js r188: PCD, PDB, XYZ, VTK, NRRD, LDraw, VRML, KMZ,
TTF, BVH, MDD y la escena JSON de `ObjectLoader`/`MaterialLoader`.

## Frontera y dependencias

- Capa 1 (`tools/layers.tsv`): depende de `cherry3d.core`, `cherry3d.geometry`,
  `cherry3d.animation` y `cherry3d.loaders.formats` (`LoadedMesh`, `FormatError`,
  `parse_collada`, helpers ASCII y `C3D-0056..0059`). Nunca al revés.
- Sin `std.sys`, sin FFI, sin DOM, sin reloj real ni aleatoriedad. Los ficheros
  de prueba se leen en `*_tests.blood` con `std.sys.Fs` (test-only).
- Toda entrada malformada devuelve `FormatError` con código `C3D` estable;
  nunca trapped ni clamp silencioso.

## Alcance honesto

- **PCD**: `ascii`, `binary` y `binary_compressed` (LZF), campos `x/y/z`, `rgb`,
  `normal_x/y/z`, `intensity`, `label`; colores convertidos de sRGB a lineal.
- **XYZ / PDB**: `XYZ` y `XYZRGB`; `ATOM`/`HETATM` con tabla CPK y `CONECT`.
- **VTK**: `POLYDATA` legacy ASCII y binario (`POINTS`, `POLYGONS`,
  `TRIANGLE_STRIPS`, `NORMALS`, `COLOR_SCALARS`). El formato XML no está cubierto.
- **NRRD**: `raw`, `ascii`, `hex` y `gzip` para tipos escalares de 1/2/4/8 bytes
  little-endian, con `sizes`, `spacings`, `vectors` y `space`; sin `bz2`.
- **LDraw**: líneas `0/1/2/3/4/5` con resolutor de subficheros inyectado,
  matriz 4×4 y paleta de colores; `!COLOUR` de `LDConfig.ldr` no se carga.
- **VRML**: subconjunto ASCII 2.0 (`Transform`, `Group`, `Shape`,
  `IndexedFaceSet`, `Material`, `DEF`/`USE`); sin `ROUTE`/eventos ni ES/JS.
- **KMZ**: ZIP (stored y deflate) con `doc.kml`/`href` o primer `.dae`, delegado
  a `cherry3d.loaders.formats.parse_collada`.
- **TTF**: sfnt/cmap (format 4 y 12)/glyf simple/hmtx/head/hhea/post/name,
  produciendo comandos de glifo equivalentes a `TTFLoader`; sin `CFF`/OpenType.
- **BVH / MDD**: jerarquía y canales de movimiento → `MocapClip` convertible a
  `cherry3d.animation.Clip`; MDD big-endian → morph targets + clip de influences.
- **Escena JSON**: conversor de `ObjectLoader`/`MaterialLoader` a `JsonScene`
  con nodos, geometrías, materiales, cámara y luz; sin texturas externas ni
  `is*`/herencia (D-01).

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
python3 tools/parity/gen-extra-fixtures.py
node tools/parity/threejs-extra-ref.mjs > tools/parity/extra-ref.json
blood test pkg/cherry3d/loaders/formats
```
