# AGENTS · core-probe

El programa más pequeño que ejercita la biblioteca entera (M0–M4) y **mide su
tamaño**.

## Qué hace

Construye un framebuffer 64x64, una caja, un material Lambert, una escena con
su cámara, culla, ordena la `RenderList` y renderiza un frame. Devuelve 0 solo
si hubo fragmentos y algún píxel no negro; si no, el número del fallo.

## Para qué sirve

Su `.wasm` es la cifra honesta de "tamaño del motor" en
`bench/comparison-threejs.md`:

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood build core_probe.main --release --target wasm32-unknown-unknown -o dist/core-probe.wasm
brotli -q 11 -c dist/core-probe.wasm | wc -c     # 35 536 B
```

No es un hello world: si el rasterizador, la escena o el orden de la lista se
rompen, el probe falla.
