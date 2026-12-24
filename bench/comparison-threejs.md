# blood.3d vs three.js — mediciones

Comparaciones **medidas**, con el comando exacto al lado. Nada aquí es una
estimación: si una fila no tiene comando, no entra.

## Tamaño del motor

| Artefacto | Crudo | Brotli | Qué incluye |
|---|---:|---:|---|
| three.js r188 (`three.module.min.js`, jsDelivr) | 401 053 B | **76 116 B** | Todo el motor, sin rasterizador software |
| blood.3d `core-probe.wasm` | 117 480 B | **35 536 B** | core + escena + geometría + materiales + recursos + contrato de render + **rasterizador CPU completo** |

**Resultado: blood.3d es 2,14× más pequeño en brotli** (35 536 B frente a
76 116 B) y además incluye un rasterizador software determinista que three.js
no tiene: three.js sin GPU no dibuja nada.

### Cómo reproducirlo

```sh
# three.js
curl -sL -o /tmp/three.min.js "https://cdn.jsdelivr.net/npm/three@0.188.0/build/three.module.min.js"
stat -c%s /tmp/three.min.js                      # 401053
brotli -q 11 -c /tmp/three.min.js | wc -c        # 76116

# blood.3d
export PATH="$HOME/.blood/bin:$PATH"
blood build core_probe.main --release --target wasm32-unknown-unknown -o dist/core-probe.wasm
stat -c%s dist/core-probe.wasm                   # 117480
brotli -q 11 -c dist/core-probe.wasm | wc -c     # 35536
```

`examples/core-probe` no es un "hello world": construye una escena, una caja,
un material, una cámara, culla, ordena la lista y renderiza un frame completo
comprobando que hay fragmentos y píxeles no negros. Es el mínimo que ejercita
M0–M4 entero.

## ms/frame en navegador — la misma escena en los dos motores

Escena idéntica: un cubo de 1 m sobre un plano de 12 m, una luz direccional,
ambiente bajo, cámara en `(4.5, 3.4, 5.5)` mirando a `(0, 0.7, 0)`, 640x360,
fondo `#0d0f17`. **2 draw calls y 14 triángulos** en ambos.

| Motor | Cómo renderiza | p50 | p95 | Draw calls |
|---|---|---:|---:|---:|
| three.js r188 | WebGL2 sobre **SwiftShader** (software, headless) | **1,30 ms** | 1,80 ms | 2 |
| blood.3d | Rasterizador **CPU** propio, un hilo | **32,39 ms** | 32,55 ms | 2 |

**three.js es ~24× más rápido en esta configuración.** Es el resultado medido y
no se maquilla: SwiftShader es un rasterizador vectorizado y multihilo muy
optimizado, y blood.3d todavía no tiene backend GPU. La distancia a cerrar es
esta, no la que yo quisiera.

### Metodología

three.js: `bench/browser/three-bench.html`, 10 frames de calentamiento y 120
medidos, `performance.now()` alrededor de `render()` seguido de `gl.finish()` y
un `readPixels` de un píxel —sin ese readback el driver difiere los comandos y
el número sale falso (se midió: 0,045 ms con solo `finish()`).

```sh
cd bench/browser
python3 serve.py &                      # sirve y registra el resultado
google-chrome-stable --headless=new --no-sandbox \
  --enable-unsafe-swiftshader --window-size=640,360 \
  --user-data-dir=/tmp/three-prof \
  "http://127.0.0.1:8792/three-bench.html"
cat result.json
```

blood.3d: `blood bench -k cube_floor`, el `bench_cube_floor_640` de
`bench/benchmarks.blood`, que construye esa misma escena y la renderiza con el
pipeline CPU.

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood bench -k cube_floor
```

Hardware: la misma máquina de `bench/HARDWARE.md`; en el navegador el
rastrerizado lo hace SwiftShader (Vulkan 1.3, Subzero), no la RTX 4060, porque
el runner es headless. Con GPU real three.js sería aún más rápido: este número
es un **suelo**, no un techo, para la comparación.

## Puente wasm ↔ JavaScript (base del backend GPU)

`pkg/blood3d/host.web` declara el host como `extern service` y el linker deja
los símbolos sin definir (`--allow-undefined`). El loader vive en
`bench/browser/blood-loader.js`.

Verificado en Chrome headless el 2026-12-24:

```json
{"engine":"blood.3d wasm bridge","boot_status":0,
 "log":["blood3d: bridge up","blood3d: clock ok"],
 "js_called_blood":42,"bridge_ok":true}
```

Ida: `boot_status: 0` significa que Blood llamó a `js_log` y a `js_now_ms` y el
reloj del navegador volvió. Vuelta: JS llamó a `blood3d_add(20, 22)` y leyó
`42`. Es la base sobre la que se emiten comandos de GPU.

### WebGPU no es medible en esta máquina

Chrome headless expone `navigator.gpu`, pero `requestAdapter()` devuelve
`null` con SwiftShader: no hay adaptador WebGPU. Por eso la comparación de
arriba usa WebGL2, y el backend ejecutable aquí tiene que ser WebGL2 sobre este
mismo puente. WebGPU queda para una máquina con GPU real.

## Lo que todavía NO está comparado

- **ms/frame con GPU real**: la tabla de arriba mide three.js sobre SwiftShader.
  Falta el backend WebGPU de blood.3d para una comparación GPU contra GPU.
- **Carga de glTF, animación y post-proceso**: sin implementar (M15–M21, M18,
  M8).
- **Draw calls reales**: `FrameRecording` ya los cuenta y los switches de
  pipeline, pero sin backend no hay número de GPU que oponer a three.js.

Una comparación de ms/frame antes de tener el backend GPU sería comparar un
rasterizador CPU con un driver WebGL: no mide lo mismo y no se publica aquí.

## Comparaciones que sí gana blood.3d hoy, con evidencia

| Propiedad | blood.3d | three.js | Evidencia |
|---|---|---|---|
| Determinismo bit-exacto | Hash BLAKE3 del framebuffer, igual en `--dev` y `--release` | No garantizado | `pkg/blood3d/testing/frame_golden_tests.blood` |
| Asignaciones por frame | 0 (verificado con `@budget`) | GC en el camino caliente | `pkg/blood3d/controls/orbit_tests.blood` · `@budget` wrappers |
| Render sin GPU | Rasterizador CPU completo | Ninguno | `examples/scene-render` |
| Verificación sin GPU | `tools/ai-gates.sh no-gpu` | Solo con navegador | CI |
