# Documentación · cherry3d

Índice rápido para distinguir lo vigente de lo generado y lo histórico. El
estado completo (v0.1.0 pre-release), las deudas abiertas y las derrotas medidas
están en [`state.md`](state.md); el registro de cambios en
[`../CHANGELOG.md`](../CHANGELOG.md).

## Vigente

- [`state.md`](state.md) — foto actual, cifras y deudas abiertas.
- [`superpowers/plans/2026-12-23-cherry3d-roadmap.md`](superpowers/plans/2026-12-23-cherry3d-roadmap.md) — roadmap de los 29 hitos.
- [`architecture.md`](architecture.md), [`determinism.md`](determinism.md), [`performance.md`](performance.md), [`layouts.md`](layouts.md), [`gpu-contract.md`](gpu-contract.md) (contrato M0 sobre `pkg/gpu` 0.0.19 con nota de estado vigente), [`gpu-sim.md`](gpu-sim.md).
- [`parity-inventory.md`](parity-inventory.md), [`parity-decisions.md`](parity-decisions.md), [`parity-gaps.md`](parity-gaps.md), [`migration-threejs.md`](migration-threejs.md), [`errors.md`](errors.md).
- [`agent-quickstart.md`](agent-quickstart.md), [`ai-recipes.md`](ai-recipes.md), [`GLOSSARY.md`](GLOSSARY.md), [`style.md`](style.md), [`ai-eval.md`](ai-eval.md), [`mcp.md`](mcp.md), [`spikes.md`](spikes.md).

## Generado (no editar a mano)

- [`llms.txt`](llms.txt) y [`llms-full.txt`](llms-full.txt) + [`llms-full/`](llms-full/) — API desde los doc comments `///` (`tools/gen-docs.sh --write`).
- [`catalog.tsv`](catalog.tsv) — catálogo de símbolos (`tools/gen-catalog.sh --write`).
- [`packages.md`](packages.md) y [`package-meta.tsv`](package-meta.tsv) — manifiesto de paquetes (`tools/gen-packages.sh --write`).
- [`parity-manifest.json`](parity-manifest.json) y [`parity-status.json`](parity-status.json) — partición de paridad (`tools/parity/gen.sh --write`).

## Histórico (`history/`, Solo lectura; actas cerradas)

- [`history/briefs/`](history/briefs/) — briefs e informes de hitos M1–M4, paridad, recon y artefactos de IA.
- [`history/m0-closure.md`](history/m0-closure.md), [`history/m1-closure.md`](history/m1-closure.md) — actas de cierre verificadas por `tools/m0-closure-check.sh`.
- [`history/decisions-q08.md`](history/decisions-q08.md), [`history/release-1.0.md`](history/release-1.0.md), [`history/work-queue.md`](history/work-queue.md) — decisiones, checklist y cola ya cerrados.
- [`history/superpowers/`](history/superpowers/) — planes por tareas y specs terminados; el roadmap vigente queda en `superpowers/plans/`.
