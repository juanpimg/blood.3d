# Cierre de M0 · Fundación

Los 14 criterios de cierre de M0 (roadmap §6), cada uno con el comando que lo
demuestra, lo esperado y su estado medido el 2026-12-23 en `linux-x64` con
Blood 0.0.19. `Status` es `pass` o `deviation`; una desviación exige `Note` no
vacía. `tools/m0-closure-check.sh` verifica que estén los 14 y que la tabla sea
coherente.

| Criterion | Command | Expected | Status | Note |
|---|---|---|---|---|
| tests | `blood test` | verde en nativo | pass | |
| arena | `blood test pkg/cherry3d/core -k arena` | property con shrinking y caso de dos handles vivos con swap | pass | |
| goldens | `blood test pkg/cherry3d/testing -k golden` | 1 LSB acepta, 2 LSB rechaza | pass | |
| bench | `blood test pkg/cherry3d/testing -k bench` + CLI `--compare` | 5 % de regresión falla | pass | |
| docs | `tools/check-docs.sh` | B3D registrado, doc comments, contexto y comandos citados | pass | |
| gates | `tools/ai-gates.sh --help` / `bench` | ocho listadas; bench cableado (-k/--samples + --budgets) | pass | |
| parity | `tools/parity/check.sh` + fixtures | partición inicial pasa; duplicado/faltante fallan | pass | |
| spikes | `tools/spikes-check.sh` | 12 verdes o fallback adoptado | pass | 11 verdes y 1 fallback adoptado |
| deps | `tools/deps-check.sh` | 16 paquetes disponibles | pass | la lista canónica de `deps-check.sh` tiene 16 nombres (el plan citaba 17) |
| packages | `tools/gen-packages.sh --check` | sin diff | pass | |
| budgets | `blood test bench` + `tools/size-check.sh dist/wasm-smoke.wasm` | 42 provisionales, jerarquía verde, B-WASM-BASE publicado | pass | |
| wasm | `tools/ci.sh wasm` | compila y mide wasm32-unknown-unknown | pass | |
| ai-context | `tools/check-context.sh` + `tools/no-mutable-globals.sh` | presupuestos definidos y verdes; grep de globales 0 | pass | |
| wasm-tests | `blood test --target wasm32-unknown-unknown` | no soportado por 0.0.19 | deviation | `blood test` no acepta target y no hay runtime wasm instalado; el carril wasm de M0 es compilación + size gate (Q-12), la ejecución llega con el navegador en M7 |
