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

## Lo que todavía NO está comparado

- **ms/frame en GPU**: blood.3d aún no tiene backend WebGPU ejecutable
  (M7 entrega el espejo de recursos y el plan de comandos, verificado contra
  `Gpu.Sim`; el replay en navegador llega con `ui.web`).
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
