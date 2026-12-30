// Image and frame-time comparison of cherry3d web primitives against
// three.js r188 (Line2/LineSegments2, Points, Sprite). 5 loads per engine,
// alternating batches, one 1x1 readPixels sync per batch in both engines, all
// 5 loads published together with loadavg. three.js has no SDF text in core:
// it is reported separately and never counted as a win.
//
// Usage:
//   node js/web/test/bench-prims-three.mjs --three <three-dir> [--repo .] [--json]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : fallback;
};
const flag = name => args.includes(name);
const REPO = path.resolve(arg('--repo', '.'));
const THREE_DIR = path.resolve(arg('--three', ''));
if (!THREE_DIR || !fs.existsSync(path.join(THREE_DIR, 'build/three.module.js'))) {
  console.error('bench-prims-three: pass --three <three@0.188.0 dir>');
  process.exit(2);
}

const PAGE = `<!doctype html><html><head><meta charset="utf-8">
<style>canvas{width:640px;height:360px;display:block}</style>
<script type="importmap">{"imports":{"three":"/three/build/three.module.js"}}</script>
</head><body><canvas id="cc" width="640" height="360"></canvas>
<canvas id="tc" width="640" height="360"></canvas>
<script type="module">
import * as THREE from 'three';
import { LineSegments2 } from '/three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from '/three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from '/three/examples/jsm/lines/LineMaterial.js';
import { mount } from '/repo/js/web/index.js';
window.arrays = () => { const m = window.bridge.exports.memory.buffer, s = window.bridge.state;
  return { sf: new Float32Array(m, s.sf, 12288), si: new Uint32Array(m, s.si, 16384),
           ev: new Uint32Array(m, s.ev, 2048), out: new Uint32Array(m, s.out, 16384),
           df: new Float32Array(m, s.df, 131072), du: new Uint32Array(m, s.du, 65536),
           db: new Uint8Array(m, s.db, 25165824) }; };
const W = 640, H = 360;
function pattern(kind, n) {
  const out = new Float32Array(n * 8);
  for (let i = 0; i < n; i++) {
    const cx = ((i % 100) - 50) * 0.026;
    const cy = ((Math.floor(i / 100) % 80) - 40) * 0.026;
    const o = i * 8;
    out[o] = cx - 0.012; out[o+1] = cy - 0.004; out[o+2] = 0;
    out[o+3] = cx + 0.012; out[o+4] = cy + 0.004; out[o+5] = 0;
    out[o+6] = cx; out[o+7] = cy;
  }
  return out;
}
window.setupPrim = async (kind, n) => {
  if (window.cb) { window.cb.dispose(); window.cb = null; }
  if (window.tr) { window.tr.dispose(); window.tr = null; }
  const cc = document.getElementById('cc'), tc = document.getElementById('tc');
  const a = pattern(kind, n);
  // cherry3d: populate the linear instance buffer for one batch.
  window.cb = await mount(cc, '/repo/js/web/dist/cherry3d-web.wasm');
  window.bridge = window.cb;
  window.cb.pause();
  const ar = window.arrays();
  ar.sf[0] = 0; ar.sf[1] = 0; ar.sf[3] = 0; ar.sf[4] = 0; ar.sf[5] = 4;
  ar.sf[6] = 0; ar.sf[7] = 0; ar.sf[8] = 0;
  ar.sf[9] = 0.9; ar.sf[10] = 0.1; ar.sf[11] = 100; ar.sf[12] = W / H;
  ar.sf[13] = 0.14; ar.sf[14] = 0.15; ar.sf[15] = 0.18;
  ar.sf[16] = 0.25; ar.sf[17] = 0.45; ar.sf[18] = 0.85;
  ar.sf[19] = 1; ar.sf[20] = 1; ar.sf[21] = 1;
  ar.sf[22] = 0.05; ar.sf[23] = 0.06; ar.sf[24] = 0.09;
  ar.si[6] = 0; ar.si[8230] = 0; ar.si[8250] = 0; ar.si[8251] = 0; ar.si[8252] = 0;
  if (kind === 'lines') {
    const f = new Float32Array(ar.db.buffer, ar.db.byteOffset + 10485760, n * 16);
    for (let i = 0; i < n; i++) {
      const o = i * 8, q = i * 16;
      f[q]=a[o]; f[q+1]=a[o+1]; f[q+2]=0; f[q+3]=4;
      f[q+4]=a[o+3]; f[q+5]=a[o+4]; f[q+6]=0; f[q+7]=0;
      f[q+8]=1; f[q+9]=0.35; f[q+10]=0.1; f[q+11]=1;
      f[q+12]=0; f[q+13]=0; f[q+14]=1; f[q+15]=0;
    }
    ar.si[8250] = n;
  } else if (kind === 'points') {
    const f = new Float32Array(ar.db.buffer, ar.db.byteOffset + 16925760, n * 16);
    for (let i = 0; i < n; i++) {
      const o = i * 8, q = i * 16;
      f[q]=a[o+6]; f[q+1]=a[o+7]; f[q+2]=0; f[q+3]=4;
      f[q+4]=4; f[q+5]=0; f[q+6]=0; f[q+7]=2;
      f[q+8]=0.2; f[q+9]=0.9; f[q+10]=0.4; f[q+11]=1;
      f[q+12]=0; f[q+13]=0; f[q+14]=1; f[q+15]=1;
    }
    ar.si[8251] = n;
  } else if (kind === 'sprites') {
    const url = '../assets/sprite.bin';
    for (let i = 0; i < url.length; i++) ar.db[25165568 + i] = url.charCodeAt(i);
    ar.db[25165568 + url.length] = 0;
    ar.si[8276] = 32; ar.si[8277] = 32; ar.si[8278] = 1; ar.si[8279] = url.length + 1;
    const f = new Float32Array(ar.db.buffer, ar.db.byteOffset + 16925760, n * 16);
    for (let i = 0; i < n; i++) {
      const o = i * 8, q = i * 16;
      f[q]=a[o+6]; f[q+1]=a[o+7]; f[q+2]=0; f[q+3]=4;
      f[q+4]=4; f[q+5]=0; f[q+6]=0; f[q+7]=0;
      f[q+8]=1; f[q+9]=1; f[q+10]=1; f[q+11]=1;
      f[q+12]=0; f[q+13]=0; f[q+14]=1; f[q+15]=1;
    }
    ar.si[8251] = n;
    window.cb.frame(0);
    await window.cb.whenReady();
  }
  window.cb.frame(0);
  // three.js r188 scene with the same camera, clear colour and primitives.
  const renderer = new THREE.WebGLRenderer({ canvas: tc, antialias: false, alpha: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1); renderer.setSize(W, H, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setClearColor(new THREE.Color().setRGB(0.05, 0.06, 0.09, THREE.SRGBColorSpace), 1);
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(0.9 * 180 / Math.PI, W / H, 0.1, 100);
  cam.position.set(0, 0, 4); cam.lookAt(0, 0, 0);
  if (kind === 'lines') {
    const pos = new Float32Array(n * 6);
    for (let i = 0; i < n; i++) {
      const o = i * 8, q = i * 6;
      pos[q]=a[o]; pos[q+1]=a[o+1]; pos[q+2]=0;
      pos[q+3]=a[o+3]; pos[q+4]=a[o+4]; pos[q+5]=0;
    }
    const geo = new LineSegmentsGeometry();
    geo.setPositions(pos);
    const mat = new LineMaterial({ color: 0xff5933, linewidth: 4, worldUnits: false });
    mat.resolution.set(W, H);
    scene.add(new LineSegments2(geo, mat));
  } else if (kind === 'points') {
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const o = i * 8, q = i * 3;
      pos[q]=a[o+6]; pos[q+1]=a[o+7]; pos[q+2]=0;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    scene.add(new THREE.Points(geo, new THREE.PointsMaterial({ color: 0x33e666, size: 4, sizeAttenuation: false })));
  } else if (kind === 'sprites') {
    const img = new Uint8Array(await (await fetch('/repo/js/web/assets/sprite.bin')).arrayBuffer());
    const tex = new THREE.DataTexture(img, 32, 32, THREE.RGBAFormat);
    tex.needsUpdate = true; tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter;
    const mat = new THREE.SpriteMaterial({ map: tex, color: 0xffffff });
    const places = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { const o = i * 8; places[i*2]=a[o+6]; places[i*2+1]=a[o+7]; }
    for (let i = 0; i < n; i++) {
      const sp = new THREE.Sprite(mat);
      sp.position.set(places[i*2], places[i*2+1], 0);
      sp.scale.set(4 / 93.15, 4 / 93.15, 1);
      scene.add(sp);
    }
  }
  renderer.render(scene, cam);
  window.bench = { renderer, scene, cam, ccGl: cc.getContext('webgl2'), tcGl: tc.getContext('webgl2') };
  return { cherryDraws: ar.si[8255], glError: window.bench.ccGl.getError() };
};
window.benchBatch = (which, n) => {
  const b = window.bench, t = performance.now();
  if (which === 'cherry') { for (let i = 0; i < n; i++) window.cb.frame(0); }
  else { for (let i = 0; i < n; i++) b.renderer.render(b.scene, b.cam); }
  const gl = which === 'cherry' ? b.ccGl : b.tcGl;
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, window.px4 || (window.px4 = new Uint8Array(4)));
  return (performance.now() - t) / n;
};
window.benchPixels = () => {
  const cc = document.getElementById('cc'), tc = document.getElementById('tc');
  const read = c => { const gl = c.getContext('webgl2'), b = new Uint8Array(c.width*c.height*4);
    gl.readPixels(0,0,c.width,c.height,gl.RGBA,gl.UNSIGNED_BYTE,b); return b; };
  const a = read(cc), b = read(tc);
  let fgA = 0, fgB = 0, sum = 0, max = 0;
  for (let i = 0; i < a.length; i += 4) {
    const da = Math.abs(a[i]-13)+Math.abs(a[i+1]-15)+Math.abs(a[i+2]-23);
    const db = Math.abs(b[i]-13)+Math.abs(b[i+1]-15)+Math.abs(b[i+2]-23);
    if (da > 20) fgA++;
    if (db > 20) fgB++;
    for (let k = 0; k < 3; k++) { const d = Math.abs(a[i+k]-b[i+k]); sum += d; if (d > max) max = d; }
  }
  return { fgCherry: fgA, fgThree: fgB, mae: +(sum/(a.length/4*3)).toFixed(3), maxDiff: max };
};
</script></body></html>`;

const mime = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm',
  '.bin': 'application/octet-stream' };
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  if (url === '/' || url === '/bench.html') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(PAGE); return; }
  let root, p;
  if (url.startsWith('/three/')) { root = THREE_DIR; p = path.join(THREE_DIR, url.slice(7)); }
  else if (url.startsWith('/repo/')) { root = REPO; p = path.join(REPO, url.slice(6)); }
  else { res.writeHead(404); res.end('not found'); return; }
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) {
    res.writeHead(404); res.end('not found'); return;
  }
  res.writeHead(200, { 'Content-Type': mime[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});
const freePort = () => new Promise(r => {
  const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); });
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const hp = await freePort(), cp = await freePort();
const profile = `${process.env.TMPDIR || '/tmp'}/chrome-prims-bench-${process.pid}`;
await new Promise(r => server.listen(hp, '127.0.0.1', r));
const chrome = spawn('google-chrome-stable', ['--headless=new', '--use-angle=gl', '--no-sandbox',
  '--disable-dev-shm-usage', `--remote-debugging-port=${cp}`, `--user-data-dir=${profile}`,
  '--window-size=1400,900', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const cleanup = () => {
  try { ws?.close(); } catch {}
  chrome.kill('SIGTERM'); server.close();
  setTimeout(() => { try { fs.rmSync(profile, { recursive: true, force: true }); } catch {} }, 250);
};
process.on('exit', cleanup);
let ws;
try {
  let target = null;
  for (let i = 0; i < 60 && !target; i++) {
    try { const l = await (await fetch(`http://127.0.0.1:${cp}/json/list`)).json();
      target = l.find(t => t.type === 'page'); } catch {}
    if (!target) await sleep(100);
  }
  if (!target) throw new Error('Chrome CDP did not start');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let seq = 0; const pending = new Map(); const errors = [];
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { r, j } = pending.get(m.id); pending.delete(m.id);
      m.error ? j(new Error(JSON.stringify(m.error))) : r(m.result);
    } else if (m.method === 'Runtime.exceptionThrown') {
      errors.push(m.params.exceptionDetails.text + ' ' + (m.params.exceptionDetails.exception?.description || ''));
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
  await cdp('Page.navigate', { url: `http://127.0.0.1:${hp}/bench.html` });
  for (let i = 0; i < 60; i++) { if (await evalJS(`typeof window.setupPrim === 'function'`)) break; await sleep(100); }
  const scenarios = [['lines', 1000], ['lines', 100000], ['points', 1000], ['points', 100000],
    ['sprites', 1000], ['sprites', 100000]];
  const results = [];
  const loadavg = () => +fs.readFileSync('/proc/loadavg', 'utf8').split(' ')[0];
  for (const [kind, n] of scenarios) {
    const frames = n === 100000 ? (kind === 'sprites' ? 1 : 6) : 20;
    const loads = { cherry: [], three: [] };
    let img = null, setup = null;
    for (let r = 0; r < 5; r++) {
      const order = r % 2 === 0 ? ['cherry', 'three'] : ['three', 'cherry'];
      for (const which of order) {
        setup = await evalJS(`window.setupPrim(${JSON.stringify(kind)}, ${n})`);
        if (setup.glError !== 0) throw new Error(`${kind} ${n} GL error ${setup.glError}`);
      }
      for (const which of order) {
        const ms = await evalJS(`window.benchBatch(${JSON.stringify(which)}, ${frames})`);
        loads[which].push(ms);
      }
      if (r === 0) img = await evalJS('window.benchPixels()');
    }
    const stat = a => { const s = [...a].sort((x, y) => x - y);
      const med = s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
      return { loads: a.map(v => +v.toFixed(3)), median: +med.toFixed(3) }; };
    results.push({ kind, count: n, framesPerBatch: frames, rounds: 5,
      cherry: stat(loads.cherry), three: stat(loads.three),
      ratio: +(stat(loads.three).median / stat(loads.cherry).median).toFixed(2),
      pixels: img, cherryDraws: setup.cherryDraws, loadavg: loadavg() });
  }
  if (errors.length) throw new Error('page errors: ' + errors.slice(0, 3).join(' | '));
  if (flag('--json')) console.log(JSON.stringify(results));
  else {
    console.log('loads=5 alternating, sync=readPixels(1x1)/batch, loadavg=' + results[0].loadavg);
    for (const r of results) {
      console.log(`${r.kind} x${r.count}: cherry ${r.cherry.median} ms [${r.cherry.loads.join(', ')}] | three ${r.three.median} ms [${r.three.loads.join(', ')}] | ratio ${r.ratio}x | fg ${r.pixels.fgCherry}/${r.pixels.fgThree} mae ${r.pixels.mae} max ${r.pixels.maxDiff}`);
    }
    console.log('three.js r188 core has no SDF/MSDF text: text is not part of this comparison.');
  }
} catch (e) { console.error('bench-prims-three:', e.stack || e); process.exitCode = 1; }
cleanup();
