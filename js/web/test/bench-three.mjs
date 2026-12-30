// Frame-time comparison of the cherry3d web runtime against three.js r188.
// Both engines render the same GLB with the same HDR environment, camera,
// light and shadows. Batches alternate C/T each round, each batch ends with a
// single 1x1 readPixels sync, and 5 per-round loads are published for each engine.
//
// Usage:
//   node js/web/test/bench-three.mjs --three <three-dir> --loader-dir <addons-dir> \
//     [--repo .] [--env films/showcase/assets/studio_small_09_1k.hdr] \
//     [--frames 20] [--rounds 5] [--json]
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
const LOADER_DIR = path.resolve(arg('--loader-dir', ''));
const ENV = arg('--env', 'films/showcase/assets/studio_small_09_1k.hdr');
const FRAMES = Number(arg('--frames', '20'));
const ROUNDS = Number(arg('--rounds', '5'));
const MODELS = ['films/showcase/assets/DamagedHelmet.glb', 'films/showcase/assets/Fox.glb'];
if (!THREE_DIR || !LOADER_DIR || !fs.existsSync(path.join(THREE_DIR, 'three.module.js'))
  || !fs.existsSync(path.join(LOADER_DIR, 'loaders', 'GLTFLoader.js'))) {
  console.error('bench-three: pass --three <three dir> and --loader-dir <three/addons dir>');
  process.exit(2);
}

const PAGE = `<!doctype html><html><head><meta charset="utf-8">
<style>canvas{width:512px;height:512px;display:block}</style>
<script type="importmap">{"imports":{"three":"/three/three.module.js"}}</script>
</head><body><canvas id="cc" width="512" height="512"></canvas>
<canvas id="tc" width="512" height="512"></canvas>
<script type="module">
import * as THREE from 'three';
import { GLTFLoader } from '/addons/loaders/GLTFLoader.js';
import { HDRLoader } from '/addons/loaders/HDRLoader.js';
import { mount } from '/repo/js/web/index.js';
window.benchSetup = async (url, envUrl) => {
  if (window.cb) { window.cb.dispose(); window.cb = null; }
  if (window.tr) { window.tr.dispose(); window.tr = null; }
  const cc = document.getElementById('cc');
  window.cb = await mount(cc, '/repo/js/web/dist/cherry3d-web.wasm', url, envUrl);
  window.cb.pause();
  const m = window.cb.exports.memory.buffer, s = window.cb.state;
  const sf = new Float32Array(m, s.sf, 12288);
  sf[0]=0;sf[1]=0;sf[3]=0.55;sf[4]=0.30;sf[5]=4.5;sf[6]=0;sf[7]=0;sf[8]=0;
  sf[9]=0.9;sf[10]=0.1;sf[11]=100;sf[12]=1;
  sf[13]=0.14;sf[14]=0.15;sf[15]=0.18;sf[16]=0.25;sf[17]=0.45;sf[18]=0.85;
  sf[19]=1;sf[20]=1;sf[21]=1;sf[22]=0.05;sf[23]=0.06;sf[24]=0.09;sf[29]=1;
  window.cb.frame(0);
  const c = document.getElementById('tc');
  const renderer = new THREE.WebGLRenderer({ canvas: c, antialias: false, alpha: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1); renderer.setSize(512, 512, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping; renderer.toneMappingExposure = 1;
  renderer.setClearColor(new THREE.Color().setRGB(0.05, 0.06, 0.09, THREE.SRGBColorSpace), 1);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(0.9 * 180 / Math.PI, 1, 0.1, 100);
  const cp = Math.cos(0.30);
  cam.position.set(4.5 * cp * Math.sin(0.55), 4.5 * Math.sin(0.30), 4.5 * cp * Math.cos(0.55));
  cam.lookAt(0, 0, 0);
  if (envUrl) {
    const hdr = await new HDRLoader().loadAsync(envUrl);
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromEquirectangular(hdr).texture;
    scene.environmentIntensity = 1; hdr.dispose(); pmrem.dispose();
  }
  const light = new THREE.DirectionalLight();
  light.color.setRGB(1, 1, 1, THREE.LinearSRGBColorSpace); light.intensity = 1;
  light.position.set(0.25, 0.45, 0.85).normalize().multiplyScalar(10); scene.add(light);
  const gltf = await new GLTFLoader().loadAsync(url);
  gltf.scene.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  const ld = new THREE.Vector3(0.25, 0.45, 0.85).normalize();
  const bs = new THREE.Box3().setFromObject(gltf.scene).getBoundingSphere(new THREE.Sphere());
  const r = bs.radius || 1, dist = r * 2.5 + 0.5, ext = r * 1.15 + 0.05;
  light.position.copy(bs.center).addScaledVector(ld, dist);
  light.target.position.copy(bs.center); scene.add(light.target);
  light.castShadow = true; light.shadow.mapSize.set(1024, 1024); light.shadow.bias = -0.0015;
  const sc = light.shadow.camera;
  sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext;
  sc.near = Math.max(dist - r * 1.6, 0.01); sc.far = dist + r * 1.6 + 0.1; sc.updateProjectionMatrix();
  scene.add(gltf.scene);
  const mixer = gltf.animations && gltf.animations.length ? new THREE.AnimationMixer(gltf.scene) : null;
  if (mixer) mixer.clipAction(gltf.animations[0]).play();
  renderer.render(scene, cam);
  window.bench = { renderer, scene, cam, mixer, ccGl: cc.getContext('webgl2'), tcGl: c.getContext('webgl2') };
  return true;
};
window.benchBatch = (which, n, t0, dt) => {
  const b = window.bench, t = performance.now();
  let gl;
  if (which === 'cherry') {
    gl = b.ccGl;
    for (let i = 0; i < n; i++) window.cb.frame(t0 + i * dt);
  } else {
    gl = b.tcGl;
    for (let i = 0; i < n; i++) {
      if (b.mixer) b.mixer.setTime(t0 + i * dt);
      b.renderer.render(b.scene, b.cam);
    }
  }
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, window.px4 || (window.px4 = new Uint8Array(4)));
  return (performance.now() - t) / n;
};
</script></body></html>`;

const mime = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary', '.hdr': 'application/octet-stream' };
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  if (url === '/' || url === '/bench.html') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(PAGE); return; }
  let p, root;
  if (url.startsWith('/three/')) { root = THREE_DIR; p = path.join(THREE_DIR, url.slice(7)); }
  else if (url.startsWith('/addons/')) { root = LOADER_DIR; p = path.join(LOADER_DIR, url.slice(8)); }
  else if (url.startsWith('/repo/')) { root = REPO; p = path.join(REPO, url.slice(6)); }
  else { res.writeHead(404); res.end('not found'); return; }
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'Content-Type': mime[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});
const freePort = () => new Promise(r => {
  const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); });
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const hp = await freePort(), cp = await freePort(), profile = `${process.env.TMPDIR || '/tmp'}/chrome-bench-${process.pid}`;
await new Promise(r => server.listen(hp, '127.0.0.1', r));
const chrome = spawn('google-chrome-stable', ['--headless=new', '--use-angle=gl', '--no-sandbox',
  '--disable-dev-shm-usage', `--remote-debugging-port=${cp}`, `--user-data-dir=${profile}`,
  '--window-size=1100,600', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const cleanup = () => {
  try { ws?.close(); } catch {}
  chrome.kill('SIGTERM'); server.close();
  setTimeout(() => { try { fs.rmSync(profile, { recursive: true, force: true }); } catch {} }, 200);
};
process.on('exit', cleanup);
let ws;
try {
  let target = null;
  for (let i = 0; i < 60 && !target; i++) {
    try { const l = await (await fetch(`http://127.0.0.1:${cp}/json/list`)).json(); target = l.find(t => t.type === 'page'); } catch {}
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
    const id = ++seq; pending.set(id, { r, j }); ws.send(JSON.stringify({ id, method, params }));
  });
  const evalJS = async expr => {
    const r = await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  await cdp('Page.enable'); await cdp('Runtime.enable');
  const base = `http://127.0.0.1:${hp}`;
  await cdp('Page.navigate', { url: `${base}/bench.html` });
  for (let i = 0; i < 40; i++) {
    if (await evalJS(`typeof window.benchSetup === 'function'`)) break;
    await sleep(100);
  }
  const rows = [];
  for (const model of MODELS) {
    const url = `${base}/repo/${model}`, envUrl = ENV ? `${base}/repo/${ENV}` : '';
    await evalJS(`window.benchSetup(${JSON.stringify(url)},${JSON.stringify(envUrl)})`);
    for (const which of ['cherry', 'three'])
      await evalJS(`window.benchBatch(${JSON.stringify(which)}, 8, 0, 1/60)`);
    const loads = { cherry: [], three: [] };
    for (let r = 0; r < ROUNDS; r++) {
      const order = r % 2 === 0 ? ['cherry', 'three'] : ['three', 'cherry'];
      for (const which of order) {
        const ms = await evalJS(`window.benchBatch(${JSON.stringify(which)}, ${FRAMES}, ${r * 0.37}, 1/60)`);
        loads[which].push(ms);
      }
    }
    const stat = a => {
      const s = [...a].sort((x, y) => x - y);
      const med = s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
      return { loads: a.map(v => +v.toFixed(3)), median: +med.toFixed(3),
        mean: +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(3) };
    };
    const c = stat(loads.cherry), t = stat(loads.three);
    rows.push({ model: path.basename(model), frames: FRAMES, rounds: ROUNDS,
      cherry: c, three: t, ratio: +(t.median / c.median).toFixed(2) });
  }
  if (errors.length) console.error('page errors:', errors.slice(0, 3));
  if (flag('--json')) console.log(JSON.stringify(rows));
  else {
    console.log(`frames/batch=${FRAMES} rounds=${ROUNDS} sync=readPixels(1x1)/batch env=${ENV}`);
    console.log('model              engine   median ms/f  mean ms/f  loads (5)');
    for (const r of rows) for (const which of ['cherry', 'three']) {
      const s = r[which];
      console.log(`${r.model.padEnd(18)} ${which.padEnd(7)} ${s.median.toFixed(3).padStart(10)} ${s.mean.toFixed(3).padStart(10)}  ${s.loads.join(', ')}`);
    }
    for (const r of rows) console.log(`${r.model}: three/cherry median ratio ${r.ratio}x`);
  }
} catch (e) { console.error('bench-three:', e.stack || e); process.exitCode = 1; }
cleanup();
