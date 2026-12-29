# AGENTS · cherry3d.loaders.textures

Decodificadores de imagen puros y pipeline de mips nivel a nivel (M16), sin
enlazar `pkg/image` en el core ni en wasm mínimo.

## Qué soporta

- **RGBE / Radiance HDR** (`decode_rgbe_hdr`): cabecera `#?RADIANCE`/`#?RGBE`,
  resolución `-Y H +X W`, scanlines sin comprimir y con RLE moderno
  (`02 02 hi lo`, ejecuciones literales y de repetición por canal) →
  `HdrImage` RGBA lineal `f32` de `width*height*4` floats. Valida cotas de
  dimensión (`≤ 0x7FFF` y ≤ 32 Mpx) y una cota inferior de payload *según
  formato* antes de reservar, sin exigir `width*height*4` bytes de entrada
  (lo que rechazaba indebidamente los ficheros RLE); el RLE antiguo
  (old-style) no está soportado.
- **TGA** (`decode_tga`): RGB/RGBA sin comprimir (24/32-bit, origen top/bottom).
- **PPM P6** (`decode_ppm`): binario RGB 8-bit → `Rgba8Image`.
- **Mips box** (`downsample_box_rgba8`, `build_mip_chain_rgba8`): nivel a nivel.
- Acumulación de enteros en `u64` con techo `u32::MAX` y validación de
  dimensiones contra el payload (saturating) antes de reservar buffers;
  `decode_rgbe_hdr` comprueba además el tamaño final del buffer de salida.
- Errores tipados `TextureError` (`B3D-0060..0062`).
- Fachada de carga `load.blood` (`LD-02`, con cobertura `TGALoader`):
  `detect_format`, `load_image`, `load_data`, `load_cube`,
  `LoadedTexture.descriptor`; `detect_format` reconoce TGA 24/32-bit sin
  comprimir y `load_image` lo decodifica con `decode_tga`. PNG/JPEG/EXR viajan
  codificados al host, KTX2/DDS entregan metadatos, `LoadError` (`B3D-0065..0067`).
- `flakes.blood` (`P2-texture-flakes`): `generate_flakes_rgba8` genera el mapa
  de normales de escamas de `FlakesTexture` con SplitMix64 sembrado (reutiliza
  `mix64` de `procedural.blood`), sin DOM ni `Math.random`; tests en
  `flakes_tests.blood`.

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test pkg/cherry3d/loaders/textures
```
