# Paquetes

Tabla generada por `tools/gen-packages.sh` desde los `package.blood`
y `docs/package-meta.tsv`. No editar a mano.

| Package | Path | Layer | Target | Runtime | Deps | Test deps |
|---|---|---|---|---|---|---|
| blood3d.bench | bench | app | nativo | std | blood3d.core, blood3d.testing, blood3d.scene | — |
| blood3d.controls | pkg/blood3d/controls | núcleo | nativo + wasm | math | math | verify |
| blood3d.core | pkg/blood3d/core | núcleo | nativo + wasm | std | — | verify |
| blood3d.debug | pkg/blood3d/debug | núcleo opcional | nativo + wasm | math | math | — |
| blood3d.pick | pkg/blood3d/pick | núcleo | nativo + wasm | std, math, scene | blood3d.core, blood3d.scene, math | verify |
| blood3d.render | pkg/blood3d/render | núcleo | nativo + wasm | std, math | — | — |
| blood3d.render.cpu | pkg/blood3d/render/cpu | opcional | nativo + wasm | render, math, image | blood3d.render, blood3d.core | verify |
| blood3d.scene | pkg/blood3d/scene | núcleo | nativo + wasm | std, math | blood3d.core, math | verify |
| blood3d.spikes | pkg/blood3d/spikes | test-only | nativo + wasm | std | — | — |
| blood3d.testing | pkg/blood3d/testing | test-only | nativo + wasm | std, gpu, image | gpu, image, blood3d.render.cpu | — |
| wasm_smoke | examples/wasm-smoke | app | wasm32 | blood3d.core | blood3d.core | — |
