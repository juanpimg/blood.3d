// Cases that run only cherry3d, on a visible canvas at the native resolution of
// the device: input, resize, context loss, leaks, capacity and endurance.
import { createScene } from '/repo/js/web/api.js';

const WASM = '/repo/js/web/dist/cherry3d-web.wasm';
const raf = () => new Promise(r => requestAnimationFrame(r));
const wait = ms => new Promise(r => setTimeout(r, ms));
export const quantile = (xs, p) => {
  const s = xs.slice().sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))] : null;
};
const round = (x, d = 2) => x == null ? null : +x.toFixed(d);

/** Runs `step` once per display frame for `ms` and returns the frame pacing. */
export async function pace(step, ms, warm = 8) {
  for (let i = 0; i < warm; i++) step(await raf() / 1000);
  const deltas = []; let cpu = 0, last = await raf(); const t0 = last;
  while (last - t0 < ms) {
    const a = performance.now(); step(last / 1000); cpu += performance.now() - a;
    const now = await raf(); deltas.push(now - last); last = now;
  }
  const p50 = quantile(deltas, 0.5);
  return { frames: deltas.length, fps: round(1000 * deltas.length / (last - t0), 1), p50: round(p50),
    p95: round(quantile(deltas, 0.95)), p99: round(quantile(deltas, 0.99)), worst: round(Math.max(...deltas)),
    long: deltas.filter(d => d > p50 * 1.5).length, cpuMs: round(cpu / deltas.length, 3) };
}

async function open(stage, backend, css = 'width:100%;height:100%', opts = {}) {
  const canvas = document.createElement('canvas');
  canvas.style.cssText = `display:block;touch-action:none;${css}`;
  if (backend === 'webgpu') canvas.dataset.backend = 'webgpu';
  stage.append(canvas);
  const app = await createScene(canvas, { wasmUrl: WASM, autoStart: false,
    backend: backend === 'webgpu' ? 'webgpu' : undefined,
    camera: { position: [0, 0, 4], target: [0, 0, 0] }, ...opts });
  app.pause(); await app.whenReady();
  const got = app.bridge.backend || 'webgl2';
  if (got !== backend) { app.dispose(); canvas.remove(); return { unsupported: `el motor eligió ${got}` }; }
  return { app, canvas, close: () => { app.dispose(); canvas.remove(); } };
}
const cube = app => app.mesh({ size: [1.4, 1.4, 1.4], color: [0.9, 0.38, 0.12, 1] });
function crowd(app, n) {
  const sf = app.sf(), si = app.si();
  sf[3] = 0.6; sf[4] = 0.55; sf[5] = Math.ceil(Math.sqrt(n)) * 0.9; sf[11] = 4000;
  sf[6] = sf[7] = sf[8] = 0; si[6] = 0; si[800] = 0xFFFFFFFF;
  app.crowd(n, 1);
}
const glPixels = gl => {
  const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, px = new Uint8Array(w * h * 4);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); return px;
};

export const ENGINE = {
  async pick(stage, backend) {
    const picks = [], s = await open(stage, backend, undefined, { onPick: id => picks.push(id) });
    if (s.unsupported) return s;
    cube(s.app); let t = 0;
    const tap = async (fx, fy) => {
      const r = s.canvas.getBoundingClientRect(), n = picks.length;
      const at = { clientX: r.left + r.width * fx, clientY: r.top + r.height * fy, pointerId: 1, isPrimary: true, bubbles: true };
      s.canvas.dispatchEvent(new PointerEvent('pointerdown', at)); s.app.frame(t += 0.016);
      s.canvas.dispatchEvent(new PointerEvent('pointerup', at));
      for (let i = 0; i < 3; i++) { await raf(); s.app.frame(t += 0.016); }
      return picks.length > n ? picks.at(-1) : 'sin respuesta';
    };
    for (let i = 0; i < 3; i++) s.app.frame(t += 0.016);
    const center = await tap(0.5, 0.5), corner = await tap(0.02, 0.02);
    s.close();
    const problems = [];
    if (center !== 0) problems.push(`tocar el cubo devuelve ${center}, se esperaba 0`);
    if (corner !== null) problems.push(`tocar el fondo devuelve ${corner}, se esperaba null`);
    return { problems, center, corner };
  },
  async canvas_resize(stage, backend) {
    const s = await open(stage, backend); if (s.unsupported) return s;
    cube(s.app); const problems = [], sizes = [];
    for (const [w, h] of [[300, 200], [200, 300], [123, 77], [320, 180]]) {
      s.canvas.style.width = w + 'px'; s.canvas.style.height = h + 'px';
      for (let i = 0; i < 3; i++) s.app.frame(await raf() / 1000);
      const want = [Math.round(w * devicePixelRatio), Math.round(h * devicePixelRatio)];
      const got = [s.canvas.width, s.canvas.height]; sizes.push(got);
      if (String(want) !== String(got)) problems.push(`${w}x${h}: lienzo ${got}, se esperaba ${want}`);
      const css = [s.canvas.clientWidth, s.canvas.clientHeight];
      if (String(css) !== String([w, h])) problems.push(`el motor cambió el tamaño CSS a ${css}`);
    }
    s.close(); return { problems, sizes };
  },
  async context_loss(stage, backend) {
    const s = await open(stage, backend); if (s.unsupported) return s;
    cube(s.app); const gl = s.canvas.getContext('webgl2'), ext = gl.getExtension('WEBGL_lose_context');
    if (!ext) { s.close(); return { unsupported: 'sin WEBGL_lose_context' }; }
    for (let i = 0; i < 3; i++) s.app.frame(0);
    const before = glPixels(gl), event = name => Promise.race([wait(5000).then(() => false),
      new Promise(r => s.canvas.addEventListener(name, () => r(true), { once: true }))]);
    const lost = event('webglcontextlost'); ext.loseContext();
    const problems = []; if (!await lost) problems.push('no llegó webglcontextlost');
    s.app.frame(0); await wait(100);
    const back = event('webglcontextrestored'); ext.restoreContext();
    if (!await back) problems.push('no llegó webglcontextrestored');
    for (let i = 0; i < 4; i++) { await raf(); s.app.frame(0); }
    const after = glPixels(gl); let diff = 0;
    for (let i = 0; i < before.length; i++) if (before[i] !== after[i]) diff++;
    if (!before.some((v, i) => i > 3 && Math.abs(v - before[i % 4]) > 6)) problems.push('la imagen previa estaba vacía');
    if (diff) problems.push(`${diff} bytes distintos tras recuperar`);
    s.close(); return { problems, diff };
  },
  async remount(stage, backend) {
    const ms = [], phases = [];
    const of = globalThis.fetch, oi = WebAssembly.instantiate, og = HTMLCanvasElement.prototype.getContext;
    const rd = typeof GPUAdapter !== 'undefined' && GPUAdapter.prototype.requestDevice;
    let cur = null;
    const zero = () => ({ fetchWasm: 0, fetchOther: 0, instantiate: 0, device: 0, context: 0, frame: 0, total: 0 });
    globalThis.fetch = async (...a) => {
      const url = String(a[0]?.url ?? a[0]), isWasm = /\.wasm(?:$|[?#])/.test(url), t = performance.now();
      const r = await of(...a);
      const done = () => { if (cur) cur[isWasm ? 'fetchWasm' : 'fetchOther'] += performance.now() - t; };
      if (r && typeof r.arrayBuffer === 'function') {
        const ab = r.arrayBuffer.bind(r);
        r.arrayBuffer = async () => { try { return await ab(); } finally { done(); } };
        const tx = r.text.bind(r);
        r.text = async () => { try { return await tx(); } finally { done(); } };
      } else done();
      return r;
    };
    WebAssembly.instantiate = async (...a) => {
      const t = performance.now();
      try { return await oi(...a); } finally { if (cur) cur.instantiate += performance.now() - t; }
    };
    HTMLCanvasElement.prototype.getContext = function (...a) {
      const t = performance.now();
      try { return og.apply(this, a); } finally { if (cur) cur.context += performance.now() - t; }
    };
    if (rd) GPUAdapter.prototype.requestDevice = async function (...a) {
      const t = performance.now();
      try { return await rd.apply(this, a); } finally { if (cur) cur.device += performance.now() - t; }
    };
    try {
      for (let i = 0; i < 12; i++) {
        cur = zero();
        const t = performance.now(), s = await open(stage, backend); if (s.unsupported) return s;
        cube(s.app);
        const tf = performance.now(); s.app.frame(0); cur.frame = performance.now() - tf;
        cur.total = performance.now() - t; ms.push(cur.total); phases.push(cur);
        await raf(); s.close();
      }
    } finally {
      globalThis.fetch = of; WebAssembly.instantiate = oi; HTMLCanvasElement.prototype.getContext = og;
      if (rd) GPUAdapter.prototype.requestDevice = rd;
    }
    const med = k => round(quantile(phases.slice(1).map(p => p[k]), 0.5));
    return { problems: [], firstMs: round(ms[0]), medianMs: round(quantile(ms.slice(1), 0.5)), lastMs: round(ms.at(-1)),
      phases: { fetchWasmMs: med('fetchWasm'), fetchOtherMs: med('fetchOther'), instantiateMs: med('instantiate'),
        deviceMs: med('device'), contextMs: med('context'), frameMs: med('frame'),
        otherMs: med('total') == null ? null : round(quantile(phases.slice(1).map(p =>
          Math.max(0, p.total - p.fetchWasm - p.fetchOther - p.instantiate - p.device - p.context - p.frame)), 0.5)) } };
  },
  async capacity(stage, backend) {
    const base = await open(stage, backend); if (base.unsupported) return base;
    crowd(base.app, 1); const idle = await pace(t => base.app.frame(t), 800); base.close();
    const levels = []; let best = 0;
    for (let n = 1000; n <= 1024000; n *= 2) {
      const s = await open(stage, backend); crowd(s.app, n);
      const p = await pace(t => s.app.frame(t), 1200, 20);
      const out = new Uint32Array(s.app.bridge.exports.memory.buffer, s.app.bridge.state.out, 8);
      levels.push({ n, ...p, dropped: out[5] }); s.close();
      if (out[5] || p.p50 > idle.p50 * 1.25 || p.long > p.frames * 0.1) break;
      best = n;
    }
    const problems = levels.some(l => l.dropped) ? ['el motor descartó órdenes de dibujo'] : [];
    return { problems, refreshMs: idle.p50, best, levels };
  },
  async soak(stage, backend) {
    const s = await open(stage, backend); if (s.unsupported) return s;
    crowd(s.app, 10000); const windows = [];
    for (let i = 0; i < 6; i++) windows.push(await pace(t => s.app.frame(t), 10000, i ? 0 : 20));
    s.close();
    const a = windows[0], b = windows.at(-1);
    const problems = b.fps < a.fps * 0.9 ? [`baja de ${a.fps} a ${b.fps} fps (calentamiento o fuga)`] : [];
    return { problems, windows };
  },
};
