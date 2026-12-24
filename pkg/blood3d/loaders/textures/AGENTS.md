# AGENTS · blood3d.loaders.textures

Decodificadores de imagen puros y pipeline de mips nivel a nivel (M16), sin
enlazar `pkg/image` en el core ni en wasm mínimo.

## Qué soporta

- **RGBE / Radiance HDR** (`decode_rgbe_hdr`): cabecera `#?RADIANCE`/`#?RGBE`,
  scanlines sin comprimir y con RLE moderno → `HdrImage` RGBA lineal `f32`.
- **TGA** (`decode_tga`): RGB/RGBA sin comprimir (24/32-bit, origen top/bottom).
- **PPM P6** (`decode_ppm`): binario RGB 8-bit → `Rgba8Image`.
- **Mips box** (`downsample_box_rgba8`, `build_mip_chain_rgba8`): nivel a nivel.
- Acumulación de enteros en `u64` con techo `u32::MAX` y validación de
  dimensiones contra el payload (saturating) antes de reservar buffers.
- Errores tipados `TextureError` (`B3D-0060..0062`).
- Fachada de carga `load.blood` (`LD-02`): `detect_format`, `load_image`,
  `load_data`, `load_cube`, `LoadedTexture.descriptor`; PNG/JPEG/EXR viajan
  codificados al host, KTX2/DDS entregan metadatos, `LoadError` (`B3D-0065..0067`).

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test pkg/blood3d/loaders/textures
```
