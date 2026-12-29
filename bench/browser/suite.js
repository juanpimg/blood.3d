// Batería ejecutable cherry3d (Blood 0.0.23, wasm + WebGL2) vs three.js r188.
// Un comando: bench/browser/suite.sh
import { W, H, gridCamera, cameraVp, shadowLightVp, readFrame, comparePixels,
         stats, syncGl } from './suite-common.js';
import { createCherryMany, createCherryInstanced, createCherryShadow,
         createCherryGltf } from './suite-cherry.js';
import { createThreeMany, createThreeInstanced, createThreeShadow,
         createThreeGltf } from './suite-threejs.js';
import { createCherryPbr, createThreePbr } from './suite-pbr-impl.js';

const params = new URLSearchParams(location.search);
const LOADS = +(params.get('loads') || 5);
const ROUNDS = +(params.get('rounds') || 5);
const WARMUP_MS = +(params.get('warmup') || 800);
const ONLY = params.get('only') || '';

const stage = document.getElementById('stage');
const logEl = document.getElementById('log');
const log = (s) => { logEl.textContent += s + '\n'; console.log(s); };
const yieldBrowser = () => new Promise((r) => setTimeout(r, 0));

const wasmCache = new Map();
// Descarga y compila el módulo wasm una vez al arrancar la página, igual que
// el navegador parsea/compila los módulos ES de three.js antes de las cargas.
// El tiempo de esta fase fría se publica aparte en module_startup_ms.
async function wasmModule(url) {
  if (!wasmCache.has(url)) {
    const p = (async () => {
      const t0 = performance.now();
      const r = await fetch(url, { cache: 'no-store' });
      if (!r.ok) throw new Error('fetch ' + url + ': ' + r.status);
      let module;
      if (WebAssembly.compileStreaming) {
        const t1 = performance.now();
        module = await WebAssembly.compileStreaming(Promise.resolve(r));
        const t2 = performance.now();
        return { module, fetchMs: t1 - t0, compileMs: t2 - t1 };
      }
      const b = await r.arrayBuffer();
      const t1 = performance.now();
      module = await WebAssembly.compile(b);
      const t2 = performance.now();
      return { module, fetchMs: t1 - t0, compileMs: t2 - t1 };
    })();
    wasmCache.set(url, p);
  }
  return wasmCache.get(url);
}
let threeGltfLoader = null;
let threeGltfImportMs = 0;

function makeCanvas(id) {
  const cv = document.createElement('canvas');
  cv.id = id;
  cv.width = W; cv.height = H;
  stage.appendChild(cv);
  return cv;
}

function releaseCanvas(cv) {
  try {
    const gl = cv.getContext('webgl2');
    if (gl) {
      const lose = gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
    }
  } catch (e) {}
  cv.remove();
}

function batchAverage(frame, sync, n) {
  const t0 = performance.now();
  for (let i = 0; i < n; i++) frame();
  sync();
  return (performance.now() - t0) / n;
}

function glBufferBytes(host, session) {
  try {
    const s = host.bench().S(session);
    let total = 0;
    for (const m of s.bufShadow.values()) total += m.length;
    for (const m of s.texShadow.values()) total += m.length;
    for (const d of s.depthTargets) if (d && d.tex) total += d.size * d.size * 4;
    return total;
  } catch (e) { return 0; }
}

function memoryOf(engines, kind) {
  const out = { js_heap_bytes: performance.memory ? performance.memory.usedJSHeapSize : null };
  if (kind === 'pbr') {
    out.wasm_memory_bytes = 0;
    out.three_geometries = engines.three.renderer ? engines.three.renderer.info.memory.geometries : 0;
    out.three_textures = engines.three.renderer ? engines.three.renderer.info.memory.textures : 0;
    return out;
  }
  out.wasm_memory_bytes = engines.cherry.e.memory.buffer.byteLength;
  out.cherry_gl_buffer_bytes_est = glBufferBytes(engines.cherry.host, engines.cherry.session);
  out.three_geometries = engines.three.renderer.info.memory.geometries;
  out.three_textures = engines.three.renderer.info.memory.textures;
  return out;
}

async function instantiatePair(sc, loadIdx, glbPtr) {
  const cCv = makeCanvas('c-cherry-' + loadIdx);
  const tCv = makeCanvas('c-three-' + loadIdx);
  let cherry, three, startupCherry, startupThree, firstCherry, firstThree;
  const buildCherry = async () => {
    const wm = sc.wasm ? (await wasmModule('./' + sc.wasm)).module : null;
    const t0 = performance.now();
    if (sc.kind === 'many') cherry = await createCherryMany(cCv, wm, sc.cfg);
    else if (sc.kind === 'instanced') cherry = await createCherryInstanced(cCv, wm, sc.cfg);
    else if (sc.kind === 'shadow') cherry = await createCherryShadow(cCv, wm, sc.cfg);
    else if (sc.kind === 'gltf') cherry = await createCherryGltf(cCv, wm, glbPtr, sc.cfg.vp);
    else cherry = createCherryPbr(cCv);
    cherry.frameFixed = cherry.frameFixed || cherry.frame;
    cherry.sync = cherry.sync || (() => syncGl(cherry.gl));
    firstCherry = cherry.frameFixed();
    cherry.sync();
    startupCherry = performance.now() - t0;
    return cherry;
  };
  const buildThree = async () => {
    const t0 = performance.now();
    if (sc.kind === 'many') three = createThreeMany(tCv, sc.cfg);
    else if (sc.kind === 'instanced') three = createThreeInstanced(tCv, sc.cfg);
    else if (sc.kind === 'shadow') three = createThreeShadow(tCv, sc.cfg);
    else if (sc.kind === 'gltf') three = await createThreeGltf(tCv, glbPtr, sc.cfg.vp, threeGltfLoader);
    else three = createThreePbr(tCv);
    three.frameFixed = three.frameFixed || three.frame;
    three.sync = three.sync || (() => syncGl(three.gl));
    firstThree = three.frameFixed();
    three.sync();
    startupThree = performance.now() - t0;
    return three;
  };
  // Orden alterno de construcción entre cargas: ningún motor goza de caché
  // previa sistemática al cargar.
  if (loadIdx % 2 === 0) { await buildCherry(); await buildThree(); }
  else { await buildThree(); await buildCherry(); }
  return { cCv, tCv, cherry, three, startupCherry, startupThree,
           firstCherry, firstThree };
}

function cleanupPair(p, sc) {
  try { if (p.cherry.host) p.cherry.host.gl_destroy_session(); } catch (e) {}
  try { if (p.cherry.renderer) p.cherry.renderer.dispose(); } catch (e) {}
  try { if (p.three.renderer) p.three.renderer.dispose(); } catch (e) {}
  releaseCanvas(p.cCv); releaseCanvas(p.tCv);
}

async function measureLoad(sc, loadIdx, glbPtr) {
  const p = await instantiatePair(sc, loadIdx, glbPtr);
  try {
    const cFrame = (phase) => p.cherry.frame(phase);
    const tFrame = (phase) => p.three.frame(phase);
    const cSync = p.cherry.sync, tSync = p.three.sync;
    // gl_begin_frame reinicia el contador de draws (gl-host.js:118), así que
    // cherry3d informa solo la pasada principal; se suma la pasada de depth.
    const drawsNote = sc.kind === 'shadow'
      ? 'gl_begin_frame reinicia drawCalls: +1 pasada depth en cherry3d' : null;
    const drawsCherry = p.firstCherry + (sc.kind === 'shadow' ? 1 : 0);
    const drawsThree = p.firstThree;

    // Comparación de píxeles a fase fija (idéntica en ambos motores).
    p.cherry.frameFixed(); cSync();
    p.three.frameFixed(); tSync();
    const pixels = comparePixels(readFrame(p.cherry.gl), readFrame(p.three.gl));

    // Calentamiento simétrico: mismo número de frames y sincronizaciones.
    const warmStart = performance.now();
    let warm = 0;
    while (performance.now() - warmStart < WARMUP_MS) {
      cFrame(sc.cfg.refPhase);
      tFrame(sc.cfg.refPhase);
      if (++warm % 10 === 0) { cSync(); tSync(); }
      if (warm % 60 === 0) await yieldBrowser();
    }
    cSync(); tSync();
    batchAverage(cFrame, cSync, 10);
    batchAverage(tFrame, tSync, 10);

    // Lote de sonda (no contabilizado): fija el mismo tamaño de lote para ambos.
    const probeC = batchAverage(cFrame, cSync, 10);
    const probeT = batchAverage(tFrame, tSync, 10);
    const frames = Math.max(1, Math.min(40, Math.round(20 / Math.max(probeC, probeT, 0.001))));

    const cherrySamples = [], threeSamples = [];
    let phase = sc.cfg.refPhase;
    for (let r = 0; r < ROUNDS; r++) {
      phase = sc.cfg.refPhase + (r + 1) * 0.37;
      const stepC = () => cFrame(sc.cfg.moving ? phase : sc.cfg.refPhase);
      const stepT = () => tFrame(sc.cfg.moving ? phase : sc.cfg.refPhase);
      if (r % 2 === 0) {
        cherrySamples.push(batchAverage(stepC, cSync, frames));
        await yieldBrowser();
        threeSamples.push(batchAverage(stepT, tSync, frames));
      } else {
        threeSamples.push(batchAverage(stepT, tSync, frames));
        await yieldBrowser();
        cherrySamples.push(batchAverage(stepC, cSync, frames));
      }
      await yieldBrowser();
    }
    return {
      load: loadIdx + 1,
      draws: { cherry: drawsCherry, three: drawsThree,
               equal: drawsCherry === drawsThree, note: drawsNote },
      pixels,
      startup_first_frame_ms: { cherry: +p.startupCherry.toFixed(3),
                                three: +p.startupThree.toFixed(3) },
      frames_per_batch: frames,
      cherry_ms: stats(cherrySamples),
      three_ms: stats(threeSamples),
      memory: memoryOf(p, sc.kind),
      first_frame_load_ms: sc.kind === 'gltf' ? {
        cherry: +(p.cherry.firstFrameMs || 0).toFixed(3),
        three: +(p.three.firstFrameMs || 0).toFixed(3),
      } : null,
      phases: sc.kind === 'gltf' ? { cherry: p.cherry.phases, three: p.three.phases } : null,
      toast: null,
    };
  } finally {
    cleanupPair(p, sc);
  }
}

function statsSide(loads, key, side) {
  return stats(loads.map((l) => l[key][side]));
}

const colsOf = (n) => Math.ceil(Math.sqrt(n));
const SCENARIOS = [];
for (const count of [400, 2000, 10000]) {
  const cols = colsOf(count), cam = gridCamera(cols), vp = cameraVp(cam);
  const base = { count, cols, cam, vp, refPhase: 0.7 };
  SCENARIOS.push({ id: `many_static_${count}`, kind: 'many',
    wasm: 'web-many.wasm', shader: 'VERT_ONE_MAT / FRAG_SRC (idéntico)',
    cfg: { ...base, anim: 0, srcFlag: 0, moving: false } });
  SCENARIOS.push({ id: `many_translate_${count}`, kind: 'many',
    wasm: 'web-many.wasm', shader: 'VERT_ONE_MAT / FRAG_SRC (idéntico)',
    cfg: { ...base, anim: 1, srcFlag: 0, moving: true } });
  SCENARIOS.push({ id: `many_rotate_${count}`, kind: 'many',
    wasm: 'web-many.wasm', shader: 'VERT_SRC / FRAG_SRC (idéntico; rotación)',
    cfg: { ...base, anim: 2, srcFlag: 1, moving: true } });
}
for (const count of [1000, 10000, 100000]) {
  const cols = colsOf(count), cam = gridCamera(cols), vp = cameraVp(cam);
  SCENARIOS.push({ id: `instanced_${count}`, kind: 'instanced',
    wasm: 'web-instanced.wasm', shader: 'VERT_INSTANCED / FRAG_INSTANCED (idéntico)',
    cfg: { count, cols, cam, vp, refPhase: 0, moving: false } });
}
{
  const count = 900, cols = 30, cam = gridCamera(cols), vp = cameraVp(cam);
  SCENARIOS.push({ id: 'shadow_directional_900', kind: 'shadow',
    wasm: 'web-shadow.wasm',
    shader: 'equivalente declarado: Lambert + checker + depth 1024²; PCF 4 taps (c3d) vs 9 taps (r188)',
    cfg: { count, cols, cam, vp, lightVp: shadowLightVp(cols), refPhase: 0, moving: false } });
}
SCENARIOS.push({ id: 'gltf_textured_first_frame', kind: 'gltf',
  wasm: 'web-gltf.wasm',
  shader: 'IV / IF de gl-host.js (idéntico) + textura PNG del GLB',
  cfg: { vp: cameraVp({ eye: [18, 14, 22], target: [0, 0, 0], fov: 0.9, near: 0.1, far: 400 }),
         refPhase: 0, moving: false } });
SCENARIOS.push({ id: 'pbr_12_materials', kind: 'pbr',
  wasm: null, shader: 'equivalente declarado: carta c3d-mat-v1 (GLSL_PBR_VS/FS vs MeshPhysicalMaterial + PMREM)',
  cfg: { refPhase: 0, moving: false } });

async function main() {
  const adapterInfo = (() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return null;
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    return { renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
             vendor: dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
             version: gl.getParameter(gl.VERSION) };
  })();
  const threeRev = (await import('three')).REVISION;
  const sizes = await (await fetch('./suite-sizes.json')).json();
  const glbPtr = new Uint8Array(await (await fetch('./' + (params.get('glb') || 'grid.glb'), { cache: 'no-store' })).arrayBuffer());
  // Precalienta módulos de ambos motores fuera del cronómetro de cada carga.
  const onlyList = ONLY ? SCENARIOS.filter((s) => s.id === ONLY || s.id.startsWith(ONLY + '_')) : SCENARIOS;
  const moduleStartup = { cherry: {}, three: {} };
  for (const name of [...new Set(onlyList.map((s) => s.wasm).filter(Boolean))]) {
    const m = await wasmModule('./' + name);
    moduleStartup.cherry[name] = { fetch_ms: +m.fetchMs.toFixed(3), compile_ms: +m.compileMs.toFixed(3) };
  }
  if (onlyList.some((s) => s.kind === 'gltf')) {
    const t0 = performance.now();
    threeGltfLoader = (await import('three/addons/loaders/GLTFLoader.js')).GLTFLoader;
    threeGltfImportMs = performance.now() - t0;
    moduleStartup.three.GLTFLoader = { import_ms: +threeGltfImportMs.toFixed(3) };
  }
  const result = {
    suite: 'threejs-suite-v1', date: new Date().toISOString(),
    chrome: navigator.userAgent, adapter: adapterInfo, three_revision: threeRev,
    config: { loads: LOADS, rounds: ROUNDS, warmup_ms: WARMUP_MS,
              glb: params.get('glb') || 'grid.glb',
              resolution: [W, H], sync: 'gl.finish + readPixels(1,1) una vez por lote en ambos',
              module_startup_ms: moduleStartup },
    sizes_brotli_bytes: sizes,
    scenarios: [],
  };
  const list = onlyList;
  for (const sc of list) {
    log('== ' + sc.id + ' (' + LOADS + ' cargas)');
    const loads = [];
    for (let i = 0; i < LOADS; i++) {
      try {
        const l = await measureLoad(sc, i, glbPtr);
        loads.push(l);
        log(`  load ${i + 1}: c=${l.cherry_ms.median} t=${l.three_ms.median} ms draws=${l.draws.cherry}/${l.draws.three} px=${l.pixels.exact_ratio}`);
      } catch (err) {
        loads.push({ load: i + 1, error: String(err && err.stack || err) });
        log('  load ' + (i + 1) + ' ERROR: ' + (err && err.message || err));
      }
      await yieldBrowser();
    }
    const ok = loads.filter((l) => !l.error);
    const entry = {
      id: sc.id, kind: sc.kind, wasm: sc.wasm, shader: sc.shader,
      loads: LOADS, successful_loads: ok.length, raw_loads: loads,
    };
    if (ok.length) {
      const medianOf = (arr) => {
        const s = [...arr].sort((a, b) => a - b), m = Math.floor(s.length / 2);
        return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
      };
      const c = ok.map((l) => l.cherry_ms.median), t = ok.map((l) => l.three_ms.median);
      entry.cherry_ms = { median_of_load_medians: +medianOf(c).toFixed(4),
                          min: +Math.min(...c).toFixed(4), max: +Math.max(...c).toFixed(4) };
      entry.three_ms = { median_of_load_medians: +medianOf(t).toFixed(4),
                         min: +Math.min(...t).toFixed(4), max: +Math.max(...t).toFixed(4) };
      entry.ratio = +(Math.max(entry.cherry_ms.median_of_load_medians,
                               entry.three_ms.median_of_load_medians) /
                      Math.min(entry.cherry_ms.median_of_load_medians,
                               entry.three_ms.median_of_load_medians)).toFixed(3);
      entry.winner = entry.cherry_ms.median_of_load_medians <= entry.three_ms.median_of_load_medians
        ? 'cherry3d' : 'three.js r188';
      entry.draws_equal_all = ok.every((l) => l.draws.equal);
      entry.draws = ok[0].draws;
      entry.pixels = ok.map((l) => l.pixels);
      entry.startup_first_frame_ms = {
        cherry: statsSide(ok, 'startup_first_frame_ms', 'cherry'),
        three: statsSide(ok, 'startup_first_frame_ms', 'three'),
      };
      entry.memory = { wasm_memory_bytes: ok.map((l) => l.memory.wasm_memory_bytes),
                       js_heap_bytes: ok.map((l) => l.memory.js_heap_bytes),
                       cherry_gl_buffer_bytes_est: ok.map((l) => l.memory.cherry_gl_buffer_bytes_est),
                       three_geometries: ok.map((l) => l.memory.three_geometries),
                       three_textures: ok.map((l) => l.memory.three_textures) };
      if (sc.kind === 'gltf') {
        entry.first_frame_load_ms = {
          cherry: statsSide(ok, 'first_frame_load_ms', 'cherry'),
          three: statsSide(ok, 'first_frame_load_ms', 'three'),
        };
        entry.phases = {
          cherry: Object.fromEntries(Object.keys(ok[0].phases.cherry).map(
            (k) => [k, stats(ok.map((l) => l.phases.cherry[k]))])),
          three: Object.fromEntries(Object.keys(ok[0].phases.three).map(
            (k) => [k, stats(ok.map((l) => l.phases.three[k]))])),
        };
      }
    }
    result.scenarios.push(entry);
    await fetch('/report', { method: 'POST', headers: { 'Content-Type': 'application/json' },
                             body: JSON.stringify(result) }).catch(() => {});
  }
  log('DONE');
  document.title = 'SUITE DONE';
  await fetch('/done', { method: 'POST' }).catch(() => {});
}

main().catch(async (err) => {
  log('FATAL: ' + String(err && err.stack || err));
  await fetch('/report', { method: 'POST', headers: { 'Content-Type': 'application/json' },
                           body: JSON.stringify({ fatal: String(err && err.stack || err) }) }).catch(() => {});
  await fetch('/done', { method: 'POST' }).catch(() => {});
});
