# AGENTS · web-scene

La escena cubo+suelo renderizada **en la GPU** desde Blood, vía WebGL2.

## Qué hace

`@export("cherry3d_gl_cube_floor")` construye la malla desde
`cherry3d.geometry`, calcula las matrices por nodo, arma un `GlFrame` y llama a
`cherry3d.host.web.gl.replay`, que emite las llamadas WebGL reales.

## Reproducir

```sh
export PATH="$HOME/.blood/bin:$PATH"
cd examples/web-scene
blood build --emit cdylib --release --target wasm32-unknown-unknown -o ../../dist/web-scene.wasm
cd ../../bench/browser && cp ../../dist/web-scene.wasm .
python3 serve.py &
google-chrome-stable --headless=new --no-sandbox --enable-unsafe-swiftshader \
  --window-size=640,360 --user-data-dir=/tmp/ws "http://127.0.0.1:8792/cherry3d-bench.html"
cat result.json
```

Esperado: `draw_calls: 2`, `triangles: 14`, p50 ≈ 0,2 ms (SwiftShader).

## Deuda

- El host JS cachea programas y buffers por contenido; Blood aún no pasa ids de
  recurso. `cherry3d.render.gpu.GpuResources` ya modela esa gestión en Blood: el
  siguiente paso es que el host consuma esos ids en vez de cachear por bytes.
- Los shaders viven como constantes GLSL en `host.web.gl`; M9 los sustituye por
  las variantes WGSL generadas a partir del material.
