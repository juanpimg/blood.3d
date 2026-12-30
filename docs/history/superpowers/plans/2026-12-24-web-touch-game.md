# Plan: juego web táctil para testear cherry3d

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sustituir `examples/web-game` por un juego jugable en iPhone desde el navegador (WASM + WebGL2, controles táctiles) que ejerce de banco de pruebas de punta a punta de cherry3d en móvil.

**Architecture:** La lógica determinista del juego vive en Blood (`examples/web-touch/main.blood`, a `dt` fijo y semilla fija) y habla con el navegador mediante el `extern service Gl` de `pkg/cherry3d/host.web/gl`. Un host JS minimalista (`examples/web-touch/host.js`) traduce eventos `pointer*` a un buffer plano de estado, dibuja con `draw_elements_instanced` y presenta el HUD con CSS de safe-area. El juego expone `cherry3d_touch_step`/`cherry3d_touch_draw` y un contador de píxeles iluminados para verificación automatizada.

**Tech Stack:** Blood 0.0.19 (`wasm32-unknown-unknown`), WebGL2 (Safari iOS 15+ / Chrome móvil), `pointerdown/move/up`, `touch-action: none`, DPR ≤ 2; sin frameworks ni dependencias JS.

**Spec:** `AGENTS.md`, `pkg/cherry3d/host.web/gl/AGENTS.md`, `examples/INDEX.md` y `bench/browser/gl-host.js` (contrato ABI wasm↔JS).

## Global Constraints

- Blood **0.0.19** pinneada; `blood check`, `blood test`, `tools/ai-gates.sh no-gpu` en verde antes de publicar.
- Frontera: todo FFI/`std.sys`/DOM en `host.js` y la app; `pkg/cherry3d/*` sin nombres de navegador.
- Determinismo: `dt` fijo `1.0/60.0`, semilla fija, sin `performance.now()` ni `Math.random()` en la lógica Blood.
- Móvil iPhone: `viewport-fit=cover`, `env(safe-area-inset-*)`, sin zoom/scroll accidental, canvas `100dvh`, DPR limitado a 2 para no ahogar la GPU móvil.
- Sin globales mutables en el núcleo; ABI wasm↔JS: `[f32]`/`[u8]` pasan `(ptr, len)` con `len` en **elementos**; imports JS devuelven números, nunca objetos.
- TDD: primero test que falla; una sola pasada de `ai-gates.sh no-gpu` al cerrar.

## Review Focus

| Entrada / condición | Comportamiento esperado | Test que lo pinna |
|---|---|---|
| Toque fuera del canvas o `pointercancel` | no dispara, no deja joystick pegado | `test "touch: cancel releases the pointer"` en `main_tests.blood` |
| `dt` grande tras cambiar de app en iPhone | se acota a un máximo de pasos fijos; sin salto de física | `test "step: clamps accumulated dt to 4 fixed steps"` |
| DPR alto / pantalla pequeña (375×667) | canvas escalado, DPR ≤ 2, HUD dentro de safe-area, `lit_pixels > 0` | smoke en Chrome con emulación 375×667 |
| 0 vidas o victoria de oleada | estado `game_over` estable y reinicio determinista con la misma semilla | `test "game: reset restores the initial state"` |
| Sin WebGL2 (Safari antiguo) | mensaje legible en español en vez de pantalla negra | comprobación en `host.js` antes de instanciar wasm |

---

## File Structure

| Archivo | Responsabilidad |
|---|---|
| `examples/web-touch/package.blood`, `AGENTS.md` | manifiesto y guía del ejemplo |
| `examples/web-touch/main.blood` | lógica determinista del juego y emisión de draws `Gl` |
| `examples/web-touch/main_tests.blood` | tests puros de estado, paso fijo y reinicio |
| `examples/web-touch/index.html` | viewport móvil, canvas, HUD táctil y estilos safe-area |
| `examples/web-touch/host.js` | `extern service Gl` + eventos `pointer*` + bucle `requestAnimationFrame` |
| `examples/web-touch/smoke.html` | arnés de verificación determinista (`lit_pixels`, estado tras N pasos) |
| `examples/run.sh`, `examples/INDEX.md`, `docs/package-meta.tsv` | catálogo actualizado |
| `docs/history/superpowers/plans/2026-12-24-web-touch-game.md` | este plan |

---

### Task 1: Retirar `examples/web-game`

**Files:**
- Remove: `examples/web-game/*`
- Modify: `examples/run.sh`, `examples/INDEX.md`, `docs/package-meta.tsv`, `package.lock`, `README.md`, `CHANGELOG.md`

**Interfaces:**
- Consumes: referencias actuales a `web_game`/`web-game`.
- Produces: catálogo sin el juego antiguo; `blood check` y `tools/gen-packages.sh --check` en verde.

- [ ] **Step 1: Write failing check** `grep -r "web-game\|web_game" examples docs README.md CHANGELOG.md package.lock` → debe devolver referencias antes de limpiar.
- [ ] **Step 2: Remove** `rm -rf examples/web-game` y toda referencia en los ficheros listados.
- [ ] **Step 3: Verify** `blood pkg lock && blood check && tools/gen-docs.sh --write && tools/check-docs.sh && tools/gen-packages.sh --check` → PASS, sin menciones residuales.
- [ ] **Step 4: Commit** `chore: remove legacy web-game example`.

---

### Task 2: Lógica determinista del juego en Blood

**Files:**
- Create: `examples/web-touch/package.blood`, `AGENTS.md`, `main.blood`, `main_tests.blood`

**Interfaces:**
- Consumes: `pkg/cherry3d/host.web/gl` (`extern service Gl`), `cherry3d.geometry`, `cherry3d.core.mathx`, `cherry3d.pick.TriangleSoup` (si se usa selección por rayo).
- Produces: `@export("cherry3d_touch_init")`, `@export("cherry3d_touch_step")` (avanza un `dt` fijo con entradas del buffer), `@export("cherry3d_touch_draw")` (emite draws instanciados), `@export("cherry3d_touch_state")` (puntero al buffer de estado de `GAME_STATE_FLOATS` floats).

- [ ] **Step 1: Write failing test** en `main_tests.blood`: `step` con `dt` fijo mueve un projectile exactamente `speed/60` y `reset` restaura vidas, oleada y semilla; comprobar también `clamp` de `dt`.
- [ ] **Step 2: Run** `blood test examples/web-touch` → FAIL (símbolos ausentes).
- [ ] **Step 3: Implement** `main.blood`: estado plano (jugador, enemigos, proyectiles, cristales, puntuación, vidas, oleada, semilla LCG `wrapping`), `dt` fijo, spawn por oleada, colisión círculo-círculo, y emisión de draws instanciados por `Gl` (suelo, jugador, enemigos, proyectiles, cristales) con `view_proj` ortográfico/isométrico calculado en Blood.
- [ ] **Step 4: Run** `blood check examples/web-touch && blood test examples/web-touch` → PASS.
- [ ] **Step 5: Commit** `feat(web-touch): deterministic game state and GL draw emission`.

---

### Task 3: HTML móvil y host WebGL2 táctil

**Files:**
- Create: `examples/web-touch/index.html`, `host.js`

**Interfaces:**
- Consumes: exports de `main.blood`; `Gl` service de `pkg/cherry3d/host.web/gl`.
- Produces: `index.html` con `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no">`, `touch-action: none`, `100dvh`, HUD (vidas, oleada, puntuación, botón reinicio) y `host.js` que implementa todos los imports `gl_*`, convierte `pointerdown/move/up/cancel` a coordenadas normalizadas del buffer y llama `requestAnimationFrame` con acumulador de `dt` fijo.

- [ ] **Step 1: Write failing check** en `host.js`: si `!canvas.getContext('webgl2')`, mostrar `#error` con texto y no instanciar wasm; probar con Chrome headless sin banderas GPU.
- [ ] **Step 2: Verify** falla antes de implementar el guard.
- [ ] **Step 3: Implement** `index.html` y `host.js` (DPR ≤ 2, `pointercancel`, `lostpointercapture`, sin `Math.random` en lógica, `gl.finish()` + 1 px `readPixels` solo en el gate de smoke).
- [ ] **Step 4: Verify** en Chrome headless con emulación iPhone 375×667 (`--window-size=375,667`) sobre `examples/web-touch/index.html`: sin errores de consola, `canvas.width <= 750`, HUD visible.
- [ ] **Step 5: Commit** `feat(web-touch): iPhone-safe HTML host and pointer input`.

---

### Task 4: Arnés de verificación jugable

**Files:**
- Create: `examples/web-touch/smoke.html`, `tools/test-web-touch.sh`

**Interfaces:**
- Consumes: `index.html` + `host.js` + `main.blood`.
- Produces: `smoke.html` simula 180 pasos fijos y un `pointerdown`/`pointermove`/`pointerup`, dibuja un frame y reporta `{ lit_pixels, frame_ms, state, draws, errors }` vía `/r?data=`; `tools/test-web-touch.sh` levanta servidor temporal, ejecuta Chrome con emulación 375×667 y falla si `lit_pixels == 0`, hay errores JS o el estado no cambia con el toque.

- [ ] **Step 1: Write failing test** `tools/test-web-touch.sh` con las aserciones anteriores.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** `smoke.html` y `tools/test-web-touch.sh`.
- [ ] **Step 4: Run** `tools/test-web-touch.sh` → PASS con `lit_pixels > 0` y `errors == 0`.
- [ ] **Step 5: Commit** `test(web-touch): deterministic iPhone smoke harness`.

---

### Task 5: Catálogo, documentación y cierre

**Files:**
- Modify: `examples/run.sh`, `examples/INDEX.md`, `README.md`, `CHANGELOG.md`
- [ ] **Step 1:** Añadir `web-touch` a `run.sh` y `INDEX.md`, y mencionarlo en README/CHANGELOG.
- [ ] **Step 2:** `tools/gen-packages.sh --write && tools/gen-docs.sh --write && tools/check-docs.sh`.
- [ ] **Step 3:** Una sola pasada: `tools/ai-gates.sh no-gpu`, `tools/parity/check.sh`, `tools/test-web-touch.sh`, `examples/run.sh --all-native`.
- [ ] **Step 4:** Commit `docs: register web-touch game` y push a `main`.
