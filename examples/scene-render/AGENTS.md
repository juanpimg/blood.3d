# AGENTS · scene-render

Primer artefacto end-to-end del proyecto: renderiza una escena 3D a PNG
**sin GPU, sin ventana y sin navegador**.

## Qué hace

1. Crea un framebuffer RGBA8 + depth f32.
2. Construye geometría con los builders (`box`, `plane`).
3. Crea materiales PBR.
4. Monta un grafo de escena con dos meshes.
5. Construye la `RenderList` con frustum culling.
6. Renderiza con el pipeline CPU (clip, raster, texturas, blending).
7. Escribe un PNG.

## Uso

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood run scene_render.main -- out.png 640 360
```

La salida escribe en stderr `draws`, `prims` y `frags`, que es la evidencia de
que el pipeline trabajó y no solo limpió el framebuffer.

## Comprobado

- Cubo de 12 triángulos + suelo de 2, con perspectiva correcta.
- Caras del cubo sombreadas con intensidad distinta (las normales llegan bien).
- Suelo visible en escorzo: el clipping y la proyección funcionan.
- 0 dependencias de GPU; corre en una máquina sin driver.
