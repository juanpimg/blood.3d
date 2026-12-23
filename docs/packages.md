# Paquetes

Tabla generada por `tools/gen-packages.sh` desde los `package.blood`
y `docs/package-meta.tsv`. No editar a mano.

| Package | Path | Layer | Target | Runtime | Deps | Test deps |
|---|---|---|---|---|---|---|
| blood3d.bench | bench | herramienta | nativo | std | blood3d.core, blood3d.testing | — |
| blood3d.core | pkg/blood3d/core | núcleo | nativo + wasm | std | — | verify |
| blood3d.spikes | pkg/blood3d/spikes | test-only | nativo + wasm | std | — | — |
| blood3d.testing | pkg/blood3d/testing | test-only | nativo + wasm | std | blood3d.core, gpu, image, verify | — |
| wasm_smoke | examples/wasm-smoke | app | wasm32 | core | blood3d.core | — |
