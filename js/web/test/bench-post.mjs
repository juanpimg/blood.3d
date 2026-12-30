// Frame-time comparison of the Blood-driven web post pipeline against
// three.js r188 EffectComposer passes on the same GLB/HDR scene (512x512).
// 5 rounds per scenario, alternating engine order, one 1x1 readPixels sync
// per batch on both engines, every load published with loadavg.
//
// Usage:
//   node js/web/test/bench-post.mjs --three <r188 dir> --addons <r188 addons dir> \
//     [--repo .] [--env films/showcase/assets/studio_small_09_1k.hdr] \
//     [--model films/showcase/assets/DamagedHelmet.glb] [--frames 10] [--rounds 5] [--json]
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
const ADDONS_DIR = path.resolve(arg('--addons', ''));
const MODEL = arg('--model', 'films/showcase/assets/DamagedHelmet.glb');
const ENV = arg('--env', 'films/showcase/assets/studio_small_09_1k.hdr');
const FRAMES = Number(arg('--frames', '10'));
const ROUNDS = Number(arg('--rounds', '5'));
if (!THREE_DIR || !ADDONS_DIR || !fs.existsSync(path.join(THREE_DIR, 'three.module.js'))
  || !fs.existsSync(path.join(ADDONS_DIR, 'postprocessing', 'EffectComposer.js'))) {
  console.error('bench-post: pass --three <r188 dir> and --addons <r188 addons dir>');
  process.exit(2);
}

const PAGE = `<!doctype html><html><head><meta charset="utf-8">
<style>canvas{width:512px;height:512px;display:block}</style>
<script>window.__err=[];addEventListener("error",e=>__err.push(String(e.message||e.error)));addEventListener("unhandledrejection",e=>__err.push(String(e.reason)));</script>
<script type="importmap">{"imports":{"three":"/three/three.module.js"}}</script>
</head><body><canvas id="cc" width="512" height="512"></canvas>
<canvas id="tc" width="512" height="512"></canvas>
<script type="module">
import * as THREE from 'three';
import { GLTFLoader } from '/addons/loaders/GLTFLoader.js';
import { HDRLoader } from '/addons/loaders/HDRLoader.js';
import { EffectComposer } from '/addons/postprocessing/EffectComposer.js';
import { RenderPass } from '/addons/postprocessing/RenderPass.js';
import { ShaderPass } from '/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from '/addons/postprocessing/UnrealBloomPass.js';
import { FXAAPass } from '/addons/postprocessing/FXAAPass.js';
import { BokehPass } from '/addons/postprocessing/BokehPass.js';
import { OutputPass } from '/addons/postprocessing/OutputPass.js';
import { Pass, FullScreenQuad } from '/addons/postprocessing/Pass.js';
import { CopyShader } from '/addons/shaders/CopyShader.js';
import { mount } from '/repo/js/web/index.js';

const W = 512, H = 512;
const F = { flags: 8230, tonemap: 8231, exp: 56, bloomT: 57, bloomS: 58,
  ssaoB: 59, ssaoI: 60, taaB: 61, dofF: 62, dofA: 63, dofR: 8240 };

const SSAO_SHADER = {
  uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, size: { value: new THREE.Vector2(W, H) },
    bias: { value: 0.01 }, intensity: { value: 0.75 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: \`
    precision highp float; uniform sampler2D tDiffuse, tDepth; uniform vec2 size;
    uniform float bias, intensity; varying vec2 vUv;
    void main() {
      vec2 texel = 1.0 / size;
      float cd = texture2D(tDepth, vUv).r;
      float occ = 0.0, n = 0.0;
      for (int dy = -2; dy <= 2; dy++) for (int dx = -2; dx <= 2; dx++) {
        if (dx == 0 && dy == 0) continue;
        vec2 q = vUv + vec2(float(dx), float(dy)) * texel;
        if (q.x >= 0.0 && q.y >= 0.0 && q.x <= 1.0 && q.y <= 1.0) {
          if (texture2D(tDepth, q).r < cd - bias) occ += 1.0;
          n += 1.0;
        }
      }
      float ao = clamp(1.0 - (n > 0.0 ? occ / n : 0.0) * intensity, 0.0, 1.0);
      gl_FragColor = vec4(texture2D(tDiffuse, vUv).rgb * ao, 1.0);
    }\`
};
const TAA_SHADER = {
  uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, tHistory: { value: null },
    invVP: { value: new THREE.Matrix4() }, prevVP: { value: new THREE.Matrix4() },
    blend: { value: 0.1 }, texel: { value: new THREE.Vector2(1 / W, 1 / H) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: \`
    precision highp float; uniform sampler2D tDiffuse, tDepth, tHistory;
    uniform mat4 invVP, prevVP; uniform float blend; uniform vec2 texel; varying vec2 vUv;
    void main() {
      vec3 cur = texture2D(tDiffuse, vUv).rgb;
      float z = texture2D(tDepth, vUv).r;
      vec4 ndc = vec4(vUv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0);
      vec4 wp = invVP * ndc; wp /= wp.w;
      vec4 pc = prevVP * wp; vec2 puv = pc.xy / pc.w * 0.5 + 0.5;
      vec3 hist = (puv.x < 0.0 || puv.x > 1.0 || puv.y < 0.0 || puv.y > 1.0 || pc.w <= 0.0)
        ? cur : texture2D(tHistory, puv).rgb;
      vec3 lo = cur, hi = cur;
      for (int dy = -1; dy <= 1; dy++) for (int dx = -1; dx <= 1; dx++) {
        vec3 s = texture2D(tDiffuse, vUv + vec2(float(dx), float(dy)) * texel).rgb;
        lo = min(lo, s); hi = max(hi, s);
      }
      hist = clamp(hist, lo, hi);
      gl_FragColor = vec4(cur * blend + hist * (1.0 - blend), 1.0);
    }\`
};
class HistoryPass extends Pass {
  constructor(rt) {
    super(); this.needsSwap = false; this.rt = rt;
    this.mat = new THREE.ShaderMaterial({ uniforms: { tDiffuse: { value: null } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'precision highp float; uniform sampler2D tDiffuse; varying vec2 vUv; void main(){ gl_FragColor = texture2D(tDiffuse, vUv); }' });
    this.quad = new FullScreenQuad(this.mat);
  }
  render(renderer, writeBuffer, readBuffer) {
    this.mat.uniforms.tDiffuse.value = readBuffer.texture;
    renderer.setRenderTarget(this.rt); this.quad.render(renderer); renderer.setRenderTarget(null);
  }
}

let S = null;
window.benchSetup = async (url, envUrl) => {
  if (window.cb) { window.cb.dispose(); window.cb = null; }
  if (window.tr) { window.tr.dispose(); window.tr = null; }
  if (window.composer) { window.composer.dispose(); window.composer = null; }
  const cc = document.getElementById('cc');
  window.cb = await mount(cc, '/repo/js/web/dist/cherry3d-web.wasm', url, envUrl);
  window.cb.pause();
  const m = window.cb.exports.memory.buffer, s = window.cb.state;
  const sf = new Float32Array(m, s.sf, 12288), si = new Uint32Array(m, s.si, 16384);
  sf[0] = 0; sf[1] = 0; sf[3] = 0.55; sf[4] = 0.30; sf[5] = 4.5; sf[6] = 0; sf[7] = 0; sf[8] = 0;
  sf[9] = 0.9; sf[10] = 0.1; sf[11] = 100; sf[12] = 1;
  sf[13] = 0.14; sf[14] = 0.15; sf[15] = 0.18; sf[16] = 0.25; sf[17] = 0.45; sf[18] = 0.85;
  sf[19] = 1; sf[20] = 1; sf[21] = 1; sf[22] = 0.05; sf[23] = 0.06; sf[24] = 0.09; sf[29] = 1;
  sf[56] = 1; sf[57] = 1; sf[58] = 0.8; sf[59] = 0.01; sf[60] = 0.75;
  sf[61] = 0.1; sf[62] = 0.4; sf[63] = 12; si[8240] = 3;
  window.cb.frame(0);

  const c = document.getElementById('tc');
  const renderer = new THREE.WebGLRenderer({ canvas: c, antialias: false, alpha: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1); renderer.setSize(W, H, false);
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
  const ld = new THREE.Vector3(0.25, 0.45, 0.85).normalize();
  scene.add(light);
  const gltf = await new GLTFLoader().loadAsync(url);
  gltf.scene.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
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
  S = { renderer, scene, cam, mixer, ccGl: cc.getContext('webgl2'), tcGl: c.getContext('webgl2'),
    composer: null, mode: 'off', focusDist: dist, taa: null };
  window.tr = renderer;
  return true;
};

const CHERRY = {
  off: { flags: 0, tm: 0 },
  hdr: { flags: 1, tm: 0 },
  msaa: { flags: 65, tm: 0 },
  'tonemap-aces': { flags: 1, tm: 1 },
  bloom: { flags: 3, tm: 0 },
  ssao: { flags: 5, tm: 0 },
  fxaa: { flags: 9, tm: 0 },
  taa: { flags: 17, tm: 0 },
  dof: { flags: 33, tm: 0 },
};

function buildComposer(mode) {
  const { renderer, scene, cam } = S;
  if (S.composer) { S.composer.dispose(); S.composer = null; }
  S.taa = null;
  renderer.toneMapping = THREE.NoToneMapping;
  if (mode === 'off') return;
  let rt;
  if (mode === 'msaa') rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, rt);
  if (mode === 'ssao' || mode === 'taa') {
    composer.renderTarget2.depthTexture = new THREE.DepthTexture(W, H);
  }
  composer.addPass(new RenderPass(scene, cam));
  if (mode === 'tonemap-aces') {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
  } else if (mode === 'bloom') {
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(W, H), 0.8, 0.4, 1.0));
  } else if (mode === 'ssao') {
    const p = new ShaderPass(SSAO_SHADER);
    p.uniforms.tDepth.value = composer.renderTarget2.depthTexture;
    composer.addPass(p);
  } else if (mode === 'fxaa') {
    composer.addPass(new FXAAPass());
  } else if (mode === 'dof') {
    composer.addPass(new BokehPass(scene, cam, { focus: S.focusDist, aperture: 0.025, maxblur: 0.01 }));
  } else if (mode === 'taa') {
    const historyRT = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType });
    const p = new ShaderPass(TAA_SHADER);
    p.uniforms.tDepth.value = composer.renderTarget2.depthTexture;
    p.uniforms.tHistory.value = historyRT.texture;
    composer.addPass(p);
    composer.addPass(new HistoryPass(historyRT));
    S.taa = { pass: p, historyRT, prevVP: new THREE.Matrix4(), seeded: false, baseProj: cam.projectionMatrix.clone() };
  }
  composer.addPass(new OutputPass());
  composer.setSize(W, H);
  S.composer = composer;
  S.mode = mode;
}

function halton(i, b) {
  let f = 1 / b, r = 0; i += 1;
  while (i > 0) { r += f * (i % b); i = Math.floor(i / b); f /= b; }
  return r;
}

function threeFrame(t, frame) {
  const { renderer, scene, cam, mixer } = S;
  if (mixer) mixer.setTime(t);
  if (S.mode === 'off') { renderer.render(scene, cam); return; }
  if (S.mode === 'taa') {
    const taa = S.taa;
    cam.updateMatrixWorld();
    const base = taa.baseProj;
    cam.projectionMatrix.copy(base);
    const jx = halton(frame, 2) - 0.5, jy = halton(frame, 3) - 0.5;
    cam.projectionMatrix.elements[8] += jx * 2 / W;
    cam.projectionMatrix.elements[9] += jy * 2 / H;
    const vp = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    const inv = vp.clone().invert();
    if (!taa.seeded) { taa.prevVP.copy(vp); taa.seeded = true; }
    taa.pass.uniforms.invVP.value.copy(inv);
    taa.pass.uniforms.prevVP.value.copy(taa.prevVP);
    S.composer.render();
    taa.prevVP.copy(vp);
    cam.projectionMatrix.copy(base);
  } else {
    S.composer.render();
  }
}

window.benchSet = mode => {
  const cfg = CHERRY[mode];
  const m = window.cb.exports.memory.buffer, s = window.cb.state;
  const sf = new Float32Array(m, s.sf, 12288), si = new Uint32Array(m, s.si, 16384);
  si[F.flags] = cfg.flags; si[F.tonemap] = cfg.tm; sf[F.exp] = 1;
  buildComposer(mode);
  S.frame = 0;
  return true;
};

window.benchBatch = (which, n, t0, dt) => {
  const t = performance.now();
  let gl;
  if (which === 'cherry') {
    gl = S.ccGl;
    for (let i = 0; i < n; i++) window.cb.frame(t0 + i * dt);
  } else {
    gl = S.tcGl;
    for (let i = 0; i < n; i++) threeFrame(t0 + i * dt, S.frame++);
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
  else if (url.startsWith('/addons/')) { root = ADDONS_DIR; p = path.join(ADDONS_DIR, url.slice(8)); }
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
const hp = await freePort(), cp = await freePort(), profile = `/tmp/opencode/chrome-bench-post-${process.pid}`;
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
  await cdp('Page.navigate', { url: `${base}/bench.html` });
  for (let i = 0; i < 80; i++) {
    if (await evalJS(`typeof window.benchSetup === 'function'`)) break;
    await sleep(100);
  }
  if (await evalJS('typeof window.benchSetup') !== 'function') {
    console.error('page did not load:', errors.slice(0, 5), await evalJS('JSON.stringify(window.__err)'));
    throw new Error('benchSetup missing');
  }
  await evalJS(`window.benchSetup(${JSON.stringify(`${base}/repo/${MODEL}`)},${JSON.stringify(`${base}/repo/${ENV}`)})`);
  const loadavg = fs.readFileSync('/proc/loadavg', 'utf8').trim();
  const scenarios = ['off', 'hdr', 'msaa', 'tonemap-aces', 'bloom', 'ssao', 'fxaa', 'taa', 'dof'];
  const rows = [];
  for (const mode of scenarios) {
    await evalJS(`window.benchSet(${JSON.stringify(mode)})`);
    for (const which of ['cherry', 'three']) await evalJS(`window.benchBatch(${JSON.stringify(which)}, 8, 0, 1/60)`);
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
    rows.push({ scenario: mode, frames: FRAMES, rounds: ROUNDS, cherry: c, three: t,
      ratio_three_over_cherry: +(t.median / c.median).toFixed(2), loadavg });
  }
  if (errors.length) console.error('page errors:', errors.slice(0, 5));
  if (flag('--json')) console.log(JSON.stringify(rows));
  else {
    console.log(`model=${MODEL} env=${ENV} 512x512 frames/batch=${FRAMES} rounds=${ROUNDS} sync=readPixels(1x1)/batch loadavg=${loadavg}`);
    console.log('scenario       engine   median ms/f  mean ms/f  loads (5)');
    for (const r of rows) for (const which of ['cherry', 'three']) {
      const s = r[which];
      console.log(`${r.scenario.padEnd(14)} ${which.padEnd(7)} ${s.median.toFixed(3).padStart(10)} ${s.mean.toFixed(3).padStart(10)}  ${s.loads.join(', ')}`);
    }
    for (const r of rows) console.log(`${r.scenario}: three/cherry median ratio ${r.ratio_three_over_cherry}x`);
  }
} catch (e) { console.error('bench-post:', e.stack || e); process.exitCode = 1; }
cleanup();
