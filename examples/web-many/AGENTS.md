# AGENTS · web-many

900 cubos en rejilla, renderizados en la GPU desde Blood, con culling de frustum
y una sola subida de geometría. Es la escena que mide gestión de recursos.

## Por qué existe

Con 2 draws los dos motores parecen iguales. Con 745 draws se ve lo que cuesta
de verdad un port: culling, subida de buffers y matrices por nodo.

## Reproducir

```sh
export PATH="$HOME/.blood/bin:$PATH"
cd examples/web-many
blood build --emit cdylib --release --target wasm32-unknown-unknown -o ../../dist/web-many.wasm
cd ../../bench/browser && cp ../../dist/web-many.wasm .
python3 serve.py &
google-chrome-stable --headless=new --no-sandbox --enable-unsafe-swiftshader \
  --window-size=640,360 --user-data-dir=/tmp/wm "http://127.0.0.1:8792/cherry3d-many.html"
cat result.json
```

Esperado: `draw_calls: 745` (900 menos los culled), p50 ≈ 8,6–9,6 ms en
SwiftShader. three.js en la misma escena: 750 draws, p50 ≈ 8,4 ms.

## Caché init/frame

Además de `cherry3d_gl_many`, exporta `cherry3d_gl_many_init` (sube cubo y
programa `VERT_ONE_MAT` una vez) y `cherry3d_gl_many_frame` (reconstruye solo la
lista de draws, fija uniforms y dibuja). Ambos comparten `VERT_ONE_MAT`: un
`model_view_proj` por draw y `base_color` solo cuando cambia, con la misma
iluminación que `VERT_SRC` para modelos de traslación (válido también con
objetos que se muevan; rotación/escala requieren `VERT_SRC`). En 400 cubos
(395 draws), Intel Iris Xe / OpenGL ES: 1590 → 1195 llamadas por frame y
mediana 1,9 → 1,7 ms, píxeles idénticos.

## Deuda

- Sin texturas ni sombras todavía: la sombra es M5/M10 y las texturas M16.
- `vertex_id`, `index_id` y `program_id` son constantes del `GlFrame`; deben
  venir de `GpuResources` cuando el replay consuma la lista real.
