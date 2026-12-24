# Plan: **El Coloso de Cristal** — juego 3D táctil para exprimir blood.3d

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sustituir el sencillo `examples/web-touch` por un juego de acción 3D para iPhone (WASM + WebGL2) que ejercite al máximo el motor: sombras PCF, texturas procedurales, post-proceso, instancing, IK, picking BVH, partículas, animación, carga glTF y audio sintetizado.

**Architecture:** La simulación determinista vive en `pkg/blood3d/game` (estado en arrays planos, `dt` fijo 1/60, semilla fija, sin globales mutables). `examples/web-colossus/main.blood` orquesta la simulación y emite comandos por el `extern service Gl`; `examples/web-colossus/host.js` implementa el pipeline WebGL2 (shadow pass 1024², main pass texturizado, glow aditivo, post FBO) y el audio/entrada táctil. El HUD es DOM con safe-area de iPhone.

**Tech Stack:** Blood 0.0.19 (`wasm32-unknown-unknown`), WebGL2 (Safari 15+ / Chrome móvil), WebAudio API, `pointer*` táctil, `Canvas`/DOM; sin librerías JS ni assets externos.

**Spec:** `AGENTS.md`, `pkg/blood3d/host.web/gl/AGENTS.md`, `pkg/blood3d/game/AGENTS.md`, `examples/INDEX.md`.

## Global Constraints

- Blood **0.0.19** pinneada; `blood check`, `blood test`, `tools/ai-gates.sh no-gpu` verdes al cerrar.
- Lógica determinista: `FIXED_DT = 1/60`, semilla fija, sin `performance.now()`/`Math.random()` en Blood; el host solo aporta tiempo real al acumulador.
- Móvil iPhone: `viewport-fit=cover`, safe-areas, `touch-action: none`, DPR ≤ 2, canvas `100dvh`, sin scroll/zoom; audio desbloqueado tras el primer toque.
- Presupuesto: ≤ 14 draw calls/frame, wasm ≤ 160 KB brotli, 60 fps objetivo en iPhone (medido en Iris Xe/RTX y viewport 375×667).
- ABI wasm↔JS: `[f32]`/`[u8]` ⇒ `(ptr, len)` con `len` en elementos; imports devuelven números.
- TDD: test que falla → implementación → tests del paquete → commit. Una sola pasada de `ai-gates.sh no-gpu` al final.

## Review Focus

| Entrada / condición | Comportamiento esperado | Test que lo pinna |
|---|---|---|
| Toque simultáneo en joystick izquierdo y aim derecho | ambos punteros se siguen por `pointerId` sin pisarse | `tools/test-web-colossus.sh` envía dos punteros a la vez |
| Cambio de app / pestaña en iPhone (`dt` grande) | acumulador acotado a 4 pasos fijos, sin saltos de física | `test "step: clamps accumulated dt"` en `pkg/blood3d/game` |
| Boss con IK: pie objetivo fuera de alcance | pierna se estira al máximo sin NaN y la garra toca el suelo | `test "ik: out-of-reach leg target clamps cleanly"` |
| Sin WebGL2 o WebAudio bloqueado | mensaje legible; el juego arranca sin audio si `AudioContext` falla | guard en `host.js` + smoke sin audio |
| 60 fps en móvil con oleada máxima + boss | draw calls ≤ 14, partículas ≤ 160, `lit_pixels > 0` | `tools/test-web-colossus.sh --stress` |

---

## File Structure

| Archivo | Responsabilidad |
|---|---|
| `pkg/blood3d/game/state.blood` | constantes y layout del estado plano del juego |
| `pkg/blood3d/game/sim.blood` | simulación determinista: jugador, oleadas, enemigos, jefe, proyectiles, partículas |
| `pkg/blood3d/game/target.blood` | selección de objetivos con `blood3d.pick` (BVH SAH) y cámara `blood3d.controls` |
| `pkg/blood3d/game/boss.blood` | fases del Coloso y patas con `blood3d.animation.solve_ccdik` |
| `pkg/blood3d/game/replay_tests.blood` | tests de lógica, hash de replay determinista y presupuesto de entidades |
| `examples/web-colossus/main.blood` | exports wasm: init/step/draw/reset y carga de `skinned.glb` |
| `examples/web-colossus/host.js` | pipeline WebGL2 (shadow, lit texturizado, glow, post), audio, input táctil |
| `examples/web-colossus/index.html` | UI móvil: start, HUD, joystick, botones dash/pulso, boss bar, pausa |
| `examples/web-colossus/smoke.html` + `tools/test-web-colossus.sh` | smoke iPhone 375×667, screenshot y estrés |

### Task 1: Retirar `web-touch` y crear el esqueleto `web-colossus`

**Files:** Remove `examples/web-touch/*`; Create `examples/web-colossus/{package.blood,AGENTS.md,main.blood,index.html,host.js}`; Modify `examples/run.sh`, `examples/INDEX.md`, `README.md`, `docs/package-meta.tsv`, `bench/calibration.md`, `.gitignore`, `size-budget.json`.

- [ ] **Step 1:** Verificar referencias con `grep -rn "web-touch\|web_touch" examples docs README.md CHANGELOG.md`.
- [ ] **Step 2:** Crear el paquete `web_colossus` dependiente de `blood3d.game`, `blood3d.host.web.gl`, `blood3d.render.cpu`, `blood3d.geometry`, `blood3d.pick`, `blood3d.controls`, `blood3d.animation`, `blood3d.loaders.gltf`, `blood3d.loaders.textures`, `blood3d.scene`, `blood3d.assets`; `ffi` con `--allow-undefined`.
- [ ] **Step 3:** Borrar `examples/web-touch` y actualizar catálogo/índice/`.gitignore`.
- [ ] **Step 4:** `blood check && tools/gen-docs.sh --write && tools/check-docs.sh` → PASS.
- [ ] **Step 5:** Commit `chore: retire web-touch and scaffold web-colossus`.

### Task 2: Simulación determinista del juego (`blood3d.game`)

**Files:** Modify `pkg/blood3d/game/state.blood`, `sim.blood` (crear), `boss.blood` (crear), `target.blood` (crear), `state_tests.blood`, `replay_tests.blood`.

**Interfaces:**
- `STATE_FLOATS = 2048`, `FIXED_DT`, `reset_state(mut s: [f32])`, `step_state(mut s: [f32], dt: f32)`, `state_hash(s: [f32]) -> u64`.
- Layout: cabecera (jugador, vida, energía, combo, oleada, fase, estado `0=menu/1=play/2=pause/3=gameover/4=victory`, cámara orbit, joystick, aim), enemigos (3 tipos × 24), proyectiles (48), partículas (160), jefe (posición, vida, fase, 8 patas × 4 floats), aliado espectral.

- [ ] **Step 1:** Test que falla: `step_state` con joystick `(1,0)` mueve al jugador en X; disparo consume energía; oleada 1 spawnea 4 acechadores; matar al jefe pasa a `victory`; `state_hash` es igual en dos ejecuciones de 600 pasos con la misma semilla.
- [ ] **Step 2:** `blood test pkg/blood3d/game` → FAIL.
- [ ] **Step 3:** Implementar simulación por tablas de entidades (arrays planos), oleadas 1..4 (`Acechadores`, `Espectros`, `Colosos jóvenes`, jefe final), daño/iframes de dash, recogida de cristales, `ParticleSystem` determinista para chispas y polvo.
- [ ] **Step 4:** `blood test pkg/blood3d/game` → PASS, 0 allocs en `step_state` con `@budget`.
- [ ] **Step 5:** Commit `feat(game): deterministic colossus simulation and waves`.

### Task 3: Targeting con BVH, cámara orbital y boss con IK

**Files:** `pkg/blood3d/game/target.blood`, `boss.blood`, `replay_tests.blood`.

**Interfaces:**
- `pub fn pick_target(s: [f32], ray_origin: [f32;3], ray_dir: [f32;3]) -> i32` usando `blood3d.pick.TriangleSoup` + `Bvh.build` + `raycast_closest`.
- `pub fn update_boss_legs(mut s: [f32], dt: f32)` con `blood3d.animation.IkJoint` (2 articulaciones por pata) y `solve_ccdik`.
- `pub fn update_camera(mut s: [f32], drag_x: f32, drag_y: f32, dt: f32)` con `blood3d.controls.Orbit`.

- [ ] **Step 1:** Tests que fallan: `pick_target` elige el enemigo más cercano al rayo y devuelve `-1` sin impactos; pata con objetivo fuera de alcance queda a distancia máxima sin NaN; arrastre de cámara cambia yaw/pitch dentro de límites.
- [ ] **Step 2:** Implementar y correr `blood test pkg/blood3d/game` → PASS.
- [ ] **Step 3:** Commit `feat(game): BVH targeting, orbit camera and IK boss legs`.

### Task 4: Pipeline de render WebGL2 de alto nivel

**Files:** `examples/web-colossus/host.js`, `main.blood`.

**Interfaces:**
- `host.js` implementa los imports `gl_*` declarados por `pkg/blood3d/host.web.gl/gl.blood` y añade: shadow FBO 1024² (512 si DPR bajo), color FBO + post shader (viñeta, flash de daño, distorsión de impacto, grano), shader `lit` con `base_map` + 4-tap PCF + fog + rim light, shader aditivo `glow`, mipmaps en `create_texture`.
- Exports: `blood3d_colossus_init(session, w, h)`, `blood3d_colossus_step(state, len, dt, input_x, input_y, aim_x, aim_y, fire, dash, special)`, `blood3d_colossus_draw(state, len, session, w, h)`.

- [ ] **Step 1:** Test de humo `tools/test-web-colossus.sh` que exige `errors=[]`, `lit_pixels > 0`, `draw_calls <= 14`, `has_shadow=true`, `has_post=true`, `wasm_brotli <= 163840`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implementar `host.js` (FBO, shaders, texturas con mipmaps, post, audio) y `main.blood` (geometría procedural: esfera, cilindro, cono, cubo, toro; arena, pilares, jugador, 3 tipos de enemigos, jefe con patas, partículas, glow) con 1 clear/sync y ≤ 14 draws.
- [ ] **Step 4:** `tools/test-web-colossus.sh` → PASS; `blood build examples/web-colossus …` y `brotli -q 11` ≤ 163 840 B.
- [ ] **Step 5:** Commit `feat(web-colossus): shadowed lit pipeline with post, glow and audio`.

### Task 5: Assets glTF, UI táctil completa y carga de `skinned.glb`

**Files:** `examples/web-colossus/index.html`, `main.blood`, `host.js`.

- [ ] **Step 1:** Decodificar `skinned.glb` en wasm con `blood3d.loaders.gltf.decode` y animar su skin con `blood3d.animation` como aliado espectral; test wasm/nativo en `pkg/blood3d/game/replay_tests.blood` o test de `examples/web-colossus` que verifique que decodifica sin error.
- [ ] **Step 2:** UI iPhone: pantalla de inicio con botón «ENTRAR» (desbloquea audio/fullscreen), joystick virtual izquierdo, zona de aim/fuego derecha, botón DASH y PULSO con cooldown, barra de jefe, combo, pausa, game over/victoria con reinicio; safe-area y `visualViewport`.
- [ ] **Step 3:** Audio WebAudio sintetizado (disparo, impacto, dash, cristal, golpe de jefe, oleada, jefe, victoria/derrota) con botón de silencio.
- [ ] **Step 4:** `tools/test-web-colossus.sh` con dos punteros simultáneos (joystick + aim), botón dash, 900 pasos, captura de pantalla PNG guardada en `/tmp` y comprobación de que el frame no está vacío; `blood test pkg/blood3d/game` verde.
- [ ] **Step 5:** Commit `feat(web-colossus): glTF companion, full mobile UI and synth audio`.

### Task 6: Documentación, cierre y despliegue

- [ ] **Step 1:** Actualizar `README.md`, `CHANGELOG.md`, `examples/INDEX.md`, `examples/run.sh`, `bench/calibration.md` (`B-WASM-PLAYGROUND` con `web-colossus`), `docs/package-meta.tsv`; regenerar docs.
- [ ] **Step 2:** Una sola pasada: `tools/ai-gates.sh no-gpu`, `tools/parity/check.sh`, `tools/check-b3d.sh`, `tools/check-budgets.sh`, `examples/run.sh --all-native`, `tools/test-web-colossus.sh --stress`.
- [ ] **Step 3:** Publicar build jugable en GitHub Pages (`gh-pages`) y verificar HTTP 200 de `index.html`, `host.js` y `web-colossus.wasm`.
- [ ] **Step 4:** Commit final y push a `main`.
