// Headless pixel + timing checks of Blood quadric LOD in the web runtime, with
// an honest comparison against three.js r188 LOD + SimplifyModifier.
// Node built-ins + local headless Chrome (CDP) only.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';

const ROOT = path.resolve(process.argv[2] || '.');
const THREE = process.env.CHERRY3D_THREE || path.join(path.dirname(process.env.TMPDIR || '/tmp'), 'c3d-comp-assets/three/package');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary', '.hdr': 'application/octet-stream' };
const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(req.url.split('?')[0]);
  const p = rel.startsWith('/three/') ? path.join(THREE, rel.slice(7))
      : path.join(ROOT, rel);
  if (!p.startsWith(ROOT) && !p.startsWith(THREE) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) {
    res.writeHead(404); res.end('not found'); return;
  }
  res.writeHead(200, { 'Content-Type': mime[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});
const freePort = () => new Promise(r => {
  const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); });
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const hp = await freePort(), cp = await freePort(), profile = `${process.env.TMPDIR || '/tmp'}/chrome-lod-${process.pid}`;
await new Promise(r => server.listen(hp, '127.0.0.1', r));
const chrome = spawn('google-chrome-stable', [
  '--headless=new', '--use-angle=gl', '--no-sandbox', '--disable-dev-shm-usage',
  `--remote-debugging-port=${cp}`, `--user-data-dir=${profile}`,
  '--window-size=800,600', 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });
const errors = [];
const cleanup = () => {
  try { ws?.close(); } catch {}
  chrome.kill('SIGTERM'); server.close();
  setTimeout(() => { try { fs.rmSync(profile, { recursive: true, force: true }); } catch {} }, 200);
};
process.on('exit', cleanup);
const fail = msg => {
  console.error('FAIL:', msg);
  if (errors.length) console.error('PAGE ERRORS:', errors.slice(0, 8).join(' | '));
  cleanup(); process.exit(1);
};
let ws;
try {
  let target = null;
  for (let i = 0; i < 60 && !target; i++) {
    try {
      const l = await (await fetch(`http://127.0.0.1:${cp}/json/list`)).json();
      target = l.find(t => t.type === 'page');
    } catch {}
    if (!target) await sleep(100);
  }
  if (!target) fail('Chrome CDP did not start');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let seq = 0;
  const pending = new Map();
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { r, j } = pending.get(m.id); pending.delete(m.id);
      m.error ? j(new Error(JSON.stringify(m.error))) : r(m.result);
    } else if (m.method === 'Runtime.exceptionThrown') {
      errors.push(m.params.exceptionDetails.text + ' ' + (m.params.exceptionDetails.exception?.description || ''));
    } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      errors.push(m.params.args.map(a => a.value || a.description).join(' '));
    }
  };
  const cdp = (method, params = {}) => new Promise((r, j) => {
    const id = ++seq; pending.set(id, { r, j });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evalJS = async expr => {
    const r = await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  await cdp('Page.enable'); await cdp('Runtime.enable');
  const base = `http://127.0.0.1:${hp}`;
  const nav = async url => { await cdp('Page.navigate', { url }); await sleep(450); };

  const HELPERS = `
    window.px = (gl, c) => { const b = new Uint8Array(c.width * c.height * 4);
      gl.readPixels(0, 0, c.width, c.height, gl.RGBA, gl.UNSIGNED_BYTE, b); return b; };
    window.hash = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))]
      .map(x => x.toString(16).padStart(2, '0')).join('');
    window.fresh = bridge => { const m = bridge.exports.memory.buffer, s = bridge.state;
      return { sf: new Float32Array(m, s.sf, 12288), si: new Uint32Array(m, s.si, 16384) }; };
    window.setup = (bridge, dist) => {
      const c = document.getElementById('c'), gl = c.getContext('webgl2');
      const { sf, si } = window.fresh(bridge);
      sf[0] = 0; sf[1] = 0; sf[3] = 0; sf[4] = 0; sf[5] = dist;
      sf[6] = 0; sf[7] = 0.3; sf[8] = 0; sf[9] = 0.9; sf[10] = 0.1; sf[11] = 100;
      sf[12] = c.width / c.height;
      si[8230] = 0; si[9500] = 0; si[9501] = 0;
      sf[12000] = 6; sf[12001] = 0.25;
      return { gl, sf, si };
    };
    window.draws = bridge => {
      const w = new Uint32Array(bridge.exports.memory.buffer);
      const o = (bridge.state.out >>> 2);
      const words = w[o + 1], out = [];
      for (let p = 8; p < words;) {
        const op = w[o + p], a = w[o + p + 1];
        if (op === 10) out.push(a);
        p += 5;
        if (op === 6) p += 16;
        else if (op === 11) p += 12;
        else if (op === 7 || op === 8) p += 4;
        else if (op === 4) p += (a + 3 >> 2);
        else if (op === 13 || (op === 23 && a === 6)) p += 1;
      }
      return out;
    };
  `;

  // ---- 1. pixels: LOD off vs on (near bit-exact, far simplified) ----
  await nav(`${base}/js/web/test/harness.html`);
  await evalJS(HELPERS);
  const cherry = await evalJS(`(async () => {
    const c = document.getElementById('c');
    const bridge = await window.mount(c, '../dist/cherry3d-web.wasm'); window.bridge = bridge;
    bridge.pause();
    const { gl } = window.setup(bridge, 4.5);
    for (let i = 0; i < 3; i++) bridge.frame(0);
    const offHash = await window.hash(window.px(gl, c));
    const offDraws = window.draws(bridge);
    const err0 = gl.getError();
    {
      const { sf, si } = window.fresh(bridge);
      si[9500] = 1; si[9501] = 0; sf[12000] = 6; sf[12001] = 0.25;
    }
    for (let i = 0; i < 3; i++) bridge.frame(0);
    const nearHash = await window.hash(window.px(gl, c));
    const nearDraws = window.draws(bridge);
    let levelNear, levelFar;
    { const { si } = window.fresh(bridge); levelNear = si[9520 + 1]; }
    { const { sf } = window.fresh(bridge); sf[5] = 60; }
    for (let i = 0; i < 4; i++) bridge.frame(0);
    const farHash = await window.hash(window.px(gl, c));
    const farDraws = window.draws(bridge);
    { const { si } = window.fresh(bridge); levelFar = si[9520 + 1]; }
    const err1 = gl.getError();
    return { offHash, nearHash, farHash, offDraws, nearDraws, farDraws,
      levelNear, levelFar, err0, err1 };
  })()`);
  if (cherry.err0 || cherry.err1) fail(`GL error: ${JSON.stringify(cherry)}`);
  if (cherry.offHash !== cherry.nearHash)
    fail(`LOD on at near distance changed pixels: ${JSON.stringify(cherry)}`);
  if (cherry.levelNear !== 0 || cherry.levelFar < 1)
    fail(`LOD levels did not transition: ${JSON.stringify(cherry)}`);
  if (cherry.farDraws[2] >= cherry.offDraws[2])
    fail(`far LOD did not reduce sphere triangles: ${JSON.stringify(cherry)}`);

  // ---- 2. timing: median of 20 frames, sync with readPixels, far distance ----
  const timings = await evalJS(`(async () => {
    const c = document.getElementById('c'), gl = c.getContext('webgl2');
    const bridge = window.bridge;
    window.setup(bridge, 60);
    const run = n => {
      for (let i = 0; i < 3; i++) { bridge.frame(0);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); }
      const a = performance.now();
      for (let i = 0; i < n; i++) { bridge.frame(0);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); }
      return (performance.now() - a) / n;
    };
    { const { si } = window.fresh(bridge); si[9500] = 0; }
    const off = run(20);
    { const { sf, si } = window.fresh(bridge); si[9500] = 1; si[9501] = 0; sf[12000] = 6; sf[12001] = 0.25; }
    const on = run(20);
    return { off, on, level: window.fresh(bridge).si[9520 + 1] };
  })()`);

  // ---- 3. three.js r188 LOD + SimplifyModifier, same sphere/camera/resolution ----
  await nav(`${base}/js/web/test/three-lod.html`);
  const three = await evalJS(`(async () => {
    const c = document.getElementById('c'), gl = c.getContext('webgl2');
    const t = await window.runThree(60, 20);
    return { ...t, hash: await window.hash(window.px(gl, c)), err: gl.getError() };
  })()`);
  if (three.err) fail(`three.js GL error: ${JSON.stringify(three)}`);

  const result = {
    cherry: { ...cherry, ...timings }, three,
    ratio_three_over_cherry: +(three.median_ms / timings.on).toFixed(3),
    off_hash: cherry.offHash, near_hash: cherry.nearHash, far_hash: cherry.farHash,
    three_hash: three.hash,
  };
  console.log('LOD_RESULT ' + JSON.stringify(result));
  if (errors.length) fail('page errors: ' + errors.slice(0, 4).join(' | '));
} finally {
  cleanup();
}
