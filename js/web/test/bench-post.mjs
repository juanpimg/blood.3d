// Frame-time and quality comparison of the Blood-driven web post pipeline
// against three.js r188 EffectComposer passes on the same GLB/HDR scene (512x512).
// Verified three@0.188.0 (npm tarball sha1 879daea3... and GitHub tag r188) ships
// FXAAPass, SSAARenderPass, BokehPass, UnrealBloomPass, OutputPass, but NOT
// SSAOPass/GTAOPass/SAOPass/TAARenderPass (present through 0.187.0). For SSAO and
// TAA the real 0.187.0 stock passes are copied next to the r188 addons dir.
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
import { SSAOPass } from '/addons/postprocessing/SSAOPass.js';
import { TAARenderPass } from '/addons/postprocessing/TAARenderPass.js';
import { SSAARenderPass } from '/addons/postprocessing/SSAARenderPass.js';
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
const SSAO_BOX16 = {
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
      for (int dy = -8; dy <= 8; dy++) for (int dx = -8; dx <= 8; dx++) {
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
  dof: { flags: 33, tm: 0, radius: 4 },
  'dof-r3': { flags: 33, tm: 0, radius: 3 },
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
  if (mode === 'ssao_box_ref') {
    composer.renderTarget2.depthTexture = new THREE.DepthTexture(W, H);
  }
  composer.addPass(new RenderPass(scene, cam));
  if (mode === 'tonemap-aces') {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
  } else if (mode === 'bloom') {
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(W, H), 0.8, 0.4, 1.0));
  } else if (mode === 'ssao' || mode === 'ssao_ref') {
    // Real SSAOPass from three@0.187.0 (last release shipping it; removed in 0.188.0).
    const ss = new SSAOPass(scene, cam, W, H, mode === 'ssao_ref' ? 128 : 32);
    ss.kernelRadius = 0.25; ss.minDistance = 0.00005; ss.maxDistance = 0.5;
    composer.addPass(ss);
  } else if (mode === 'ssao_box_ref') {
    const p = new ShaderPass(SSAO_BOX16);
    p.uniforms.tDepth.value = composer.renderTarget2.depthTexture;
    composer.addPass(p);
  } else if (mode === 'fxaa') {
    composer.addPass(new FXAAPass());
  } else if (mode === 'ssaa') {
    // real r188 SSAARenderPass replaces RenderPass
    composer.passes = [];
    const sp = new SSAARenderPass(scene, cam);
    sp.clearColor = 0x000000; sp.clearAlpha = 1;
    sp.sampleLevel = 4;
    composer.addPass(sp);
  } else if (mode === 'dof' || mode === 'dof-r3') {
    composer.addPass(new BokehPass(scene, cam, { focus: S.focusDist, aperture: 0.025, maxblur: 0.01 }));
  } else if (mode === 'taa') {
    // Real TAARenderPass from three@0.187.0 (removed in 0.188.0), static accumulation, no reprojection.
    composer.passes = [];
    const tp = new TAARenderPass(scene, cam);
    tp.clearColor = 0x000000; tp.clearAlpha = 1;
    tp.accumulate = true;
    tp.sampleLevel = 0;
    composer.addPass(tp);
    S.taa = { pass: tp };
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
  S.composer.render();
}

window.benchSet = mode => {
  const cfg = CHERRY[mode];
  const m = window.cb.exports.memory.buffer, s = window.cb.state;
  const sf = new Float32Array(m, s.sf, 12288), si = new Uint32Array(m, s.si, 16384);
  si[F.flags] = cfg.flags; si[F.tonemap] = cfg.tm; sf[F.exp] = 1;
  si[F.dofR] = cfg.radius || 3;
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
    if (S.mode === 'taa' && S.taa) S.taa.pass.accumulateIndex = -1;
    for (let i = 0; i < n; i++) threeFrame(t0 + i * dt, S.frame++);
  }
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, window.px4 || (window.px4 = new Uint8Array(4)));
  return (performance.now() - t) / n;
};

// ---------------------------------------------------------------------------
// Quality measurements: 8x8 linear-light supersampled reference for AA and
// many-sample references for SSAO.
// ---------------------------------------------------------------------------
const DEC_LUT = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const v = i / 255;
  DEC_LUT[i] = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}
const ENC = v => v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(Math.max(v, 0), 0.4166666667) - 0.055;

function downsample8x(b) {
  const W8 = W * 8, out = new Float32Array(W * H * 3);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let r = 0, g = 0, bl = 0;
      for (let dy = 0; dy < 8; dy++) {
        let idx = (((y * 8 + dy) * W8) + x * 8) * 4;
        for (let dx = 0; dx < 8; dx++, idx += 4) {
          r += DEC_LUT[b[idx]]; g += DEC_LUT[b[idx + 1]]; bl += DEC_LUT[b[idx + 2]];
        }
      }
      const o = (y * W + x) * 3;
      out[o] = ENC(r / 64) * 255; out[o + 1] = ENC(g / 64) * 255; out[o + 2] = ENC(bl / 64) * 255;
    }
  }
  return out;
}

function setCherry(flags, tm, exp, radius, blend) {
  const m = window.cb.exports.memory.buffer, st = window.cb.state;
  const sf = new Float32Array(m, st.sf, 12288), si = new Uint32Array(m, st.si, 16384);
  si[F.flags] = flags; si[F.tonemap] = tm; sf[F.exp] = exp;
  si[F.dofR] = radius || 3; sf[F.taaB] = blend === undefined ? 0.1 : blend;
  sf[F.bloomT] = 1; sf[F.bloomS] = 0.8; sf[F.ssaoB] = 0.01; sf[F.ssaoI] = 1.0;
  sf[F.dofF] = 0.4; sf[F.dofA] = 12;
  sf[22] = 0; sf[23] = 0; sf[24] = 0;
}

function cherryShot(flags, tm, opts) {
  opts = opts || {};
  setCherry(flags, tm, opts.exp === undefined ? 1 : opts.exp, opts.radius, opts.blend);
  const c = document.getElementById('cc'), gl = S.ccGl;
  const n = opts.frames || 2;
  for (let i = 0; i < n; i++) window.cb.frame(0);
  const b = new Uint8Array(c.width * c.height * 4);
  gl.readPixels(0, 0, c.width, c.height, gl.RGBA, gl.UNSIGNED_BYTE, b);
  return b;
}

function threeShot(mode, opts) {
  opts = opts || {};
  if (opts.exp !== undefined) S.renderer.toneMappingExposure = opts.exp;
  buildComposer(mode);
  const c = document.getElementById('tc'), gl = S.tcGl;
  if (mode === 'taa' && S.taa) S.taa.pass.accumulateIndex = -1;
  const n = opts.frames || 2;
  for (let i = 0; i < n; i++) threeFrame(0, S.frame++);
  const b = new Uint8Array(c.width * c.height * 4);
  gl.readPixels(0, 0, c.width, c.height, gl.RGBA, gl.UNSIGNED_BYTE, b);
  if (opts.exp !== undefined) S.renderer.toneMappingExposure = 1;
  return b;
}

function cherryReference() {
  const c = document.getElementById('cc'), gl = S.ccGl;
  const ow = c.style.width, oh = c.style.height;
  c.style.width = (W * 8) + 'px'; c.style.height = (H * 8) + 'px';
  setCherry(1, 0, 1, 3, 0.1);
  window.cb.frame(0); window.cb.frame(0);
  const b = new Uint8Array(W * 8 * H * 8 * 4);
  gl.readPixels(0, 0, W * 8, H * 8, gl.RGBA, gl.UNSIGNED_BYTE, b);
  c.style.width = ow; c.style.height = oh;
  window.cb.frame(0); window.cb.frame(0);
  const ref = downsample8x(b);
  b.fill(0);
  return ref;
}

function threeReference() {
  const renderer = S.renderer, c = document.getElementById('tc'), gl = S.tcGl;
  if (S.composer) { S.composer.dispose(); S.composer = null; }
  S.mode = 'off';
  renderer.toneMapping = THREE.NoToneMapping; renderer.toneMappingExposure = 1;
  renderer.setPixelRatio(1); renderer.setSize(W * 8, H * 8, false);
  const rt = new THREE.WebGLRenderTarget(W * 8, H * 8, { type: THREE.HalfFloatType });
  const comp = new EffectComposer(renderer, rt);
  comp.addPass(new RenderPass(S.scene, S.cam));
  comp.addPass(new OutputPass());
  comp.setSize(W * 8, H * 8);
  comp.render();
  const b = new Uint8Array(W * 8 * H * 8 * 4);
  gl.readPixels(0, 0, W * 8, H * 8, gl.RGBA, gl.UNSIGNED_BYTE, b);
  comp.dispose();
  renderer.setSize(W, H, false);
  const ref = downsample8x(b);
  b.fill(0);
  return ref;
}

function imageError(img, ref) {
  let mae = 0, se = 0, n = W * H * 3;
  let eMae = 0, eSe = 0, en = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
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
      mae += e; se += e * e;
      if (edge) { eMae += e; eSe += e * e; en++; }
    }
  }
  return { mae: +(mae / n).toFixed(3), rmse: +Math.sqrt(se / n).toFixed(3),
    edge_mae: en ? +(eMae / en).toFixed(3) : 0, edge_rmse: en ? +Math.sqrt(eSe / en).toFixed(3) : 0 };
}

function aoFactor(img) {
  // base image passed separately via window.__baseImg
  const base = window.__baseImg, ao = new Float32Array(W * H);
  for (let p = 0; p < W * H; p++) {
    const i = p * 4;
    const br = DEC_LUT[base[i]], bg = DEC_LUT[base[i + 1]], bb = DEC_LUT[base[i + 2]];
    const sr = DEC_LUT[img[i]], sg = DEC_LUT[img[i + 1]], sb = DEC_LUT[img[i + 2]];
    const lb = 0.2126 * br + 0.7152 * bg + 0.0722 * bb;
    const ls = 0.2126 * sr + 0.7152 * sg + 0.0722 * sb;
    ao[p] = lb > 1e-4 ? Math.max(0, Math.min(1, ls / lb)) : 1;
  }
  return ao;
}

function aoError(ao, ref) {
  let mae = 0, se = 0, n = W * H, aMae = 0, aSe = 0, an = 0, sum = 0;
  for (let p = 0; p < W * H; p++) {
    const d = Math.abs(ao[p] - ref[p]);
    mae += d; se += d * d; sum += ao[p];
    if (ref[p] < 0.98 || ao[p] < 0.98) { aMae += d; aSe += d * d; an++; }
  }
  return { mae: +(mae / n).toFixed(4), rmse: +Math.sqrt(se / n).toFixed(4),
    affected_mae: an ? +(aMae / an).toFixed(4) : 0, affected_rmse: an ? +Math.sqrt(aSe / an).toFixed(4) : 0,
    affected_px: an, mean_ao: +(sum / n).toFixed(4) };
}

function toLinearRGB(bytes) {
  const out = new Float32Array(W * H * 3);
  for (let p = 0; p < W * H; p++) {
    const i = p * 4, o = p * 3;
    out[o] = DEC_LUT[bytes[i]]; out[o + 1] = DEC_LUT[bytes[i + 1]]; out[o + 2] = DEC_LUT[bytes[i + 2]];
  }
  return out;
}
function gaussianBlurLum(src, sigma) {
  const r = Math.ceil(sigma * 3);
  const k = new Float32Array(2 * r + 1);
  let sum = 0;
  for (let i = -r; i <= r; i++) { k[i + r] = Math.exp(-0.5 * i * i / (sigma * sigma)); sum += k[i + r]; }
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  const tmp = new Float32Array(W * H), out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let a = 0;
    for (let i = -r; i <= r; i++) { const xx = Math.max(0, Math.min(W - 1, x + i)); a += src[y * W + xx] * k[i + r]; }
    tmp[y * W + x] = a;
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let a = 0;
    for (let i = -r; i <= r; i++) { const yy = Math.max(0, Math.min(H - 1, y + i)); a += tmp[yy * W + x] * k[i + r]; }
    out[y * W + x] = a;
  }
  return out;
}
function bloomQuality(baseBytes, bloomBytes) {
  const lb = toLinearRGB(baseBytes), lo = toLinearRGB(bloomBytes);
  const delta = new Float32Array(W * H), src = new Float32Array(W * H);
  for (let p = 0; p < W * H; p++) {
    const o = p * 3;
    const luma = 0.2126 * lb[o] + 0.7152 * lb[o + 1] + 0.0722 * lb[o + 2];
    const lumaO = 0.2126 * lo[o] + 0.7152 * lo[o + 1] + 0.0722 * lo[o + 2];
    delta[p] = Math.max(0, lumaO - luma);
    src[p] = Math.max(0, luma - 0.8);
  }
  let energy = 0, rsum = 0, sr = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = y * W + x, r = Math.hypot(x - W / 2, y - H / 2);
    energy += delta[p]; sr += delta[p] * r;
  }
  rsum = sr / Math.max(energy, 1e-9);
  let best = { sigma: 0, mae: 1e9, gain: 0 };
  for (const sigma of [6, 10, 14, 18, 24, 30, 38, 48, 60, 80]) {
    const g = gaussianBlurLum(src, sigma);
    let num = 0, den = 0;
    for (let p = 0; p < W * H; p++) { num += delta[p] * g[p]; den += g[p] * g[p]; }
    const gain = den > 0 ? num / den : 0;
    let mae = 0;
    for (let p = 0; p < W * H; p++) mae += Math.abs(delta[p] - gain * g[p]);
    mae = mae / (W * H) * 255;
    if (mae < best.mae) best = { sigma, mae: +mae.toFixed(3), gain: +gain.toFixed(3) };
  }
  return { ...best, energy: +(energy / (W * H) * 255).toFixed(3), mean_r: +rsum.toFixed(2) };
}
window.benchQuality = async () => {
  const out = {};
  S.renderer.setClearColor(0x000000, 1);

  // ---- 8x8 SSAA reference and antialiasing error ----
  const refC = cherryReference();
  const refT = threeReference();
  out.aa = { cherry: {}, three: {} };
  out.aa.cherry.base = imageError(cherryShot(1, 0, { frames: 2 }), refC);
  out.aa.cherry.fxaa = imageError(cherryShot(9, 0, { frames: 2 }), refC);
  out.aa.cherry.msaa = imageError(cherryShot(65, 0, { frames: 2 }), refC);
  const taaC = cherryShot(17, 0, { frames: 32, blend: 0.1 });
  out.aa.cherry.taa = imageError(taaC, refC);
  out.aa.three.fxaa = imageError(threeShot('fxaa', { frames: 2 }), refT);
  out.aa.three.msaa = imageError(threeShot('msaa', { frames: 2 }), refT);
  const taaT = threeShot('taa', { frames: 32 });
  out.aa.three.taa = imageError(taaT, refT);
  out.aa.three.ssaa = imageError(threeShot('ssaa', { frames: 1 }), refT);
  out.aa.three.base = imageError(threeShot('hdr', { frames: 2 }), refT);

  // ---- Bloom halo shape/radius vs a Gaussian reference of the bright pass ----
  out.bloom = {
    cherry: bloomQuality(cherryShot(1, 0, { frames: 2 }), cherryShot(3, 0, { frames: 2 })),
    three: bloomQuality(threeShot('hdr', { frames: 2 }), threeShot('bloom', { frames: 2 }))
  };

  // ---- SSAO AO-factor error vs many-sample references ----
  const baseC = cherryShot(1, 0, { frames: 2, exp: 0.25 });
  window.__baseImg = baseC;
  const aoC = aoFactor(cherryShot(5, 0, { frames: 2, exp: 0.25 }));
  const baseT = threeShot('hdr', { frames: 2, exp: 0.25 });
  window.__baseImg = baseT;
  const aoT = aoFactor(threeShot('ssao', { frames: 2, exp: 0.25 }));
  const aoBoxRef = aoFactor(threeShot('ssao_box_ref', { frames: 2, exp: 0.25 }));
  const aoHemiRef = aoFactor(threeShot('ssao_ref', { frames: 2, exp: 0.25 }));
  // For box reference we need three's base image (same scene as three).
  window.__baseImg = baseC;
  // Cherry AO vs three 16x16 depth-compare reference (same operator, 256 taps)
  out.ssao = {
    cherry_vs_box16: aoError(aoC, aoBoxRef),
    cherry_vs_hemi128: aoError(aoC, aoHemiRef),
    cherry_vs_three: aoError(aoC, aoT),
    three_vs_hemi128: aoError(aoT, aoHemiRef),
    three_vs_box16: aoError(aoT, aoBoxRef),
    mean_ao_cherry: +(aoC.reduce((a, b) => a + b, 0) / aoC.length).toFixed(4),
    mean_ao_three: +(aoT.reduce((a, b) => a + b, 0) / aoT.length).toFixed(4),
    mean_ao_ref: +(aoHemiRef.reduce((a, b) => a + b, 0) / aoHemiRef.length).toFixed(4)
  };
  // ---- DOF: default radius 3 (29 taps) and equal-work radius 4 (49 taps) vs radius 8 (197 taps) ----
  const dofBase = cherryShot(1, 0, { frames: 2 });
  const dof8 = cherryShot(33, 0, { frames: 2, radius: 8 });
  const dof3 = cherryShot(33, 0, { frames: 2, radius: 3 });
  const dof4 = cherryShot(33, 0, { frames: 2, radius: 4 });
  const pixDiff = (a, b) => { let s = 0, n = W * H * 3;
    for (let i = 0; i < a.length; i += 4) for (let k = 0; k < 3; k++) s += Math.abs(a[i + k] - b[i + k]);
    return +(s / n).toFixed(3); };
  const meanCh = a => { let s = 0, n = 0; for (let i = 0; i < a.length; i += 4) { s += a[i] + a[i + 1] + a[i + 2]; n += 3; } return +(s / n).toFixed(3); };
  out.dof = {
    r3_vs_r8_mae: pixDiff(dof3, dof8),
    r4_vs_r8_mae: pixDiff(dof4, dof8),
    r3_vs_r4_mae: pixDiff(dof3, dof4),
    r3_vs_base_mae: pixDiff(dof3, dofBase),
    r4_vs_base_mae: pixDiff(dof4, dofBase),
    r8_vs_base_mae: pixDiff(dof8, dofBase),
    mean_base: meanCh(dofBase), mean_r3: meanCh(dof3), mean_r4: meanCh(dof4), mean_r8: meanCh(dof8)
  };
  return out;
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
const hp = await freePort(), cp = await freePort(), profile = `${process.env.TMPDIR || '/tmp'}/chrome-bench-post-${process.pid}`;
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
  if (flag('--quality')) {
    const q = await evalJS('window.benchQuality()');
    if (flag('--json')) console.log(JSON.stringify(q));
    else console.log(JSON.stringify(q, null, 1));
    cleanup();
    process.exit(0);
  }
  const scenarios = ['off', 'hdr', 'msaa', 'tonemap-aces', 'bloom', 'ssao', 'fxaa', 'taa', 'dof', 'dof-r3'];
  const WORK = {
    off: { cherry: 'directo a canvas 512x512 RGBA8, 1 draw', three: 'directo a canvas 512x512 RGBA8, 1 draw' },
    hdr: { cherry: 'escena 512x512 RGBA16F+depth24, output 1 tap', three: 'RenderPass 512x512 HalfFloat + OutputPass 1 tap' },
    msaa: { cherry: 'escena 4x RGBA16F+depth24, blit resolve, output 1 tap', three: 'render target HalfFloat samples:4 + RenderPass + OutputPass 1 tap' },
    'tonemap-aces': { cherry: 'output 1 tap, ACES Narkowicz', three: 'OutputPass 1 tap, ACESFilmic (RRT/ODT)' },
    bloom: { cherry: '5 niveles RGBA16F: bright 4 taps, 4 down 5x5 gaussiano (sigma 1 texel), blur ancho separable 25+25 taps en 1/32, 4 up bilineal aditivo, composite 5 taps', three: 'UnrealBloom 5 mips RGBA16F: highpass 1, 2x blur separable por mip kernels [6,10,14,18,22] (80 taps), composite 5 mips' },
    ssao: { cherry: 'pase normal+depth (escena), 96 taps hemisferio 4D-Halton + rotacion 4x4 + blur 5x5 exacto en 9 taps bilinear/apply, RGBA16F', three: 'SSAOPass real r187: pase normal+depth (escena), 32 taps hemisferio, blur 5x5 (25 taps), composite, HalfFloat' },
    fxaa: { cherry: 'FXAA 3.11: 9 taps vecindad + hasta 6+6 edge steps + 1 tap final, 512x512 RGBA16F', three: 'FXAAPass real r188: FXAA 3.11 mismo algoritmo (9 + 6+6 + 1), 512x512 HalfFloat' },
    taa: { cherry: '1 pase 512x512 RGBA16F: 1 color + 1 depth + 1 history + 9 vecindad, 2 history targets, jitter 32 puntos + reproyeccion; camara estatica acumula 1/(n+1) con historial exacto, movimiento usa blend configurado', three: 'TAARenderPass real r187 (acumula 32 frames, sin reproyeccion): 1 escena/frame + copia acumulacion + hold, 3 targets HalfFloat' },
    dof: { cherry: 'media resolucion 256x256 RGBA16F: hasta 49 taps disco con radio proporcional al CoC (radius 4) + composicion CoC full-res (1 color + 1 depth + 1 half-res)', three: 'BokehPass real r188: pase depth escena + 41 taps BokehShader + 1 depth, HalfFloat' },
    'dof-r3': { cherry: '1 pase 512x512 RGBA16F: hasta 29 taps disco (radius 3) + 1 depth (menos trabajo que 41 de Bokeh)', three: 'BokehPass real r188: pase depth escena + 41 taps + 1 depth' }
  };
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
      ratio_three_over_cherry: +(t.median / c.median).toFixed(2), loadavg, work: WORK[mode] });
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
