# Índice de ejemplos · blood.3d

Todos los ejemplos ejecutables del workspace (M23 / M14). Ejecuta cualquiera
con `./examples/run.sh <nombre>` o lista el catálogo con `./examples/run.sh --list`.

| Ejemplo | Tipo | Paquetes clave | Cómo ejecutar |
|---|---|---|---|
| `core-probe` | wasm32 / nativo | `core`, `scene`, `geometry`, `material`, `resource`, `render.cpu` | `blood run core_probe.main` |
| `data-smoke` | nativo | `core`, `resource`, `geometry`, `material` | `blood run data_smoke.main` |
| `geometry-gallery` | nativo | `core`, `geometry` | `blood run geometry_gallery.main` |
| `scene-render` | nativo (PNG CPU) | `blood3d.*`, `math`, `image` | `blood run scene_render.main` |
| `wasm-smoke` | wasm32 | `blood3d.core` | `blood build wasm_smoke.main --release --target wasm32-unknown-unknown -o dist/wasm-smoke.wasm` |
| `web-probe` | wasm32 | `blood3d.host.web` | `blood build web_probe.main --emit cdylib --release --target wasm32-unknown-unknown -o dist/web-probe.wasm` |
| `web-scene` | wasm32 + WebGL2 | `host.web.gl`, `geometry`, `render.cpu` | `blood build web_scene.main --emit cdylib --release --target wasm32-unknown-unknown -o dist/web-scene.wasm` |
| `web-many` | wasm32 + WebGL2 | `host.web.gl`, `geometry`, `render` | `blood build web_many.main --emit cdylib --release --target wasm32-unknown-unknown -o dist/web-many.wasm` |
| `web-instanced` | wasm32 + WebGL2 | `host.web.gl`, `geometry`, `render` | `blood build web_instanced.main --emit cdylib --release --target wasm32-unknown-unknown -o dist/web-instanced.wasm` |
| `web-shadow` | wasm32 + WebGL2 | `host.web.gl`, `geometry`, `render` | `blood build web_shadow.main --emit cdylib --release --target wasm32-unknown-unknown -o dist/web-shadow.wasm` |
| `web-gltf` | wasm32 + WebGL2 | `loaders.gltf`, `host.web.gl`, `render` | `blood build web_gltf.main --emit cdylib --release --target wasm32-unknown-unknown -o dist/web-gltf.wasm` |
| `web-game` | wasm32 + WebGL2 | `host.web.gl`, `geometry`, `render`, `render.cpu` | `blood build web_game.main --emit cdylib --release --target wasm32-unknown-unknown -o dist/web-game.wasm` |
