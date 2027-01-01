# AGENTS · web_gltf_lite

Variante intermedia de `examples/web-runtime` para páginas que cargan GLB y/o
HDR: núcleo mínimo más cargador glTF, PBR web, IBL, animación y códecs bajo
demanda. Excluye post-proceso, WebGPU, luces puntuales, partículas, LOD, texto
y almacén instanciado mediante los placeholders constantes de `stubs.blood`.

- Compila a `js/web/dist/cherry3d-gltf.wasm` desde `js/web/build.sh`.
- `index.js` la elige automáticamente cuando la página pide `data-gltf` o
  `data-env` sin `data-features`; `api.js` la elige para `createScene` con
  `gltf`/`env` y sin opciones avanzadas.
- `js/web/test/variants-browser-test.mjs` comprueba la paridad de píxeles
  frente a `cherry3d-web.wasm` en la escena base, un GLB y un GLB con HDR.
