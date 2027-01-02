// Device bench runner. Every case runs in a fresh document: the page reloads
// between cases and keeps its progress in localStorage, so a tab killed by the
// system is recorded as a failure of that case and the run goes on.
import { CASES, plan } from './cases.js';

const KEY = 'cherry3d-device-bench', ROUNDS = 5;
const $ = id => document.getElementById(id), stage = $('stage');
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
const save = s => localStorage.setItem(KEY, JSON.stringify(s));
const byId = Object.fromEntries(CASES.map(c => [c.id, c]));
const median = xs => { const s = xs.slice().sort((a, b) => a - b); return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2; };
const limit = (p, ms, what) => Promise.race([p,
  new Promise((_, j) => setTimeout(() => j(new Error(`${what}: más de ${ms / 1000} s`)), ms))]);

// Anything the engines complain about belongs to the case that was running.
const log = [];
const note = (kind, ...a) => { if (log.length < 20) log.push(`${kind}: ${a.map(x => x?.stack || x?.message || String(x)).join(' ')}`.slice(0, 400)); };
for (const k of ['error', 'warn']) { const o = console[k]; console[k] = (...a) => { note(k, ...a); o.apply(console, a); }; }
addEventListener('error', e => note('excepción', e.error || e.message));
addEventListener('unhandledrejection', e => note('promesa', e.reason));
if (typeof GPUAdapter !== 'undefined') {
  const req = GPUAdapter.prototype.requestDevice;
  GPUAdapter.prototype.requestDevice = async function (d) {
    const dev = await req.call(this, d);
    dev.addEventListener('uncapturederror', e => note('webgpu', e.error.message));
    dev.lost.then(i => { if (i.reason !== 'destroyed') note('webgpu perdido', i.reason, i.message); });
    return dev;
  };
}
let hidden = false;
addEventListener('visibilitychange', () => { if (document.hidden) hidden = true; });

async function machine() {
  const gl = document.createElement('canvas').getContext('webgl2');
  const dbg = gl?.getExtension('WEBGL_debug_renderer_info');
  let webgpu = null;
  try {
    const a = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
    if (a) webgpu = { vendor: a.info?.vendor, architecture: a.info?.architecture, features: [...a.features] };
  } catch (e) { webgpu = { error: String(e) }; }
  const m = { userAgent: navigator.userAgent, cores: navigator.hardwareConcurrency, dpr: devicePixelRatio,
    screen: [screen.width, screen.height], isolated: crossOriginIsolated, secure: isSecureContext,
    webgl: gl ? gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER) : null,
    timerQuery: !!gl?.getExtension('EXT_disjoint_timer_query_webgl2'), webgpu };
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return m;
}

const SPEC = { gltf: '/fx/heavy.glb', skinGltf: '/fx/skin.glb', morphGltf: '/fx/morph.glb', bigtexGltf: '/fx/bigtex.glb',
  env: '/repo/films/showcase/assets/studio_small_09_1k.hdr' };
async function compareCase(c, backend) {
  await import('/harness/scoreboard-harness.js');
  const { pace } = await import('./engine.js');
  const spec = { id: c.id, backend, ...SPEC, ...(c.id === 'pbr_accuracy' ? { gltf: '/repo/films/showcase/assets/DamagedHelmet.glb' } : {}) };
  const quiet = { stability: false, garbage: false, gpu: false };
  let variant = 'default';
  if (c.variants) {
    // three.js gets its fastest way to draw the same objects on this device.
    await window.scoreSetup({ ...spec, allVariants: true });
    const t = {};
    for (const v of window.score.variants) t[v] = (await window.scoreMeasure('three:' + v, 8, quiet)).wallMs;
    variant = Object.keys(t).sort((a, b) => t[a] - t[b])[0];
  }
  const setup = await window.scoreSetup({ ...spec, variant });
  const other = c.variants ? 'three:' + variant : 'three:default', eng = window.score.engines;
  const why = eng.cherry?.unsupported || eng[other]?.unsupported;
  if (why) return { unsupported: why, setup };
  if (eng.cherry.backend !== backend) return { unsupported: `el motor eligió ${eng.cherry.backend}` };
  const v = await window.scoreValidate(other, !!c.animated);
  const problems = [...v.problems], runs = { cherry: [], three: [] }, frames = {};
  for (const [k, id] of [['cherry', 'cherry'], ['three', other]]) {
    const probe = (await window.scoreMeasure(id, 4, quiet)).wallMs;
    frames[k] = Math.round(Math.min(240, Math.max(8, 300 / Math.max(probe, 0.01))));
  }
  const n = Math.min(frames.cherry, frames.three);
  for (let i = 0; i < ROUNDS; i++) for (const k of i % 2 ? ['three', 'cherry'] : ['cherry', 'three'])
    runs[k].push(await window.scoreMeasure(k === 'cherry' ? 'cherry' : other, n, { stability: false, garbage: false }));
  const timed = ['cherry', 'three'].every(k => runs[k].every(r => r.gpuMs != null));
  const cost = r => backend === 'webgpu' && timed ? Math.max(r.cpuMs, r.gpuMs) : r.wallMs;
  const out = { problems, mae: v.mae, variant, frames: n, metric: backend === 'webgpu' && timed ? 'max(CPU, GPU)' : 'CPU+GPU por lote' };
  for (const k of ['cherry', 'three']) {
    const xs = runs[k].map(cost).sort((a, b) => a - b);
    out[k] = { ms: +median(xs).toFixed(4), range: [xs[1], xs.at(-2)], cpuMs: +median(runs[k].map(r => r.cpuMs)).toFixed(4),
      gpuMs: timed ? +median(runs[k].map(r => r.gpuMs)).toFixed(4) : null, draws: v[k].draws };
  }
  // Same engines, now presenting on screen at the display rate.
  for (const [k, id] of [['cherry', 'cherry'], ['three', other]]) {
    const e = eng[id], cv = e.canvas, d = devicePixelRatio;
    const w = cv.width / d, h = cv.height / d, fit = Math.min(stage.clientWidth / w, stage.clientHeight / h);
    cv.style.cssText = `display:block;width:${w}px;height:${h}px;transform-origin:0 0;transform:scale(${fit})`;
    stage.append(cv); out[k].pace = await pace(t => e.step(t), 1200); cv.remove();
  }
  const ratio = out.three.ms / out.cherry.ms;
  out.ratio = +ratio.toFixed(3);
  const overlap = out.cherry.range[0] <= out.three.range[1] && out.three.range[0] <= out.cherry.range[1];
  out.verdict = overlap || Math.abs(ratio - 1) < 0.05 ? 'empata' : ratio > 1 ? 'gana' : 'pierde';
  for (const e of Object.values(eng)) e?.dispose?.();
  return out;
}

async function runStep(s) {
  const { id, backend } = s.plan[s.at], c = byId[id];
  const t0 = performance.now(); let r;
  try {
    if (backend === 'webgpu' && !s.machine.webgpu?.features) r = { unsupported: 'sin WebGPU' };
    else if (c.kind === 'engine') r = await limit((await import('./engine.js')).ENGINE[id](stage, backend), 180000, id);
    else r = await limit(compareCase(c, backend), 180000, id);
  } catch (e) { r = { problems: [String(e?.stack || e).slice(0, 500)] }; }
  const errors = log.filter(l => !l.startsWith('warn') || l.includes('C3D-'));
  const problems = [...(r.problems || []), ...errors];
  if (hidden) problems.push('la página estuvo oculta: medida no fiable');
  const status = r.unsupported ? 'no soportado' : problems.length ? 'falla' : 'bien';
  return { id, backend, label: c.label, ...r, status, problems, log: [...log], seconds: +((performance.now() - t0) / 1000).toFixed(1) };
}

const brief = r => r.status !== 'bien' ? (r.unsupported || r.problems[0] || '')
  : r.ratio ? `${r.verdict} ${r.cherry.ms} / ${r.three.ms} ms · ${r.cherry.pace.fps} / ${r.three.pace.fps} fps`
    : r.best != null ? `${r.best.toLocaleString('es')} objetos` : r.windows ? `${r.windows.map(w => w.fps).join(' → ')} fps`
      : r.medianMs ? `${r.medianMs} ms por montaje` : 'correcto';
function show(s) {
  $('list').replaceChildren(...s.results.map(r => {
    const li = document.createElement('li'); li.className = r.status.replace(' ', '-');
    const b = document.createElement('b'), t = document.createElement('span');
    b.textContent = `${r.label} · ${r.backend === 'webgpu' ? 'WebGPU' : 'WebGL2'}`; t.textContent = brief(r).slice(0, 220);
    li.append(b, t); return li;
  }));
  const now = s.plan[s.at], fails = s.results.filter(r => r.status === 'falla').length;
  $('status').textContent = now ? `${s.at + 1} de ${s.plan.length}: ${byId[now.id].label} (${now.backend})`
    : `Terminado: ${s.results.length} pruebas, ${fails} con fallo`;
}
const report = s => ({ schema: 1, name: s.name, suite: s.suite, started: s.started, finished: s.finished || null,
  build: s.build, machine: s.machine, results: s.results });

async function finish(s) {
  show(s); document.body.classList.remove('running');
  $('download').hidden = false;
  $('download').href = URL.createObjectURL(new Blob([JSON.stringify(report(s), null, 1)], { type: 'application/json' }));
  $('download').download = `cherry3d-${s.name}.json`;
  if (!s.sent) try {
    const r = await fetch('/result', { method: 'POST', body: JSON.stringify(report(s)) });
    if (r.ok) { s.sent = true; save(s); }
  } catch {}
  $('status').textContent += s.sent ? '. Guardado en el ordenador.' : '. Descarga el resultado para guardarlo.';
  window.benchDone = report(s);
}
// Safari only grants the screen wake lock after a user gesture: the `iphone`
// command clicks once after each load, and visibility changes retry it.
let wake = null;
window.__wake = false;
async function keepAwake() {
  try {
    if (navigator.wakeLock && (!wake || wake.released)) {
      wake = await navigator.wakeLock.request('screen');
      window.__wake = !wake.released;
      wake.addEventListener('release', () => { window.__wake = false; });
    }
  } catch {}
}
addEventListener('pointerdown', keepAwake, { passive: true });
document.addEventListener('visibilitychange', () => { if (!document.hidden) keepAwake(); });
async function advance(s) {
  document.body.classList.add('running');
  if (s.busy) { // the previous document never finished this case
    const c = s.plan[s.at];
    s.results.push({ ...c, label: byId[c.id].label, status: 'falla', problems: ['el navegador cerró o recargó la página durante la prueba'] });
    s.at++; s.busy = false; save(s);
  }
  show(s);
  if (s.at >= s.plan.length) { s.finished ||= new Date().toISOString(); save(s); return finish(s); }
  s.busy = true; save(s);
  await keepAwake();
  const step = s.plan[s.at];
  // Test-only A/B switch: B serves js/web from the --ab directory.
  document.cookie = `c3d_ab=${step.ab === 'B' ? 1 : 0}; path=/`;
  const r = await runStep(s);
  r.ab = step.ab;
  s.results.push(r); s.at++; s.busy = false; save(s);
  location.reload();
}
async function start(suite, name, ab = false) {
  const build = await (await fetch('/build.json')).json().catch(() => null);
  const s = { suite, name: name.trim().replace(/[^\w.-]+/g, '-').slice(0, 40) || 'equipo', plan: plan(suite, ab), at: 0, busy: false,
    results: [], started: new Date().toISOString(), build, machine: await machine() };
  save(s); history.replaceState(null, '', location.pathname); location.reload();
}

for (const b of document.querySelectorAll('button[data-suite]')) b.onclick = () => start(b.dataset.suite, $('name').value);
$('stop').onclick = () => { localStorage.removeItem(KEY); location.reload(); };
const auto = new URLSearchParams(location.hash.slice(1)), query = new URLSearchParams(location.search), s = load();
if (query.has('resume')) {
  if (!s) {
    $('status').textContent = 'No hay ejecución guardada que reanudar';
    window.benchError = 'no hay ejecución guardada que reanudar';
  } else if (s.at >= s.plan.length) finish(s);
  else {
    // Retry the case that was running when the bridge or device went away.
    s.busy = false; save(s); advance(s);
  }
} else if (auto.has('suite')) start(auto.get('suite'), auto.get('name') || '', auto.has('ab'));
else if (s && s.at < s.plan.length) advance(s);
else if (s) finish(s);
