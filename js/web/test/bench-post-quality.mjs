// Quality + frame-time benchmark of cherry3d WebGL2 SSAO/TAA against three.js
// r188 (+ SSAOPass/TAARenderPass from 0.187.0, the last release shipping them).
//
// Independent references shared by both engines:
//   * AO: `post-quality-ref.mjs` ray traces many deterministic cosine-weighted
//     hemisphere rays per pixel against the GLB triangles (no shader from either
//     engine), at the same camera and resolution.
//   * AA: 8x8 linear-light supersampled render of the same scene/camera (4x4
//     per moving frame). Base 512x512 frames of both engines are checked for
//     bit-exactness, so the single SSAA reference is shared.
//
// Usage:
//   node js/web/test/bench-post-quality.mjs \
//     --three <r188 build dir> --addons <addons dir with SSAOPass/TAARenderPass> \
//     --repo . --out ${TMPDIR}/quality.json \
//     --frames 20 --rounds 5
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { buildScene, traceAO } from './post-quality-ref.mjs';
import { cornerGLB } from './post-quality-scene.mjs';
import { decodeRgbeHdr, buildNeutralIrradianceAtlas, NEUTRAL_PBR_VS, NEUTRAL_PBR_FS } from './post-quality-neutral.mjs';

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : fallback;
};
const flag = name => args.includes(name);
const REPO = path.resolve(arg('--repo', '.'));
const THREE_DIR = path.resolve(arg('--three', ''));
const ADDONS_DIR = path.resolve(arg('--addons', ''));
const OUT = arg('--out', '');
const ONLY = arg('--only', '');
const DUMP = arg('--dump', '');
if (DUMP) fs.mkdirSync(DUMP, { recursive: true });
const WASM = arg('--wasm', '/repo/js/web/dist/cherry3d-web.wasm');
const SKIP_SSAO = flag('--skip-ssao');
const SKIP_TAA = flag('--skip-taa');
const FRAMES = Number(arg('--frames', '20'));
const ROUNDS = Number(arg('--rounds', '5'));
const STATIC_FRAMES = Number(arg('--static-frames', '32'));
const SSAO_INTENSITY = arg('--ssao-intensity', '');
const SSAO_BIAS = arg('--ssao-bias', '');
const ENV = arg('--env', 'films/showcase/assets/studio_small_09_1k.hdr');
const SKIP_NEUTRAL = flag('--skip-neutral');
console.error(`neutral: building exact cosine-weighted HDR irradiance atlas from ${ENV}`);
const NEUTRAL_ATLAS = SKIP_NEUTRAL ? null : buildNeutralIrradianceAtlas(decodeRgbeHdr(path.resolve(REPO, ENV)));
const NEUTRAL_B64 = NEUTRAL_ATLAS ? Buffer.from(NEUTRAL_ATLAS.data.buffer).toString('base64') : '';
if (!THREE_DIR || !ADDONS_DIR || !fs.existsSync(path.join(THREE_DIR, 'three.module.js'))) {
  console.error('bench-post-quality: pass --three <r188 dir> and --addons <addons dir>');
  process.exit(2);
}

const refDir = (process.env.TMPDIR || '/tmp') + '';
fs.copyFileSync(path.join(REPO, 'js/web/load.js'), `${refDir}/load.js`);
fs.copyFileSync(path.join(REPO, 'js/web/workers.js'), `${refDir}/workers.js`);
cornerGLB(`${refDir}/corner.glb`, 'corner');
cornerGLB(`${refDir}/arch.glb`, 'arch');

const SCENES = [
  { id: 'helmet', model: 'films/showcase/assets/DamagedHelmet.glb',
    views: [{ id: 'v0', yaw: 0.55, pitch: 0.30, dist: 4.5 },
            { id: 'v1', yaw: 1.25, pitch: 0.52, dist: 4.2 }],
    move: { id: 'moving', yaw: 0.55, pitch: 0.30, dist: 4.5, dyaw: 0.018, frames: 8 } },
  { id: 'corner', model: `${refDir}/corner.glb`,
    views: [{ id: 'v0', yaw: 0.55, pitch: 0.30, dist: 4.5 },
            { id: 'v1', yaw: 1.15, pitch: 0.62, dist: 3.6 }],
    move: { id: 'moving', yaw: 0.55, pitch: 0.30, dist: 4.5, dyaw: 0.018, frames: 8 } },
  { id: 'arch', model: `${refDir}/arch.glb`,
    views: [{ id: 'v0', yaw: 0.55, pitch: 0.30, dist: 4.5 },
            { id: 'v1', yaw: 1.15, pitch: 0.45, dist: 3.8 }],
    move: { id: 'moving', yaw: 0.55, pitch: 0.30, dist: 4.5, dyaw: 0.018, frames: 8 } },
];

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
import { SSAOPass } from '/addons/postprocessing/SSAOPass.js';
import { TAARenderPass } from '/addons/postprocessing/TAARenderPass.js';
import { OutputPass } from '/addons/postprocessing/OutputPass.js';
import { mount } from '/repo/js/web/index.js';
window.THREE = THREE;

const W = 512, H = 512;
const F = { flags: 8230, tonemap: 8231, exp: 56, ssaoB: 59, ssaoI: 60, taaB: 61 };
let S = null;

const setThreeCamera = (yaw, pitch, dist) => {
  const cp = Math.cos(pitch);
  S.cam.position.set(dist * cp * Math.sin(yaw), dist * Math.sin(pitch), dist * cp * Math.cos(yaw));
  S.cam.lookAt(0, 0, 0);
  S.cam.updateMatrixWorld();
};
const setCherryCamera = (yaw, pitch, dist) => {
  const sf = new Float32Array(window.cb.exports.memory.buffer, window.cb.state.sf, 12288);
  sf[3] = yaw; sf[4] = pitch; sf[5] = dist;
};

window.__wasm = '/repo/js/web/dist/cherry3d-web.wasm';
window.setup = async (url, envUrl, yaw, pitch, dist) => {
  if (window.cb) { window.cb.dispose(); window.cb = null; }
  if (S && S.composer) { S.composer.dispose(); S.composer = null; }
  const cc = document.getElementById('cc');
  window.cb = await mount(cc, window.__wasm, url, envUrl);
  window.cb.pause();
  const m = window.cb.exports.memory.buffer, s = window.cb.state;
  const sf = new Float32Array(m, s.sf, 12288), si = new Uint32Array(m, s.si, 16384);
  sf[0] = 0; sf[1] = 0; sf[3] = yaw; sf[4] = pitch; sf[5] = dist; sf[6] = 0; sf[7] = 0; sf[8] = 0;
  sf[9] = 0.9; sf[10] = 0.1; sf[11] = 100; sf[12] = 1;
  sf[13] = 0.14; sf[14] = 0.15; sf[15] = 0.18; sf[16] = 0.25; sf[17] = 0.45; sf[18] = 0.85;
  sf[19] = 1; sf[20] = 1; sf[21] = 1; sf[22] = 0.05; sf[23] = 0.06; sf[24] = 0.09; sf[29] = 1;
  sf[56] = 1; sf[57] = 1; sf[58] = 0.8; sf[59] = 0; sf[60] = 1.0; sf[61] = 0.1;
  si[8240] = 3;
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
  const r = bs.radius || 1, distL = r * 2.5 + 0.5, ext = r * 1.15 + 0.05;
  light.position.copy(bs.center).addScaledVector(ld, distL);
  light.target.position.copy(bs.center); scene.add(light.target);
  light.castShadow = true; light.shadow.mapSize.set(1024, 1024); light.shadow.bias = -0.0015;
  const sc = light.shadow.camera;
  sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext;
  sc.near = Math.max(distL - r * 1.6, 0.01); sc.far = distL + r * 1.6 + 0.1; sc.updateProjectionMatrix();
  scene.add(gltf.scene);
  S = window.S = { renderer, scene, cam, ccGl: cc.getContext('webgl2'), tcGl: c.getContext('webgl2'),
    composer: null, mode: 'off', taa: null, ssaoKernel: 32 };
  setThreeCamera(yaw, pitch, dist);
  renderer.render(scene, cam);
  return true;
};

function buildComposer(mode, kernel) {
  const { renderer, scene, cam } = S;
  if (S.composer) { S.composer.dispose(); S.composer = null; }
  S.taa = null;
  renderer.toneMapping = THREE.NoToneMapping;
  if (mode === 'off') return;
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, cam));
  if (mode === 'ssao') {
    const ss = new SSAOPass(scene, cam, W, H, kernel);
    ss.kernelRadius = 0.25; ss.minDistance = 0.00005; ss.maxDistance = 0.5;
    composer.addPass(ss);
  } else if (mode === 'taa') {
    composer.passes = [];
    const tp = new TAARenderPass(scene, cam);
    tp.clearColor = 0x000000; tp.clearAlpha = 1;
    tp.accumulate = true; tp.sampleLevel = 0;
    composer.addPass(tp);
    S.taa = { pass: tp };
  }
  composer.addPass(new OutputPass());
  composer.setSize(W, H);
  S.composer = composer;
  S.mode = mode;
}

window.setMode = (which, mode, kernel) => {
  if (which === 'cherry') {
    const m = window.cb.exports.memory.buffer, s = window.cb.state;
    const sf = new Float32Array(m, s.sf, 12288), si = new Uint32Array(m, s.si, 16384);
    si[F.flags] = mode === 'off' ? 0 : mode === 'hdr' ? 1 : mode === 'ssao' ? 5 : 17;
    si[F.tonemap] = 0; sf[F.exp] = 1;
  } else {
    buildComposer(mode === 'off' ? 'off' : mode, kernel || 32);
  }
  return true;
};

window.renderBatch = (which, n, yaw0, dyaw, pitch, dist) => {
  const t = performance.now();
  let gl;
  if (which === 'cherry') {
    gl = S.ccGl;
    for (let i = 0; i < n; i++) {
      if (dyaw) setCherryCamera(yaw0 + i * dyaw, pitch, dist);
      window.cb.frame(0);
    }
  } else {
    gl = S.tcGl;
    if (S.mode === 'taa' && S.taa) S.taa.pass.accumulateIndex = -1;
    for (let i = 0; i < n; i++) {
      if (dyaw) setThreeCamera(yaw0 + i * dyaw, pitch, dist);
      S.composer ? S.composer.render() : S.renderer.render(S.scene, S.cam);
    }
  }
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, window.px4 || (window.px4 = new Uint8Array(4)));
  return (performance.now() - t) / n;
};

const toB64 = bytes => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192)
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  return btoa(s);
};

window.shot = (which, n, yaw0, dyaw, pitch, dist) => {
  if (which === 'cherry') {
    setCherryCamera(yaw0, pitch, dist);
    for (let i = 0; i < n; i++) {
      if (dyaw) setCherryCamera(yaw0 + i * dyaw, pitch, dist);
      window.cb.frame(0);
    }
  } else {
    setThreeCamera(yaw0, pitch, dist);
    for (let i = 0; i < n; i++) {
      if (dyaw) setThreeCamera(yaw0 + i * dyaw, pitch, dist);
      S.composer ? S.composer.render() : S.renderer.render(S.scene, S.cam);
    }
  }
  const c = document.getElementById(which === 'cherry' ? 'cc' : 'tc');
  const gl = S[which === 'cherry' ? 'ccGl' : 'tcGl'];
  const b = new Uint8Array(c.width * c.height * 4);
  gl.readPixels(0, 0, c.width, c.height, gl.RGBA, gl.UNSIGNED_BYTE, b);
  return { w: c.width, h: c.height, b64: toB64(b) };
};

// Supersampled reference (linear-light box downsample) of the same scene/camera.
const DEC = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const v = i / 255;
  DEC[i] = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}
const ENC = v => v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(Math.max(v, 0), 0.4166666667) - 0.055;
function downsample(b, factor) {
  const Wf = W * factor, out = new Float32Array(W * H * 3), n = factor * factor;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let r = 0, g = 0, bl = 0;
    for (let dy = 0; dy < factor; dy++) {
      let i = (((y * factor + dy) * Wf) + x * factor) * 4;
      for (let dx = 0; dx < factor; dx++, i += 4) {
        r += DEC[b[i]]; g += DEC[b[i + 1]]; bl += DEC[b[i + 2]];
      }
    }
    const o = (y * W + x) * 3;
    out[o] = ENC(r / n) * 255; out[o + 1] = ENC(g / n) * 255; out[o + 2] = ENC(bl / n) * 255;
  }
  return out;
}
window.ssaa = (which, factor, yaw, pitch, dist) => {
  const c = document.getElementById(which === 'cherry' ? 'cc' : 'tc');
  const gl = S[which === 'cherry' ? 'ccGl' : 'tcGl'];
  if (which === 'cherry') {
    const ow = c.style.width, oh = c.style.height;
    c.style.width = (W * factor) + 'px'; c.style.height = (H * factor) + 'px';
    setCherryCamera(yaw, pitch, dist);
    window.cb.frame(0); window.cb.frame(0);
    const b = new Uint8Array(W * factor * H * factor * 4);
    gl.readPixels(0, 0, W * factor, H * factor, gl.RGBA, gl.UNSIGNED_BYTE, b);
    c.style.width = ow; c.style.height = oh;
    window.cb.frame(0); window.cb.frame(0);
    const ref = downsample(b, factor);
    b.fill(0);
    return toB64(new Uint8Array(ref.buffer, ref.byteOffset, ref.byteLength));
  }
  if (S.composer) { S.composer.dispose(); S.composer = null; }
  S.mode = 'off';
  S.renderer.toneMapping = THREE.NoToneMapping; S.renderer.toneMappingExposure = 1;
  S.renderer.setPixelRatio(1); S.renderer.setSize(W * factor, H * factor, false);
  const rt = new THREE.WebGLRenderTarget(W * factor, H * factor, { type: THREE.HalfFloatType });
  const comp = new EffectComposer(S.renderer, rt);
  comp.addPass(new RenderPass(S.scene, S.cam));
  comp.addPass(new OutputPass());
  comp.setSize(W * factor, H * factor);
  setThreeCamera(yaw, pitch, dist);
  comp.render();
  const b = new Uint8Array(W * factor * H * factor * 4);
  gl.readPixels(0, 0, W * factor, H * factor, gl.RGBA, gl.UNSIGNED_BYTE, b);
  comp.dispose();
  S.renderer.setSize(W, H, false);
  setThreeCamera(yaw, pitch, dist);
  const ref = downsample(b, factor);
  b.fill(0);
  return toB64(new Uint8Array(ref.buffer, ref.byteOffset, ref.byteLength));
};

// Neutral glTF 2.0 PBR reference (independent shader + exact irradiance atlas).
const NEUTRAL_VS = ${JSON.stringify(NEUTRAL_PBR_VS)};
const NEUTRAL_FS = ${JSON.stringify(NEUTRAL_PBR_FS)};
window.setupNeutral = (b64, size) => {
  const raw = atob(b64), arr = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
  const tex = new THREE.DataTexture(new Float32Array(arr.buffer), size * 6, size,
      THREE.RGBAFormat, THREE.FloatType);
  tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false; tex.flipY = false; tex.needsUpdate = true;
  S.scene.updateMatrixWorld(true);
  const neutral = new THREE.Scene();
  const ld = new THREE.Vector3(0.25, 0.45, 0.85).normalize();
  S.scene.traverse(o => {
    if (!o.isMesh || !o.geometry) return;
    const m = o.material;
    let baseMap = null, ormMap = null;
    if (m.map) { baseMap = m.map.clone(); baseMap.colorSpace = THREE.NoColorSpace; baseMap.needsUpdate = true; }
    if (m.metalnessMap || m.roughnessMap) {
      ormMap = (m.metalnessMap || m.roughnessMap).clone();
      ormMap.colorSpace = THREE.NoColorSpace; ormMap.needsUpdate = true;
    }
    const mat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: NEUTRAL_VS, fragmentShader: NEUTRAL_FS,
      uniforms: {
        envIrr: { value: tex }, baseMap: { value: baseMap }, ormMap: { value: ormMap },
        bc: { value: new THREE.Vector4(m.color.r, m.color.g, m.color.b, m.opacity) },
        mr: { value: new THREE.Vector2(m.metalness, m.roughness) },
        ld: { value: ld }, lc: { value: new THREE.Vector3(1, 1, 1) },
        cp: { value: S.cam.position },
        hasBase: { value: m.map ? 1 : 0 },
        hasOrm: { value: (m.metalnessMap || m.roughnessMap) ? 1 : 0 },
      },
    });
    const mesh = new THREE.Mesh(o.geometry, mat);
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(o.matrixWorld);
    neutral.add(mesh);
  });
  S.neutral = neutral;
  return neutral.children.length;
};
window.neutralSSAA = (factor, yaw, pitch, dist) => {
  const gl = S.tcGl;
  S.renderer.toneMapping = THREE.NoToneMapping;
  S.renderer.toneMappingExposure = 1;
  S.renderer.setPixelRatio(1);
  S.renderer.setSize(W * factor, H * factor, false);
  setThreeCamera(yaw, pitch, dist);
  S.renderer.render(S.neutral, S.cam);
  const b = new Uint8Array(W * factor * H * factor * 4);
  gl.readPixels(0, 0, W * factor, H * factor, gl.RGBA, gl.UNSIGNED_BYTE, b);
  S.renderer.setSize(W, H, false);
  setThreeCamera(yaw, pitch, dist);
  const ref = downsample(b, factor);
  b.fill(0);
  return toB64(new Uint8Array(ref.buffer, ref.byteOffset, ref.byteLength));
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
  else if (url.startsWith('/tmp/')) { root = refDir; p = path.join(refDir, url.slice(5)); }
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
const hp = await freePort(), cp = await freePort(), profile = `${process.env.TMPDIR || '/tmp'}/chrome-bench-post-quality-${process.pid}`;
await new Promise(r => server.listen(hp, '127.0.0.1', r));
const chrome = spawn('google-chrome-stable', ['--headless=new', '--use-angle=gl', '--ignore-gpu-blocklist',
  '--no-sandbox', '--disable-dev-shm-usage', `--remote-debugging-port=${cp}`, `--user-data-dir=${profile}`,
  '--window-size=1100,600', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
let ws;
const cleanup = () => {
  try { ws?.close(); } catch {}
  chrome.kill('SIGTERM'); server.close();
  setTimeout(() => { try { fs.rmSync(profile, { recursive: true, force: true }); } catch {} }, 200);
};
process.on('exit', cleanup);

const W = 512, H = 512;
const DEC = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const v = i / 255;
  DEC[i] = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}
const fromB64 = b64 => {
  const s = Buffer.from(b64, 'base64');
  return new Uint8Array(s.buffer, s.byteOffset, s.byteLength);
};
function imgError(img, ref, step = 1) {
  let mae = 0, se = 0, n = 0, eMae = 0, eSe = 0, en = 0;
  for (let y = 0; y < H; y += step) for (let x = 0; x < W; x += step) {
    const o = (y * W + x) * 3, i = (y * W + x) * 4;
    let edge = false;
    if (x + 1 < W) {
      const r = o + 3;
      if (Math.max(Math.abs(ref[o] - ref[r]), Math.abs(ref[o + 1] - ref[r + 1]), Math.abs(ref[o + 2] - ref[r + 2])) > 5) edge = true;
    }
    if (!edge && y + 1 < H) {
      const d = o + W * 3;
      if (Math.max(Math.abs(ref[o] - ref[d]), Math.abs(ref[o + 1] - ref[d + 1]), Math.abs(ref[o + 2] - ref[d + 2])) > 5) edge = true;
    }
    for (let k = 0; k < 3; k++) {
      const e = Math.abs(img[i + k] - ref[o + k]);
      mae += e; se += e * e; n++;
      if (edge) { eMae += e; eSe += e * e; en++; }
    }
  }
  return { mae: +(mae / n).toFixed(3), rmse: +Math.sqrt(se / n).toFixed(3),
    edge_mae: en ? +(eMae / en).toFixed(3) : 0, edge_rmse: en ? +Math.sqrt(eSe / en).toFixed(3) : 0 };
}
function aoFactor(img, base) {
  const ao = new Float32Array(W * H);
  for (let p = 0; p < W * H; p++) {
    const i = p * 4;
    const br = DEC[base[i]], bg = DEC[base[i + 1]], bb = DEC[base[i + 2]];
    const sr = DEC[img[i]], sg = DEC[img[i + 1]], sb = DEC[img[i + 2]];
    const lb = 0.2126 * br + 0.7152 * bg + 0.0722 * bb;
    const ls = 0.2126 * sr + 0.7152 * sg + 0.0722 * sb;
    ao[p] = lb > 1e-4 ? Math.max(0, Math.min(1, ls / lb)) : 1;
  }
  return ao;
}
function aoError(ao, ref, step) {
  const gw = Math.floor((W + step - 1) / step), gh = Math.floor((H + step - 1) / step);
  let mae = 0, se = 0, n = 0, aMae = 0, aSe = 0, an = 0, sum = 0;
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    const q = gy * gw + gx, p = (gy * step) * W + (gx * step);
    const d = Math.abs(ao[p] - ref.ao[q]);
    mae += d; se += d * d; sum += ao[p]; n++;
    if (ref.mask[q] && (ref.ao[q] < 0.98 || ao[p] < 0.98)) { aMae += d; aSe += d * d; an++; }
  }
  return { mae: +(mae / n).toFixed(4), rmse: +Math.sqrt(se / n).toFixed(4),
    affected_mae: an ? +(aMae / an).toFixed(4) : 0, affected_rmse: an ? +Math.sqrt(aSe / an).toFixed(4) : 0,
    affected_px: an, mean_ao: +(sum / n).toFixed(4) };
}
function median(a) {
  const s = [...a].sort((x, y) => x - y);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
}
const stat = a => ({ loads: a.map(v => +v.toFixed(3)), median: +median(a).toFixed(3),
  mean: +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(3) });

function readRef(file) {
  const b = fs.readFileSync(file);
  const gw = b.readUInt32LE(0), gh = b.readUInt32LE(4), step = b.readUInt32LE(8);
  const n = b.readUInt32LE(12);
  return { ao: new Float32Array(b.buffer, b.byteOffset + 16, n),
    mask: new Uint8Array(b.buffer, b.byteOffset + 16 + n * 4, n), gw, gh, step };
}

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
    if (await evalJS(`typeof window.setup === 'function'`)) break;
    await sleep(100);
  }
  if (await evalJS('typeof window.setup') !== 'function') throw new Error('page did not load: ' + JSON.stringify(errors.slice(0, 5)));

  const out = { renderer: '', loadavg: [], scenes: [], wasm: WASM };
  await evalJS(`window.__wasm = ${JSON.stringify(WASM)}`);
  for (const scene of SCENES) {
    if (ONLY && ONLY !== scene.id && !ONLY.startsWith(scene.id + ':')) continue;
    const rec = { id: scene.id, model: scene.model, views: [], moving: null };
    for (const view of [...scene.views, scene.move]) {
      if (ONLY.includes(':') && ONLY.split(':')[1] !== view.id) continue;
      const eye = [view.dist * Math.cos(view.pitch) * Math.sin(view.yaw),
        view.dist * Math.sin(view.pitch), view.dist * Math.cos(view.pitch) * Math.cos(view.yaw)];
      const refFile = `${refDir}/ref-${scene.id}-${view.id}.bin`;
      const geoscene = buildScene(path.resolve(REPO, scene.model));
      const ref = traceAO(geoscene, eye, [0, 0, 0], 0.9, 0.1, 100, W, H, 0.25, 128, 2);
      const refo = { ao: ref.ao, mask: ref.mask, gw: ref.gw, gh: ref.gh, step: ref.step };
      const head = Buffer.alloc(16);
      head.writeUInt32LE(ref.gw, 0); head.writeUInt32LE(ref.gh, 4);
      head.writeUInt32LE(ref.step, 8); head.writeUInt32LE(ref.ao.length, 12);
      fs.writeFileSync(refFile, Buffer.concat([head,
        Buffer.from(ref.ao.buffer, ref.ao.byteOffset, ref.ao.byteLength),
        Buffer.from(ref.mask.buffer, ref.mask.byteOffset, ref.mask.byteLength)]));
      const covered = ref.mask.reduce((a, b) => a + b, 0);
      console.error(`ref ${scene.id}/${view.id}: ${covered} px, rays=128, step=2`);

      const modelUrl = scene.model.startsWith('/')
        ? `${base}/tmp/${path.basename(scene.model)}` : `${base}/repo/${scene.model}`;
      await evalJS(`window.setup(${JSON.stringify(modelUrl)},${JSON.stringify(`${base}/repo/${ENV}`)},${view.yaw},${view.pitch},${view.dist})`);
      if (!SKIP_NEUTRAL) await evalJS(`window.setupNeutral(${JSON.stringify(NEUTRAL_B64)}, ${NEUTRAL_ATLAS.size})`);
      if (!out.renderer) out.renderer = await evalJS(`S.renderer.getContext().getParameter(7937)`);
      // Both engines and the SSAA reference use the same black clear colour,
      // matching the stock TAARenderPass clear colour (0x000000).
      await evalJS(`S.renderer.setClearColor(0x000000, 1);
        (() => { const sf = new Float32Array(window.cb.exports.memory.buffer, window.cb.state.sf, 12288);
                 sf[22] = 0; sf[23] = 0; sf[24] = 0;
                 ${SSAO_INTENSITY ? `sf[60] = ${SSAO_INTENSITY};` : ''}
                 ${SSAO_BIAS ? `sf[59] = ${SSAO_BIAS};` : ''}
                 })()`);
      // Common 8x8 linear-light SSAA reference (static) or 4x4 per moving frame.
      const factor = view.id === 'moving' ? 4 : 8;
      const decodeRef = b64 => {
        const s = Buffer.from(b64, 'base64');
        return new Float32Array(s.buffer, s.byteOffset, s.byteLength / 4);
      };
      // Common AA reference (three's SSAA) as in the original acta, plus an
      // independent per-engine SSAA reference to isolate each AA filter from
      // the base PBR rendering difference.
      const refImg = view.id === 'moving'
        ? await Promise.all(Array.from({ length: view.frames }, (_, k) =>
            evalJS(`window.ssaa('three', ${factor}, ${view.yaw + k * view.dyaw}, ${view.pitch}, ${view.dist})`)
              .then(decodeRef)))
        : [decodeRef(await evalJS(`window.ssaa('three', ${factor}, ${view.yaw}, ${view.pitch}, ${view.dist})`))];
      const cherryRef = view.id === 'moving'
        ? await Promise.all(Array.from({ length: view.frames }, (_, k) =>
            evalJS(`window.ssaa('cherry', ${factor}, ${view.yaw + k * view.dyaw}, ${view.pitch}, ${view.dist})`)
              .then(decodeRef)))
        : [decodeRef(await evalJS(`window.ssaa('cherry', ${factor}, ${view.yaw}, ${view.pitch}, ${view.dist})`))];
      const threeRef = view.id === 'moving'
        ? await Promise.all(Array.from({ length: view.frames }, (_, k) =>
            evalJS(`window.ssaa('three', ${factor}, ${view.yaw + k * view.dyaw}, ${view.pitch}, ${view.dist})`)
              .then(decodeRef)))
        : [refImg[0]];

      const entry = { view: view.id, yaw: view.yaw, pitch: view.pitch, dist: view.dist,
        ref_rays: 128, ref_step: 2, ref_covered: covered, ssaa_factor: factor,
        base_identical: true, ssao: {}, taa: {}, time: {} };
      // HDR base images (same pipeline as SSAO/TAA) and off-mode bit-exactness.
      const baseC = fromB64((await evalJS(`window.setMode('cherry','hdr',32), window.shot('cherry',2,${view.yaw},0,${view.pitch},${view.dist})`)).b64);
      const baseT = fromB64((await evalJS(`window.setMode('three','hdr',32), window.shot('three',2,${view.yaw},0,${view.pitch},${view.dist})`)).b64);
      let diffPx = 0, sumC = 0, sumT = 0, maxd = 0;
      for (let i = 0; i < baseC.length; i++) {
        if (baseC[i] !== baseT[i]) diffPx++;
        if (i % 4 !== 3) { sumC += baseC[i]; sumT += baseT[i]; }
        const d = Math.abs(baseC[i] - baseT[i]); if (d > maxd) maxd = d;
      }
      entry.base_identical = diffPx === 0;
      entry.base_diff_bytes = diffPx;
      entry.base_stats = { cherry_mean: +(sumC / (W * H * 3)).toFixed(2),
        three_mean: +(sumT / (W * H * 3)).toFixed(2), max_diff: maxd };
      entry.base = { cherry: imgError(baseC, refImg[refImg.length - 1]),
        three: imgError(baseT, refImg[refImg.length - 1]) };
      entry.base_own = { cherry: imgError(baseC, cherryRef[cherryRef.length - 1]),
        three: imgError(baseT, threeRef[threeRef.length - 1]) };
      if (!SKIP_NEUTRAL) {
        const neutralRef = decodeRef(await evalJS(`window.neutralSSAA(${factor}, ${view.yaw}, ${view.pitch}, ${view.dist})`));
        entry.neutral_base = { cherry: imgError(baseC, neutralRef),
          three: imgError(baseT, neutralRef) };
        if (DUMP) fs.writeFileSync(`${DUMP}/${scene.id}-${view.id}-neutral.rgb`,
          Buffer.from(neutralRef.buffer, neutralRef.byteOffset, neutralRef.byteLength));
      }
      if (DUMP) {
        const tag = `${scene.id}-${view.id}`;
        fs.writeFileSync(`${DUMP}/${tag}-base-c.rgba`, baseC);
        fs.writeFileSync(`${DUMP}/${tag}-base-t.rgba`, baseT);
        const ref = refImg[refImg.length - 1];
        fs.writeFileSync(`${DUMP}/${tag}-ref.rgb`, Buffer.from(ref.buffer, ref.byteOffset, ref.byteLength));
      }

      // SSAO: 3 independent three.js seeds (its kernel is Math.random()), cherry deterministic.
      if (!SKIP_SSAO) {
        await evalJS(`window.setMode('cherry','ssao',32)`);
        const shotC = fromB64((await evalJS(`window.shot('cherry',2,${view.yaw},0,${view.pitch},${view.dist})`)).b64);
        entry.ssao.cherry = aoError(aoFactor(shotC, baseC), refo, ref.step);
        const threeSsao = [];
        for (let k = 0; k < 3; k++) {
          await evalJS(`window.setMode('three','ssao',32)`);
          const shotT = fromB64((await evalJS(`window.shot('three',2,${view.yaw},0,${view.pitch},${view.dist})`)).b64);
          threeSsao.push(aoError(aoFactor(shotT, baseT), refo, ref.step));
        }
        entry.ssao.three_runs = threeSsao;
        entry.ssao.three = {
          mae: +median(threeSsao.map(x => x.mae)).toFixed(4),
          rmse: +median(threeSsao.map(x => x.rmse)).toFixed(4),
          affected_mae: +median(threeSsao.map(x => x.affected_mae)).toFixed(4),
          affected_rmse: +median(threeSsao.map(x => x.affected_rmse)).toFixed(4),
          mean_ao: +median(threeSsao.map(x => x.mean_ao)).toFixed(4),
        };
        entry.ssao.ref_mean_ao = +(refo.ao.reduce((a, b) => a + b, 0) / refo.ao.length).toFixed(4);
      }

      // TAA static: 32 frames accumulation (static views only; moving views
      // use their per-frame reference below).
      if (view.id !== 'moving' && !SKIP_TAA) {
        await evalJS(`window.setMode('cherry','taa',32)`);
        const taaC = fromB64((await evalJS(`window.shot('cherry',${STATIC_FRAMES},${view.yaw},0,${view.pitch},${view.dist})`)).b64);
        entry.taa.cherry_static = imgError(taaC, refImg[0]);
        entry.taa.cherry_static_vs_cherry_ref = imgError(taaC, cherryRef[0]);
        await evalJS(`window.setMode('three','taa',32)`);
        const taaT = fromB64((await evalJS(`window.shot('three',${STATIC_FRAMES},${view.yaw},0,${view.pitch},${view.dist})`)).b64);
        entry.taa.three_static = imgError(taaT, refImg[0]);
        entry.taa.three_static_vs_three_ref = imgError(taaT, threeRef[0]);
        entry.taa.base_vs_cherry_ref = entry.base_own.cherry;
      }

      // TAA moving: 8 frames with camera yaw advance, each vs its own 4x4 SSAA.
      if (view.id === 'moving' && !SKIP_TAA) {
        await evalJS(`window.setMode('cherry','taa',32)`);
        const framesC = [];
        for (let k = 0; k < view.frames; k++)
          framesC.push(fromB64((await evalJS(`window.shot('cherry',1,${view.yaw + k * view.dyaw},0,${view.pitch},${view.dist})`)).b64));
        await evalJS(`window.setMode('three','taa',32)`);
        const framesT = [];
        for (let k = 0; k < view.frames; k++)
          framesT.push(fromB64((await evalJS(`window.shot('three',1,${view.yaw + k * view.dyaw},0,${view.pitch},${view.dist})`)).b64));
        const seqC = framesC.map((f, k) => imgError(f, refImg[k]));
        const seqT = framesT.map((f, k) => imgError(f, refImg[k]));
        const seqCOwn = framesC.map((f, k) => imgError(f, cherryRef[k]));
        const seqTOwn = framesT.map((f, k) => imgError(f, threeRef[k]));
        const avg = a => ({ mae: +(a.reduce((s, x) => s + x.mae, 0) / a.length).toFixed(3),
          edge_rmse: +(a.reduce((s, x) => s + x.edge_rmse, 0) / a.length).toFixed(3),
          last: a[a.length - 1] });
        entry.taa.cherry_moving = avg(seqC);
        entry.taa.three_moving = avg(seqT);
        entry.taa.cherry_moving_own = avg(seqCOwn);
        entry.taa.three_moving_own = avg(seqTOwn);
      }

      // Frame time: 5 rounds x FRAMES frames, alternating engines.
      out.loadavg.push(fs.readFileSync('/proc/loadavg', 'utf8').trim());
      for (const mode of SKIP_TAA ? ['ssao'] : ['ssao', 'taa']) {
        const loads = { cherry: [], three: [] };
        await evalJS(`window.setMode('cherry','${mode}',32)`);
        await evalJS(`window.setMode('three','${mode}',32)`);
        for (let r = 0; r < ROUNDS; r++) {
          const order = r % 2 === 0 ? ['cherry', 'three'] : ['three', 'cherry'];
          for (const which of order)
            loads[which].push(await evalJS(`window.renderBatch('${which}', ${FRAMES}, ${view.yaw}, 0, ${view.pitch}, ${view.dist})`));
        }
        entry.time[mode] = { cherry: stat(loads.cherry.splice(0)), three: stat(loads.three.splice(0)) };
        entry.time[mode].ratio_three_over_cherry = +(entry.time[mode].three.median / entry.time[mode].cherry.median).toFixed(2);
      }
      if (view.id === 'moving') rec.moving = entry;
      else rec.views.push(entry);
    }
    out.scenes.push(rec);
    console.error(`done ${scene.id}`);
  }
  if (errors.length) out.errors = errors.slice(0, 10);
  console.log(JSON.stringify(out));
  if (OUT) fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
} catch (e) { console.error('bench-post-quality:', e.stack || e); process.exitCode = 1; }
cleanup();
