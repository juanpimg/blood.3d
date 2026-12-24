# AGENTS · web_game

Juego arcade 3D completo (*NEXUS OVERDRIVE*) compilado a `wasm32-unknown-unknown`
que exprime el motor `blood3d`: geometría procedural (`box`, `plane`, `sphere`,
`cone`, `torus`, `cylinder`, `polyhedron`), `Frustum` culling, sombras PCF en
tiempo real sobre WebGL2, iluminación especular/rim + niebla, raycast de ratón,
partículas 3D, oleadas, cristales de combo y overdrive.

## Probar y compilar

```sh
blood test examples/web-game
blood build web_game.main --emit cdylib --release --target wasm32-unknown-unknown -o dist/web-game.wasm
```
