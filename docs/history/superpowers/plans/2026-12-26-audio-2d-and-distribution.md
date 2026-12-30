# Ola 17 · Audio, 2D y distribución — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Completar el salto de producto tomando de Bloodshot el audio determinista con mastering, el stage 2D con capas/tipografía, la granja deduplicada/por chunks y una distribución standalone, reduciendo además la dependencia de Python de forma gradual.

**Architecture:** Se añaden paquetes opt-in `pkg/cherry3d/audio` (dominio audio sobre `pkg/audio`/`pkg/sfx` upstream si pasan wasm), `pkg/cherry3d/stage` (capas 2D, transformaciones, tipografía y composición sobre el SDF/text existente) y `pkg/cherry3d/qa` (checks de vídeo/audio); la granja se amplía en `pkg/cherry3d/video`/MCP con dedup y chunks; la CLI nativa de `examples/native-cli` gana distribución standalone y un gate ratchet de Python. Todo opt-in: el corto CPU v9 y los hashes actuales no cambian salvo acta.

**Tech Stack:** Blood 0.0.23, `pkg/audio`/`pkg/sfx` upstream (`.Blood`, fijados en `package.lock`), `std.sys.Process`/`ffmpeg`/`ffprobe`, raster CPU determinista, SDF text actual, shell POSIX, GitHub Actions/workflows existentes.

**Spec:** `docs/history/superpowers/specs/2026-12-26-bloodshot-adoption.md`

## Global Constraints

- Base no regresiva: 1466+ tests, goldens 19/19 ×3, MCP 46+, 328/328 paridad (52 huecos), 51 presupuestos, C9 v9 y hashes vigentes `c458aa20…`/`ccaa6ee8…`; `docs/llms.txt` ≤26 KiB.
- Audio/vídeo deterministas: misma seed/entrada ⇒ mismos bytes; sin reloj real ni RNG del sistema; pruebas en `--dev`, `--release`, `--release --guard`.
- `pkg/audio`/`pkg/sfx`/`materials` upstream solo si compilan a wasm con presupuesto; si no, quedan fuera del bundle web y se documenta la frontera.
- Copias de Bloodshot MIT con cabecera `// Adapted from bloodshot <ruta> (MIT, Anomaly, commit 6d06c60)` + `THIRD-PARTY-NOTICES.md`.
- No romper `core`/`scene` (sin FFI/I/O); nuevas deps en paquetes opt-in y `package.lock` actualizado con `blood pkg update`/`lock` y revisado.
- Ahorro de tokens: coding a ciegas con métricas; máximo 2–3 frames finales y 1–2 lecturas de imagen por tarea.

## Review Focus

- **Silencio y clipping de audio**: una pista vacía/silenciosa debe medir `-inf` LUFS o silencio exacto sin NaN; un audio que recorta debe detectarse (`qa`), no normalizarse en silencio.
- **Duración/sync**: WAV y MP4 deben durar exactamente `frame_count/fps` con el mismo beat grid; un desfase de un frame debe fallar `qa`.
- **Capas 2D con alfa**: texto/shape con alfa 0 debe ser no-op; orden de composición estable; sin fugas de memoria ni allocs calientes; texto fuera de frame recortado sin panic.
- **Dedup de frames estáticos**: solo frames con bytes idénticos pueden deduplicarse; un frame con cambio mínimo de audio/overlay no debe reutilizar el anterior; `resume` no puede mezclar chunks de recetas distintas.
- **Chunks/farm**: concatenar chunks debe dar el mismo `video_sha256` que el render secuencial; un fallo en un chunk no debe publicar un MP4 parcial como final.
- **Distribución standalone**: `cherry3d --version`, `cherry3d help` y `catalog` funcionan sin checkout (datos embebidos/generados); no incluye assets con licencia incompatible; binario y wasm no cambian techos.

---

### Task C1: Motor de audio determinista y mastering BS.1770-4

**Files:**
- Create: `pkg/cherry3d/audio/package.blood`, `pkg/cherry3d/audio/mix.blood`, `pkg/cherry3d/audio/loudness.blood`, `pkg/cherry3d/audio/resample.blood`
- Modify: `pkg/cherry3d/video/audio.blood` (delegar resampling/mezcla/mastering al paquete nuevo donde aplique; mantener hashes actuales con defaults), `films/showcase/generate_assets.py`? (no: el WAV del corto debe seguir bit-exacto; si se usa mastering opt-in, nueva receta), `bench/calibration.md` al integrar
- Test: `pkg/cherry3d/audio/audio_tests.blood`, `pkg/cherry3d/video/audio_tests.blood`
- Docs/AGENTS: `pkg/cherry3d/audio/AGENTS.md`, `docs/determinism.md`

**Interfaces:**
- Consumes: `pkg/audio` upstream (`AudioBuffer`, resampling) si se declara `Dep { name: "audio", source: .Blood }` y pasa wasm; si no, implementación Blood pura compatible con `audio.AudioBuffer`-style.
- Produces: `pub struct MixSpec { pub sample_rate: u32, pub channels: u16, pub duration_ns: u64 }`; `pub fn mix_buffers(spec: MixSpec, buffers: []AudioClip, gains: [f32]) -> AudioBuffer` (suma determinista, saturación con clipping detectado, no NaN); `pub fn loudness_lufs(buf: AudioBuffer) -> f32` (implementación BS.1770-4: K-weighting + gating integrado; tests con tono 1 kHz -20 dBFS → ~-20 LUFS y silencio → -inf/valor centinela documentado); `pub fn master_to_lufs(mut buf: AudioBuffer, target_lufs: f32, true_peak_db: f32) -> MasterStats` (ganancia lineal determinista, limitador de pico simple con lookahead fijo, techo ~-1 dBTP; devuelve `{input_lufs, output_lufs, peak_db, clipped_samples}`); `pub fn resample_linear(buf: AudioBuffer, out_rate: u32) -> AudioBuffer` determinista.

- [ ] **Step 1: Test RED**: tono 1 kHz 48 kHz mono 1 s a -20 dBFS → `loudness_lufs` en ±0.5 LU; silencio → silencio exacto y `clipped_samples=0`; `master_to_lufs(-14.0, -1.0)` deja `output_lufs` en ±0.3 y `peak_db <= -1.0 + 0.05`, determinista 2×; suma de dos buffers con ganancia 1.0 que satura reporta `clipped_samples>0`; resample 48→44.1k conserva duración/escala y determinismo; `@budget(0 allocs)` en `loudness_lufs`/loop de mezcla si es posible.
- [ ] **Step 2: Run** `blood test pkg/cherry3d/audio -k audio` → FAIL.
- [ ] **Step 3: Implementar** los ficheros; si se copia código de Bloodshot `src/audio/*`/`src/stage/audio` (MIT) adaptar y anotar. Declarar `pkg/cherry3d/audio` como paquete opt-in; el WAV actual de showcase (`audio_sha256=415cebdc…`) debe seguir idéntico con el camino por defecto.
- [ ] **Step 4: Run** tests nuevos, `blood test pkg/cherry3d/video`, `blood check`, goldens 19/19 ×3, `tools/ci.sh wasm`, `size-budget` (si entra en bundle), `blood lint` 0 → PASS.
- [ ] **Step 5: Commit** `feat(audio): deterministic mix, BS.1770-4 loudness and mastering`.

### Task C2: BeatGrid y sincronía imagen-sonido

**Files:**
- Create: `pkg/cherry3d/audio/beat_grid.blood`
- Modify: `pkg/cherry3d/video/audio.blood`/`timeline`? (solo hook opt-in), `films/showcase/film.json`? no; `pkg/cherry3d/video/pipeline_v2_plan.blood` si se declara `beat_bpm` opcional en film.json (opt-in)
- Test: `pkg/cherry3d/audio/beat_grid_tests.blood`, `pkg/cherry3d/video/pipeline_v2_tests.blood`
- Docs: `pkg/cherry3d/audio/AGENTS.md`, `skills/cherry3d/SKILL.md` (receta)

**Interfaces:**
- Consumes: nanosegundos (`u64`), `f32`/`f64` BPM; `FilmSpecV2` optional `bpm`.
- Produces: `pub struct BeatGrid { pub bpm: f32, pub origin_ns: u64, pub beats_per_bar: u32 }` con `BeatGrid.new(bpm)` (valida 20..=300), `beat_ns(index: i64) -> u64`, `phase_ns(t_ns: u64) -> u64`, `bar_beat(phase_ns) -> (u32,u32)`, `ramp(t_ns, start_ns, dur_ns) -> f32` (lineal 0..1, clamp; determinista); `pub fn audio_cue_time_ns(grid, beat) -> u64`; tests con 120 BPM: beat 3 = 1.5 s exacto (1_500_000_000 ns), bar/beat, ramps, BPM fuera de rango rechazado.

- [ ] **Step 1: Test RED** con los valores de arriba y un test de sincronía: un WAV generado con un click en `beat_ns(3)` decodificado por `audio` reporta pico en la muestra esperada (±1 muestra); `film.json` con `bpm:120` acepta y con `bpm:0` error tipado; sin `bpm` el plan es idéntico al actual.
- [ ] **Step 2: Run** `blood test pkg/cherry3d/audio -k beat` → FAIL.
- [ ] **Step 3: Implementar** `beat_grid.blood` (adaptando concepto de Bloodshot `src/core/BeatGrid` si se copia, cabecera MIT/notices); exponer `bpm` opcional en `FilmSpecV2` sin cambiar defaults.
- [ ] **Step 4: Run** tests, `blood check`, `blood test pkg/cherry3d/video`, goldens 19/19 ×3, sample-film/hash showcase intactos → PASS.
- [ ] **Step 5: Commit** `feat(audio): BeatGrid and optional film bpm cue timing`.

### Task C3: Stage 2D con capas, transformaciones, shapes y tipografía

**Files:**
- Create: `pkg/cherry3d/stage/package.blood` (`name: "cherry3d.stage"`), `stage.blood` (`Stage`, `Layer`, `LayerTransform`, `LayerSpec`), `text.blood` (`TextStyle`, `TextSpec`, `TextMetrics` usando el SDF/`video/text.blood` o métricas de fuente; adaptar de Bloodshot `src/stage/text` si copia), `shape.blood` (`ShapePath` rect/rounded/line/bezier), `compose.blood` (mezcla alfa recta/premultiplicada, orden de capas, clipping a frame, blur de capa 0..32 px opcional)
- Modify: `pkg/cherry3d/package.blood`? (cada paquete tiene el suyo; añadir paquete a `docs/package-meta.tsv` y conteos al integrar: con `cherry3d.audio` ya creado, `cherry3d.stage` pasa 51→52 paquetes, docs/packages, README/AGENTS), `pkg/cherry3d/video/overlays.blood`? (hook opt-in para usar Stage en lugar de overlay SDF mínimo; no romper overlays actuales), `tools/gen-packages.sh`
- Test: `pkg/cherry3d/stage/stage_tests.blood`, `shape_tests.blood`, `text_tests.blood`
- Docs/AGENTS: `pkg/cherry3d/stage/AGENTS.md`, `docs/layouts.md` si se documentan structs (nuevos TBD en docs solo si se les da tamaño congelado; no congelar nuevos layouts sin acta)

**Interfaces:**
- Consumes: `Framebuffer`/`HdrBuffer` CPU, `cherry3d.video.text` si es reutilizable (no duplicar fuente SDF), `std.mem.size_of` tests.
- Produces: `pub struct LayerTransform { pub translate_x: f32, pub translate_y: f32, pub scale_x: f32, pub scale_y: f32, pub rotation_deg: f32, pub opacity: f32 }` con `identity()`/`validate()`; `pub struct Layer { pub transform: LayerTransform, pub z: i32, pub blur_px: f32, pub blend: BlendMode }`; `pub struct Stage { … }` no global (dueño explícito) con `Stage.new(width, height)`, `layer_begin(spec)`, `text(TextSpec)`, `shape(ShapePath)`, `image(...)`, `layer_end()`, `compose(mut target)`; `pub struct TextStyle { pub size_px: f32, pub color: [f32; 4], pub tracking_em: f32, pub line_height: f32 }`; `ShapePath.rect/rounded_rect/line/bezier`; composición determinista con alfa correcto, 0 allocs calientes reutilizando buffers del Stage.

- [ ] **Step 1: Test RED**: composición de un quad rojo opacidad 1 sobre fondo azul → RGB rojo exacto; opacidad 0.5 sobre azul → mezcla alfa esperada (±1/255); orden z y orden de inserción estables; `LayerTransform` translada/rota (píxel central esperado); shape rounded/line con antialias determinista; texto 1 línea con `tracking_em` cambia ancho de caja monótono; alfa 0 es no-op; clipping fuera de frame sin panic; `@budget(0 allocs)` en compose; determinismo 2×.
- [ ] **Step 2: Run** tests → FAIL.
- [ ] **Step 3: Implementar** el paquete (copiar/adaptar de Bloodshot `src/stage/layer/*`, `src/stage/shape/*`, `src/stage/text/*` solo lo necesario, cabecera MIT + notices); actualizar `docs/package-meta.tsv`, `gen-packages`, conteos (paquetes 51→52 con `audio` previo, tests reales) y docs/estado en la integración; comprobar `tools/ci.sh wasm` y tamaño.
- [ ] **Step 4: Run** tests, `blood check`, `blood lint` 0, `tools/gen-packages.sh --write`, `tools/check-docs.sh`, `tools/ci.sh wasm`, goldens 19/19 ×3 → PASS.
- [ ] **Step 5: Commit** `feat(stage): deterministic 2D layer, shape and typography stage`.

### Task C4: QA de audio/vídeo (loudness, synch, proof decodificado) en CLI y pipeline

**Files:**
- Create: `pkg/cherry3d/qa/package.blood`, `qa.blood` (`QaSpec`, `QaReport`, `check_flash`, `check_loop`, `check_audio_loudness`, `check_av_sync`, `proof_video`)
- Modify: `examples/native-cli/qa_cli.blood`/`proof_cli.blood` (delegar en `cherry3d.qa` en vez de lógica local de A7), `tools/mcp/cherry3d_mcp_lib/`? (no obligatorio; CLI usa su propio proof), `docs/errors.md` si hay C3D nuevos, tests
- Test: `pkg/cherry3d/qa/qa_tests.blood`, `pkg/cherry3d/qa/av_tests.blood`
- Docs/AGENTS: `pkg/cherry3d/qa/AGENTS.md`, `docs/mcp.md`/`docs/agent-quickstart.md` (comandos `cherry3d qa/proof`)

**Interfaces:**
- Consumes: `pkg/cherry3d/audio` (`loudness_lufs`), frames RGBA/luma (decodificados por `ffmpeg` en CLI o buffers en tests), WAV PCM decode.
- Produces: `pub struct QaReport { pub ok: bool, pub checks: Vec<QaCheck> }`, `QaCheck { pub name: str, pub ok: bool, pub detail: str }`; checks: `flash` (≤2 flashes en 1 s deslizante y ≤3 máximo, umbral configurable en `QaSpec`), `loop` (|luma[0]-luma[last]| ≤ umbral), `clipping` (alto/bajo %), `audio_loudness` (target LUFS/true peak), `av_sync` (duración audio == vídeo en muestras ±1, beat cue opcional); `QaSpec` campos con defaults. Todo determinista; los tests usan fixtures sintéticos pequeños (sin Chrome; ffmpeg opcional con skip documentado si falta).

- [ ] **Step 1: Test RED**: `check_flash` falla con secuencia sintética 0→1→0→1→0 en <1 s y pasa con cambio suave; `check_loop` detecta delta > umbral; `check_audio_loudness` con tono -14 LUFS pasa target -14±0.5 y falla con -30; `check_av_sync` con WAV 48000 muestras vs vídeo 1 s a 48k pasa, con 47999 falla; `proof_video` de un MP4 fixture 2 frames 16×16 da `frames=2` y hash estable/determinista; reporte JSON coherente.
- [ ] **Step 2: Run** tests → FAIL.
- [ ] **Step 3: Implementar** `pkg/cherry3d/qa` y delegación en CLI; si se copian checks de Bloodshot `src/verify/picture`/`audio` (MIT) adaptar con notices; `docs/errors.md` solo si se añaden códigos C3D de API pública.
- [ ] **Step 4: Run** tests, `blood check`, goldens 19/19 ×3, `tools/ci.sh wasm`, `tools/check-docs.sh` → PASS.
- [ ] **Step 5: Commit** `feat(qa): audio/video QA checks and decoded-video proof in CLI`.

### Task C5: Dedup de frames estáticos y granja por chunks con concat bit-exacto

**Files:**
- Create/Modify: `pkg/cherry3d/video/pipeline_v2_frame.blood`/`pipeline_v2_run` o `render_backends.blood` (dedup opcional: si el frame RGBA8+HDR es byte-idéntico al anterior y no hay audio/overlay dependiente del tiempo no repetido, reutilizar; hash 128-bit de `FrameDigest`/BLAKE3 ya existente), tests `pkg/cherry3d/video/dedup_tests.blood`
- Create: `tools/farm_chunks.sh` o subcomando `cherry3d render --chunks N` en `examples/native-cli` que divide rangos `[start,end)`, escribe MP4s chunk en paralelo (workers controlados), verifica cada uno con `verify_artifact`/`proof` y concatena con `ffmpeg concat` demuxer sin recodificar; tests `examples/native-cli/chunk_tests.blood` / shell `tools/tests/chunk_concat_test.sh`
- Modify: `tools/mcp/cherry3d_mcp_lib/server_farm.py` solo si se expone vía MCP (opt-in; mantener 46+ tests), `docs/performance.md`, `films/showcase/AGENTS.md`
- Test: `pkg/cherry3d/video/dedup_tests.blood`, `tools/tests/chunk_concat_test.sh` (o Blood test)

**Interfaces:**
- Consumes: `FramePlan`/`ParallelPlan`, `ffmpeg` libx264 concat demuxer, `video_sha256`/manifest.
- Produces: dedup: `pub struct DedupStats { pub reused: u64, pub rendered: u64 }`; solo se reutiliza si el frame completo (RGBA8 + audio segmento + overlays) es idéntico; `resume` invalida dedup si cambia `recipe_hash`; `--chunks N` produce N chunks con sufijos `.part-K.mp4` y un `manifest.json` con hashes por chunk, concatena solo si todos los chunks verifican `ok` y la suma de frames == total; el MP4 final debe tener `ffprobe` 900 frames y `video_sha256` idéntico al render secuencial de la misma receta (fixture pequeño: 24 frames de `sample-film` o `films/showcase-pt` corto).

- [ ] **Step 1: Test RED**: dedup en una película fixture con 3 frames constantes y 1 distinto reporta `reused=2, rendered=2` y bytes idénticos al render sin dedup; cambiar audio en un frame impide reutilizar; `--chunks 2` sobre el fixture 24 frames produce MP4 final con `video_sha256` **idéntico** a un chunk 1/1 y verifica ambos chunks antes de concatenar; si un chunk falla, no se publica el final (exit != 0).
- [ ] **Step 2: Run** tests → FAIL.
- [ ] **Step 3: Implementar** dedup y chunking opt-in; documentar en `docs/performance.md` y `films/showcase/AGENTS.md` el comando; no cambiar hashes/receta del render actual sin opt-in.
- [ ] **Step 4: Run** tests, `blood check`, `blood test pkg/cherry3d/video`, MCP tests 46+, goldens 19/19 ×3, sample-film hashes intactos → PASS.
- [ ] **Step 5: Commit** `feat(video): static-frame dedup and bit-exact chunked render concat`.

### Task C6: Distribución standalone y ratchet de Python

**Files:**
- Create: `tools/package-cli.sh` (construye `dist/cherry3d` nativo desde `examples/native-cli`, opcionalmente con assets/datos de catálogo embebidos o copiados, `--target` linux/macos, comprueba arranque `--version`/`help`/`catalog`), `docs/install.md` (instalación local, requisitos, no promete instaladores firmados sin CI)
- Create: `.github/workflows/release.yml` o extender CI existente (artefacto `cherry3d` + checksums) si el repo tiene workflows; no romper CI actual
- Create: `tools/check-python-files.sh` + `tools/python-allowlist.txt` (lista de los 29 `.py` actuales; cualquier `.py` nuevo en `pkg/`, `examples/`, `bench/`, `tools/`, `films/` falla; allowlist solo puede decrecer; test shell `tools/tests/check_python_test.sh`)
- Modify: `tools/ai-gates.sh docs` (check-python), `AGENTS.md` (política: CLI/tools nuevas en Blood; Python solo legado allowlisted hasta Fase 4), `examples/native-cli/{main,cli_args}.blood` (`--version` devuelve versión/commit? usar versión del repo?), `tools/cherry3d` (`--version`/`help`)
- Test: `tools/tests/package_cli_test.sh`, `tools/tests/check_python_test.sh`

**Interfaces:**
- Consumes: `blood build examples/native-cli --release -o dist/cherry3d`, `tools/gen-catalog.sh`/`docs/catalog.tsv`, `node` no requerido; `sha256sum`/`tar`.
- Produces: `tools/package-cli.sh [--out DIR]` → `dist/cherry3d` ejecutable, `dist/catalog.tsv` (si no embebido), `dist/cherry3d.sha256`; `dist/cherry3d --version` imprime `cherry3d <version>` y `help`/`catalog "shadow" --json` funcionan desde cualquier cwd. `tools/check-python-files.sh`: exit 0 si todo `.py` está en allowlist; falla nombrando cada fichero nuevo; test fixture.

- [ ] **Step 1: Test RED**: `tools/tests/check_python_test.sh` falla con fixture `.py` no listado; `package_cli_test.sh` falla si `tools/package-cli.sh` falta; tras implementar, comprueba que `dist/cherry3d --version` y `catalog` responden y el hash coincide con `sha256sum -c`.
- [ ] **Step 2: Run** tests → FAIL.
- [ ] **Step 3: Implementar** packaging script (sin añadir binarios al repo; `dist/` ignorado), workflow/artefacto documentado, allowlist con los 29 `.py` actuales (contados con `find`), gate en `ai-gates.sh docs`, `AGENTS.md`/`docs/install.md`; no afirmar firmas/releases públicas que no existan.
- [ ] **Step 4: Run** tests, `tools/check-python-files.sh`, `tools/package-cli.sh` en copia/tmp, `tools/ai-gates.sh docs --json`, `blood check` → PASS.
- [ ] **Step 5: Commit** `feat(dist): standalone cherry3d CLI packaging and Python allowlist ratchet`.

### Integración de Fase 3

- [ ] `tools/ai-gates.sh` 8/8, `tools/ci.sh native`/`wasm`, MCP 46+, 51+ presupuestos, 328/328+ paridad, goldens 19/19 ×3, `check-docs`/`check-context`/`no-mutable-globals`; actualizar conteos reales (la fase añade paquetes opt-in `cherry3d.audio`, `cherry3d.stage` y `cherry3d.qa`: 50→53 si los tres se registran como paquetes, con filas en `docs/package-meta.tsv` y `docs/packages.md`; tests reales; `docs/state.md`, `bench/calibration.md` acta Ola 17, `README.md`/`AGENTS.md`/SKILL/quickstart/recipes), regenerar `docs/llms*`, commit atómico por tarea y docs + push.
- [ ] Revisar deudas: T1–T6 reales si se ejecuta evaluación, migración de Python legado, huecos de paridad restantes, D1/D2 GPU.
