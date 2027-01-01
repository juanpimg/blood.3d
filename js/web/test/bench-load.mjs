// Load-plus-first-frame benchmark of the cherry3d web runtime against
// three.js r188 on GLB assets with Draco, KTX2 and PNG textures.
//
// Both engines are measured alike: the clock starts right before the load call
// (engine modules already imported, renderer not yet created) and stops after
// the first complete frame has been read back. Three states:
//   cold  new Chrome, new profile and empty Mesa shader cache for every load
//   warm  new document per load; HTTP and shader caches primed
//   page  same document, decoders and renderer persist between loads
// Every run is published, together with loadavg, the GPU, the texture uploads
// of each engine, a hash of the frame and an optional phase timeline.
//
// Usage: node bench-load.mjs --repo <root> --three <three@0.188.0> --assets <dir>
//   [--states cold,warm,page] [--runs 10] [--models a.glb,b.glb] [--out f.json]
//   [--timeline] [--memory] [--engines cherry,three] [--base <root>] [--frames <dir>]
//   [--net <kbps>] simulates a shared 4G link (bandwidth + 20 ms RTT) on every
//   resource, including the engine's own JS and wasm.
// --base adds the engine `base`: the runtime built in another checkout, so a
// change is compared with what it replaces within the same alternation.
// --frames writes the RGBA pixels of each engine's last frame.
// Both engines must upload the same GPU format: three.js r188 skips ASTC and
// ETC2 on desktop Linux, so ASTC, ETC2 and ETC1 are hidden from both pages and
// every KTX2 image transcodes to BC7 (including sRGB). --native-format leaves
// each engine its own choice.
// --memory samples the PSS of the whole Chrome process tree during each load;
// it perturbs timings, so use it in a separate run.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';

const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const k = process.argv[i].replace(/^--/, '');
  if (['timeline', 'memory', 'native-format'].includes(k)) args[k] = true;
  else args[k] = process.argv[++i];
}
const REPO = path.resolve(args.repo || '.');
const THREE = path.resolve(args.three);
const ASSETS = path.resolve(args.assets);
const TMP = process.env.CHERRY3D_TMP || process.env.TMPDIR || '/tmp';
const BASE = args.base && path.resolve(args.base);
const RUNS = +(args.runs || 10);
// Simulated 4G bandwidth in kbit/s (0 = localhost, no throttle).
const NET = +(args.net || 0);
let netFree = 0;
const STATES = (args.states || 'cold,warm,page').split(',');
const ENGINES = (args.engines || (BASE ? 'cherry,base,three' : 'cherry,three')).split(',');
const MODELS = (args.models ||
  'Avocado-Draco.glb,CarConcept-Draco-KTX2.glb,FlightHelmet-KTX2.glb').split(',');

// Installed before any engine code: timestamps the platform calls both engines
// make, so their timelines are built by the same probes.
const PROBE = `
window.log = []; window.uploads = []; window.t0 = 0; window.polls = 0; window.pollMs = 0;
const at = () => +(performance.now() - window.t0).toFixed(2);
const mark = (kind, info, start) => window.log.push([start ?? at(), at(), kind, info || '']);
const wrap = (obj, name, kind, info) => {
  const f = obj[name];
  obj[name] = function (...a) {
    const s = at(), r = f.apply(this, a);
    const i = info ? info(...a) : '';
    if (r && typeof r.then === 'function') r.then(() => mark(kind, i, s), () => mark(kind, i, s));
    else mark(kind, i, s);
    return r;
  };
};
const G = WebGL2RenderingContext.prototype;
const COMPLETION_STATUS_KHR = 0x91B1;
if (MATCH_FORMAT) {
  const extension = G.getExtension;
  G.getExtension = function (n) {
    return n === 'WEBGL_compressed_texture_astc' || n === 'WEBGL_compressed_texture_etc'
      || n === 'WEBGL_compressed_texture_etc1'
      ? null : extension.call(this, n);
  };
}
const getProgramParameter = G.getProgramParameter;
G.getProgramParameter = function (p, name) {
  if (name !== COMPLETION_STATUS_KHR) return getProgramParameter.call(this, p, name);
  const s = at(), r = getProgramParameter.call(this, p, name);
  window.polls++; window.pollMs += at() - s;
  return r;
};
for (const n of ['compileShader', 'linkProgram', 'getProgramParameter', 'getShaderParameter',
  'generateMipmap', 'readPixels', 'bufferData', 'texImage2D', 'texSubImage2D', 'texStorage2D',
  'compressedTexImage2D', 'compressedTexSubImage2D', 'getUniformLocation', 'drawElements',
  'drawElementsInstanced']) wrap(G, n, n);
for (const [n, pick] of [['compressedTexImage2D', a => [a[2], a[3], a[4], a[1]]],
  ['compressedTexSubImage2D', a => [a[6], a[4], a[5], a[1]]]]) {
  const f = G[n];
  G[n] = function (...a) { window.uploads.push(pick(a)); return f.apply(this, a); };
}
wrap(window, 'createImageBitmap', 'createImageBitmap', b => String(b.size || ''));
wrap(OffscreenCanvasRenderingContext2D.prototype, 'getImageData', 'getImageData');
const proxy = (exports, tag) => {
  const out = {};
  for (const [k, v] of Object.entries(exports)) {
    out[k] = typeof v !== 'function' || /alloc|free|memory/.test(k) ? v : (...a) => {
      const s = at(), r = v(...a); mark('wasm', k + (tag ? ' ' + a[0] : ''), s); return r;
    };
  }
  return out;
};
const instantiate = WebAssembly.instantiate;
WebAssembly.instantiate = async (src, imports) => {
  if (imports?.env?.sdk_codec) {
    const codec = imports.env.sdk_codec;
    imports.env.sdk_codec = function (op, input, length, output, capacity, aux) {
      const s = at(), r = codec(op, input, length, output, capacity, aux);
      mark('codec', op + ' ' + length + ' ' + aux + ' -> ' + r, s);
      return r;
    };
  }
  const s = at(), r = await instantiate(src, imports);
  mark('instantiate', String(src.byteLength || ''), s);
  if (!r.instance) return r;
  return { module: r.module, instance: { exports: proxy(r.instance.exports, !!r.instance.exports.c3d_decode) } };
};
let workers = 0;
window.Worker = class extends Worker {
  constructor(...a) {
    super(...a);
    this.id = workers++; this.sent = [];
    mark('worker', this.id);
    this.addEventListener('message', e => {
      const q = this.sent.shift();
      if (q) mark('task', 'w' + this.id + ' ' + (q[2] || '') + ' ' + q[1], q[0]);
    });
  }
  postMessage(m, t) {
    const size = m && (m.buf?.byteLength || m.buffers?.[0]?.byteLength || m.buffer?.byteLength) || 0;
    if (size) this.sent.push([at(), size, m.op === 1 ? 'draco' : m.op === 2 ? 'ktx2'
      : (m.type || '').replace(/^/, '')]);
    super.postMessage(m, t);
  }
  terminate() { const s = at(), r = super.terminate(); mark('terminate', 'w' + this.id, s); return r; }
};
window.gpu = gl => {
  const d = gl.getExtension('WEBGL_debug_renderer_info');
  return gl.getParameter(d ? d.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
};
window.hash = async gl => {
  const px = new Uint8Array(512 * 512 * 4);
  gl.readPixels(0, 0, 512, 512, gl.RGBA, gl.UNSIGNED_BYTE, px);
  window.frame = () => { let s = ''; for (let i = 0; i < px.length; i += 8192) s += String.fromCharCode(...px.subarray(i, i + 8192)); return btoa(s); };
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', px));
  return Array.from(h.subarray(0, 8), b => b.toString(16).padStart(2, '0')).join('');
};
window.result = async (gl, timeline, extra) => {
  const total = at();
  const resources = performance.getEntriesByType('resource')
    .filter(e => e.startTime >= window.t0)
    .map(e => [+(e.startTime - window.t0).toFixed(2), +(e.responseEnd - window.t0).toFixed(2), 'fetch',
      e.name.split('/').slice(-1)[0]]);
  const events = timeline ? [...window.log, ...resources].sort((a, b) => a[0] - b[0]) : undefined;
  const uploads = window.uploads.slice();
  return { total, gpu: window.gpu(gl), uploads, events, polls: window.polls,
    pollMs: +window.pollMs.toFixed(2), hash: await window.hash(gl),
    workers, cores: navigator.hardwareConcurrency, ...extra };
};
window.begin = () => {
  window.log = []; window.uploads = []; window.polls = 0; window.pollMs = 0;
  performance.clearResourceTimings();
  window.t0 = performance.now();
};`;

const HEAD = `<!doctype html><html><head><meta charset="utf-8">
<style>canvas{width:512px;height:512px;display:block}</style>
<script type="importmap">{"imports":{"three":"/three/build/three.module.js"}}</script>
<script>const MATCH_FORMAT = ${!args['native-format']};${PROBE}</script></head><body><canvas width="512" height="512"></canvas>`;

const cherryPage = root => `${HEAD}<script type="module">
import { mount } from '${root}js/web/index.js';
const c = document.querySelector('canvas');
let bridge;
window.load = async (url, params, timeline) => {
  if (bridge) bridge.dispose();
  begin();
  bridge = await mount(c, '${root}js/web/dist/cherry3d-web.wasm', url);
  mark('mounted');
  bridge.pause();
  bridge.frame(0);
  const gl = c.getContext('webgl2');
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  const m = bridge.exports.memory.buffer, sf = new Float32Array(m, bridge.state.sf, 26);
  return result(gl, timeline, { mem: m.byteLength, err: gl.getError(), params: Array.from(sf) });
};
window.ready = true;
</script></body></html>`;

const PAGE_THREE = `${HEAD}<script type="module">
import * as THREE from 'three';
import { GLTFLoader } from '/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from '/addons/loaders/DRACOLoader.js';
import { KTX2Loader } from '/addons/loaders/KTX2Loader.js';
const c = document.querySelector('canvas');
let renderer, loader, last;
window.load = async (url, sf, timeline) => {
  if (last) last.traverse(o => {
    if (!o.isMesh) return;
    o.geometry.dispose();
    for (const v of Object.values(o.material)) if (v && v.isTexture) v.dispose();
    o.material.dispose();
  });
  begin();
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ canvas: c, antialias: false, alpha: false, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1); renderer.setSize(512, 512, false);
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
    const draco = new DRACOLoader().setDecoderPath('/addons/libs/draco/gltf/');
    const ktx2 = new KTX2Loader().setTranscoderPath('/addons/libs/basis/').detectSupport(renderer);
    loader = new GLTFLoader().setDRACOLoader(draco).setKTX2Loader(ktx2);
  }
  renderer.setClearColor(new THREE.Color().setRGB(sf[22], sf[23], sf[24], THREE.SRGBColorSpace), 1);
  const scene = new THREE.Scene();
  const [yaw, pitch, dist, tx, ty, tz, fov, near, far] = sf.slice(3, 12);
  const cp = Math.cos(pitch);
  const cam = new THREE.PerspectiveCamera(fov * 180 / Math.PI, 1, near, far);
  cam.position.set(tx + dist * cp * Math.sin(yaw), ty + dist * Math.sin(pitch), tz + dist * cp * Math.cos(yaw));
  cam.lookAt(tx, ty, tz);
  const h = new THREE.HemisphereLight();
  h.color.setRGB(sf[13] * 1.25, sf[14] * 1.25, sf[15] * 1.25, THREE.LinearSRGBColorSpace);
  h.groundColor.setRGB(sf[13] * 0.45, sf[14] * 0.45, sf[15] * 0.45, THREE.LinearSRGBColorSpace);
  h.intensity = Math.PI; scene.add(h);
  const d = new THREE.DirectionalLight();
  d.color.setRGB(sf[19], sf[20], sf[21], THREE.LinearSRGBColorSpace); d.intensity = 1;
  const ld = new THREE.Vector3(sf[16], sf[17], sf[18]).normalize();
  const gltf = await loader.loadAsync(url);
  mark('mounted');
  last = gltf.scene;
  gltf.scene.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  const bs = new THREE.Box3().setFromObject(gltf.scene).getBoundingSphere(new THREE.Sphere());
  const r = bs.radius || 1, far2 = r * 2.5 + 0.5, ext = r * 1.15 + 0.05;
  d.position.copy(bs.center).addScaledVector(ld, far2);
  d.target.position.copy(bs.center); scene.add(d, d.target);
  d.castShadow = true; d.shadow.mapSize.set(1024, 1024); d.shadow.bias = -0.0015;
  const s = d.shadow.camera;
  s.left = -ext; s.right = ext; s.top = ext; s.bottom = -ext;
  s.near = Math.max(far2 - r * 1.6, 0.01); s.far = far2 + r * 1.6 + 0.1; s.updateProjectionMatrix();
  scene.add(gltf.scene);
  renderer.render(scene, cam);
  const gl = renderer.getContext();
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  return result(gl, timeline, { err: gl.getError() });
};
window.ready = true;
</script></body></html>`;

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  const page = { '/cherry.html': cherryPage('/repo/'), '/base.html': cherryPage('/base/'), '/three.html': PAGE_THREE }[url];
  if (page) { res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' }); res.end(page); return; }
  const roots = { '/repo/': REPO, '/base/': BASE || REPO, '/assets/': ASSETS, '/three/': THREE, '/addons/': path.join(THREE, 'examples/jsm') };
  const prefix = Object.keys(roots).find(k => url.startsWith(k));
  const file = prefix && path.join(roots[prefix], url.slice(prefix.length));
  if (!file || !file.startsWith(roots[prefix]) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); res.end('not found'); return;
  }
  const size = fs.statSync(file).size;
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
    'Content-Length': size, 'Cache-Control': 'max-age=86400' });
  if (!NET) { fs.createReadStream(file).pipe(res); return }
  // Shared token bucket: total bandwidth = NET kbit/s across all connections,
  // with a 20 ms first-byte delay (one origin, one 4G link).
  const chunk = 32768, bytesPerMs = NET * 1000 / 8 / 1000;
  const fd = fs.openSync(file, 'r'), buf = Buffer.alloc(chunk);
  const step = at => {
    if (res.destroyed) { fs.closeSync(fd); return }
    const n = fs.readSync(fd, buf, 0, Math.min(chunk, size - at), at);
    if (!n) { fs.closeSync(fd); res.end(); return }
    const now = performance.now();
    netFree = Math.max(now, netFree) + n / bytesPerMs;
    setTimeout(() => {
      if (!res.destroyed) {
        res.write(Buffer.from(buf.subarray(0, n)));
        if (at + n >= size) { fs.closeSync(fd); res.end() }
        else step(at + n);
      } else fs.closeSync(fd);
    }, Math.max(1, netFree - now));
  };
  setTimeout(() => step(0), 20);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const freePort = () => new Promise(r => {
  const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); });
});
const live = new Set();
process.on('exit', () => { for (const c of live) c.kill('SIGKILL'); });

// A process and its descendants.
function tree(root) {
  const all = [], todo = [root];
  while (todo.length) {
    const pid = todo.pop();
    all.push(pid);
    try {
      for (const t of fs.readdirSync(`/proc/${pid}/task`)) {
        todo.push(...fs.readFileSync(`/proc/${pid}/task/${t}/children`, 'utf8').split(' ').filter(Boolean));
      }
    } catch {}
  }
  return all;
}

// Proportional set size of the tree, in KiB.
const pss = root => tree(root).reduce((sum, pid) => {
  try { return sum + +/^Pss:\s+(\d+)/m.exec(fs.readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8'))[1]; }
  catch { return sum; }
}, 0);

// GPU buffers held by the tree, in KiB, from the DRM fdinfo of each client
// (shared memory: PSS does not see it on an integrated GPU).
function graphics(root) {
  const clients = new Map();
  for (const pid of tree(root)) {
    try {
      for (const fd of fs.readdirSync(`/proc/${pid}/fdinfo`)) {
        let info;
        try { info = fs.readFileSync(`/proc/${pid}/fdinfo/${fd}`, 'utf8'); } catch { continue; }
        const id = /^drm-client-id:\s+(\d+)/m.exec(info);
        if (!id) continue;
        let size = 0;
        for (const m of info.matchAll(/^drm-total-[^:]+:\s+(\d+)(?: (KiB|MiB))?/gm)) {
          size += +m[1] * (m[2] === 'MiB' ? 1024 : m[2] ? 1 : 1 / 1024);
        }
        clients.set(id[1], size);
      }
    } catch {}
  }
  return [...clients.values()].reduce((a, b) => a + b, 0);
}

async function launch() {
  fs.mkdirSync(TMP, { recursive: true });
  const dir = fs.mkdtempSync(path.join(TMP, 'bench-load-'));
  const port = await freePort();
  const chrome = spawn('google-chrome-stable', ['--headless=new', '--use-angle=gl', '--no-sandbox',
    '--disable-dev-shm-usage', '--window-size=700,700', `--remote-debugging-port=${port}`,
    `--user-data-dir=${dir}/profile`, 'about:blank'],
    { stdio: 'ignore', env: { ...process.env, MESA_SHADER_CACHE_DIR: `${dir}/mesa`, TMPDIR: dir } });
  live.add(chrome);
  const exited = new Promise(r => chrome.once('exit', r));
  let target = null;
  for (let i = 0; i < 100 && !target; i++) {
    try { target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === 'page'); } catch {}
    if (!target) await sleep(100);
  }
  if (!target) throw new Error('Chrome CDP did not start');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let seq = 0; const pending = new Map(), errors = [];
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { r, j } = pending.get(m.id); pending.delete(m.id);
      m.error ? j(new Error(JSON.stringify(m.error))) : r(m.result);
    } else if (m.method === 'Runtime.exceptionThrown') {
      errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    }
  };
  const cdp = (method, params = {}) => new Promise((r, j) => {
    const id = ++seq; pending.set(id, { r, j }); ws.send(JSON.stringify({ id, method, params }));
  });
  const evalJS = async expression => {
    const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  await cdp('Page.enable'); await cdp('Runtime.enable');
  let n = 0;
  const open = async engine => {
    await cdp('Page.navigate', { url: `${base}/${engine}.html?n=${++n}` });
    for (let i = 0; i < 200; i++) {
      if (await evalJS(`location.search === '?n=${n}' && window.ready === true`).catch(() => false)) return;
      await sleep(25);
    }
    throw new Error(`page ${engine} not ready: ${errors.join(' | ')}`);
  };
  const load = async (model, params, timeline) => evalJS(
    `window.load(${JSON.stringify(`${base}/assets/${model}`)}, ${JSON.stringify(params)}, ${!!timeline})`);
  const run = async (model, params, timeline) => {
    if (!args.memory) return load(model, params, timeline);
    const before = pss(chrome.pid);
    let peak = before;
    const timer = setInterval(() => { peak = Math.max(peak, pss(chrome.pid)); }, 20);
    try {
      const r = await load(model, params, timeline);
      const after = pss(chrome.pid);
      const MiB = k => Math.round(k / 1024);
      return { ...r, pss: { before: MiB(before), peak: MiB(Math.max(peak, after)), after: MiB(after),
        gpu: MiB(graphics(chrome.pid)) } };
    } finally { clearInterval(timer); }
  };
  const close = async () => {
    try { ws.close(); } catch {}
    chrome.kill('SIGTERM');
    await Promise.race([exited, sleep(3000).then(() => chrome.kill('SIGKILL'))]);
    await exited;
    live.delete(chrome);
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  };
  const frame = async () => Buffer.from(await evalJS('window.frame()'), 'base64');
  return { open, run, frame, close, errors };
}

const median = a => {
  const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
  return +(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2).toFixed(2);
};
const loadavg = () => fs.readFileSync('/proc/loadavg', 'utf8').split(' ').slice(0, 3).map(Number);
const out = { repo: REPO, base: BASE, matchFormat: !args['native-format'], runs: RUNS, netKbps: NET, date: new Date().toISOString(), results: {} };

for (const model of MODELS) {
  const seed = await launch();
  await seed.open('cherry');
  const params = (await seed.run(model, null, false)).params;
  await seed.close();
  for (const state of STATES) {
    const rows = Object.fromEntries(ENGINES.map(e => [e, []]));
    const sessions = {};
    if (state !== 'cold') {
      // `warm` shares one browser (and so one HTTP cache) across documents;
      // `page` needs a live document per engine.
      const shared = state === 'warm' ? await launch() : null;
      for (const e of ENGINES) {
        sessions[e] = shared || await launch();
        await sessions[e].open(e);
        await sessions[e].run(model, params, false);
      }
    }
    for (let i = 0; i < RUNS; i++) {
      const order = i % 2 ? [...ENGINES].reverse() : ENGINES;
      for (const e of order) {
        const s = state === 'cold' ? await launch() : sessions[e];
        if (state !== 'page') await s.open(e);
        const load = loadavg();
        const r = await s.run(model, params, args.timeline);
        delete r.params;
        rows[e].push({ ...r, loadavg: load });
        if (args.frames && i === RUNS - 1) {
          fs.mkdirSync(args.frames, { recursive: true });
          fs.writeFileSync(path.join(args.frames, `${model}.${state}.${e}.rgba`), await s.frame());
        }
        if (s.errors.length) throw new Error(`${e}: ${s.errors.join(' | ')}`);
        if (state === 'cold') await s.close();
      }
    }
    for (const s of new Set(Object.values(sessions))) await s.close();
    const summary = Object.fromEntries(ENGINES.map(e => [e, {
      median: median(rows[e].map(r => r.total)), runs: rows[e].map(r => r.total),
      loadavg: rows[e].map(r => r.loadavg[0]), hashes: [...new Set(rows[e].map(r => r.hash))],
      workers: rows[e][0].workers, gpu: rows[e][0].gpu, mem: rows[e][0].mem,
      pss: args.memory ? Object.fromEntries(['before', 'peak', 'after', 'gpu'].map(
        k => [k, median(rows[e].map(r => r.pss[k]))])) : undefined,
    }]));
    (out.results[model] ||= {})[state] = { summary, rows };
    for (const e of ENGINES) {
      const s = summary[e];
      console.log(model, state, e, 'median', s.median, 'runs', JSON.stringify(s.runs),
        'load', JSON.stringify(s.loadavg), 'hash', s.hashes.join(','), 'workers', s.workers,
        s.mem ? `mem ${s.mem}` : '', s.pss ? `pssMiB ${JSON.stringify(s.pss)}` : '');
    }
  }
}
out.cores = Object.values(out.results)[0][STATES[0]].rows[ENGINES[0]][0].cores;
console.log('gpu', Object.values(out.results)[0][STATES[0]].summary[ENGINES[0]].gpu);
if (args.out) fs.writeFileSync(args.out, JSON.stringify(out));
server.close();
