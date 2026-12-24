# AGENTS · blood3d.loaders.textures

Decodificadores de imagen puros y pipeline de mips nivel a nivel (M16), sin
enlazar `pkg/image` en el core ni en wasm mínimo.

## Qué soporta

- **RGBE / Radiance HDR** (`decode_rgbe_hdr`): cabecera `#?RADIANCE`/`#?RGBE`,
  scanlines sin comprimir y con RLE moderno → `HdrImage` RGBA lineal `f32`.
- **TGA** (`decode_tga`): RGB/RGBA sin comprimir (24/32-bit, origen top/bottom).
- **PPM P6** (`decode_ppm`): binario RGB 8-bit → `Rgba8Image`.
- **Mips box** (`downsample_box_rgba8`, `build_mip_chain_rgba8`): nivel a nivel.
- Errores tipados `TextureError` (`B3D-0060..0062`).

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test pkg/blood3d/loaders/textures
```
