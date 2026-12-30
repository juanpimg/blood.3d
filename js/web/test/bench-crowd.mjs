// Frame time of large scenes (10000 and 50000 meshes, static and moving, part
// of them off camera) in the cherry3d web runtime against three.js r188 in two
// declared versions: normal use (one Mesh per object) and expert use
// (InstancedMesh per geometry, and one BatchedMesh with per-instance culling).
// 5 loads per engine, alternating order, one 1x1 readPixels sync per batch in
// every engine; all loads are published with draw calls and loadavg.
//
// Usage:
//   node js/web/test/bench-crowd.mjs --three <three@0.188.0 dir> [--repo .]
//     [--counts 10000,50000] [--engines cherry,mesh,instanced,batched]
//     [--rounds 5] [--shots <dir>] [--json]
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
  console.error('bench-crowd: pass --three <three@0.188.0 dir>');
  process.exit(2);
}
const COUNTS = arg('--counts', '10000,50000').split(',').map(Number);
const ENGINES = arg('--engines', 'cherry,mesh,instanced,batched').split(',');
const ROUNDS = Number(arg('--rounds', '5'));
const SHOTS = arg('--shots', '');
const TMP = arg('--tmp', '/home/jp/.cache/c3d-wt/tmp');

const PAGE = `<!doctype html><html><head><meta charset="utf-8">
<style>canvas{width:640px;height:360px;display:block}</style>
<script type="importmap">{"imports":{"three":"/three/build/three.module.js"}}</script>
</head><body>
<script type="module">
import * as THREE from 'three';
import { mount } from '/repo/js/web/index.js';
const W = 640, H = 360, SPACING = 1.5, DT = 1 / 60;
const side = n => Math.ceil(Math.sqrt(n));
const camDist = n => side(n) * SPACING * 0.25;
const PITCH = 0.5, YAW = 0.6;
const COLORS = [[0.90, 0.38, 0.12], [0.20, 0.75, 0.95], [0.35, 0.80, 0.30], [0.80, 0.80, 0.82]];
const place = (i, n) => {
  const s = side(n), col = i % s, row = Math.floor(i / s);
  return { x: (col - (s - 1) * 0.5) * SPACING, z: (row - (s - 1) * 0.5) * SPACING,
    geom: (col + row) % 2, mat: (i * 7 + Math.floor(i / 13)) % 4, rot: (i % 628) * 0.01 };
};
let cur = null;
const canvas = () => {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  document.body.appendChild(c); return c;
};
const teardown = () => {
  if (!cur) return;
  cur.dispose(); cur.canvas.remove(); cur = null;
};
async function setupCherry(n, moving) {
  const c = canvas();
  const bridge = await mount(c, '/repo/js/web/dist/cherry3d-web.wasm');
  bridge.pause();
  const m = () => bridge.exports.memory.buffer, s = bridge.state;
  const sf = new Float32Array(m(), s.sf, 64), si = new Uint32Array(m(), s.si, 16384);
  sf[3] = YAW; sf[4] = PITCH; sf[5] = camDist(n); sf[6] = 0; sf[7] = 0; sf[8] = 0;
  sf[10] = 0.5; sf[11] = 4000;
  si[6] = 0;
  si[800] = 0xFFFFFFFF;
  si[8293] = n; si[8294] = moving ? 1 : 0;
  let frame = 0;
  const step = () => bridge.frame(frame++ * DT);
  step();
  const gl = c.getContext('webgl2');
  return {
    canvas: c, gl, step,
    info: () => {
      const si2 = new Uint32Array(m(), s.si, 16384);
      return { draws: si2[15], visible: si2[8295] || null, glError: gl.getError() };
    },
    dispose: () => bridge.dispose(),
  };
}
function baseThree(n) {
  const c = canvas();
  const renderer = new THREE.WebGLRenderer({ canvas: c, antialias: false, alpha: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1); renderer.setSize(W, H, false);
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setClearColor(new THREE.Color().setRGB(0.05, 0.06, 0.09), 1);
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(0.9 * 180 / Math.PI, W / H, 0.5, 4000);
  const d = camDist(n), cp = Math.cos(PITCH);
  cam.position.set(d * cp * Math.sin(YAW), d * Math.sin(PITCH), d * cp * Math.cos(YAW));
  cam.lookAt(0, 0, 0);
  const sun = new THREE.DirectionalLight(0xffffff, Math.PI);
  sun.position.set(0.25, 0.45, 0.85); scene.add(sun);
  const amb = new THREE.AmbientLight(0xffffff, Math.PI);
  amb.color.setRGB(0.14, 0.15, 0.18); scene.add(amb);
  const geoms = [new THREE.BoxGeometry(0.8, 0.8, 0.8), new THREE.SphereGeometry(0.45, 8, 6)];
  const colors = COLORS.map(k => new THREE.Color().setRGB(k[0], k[1], k[2]));
  return { canvas: c, renderer, scene, cam, geoms, colors, gl: renderer.getContext() };
}
function wrapThree(b, update) {
  let frame = 0;
  const step = () => { const t = frame++ * DT; if (update) update(t); b.renderer.render(b.scene, b.cam); };
  step();
  return {
    canvas: b.canvas, gl: b.gl, step,
    info: () => ({ draws: b.renderer.info.render.calls, triangles: b.renderer.info.render.triangles, glError: b.gl.getError() }),
    dispose: () => { b.renderer.dispose(); b.renderer.forceContextLoss(); },
  };
}
function setupMesh(n, moving) {
  const b = baseThree(n);
  const mats = b.colors.map(c => new THREE.MeshLambertMaterial({ color: c }));
  const meshes = [], rot = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const p = place(i, n), m = new THREE.Mesh(b.geoms[p.geom], mats[p.mat]);
    m.position.set(p.x, 0, p.z); m.rotation.y = p.rot; rot[i] = p.rot;
    b.scene.add(m); meshes.push(m);
  }
  return wrapThree(b, moving ? t => {
    for (let i = 0; i < n; i++) {
      const m = meshes[i];
      m.position.y = 0.4 * Math.sin(t * 2 + i * 0.37); m.rotation.y = rot[i] + t;
    }
  } : null);
}
function setupInstanced(n, moving) {
  const b = baseThree(n);
  const mat = new THREE.MeshLambertMaterial();
  const items = [[], []];
  for (let i = 0; i < n; i++) { const p = place(i, n); items[p.geom].push({ i, p }); }
  const o = new THREE.Object3D();
  const insts = items.map((list, g) => {
    const im = new THREE.InstancedMesh(b.geoms[g], mat, list.length);
    list.forEach((e, k) => {
      o.position.set(e.p.x, 0, e.p.z); o.rotation.set(0, e.p.rot, 0); o.updateMatrix();
      im.setMatrixAt(k, o.matrix); im.setColorAt(k, b.colors[e.p.mat]);
    });
    if (moving) im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    b.scene.add(im); return im;
  });
  return wrapThree(b, moving ? t => {
    for (let g = 0; g < 2; g++) {
      const list = items[g], a = insts[g].instanceMatrix.array;
      for (let k = 0; k < list.length; k++) {
        const e = list[k], r = e.p.rot + t, c = Math.cos(r), s = Math.sin(r), q = k * 16;
        a[q] = c; a[q + 2] = -s; a[q + 8] = s; a[q + 10] = c;
        a[q + 13] = 0.4 * Math.sin(t * 2 + e.i * 0.37);
      }
      insts[g].instanceMatrix.needsUpdate = true;
    }
  } : null);
}
function setupBatched(n, moving) {
  const b = baseThree(n);
  const mat = new THREE.MeshLambertMaterial();
  const vc = b.geoms.reduce((a, g) => a + g.attributes.position.count, 0);
  const ic = b.geoms.reduce((a, g) => a + g.index.count, 0);
  const batch = new THREE.BatchedMesh(n, vc, ic, mat);
  batch.sortObjects = false;
  const gids = b.geoms.map(g => batch.addGeometry(g));
  const o = new THREE.Object3D(), ids = [], places = [];
  for (let i = 0; i < n; i++) {
    const p = place(i, n), id = batch.addInstance(gids[p.geom]);
    o.position.set(p.x, 0, p.z); o.rotation.set(0, p.rot, 0); o.updateMatrix();
    batch.setMatrixAt(id, o.matrix); batch.setColorAt(id, b.colors[p.mat]);
    ids.push(id); places.push(p);
  }
  b.scene.add(batch);
  const m = new THREE.Matrix4();
  return wrapThree(b, moving ? t => {
    for (let i = 0; i < n; i++) {
      const p = places[i];
      m.makeRotationY(p.rot + t);
      m.elements[12] = p.x; m.elements[13] = 0.4 * Math.sin(t * 2 + i * 0.37); m.elements[14] = p.z;
      batch.setMatrixAt(ids[i], m);
    }
  } : null);
}
window.benchRun = async (engine, n, moving, frames) => {
  teardown();
  cur = engine === 'cherry' ? await setupCherry(n, moving)
    : engine === 'mesh' ? setupMesh(n, moving)
    : engine === 'instanced' ? setupInstanced(n, moving) : setupBatched(n, moving);
  const px = new Uint8Array(4), gl = cur.gl;
  const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  for (let i = 0; i < 3; i++) cur.step();
  sync();
  const t = performance.now();
  for (let i = 0; i < frames; i++) cur.step();
  sync();
  const ms = (performance.now() - t) / frames;
  // CPU-only cost of the same frames: submission without the GPU sync.
  const t2 = performance.now();
  for (let i = 0; i < frames; i++) cur.step();
  const cpu = (performance.now() - t2) / frames;
  sync();
  return { ms, cpu, ...cur.info() };
};
window.benchShot = () => cur.canvas.toDataURL('image/png').slice(22);
window.benchReady = true;
</script></body></html>`;

const mime = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm' };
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
const profile = `${TMP}/chrome-crowd-${process.pid}`;
await new Promise(r => server.listen(hp, '127.0.0.1', r));
const chrome = spawn('google-chrome-stable', ['--headless=new', '--use-angle=gl', '--no-sandbox',
  '--disable-dev-shm-usage', `--remote-debugging-port=${cp}`, `--user-data-dir=${profile}`,
  '--window-size=1100,600', 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore'] });
let ws, closed = false;
const cleanup = async () => {
  if (closed) return;
  closed = true;
  try { ws?.close(); } catch {}
  server.close();
  const gone = new Promise(r => chrome.once('exit', r));
  chrome.kill('SIGTERM');
  await Promise.race([gone, sleep(3000)]);
  await sleep(300);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
};
process.on('exit', () => chrome.kill('SIGTERM'));
try {
  let target = null;
  for (let i = 0; i < 100 && !target; i++) {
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
  for (let i = 0; i < 100; i++) { if (await evalJS('window.benchReady === true')) break; await sleep(100); }
  const loadavg = () => +fs.readFileSync('/proc/loadavg', 'utf8').split(' ')[0];
  const median = a => { const s = [...a].sort((x, y) => x - y);
    return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
  const results = [];
  for (const n of COUNTS) for (const moving of [false, true]) {
    const acc = Object.fromEntries(ENGINES.map(e => [e, { loads: [], cpu: [] }]));
    for (let r = 0; r < ROUNDS; r++) {
      const order = r % 2 === 0 ? ENGINES : [...ENGINES].reverse();
      for (const e of order) {
        const frames = e === 'mesh' ? (n > 20000 ? 3 : 8) : (n > 20000 ? 10 : 20);
        const out = await evalJS(`window.benchRun(${JSON.stringify(e)}, ${n}, ${moving}, ${frames})`);
        if (out.glError !== 0) throw new Error(`${e} ${n} GL error ${out.glError}`);
        const a = acc[e];
        a.loads.push(+out.ms.toFixed(3)); a.cpu.push(+out.cpu.toFixed(3));
        a.draws = out.draws; a.triangles = out.triangles; a.visible = out.visible;
        if (SHOTS && r === 0) {
          fs.writeFileSync(path.join(SHOTS, `${e}-${n}-${moving ? 'moving' : 'static'}.png`),
            Buffer.from(await evalJS('window.benchShot()'), 'base64'));
        }
      }
    }
    for (const a of Object.values(acc)) { a.ms = +median(a.loads).toFixed(3); a.cpuMs = +median(a.cpu).toFixed(3); }
    const row = { count: n, moving, loadavg: loadavg(), engines: acc };
    results.push(row);
    if (!flag('--json')) {
      console.log(`${n} ${moving ? 'moving' : 'static'} (loadavg ${row.loadavg})`);
      for (const [e, a] of Object.entries(acc)) {
        console.log(`  ${e.padEnd(9)} ${String(a.ms).padStart(8)} ms  cpu ${String(a.cpuMs).padStart(7)}  draws ${a.draws}`
          + `${a.triangles ? ' tris ' + a.triangles : ''}${a.visible ? ' visible ' + a.visible : ''}  [${a.loads.join(', ')}]`);
      }
    }
  }
  if (errors.length) throw new Error('page errors: ' + errors.slice(0, 3).join(' | '));
  if (flag('--json')) console.log(JSON.stringify(results));
} catch (e) { console.error('bench-crowd:', e.stack || e); process.exitCode = 1; }
await cleanup();
process.exit();
