# Adopción selectiva de Bloodshot en cherry.3d

**Fecha:** 26 dic 2026
**Fuente analizada:** `anomalyco/bloodshot` @ `6d06c60` (MIT, Anomaly, 2026)
**Estado base cherry.3d:** `a0d8d5c` · Blood `0.0.23` · 50 paquetes (`pkg/`+ejemplos,
51.º manifiesto `films/showcase-pt`) · 17 apps · 1466 tests · MCP 46/46 ·
328/328 paridad three.js r188 (52 huecos) · 51 presupuestos `B-*` ·
`web-gltf` 40 554 B brotli · C9 v9 en WebGL2/WebGPU (mín. 32,897 dB / 0,9706 y
32,952 dB / 0,9781) · render final CPU v9 `c458aa20…` / receta `ccaa6ee8…`.

## Objetivo

Adoptar de Bloodshot lo que refuerza los cinco ejes de cherry.3d —**ligereza,
simplicidad, facilidad para agentes IA, fidelidad visual y «mejor que three.js
r188»**— sin convertir la biblioteca en un estudio de cine completo ni perder
su ventaja diferencial: **engine 3D portátil, wasm/browser, raster CPU
determinista, paridad three.js y presupuestos estrictos**.

Bloodshot es una aplicación nativa code-first (≈226k LOC prod, 826 `.blood`,
1805 bloques de test, 0 Python, Metal/ObjC macOS, `pkg/ui`/`audio`/`sfx`/
`materials` upstream, binarios ~5 MB). Nosotros somos una biblioteca reutilizable
(≈90k LOC, wasm 40 KB para glTF, CPU/WASM + WebGL2/WebGPU + path tracer). La
adopción es **selectiva, opt-in y medible**.

## Qué copiamos y con qué licencia

- Bloodshot es **MIT** (`Copyright (c) 2026 Anomaly`). Podemos copiar código y
  tests **adaptándolos** a `cherry3d.*`, nuestra toolchain 0.0.23 y nuestras
  convenciones (doc comments `///`, sin globales mutables, errores `B3D`,
  inglés en código, prosa en español).
- Todo fichero con código adaptado lleva cabecera:
  `// Adapted from bloodshot <ruta-original> (MIT, Anomaly, commit 6d06c60)`.
- `THIRD-PARTY-NOTICES.md` (nuevo) reproduce la licencia MIT de Bloodshot y una
  tabla `fichero cherry.3d ← fichero bloodshot` para trazabilidad. `tools/check-copy-notices.sh`
  verifica que toda cabecera `Adapted from bloodshot` tiene su entrada.
- **No se copia** el `pkg/` fijado de Bloodshot (`pkg/ui`, `audio`, `sfx`,
  `materials`, `color`, `math`, `noise`, `timeline`, `motion`): son paquetes
  upstream de Blood; si los necesitamos se declaran como dependencias `.Blood`
  (como ya hacemos con `math`, `image`, `shader`, `gpu`, `color`, `verify`),
  se frielan en `package.lock` y se comprueba el carril wasm.
- No se copian cientos de líneas sin entenderlas: cada copia se adapta, se
  cubre con test RED→GREEN y se mide su efecto en wasm/tests.

## Principios de diseño

1. **Añadir sin engordar el núcleo**: features nuevas opt-in en paquetes
   propios (`cherry3d.cli`, `cherry3d.qa`, `cherry3d.stage`, `cherry3d.audio`)
   con dependencias explícitas; `core`/`scene` no ganan FFI ni I/O.
2. **wasm primero**: todo paquete de biblioteca debe compilar para
   `wasm32-unknown-unknown` o quedar fuera del bundle wasm; cada feature con
   coste en bytes pasa `tools/ci.sh wasm` y `size-budget.json`.
3. **Determinismo bit-exacto**: todo se prueba en `--dev`, `--release` y
   `--release --guard`; nada de reloj real, aleatoriedad del sistema ni estado
   entre frames en el camino de render.
4. **Agentes primero**: cada capacidad debe ser descubrible (`catalog`),
   inspeccionable sin renderizar (`verify`, `params`, `pick`, `measure`),
   reutilizable con overrides (`--set`) y verificable (`qa`, `proof`).
5. **Cero regresiones**: 1466 tests, goldens 19/19 ×3, 328/328 paridad, 51
   presupuestos, C9 v9 y hashes del render vigente no se rompen sin acta.
6. **Ahorro de tokens**: se codifica a ciegas con métricas; solo 2–3 frames
   finales y como máximo 1–2 lecturas de imagen por tarea.
7. **Un concepto, una palabra**: ver `docs/GLOSSARY.md` (nuevo); sin `*V2`/
   `*Opts`/`get_*` nuevos, sin `*_tests_*.blood`, `pub` fuera de tests.

## Fases (planes independientes)

| Fase | Plan | Resultado verificable |
|---|---|---|
| 1 · Herramientas de agente y gates | `plans/2026-12-26-agent-tooling-and-gates.md` | CLI `tools/cherry3d` (`catalog`, `params`, `stills`, `pick`, `verify`, `measure`, `qa`, `proof`), gates de estructura/lexicon/DAG/copias, `pictures --approve`, bitácora de perf y `docs/GLOSSARY.md` |
| 2 · Fidelidad cinematográfica | `plans/2026-12-26-cinematic-fidelity.md` | DOF y motion blur deterministas, grading film-stock/AgX, placas EXR lineales, adaptador OpenPBR + SSS/hair opt-in, backend Metal/RT opcional macOS |
| 3 · Audio, 2D y distribución | `plans/2026-12-26-audio-2d-and-distribution.md` | Síntesis/mezcla/mastering BS.1770-4, stage 2D con capas/tipografía, dedup de frames + farm por chunks, CLI standalone instalable, QA de vídeo/audio |

Orden de ejecución recomendado: **Fase 1 completa primero** (bajo riesgo,
máximo retorno de agente y ahorro de tokens), luego Fase 2, después Fase 3.
Cada fase es un conjunto de commits atómicos con acta en
`bench/calibration.md` y actualización de `docs/state.md`, conteos y docs
generadas al integrarse.

## No-objetivos

- Convertir cherry.3d en un NLE/estudio completo (editing, tracking óptico,
  lip-sync, proyecto JSON, simulación de fluidos/tela/fractura/humo/pelo): si se
  hace algo de simulación será un paquete externo opt-in, no el núcleo.
- Igualar MaterialX o TSL/grafo de nodos (decisiones D-05/D-01 mantenidas).
- Sustituir wasm/browser por binarios nativos: el binario standalone es una
  **capa de distribución**, no cambia el modelo de biblioteca.
- Migrar todo el Python de golpe: la CLI nace en Blood; el MCP Python se migra
  por partes en Fase 3 manteniendo 46/46 tests en cada paso.

## Criterios de aceptación de la adopción

- `tools/cherry3d catalog "shadow" --json` devuelve firmas con fuente y summary
  en <200 ms en caliente; `params --json` y `--set` no recompilan ni mutan el
  proyecto; `pick`/`measure` devuelven JSON estable.
- `tools/check-structure.sh`, `check-lexicon.sh`, `check-dag.sh` y
  `check-copy-notices.sh` corren en `tools/ai-gates.sh` y tienen 0 violaciones
  (o ratchet documentado que solo decrece).
- Existe `docs/GLOSSARY.md` + `docs/style.md` y `docs/llms.txt` sigue ≤26 KiB.
- Toda feature nueva es opt-in, pasa `ai-gates.sh` 8/8, `ci.sh native` y
  `wasm`, goldens 19/19 ×3, paridad 328+/328, presupuestos sin subir techos
  congelados, y no cambia los hashes vigentes salvo acta y nueva receta.
- `bench/perf-log.jsonl` registra cada optimización con hipótesis, decisión,
  mediana/MAD/carga y prueba de paridad exacta.
