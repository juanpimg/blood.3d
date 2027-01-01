# AGENTS · web_core

Variante mínima de `examples/web-runtime` para la página base del SDK web:
escena, geometrías, cámara, materiales y luz básica con el mismo protocolo de
comandos GL y la misma imagen que el runtime completo cuando las opciones
avanzadas están desactivadas.

- Compila a `js/web/dist/cherry3d-core.wasm` desde `js/web/build.sh`.
- No incluye glTF, post-proceso, WebGPU, luces puntuales ni almacén de mallas;
  `index.js` la elige automáticamente para `canvas[data-cherry3d]` sin
  `data-gltf`/`data-env` ni `data-features`, y `api.js` para `createScene` sin
  opciones avanzadas.
- `js/web/test/variants-browser-test.mjs` comprueba la paridad bit a bit de
  comandos y píxeles frente a `cherry3d-web.wasm`.
