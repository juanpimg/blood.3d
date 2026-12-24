# AGENTS · examples/web-colossus

**El Coloso de Cristal**: juego 3D táctil para iPhone compilado a
`wasm32-unknown-unknown` con WebGL2 (sombras PCF, textura, glow y post FBO).
La simulación determinista vive en `pkg/blood3d/game`; este paquete es la
cáscara de render y entrada.

## Cómo probar

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood build examples/web-colossus --emit cdylib --release \
  --target wasm32-unknown-unknown -o dist/web-colossus.wasm
tools/test-web-colossus.sh
```
