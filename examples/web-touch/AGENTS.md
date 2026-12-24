# AGENTS · examples/web-touch

**Pulso de Cristal**: juego 3D táctil para iPhone compilado a `wasm32-unknown-unknown`
con WebGL2. Estado plano sin globales mutables; `dt` fijo y semilla fija.

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood test examples/web-touch
blood build examples/web-touch --emit cdylib --release \
  --target wasm32-unknown-unknown -o dist/web-touch.wasm
tools/test-web-touch.sh
```
