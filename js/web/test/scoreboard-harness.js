// Browser harness for js/web/test/scoreboard.mjs.
// Adapts the scene descriptions, state offsets and three.js counterparts of
// js/web/test/bench-crowd.mjs, lights-bench.mjs, bench-post.mjs, bench-three.mjs
// and bench/browser/suite-common.js to one shared measurement protocol.
//
// Both engines receive the same camera, resolution, clear colour, lights and
// geometry. Instrumentation (GPU timer queries, WebGL/WebGPU allocation tracking
// and JS heap deltas) is installed globally so it applies equally to both.

import * as THREE from 'three';
import * as THREE_WGPU from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { mount } from '/repo/js/web/index.js';
import { createScene } from '/repo/js/web/api.js';

const W = 640, H = 360, DT = 1 / 60;
const YAW = 0.6, PITCH = 0.5, SPACING = 1.5;
const COLORS = [[0.90, 0.38, 0.12], [0.20, 0.75, 0.95], [0.35, 0.80, 0.30], [0.80, 0.80, 0.82]];
const CLEAR = [0.05, 0.06, 0.09], AMB = [0.14, 0.15, 0.18], LDIR = [0.25, 0.45, 0.85];
const WASM = '/repo/js/web/dist/cherry3d-web.wasm';
const DIR_LIGHT_STATE = 70000, LIGHT_STRIDE = 16, I_LIGHT_COUNT = 9000, I_CASCADES = 9006;
const sideOf = n => Math.ceil(Math.sqrt(n));
const camDist = n => sideOf(n) * SPACING * 0.25;
const linColor = c => new THREE.Color().setRGB(c[0], c[1], c[2], THREE.LinearSRGBColorSpace);
const place = (i, n) => {
  const s = sideOf(n), col = i % s, row = Math.floor(i / s);
  return { x: (col - (s - 1) * 0.5) * SPACING, z: (row - (s - 1) * 0.5) * SPACING,
    geom: (col + row) % 2, mat: (i * 7 + Math.floor(i / 13)) % 4, rot: (i % 628) * 0.01 };
};

// ---- uniform GPU/JS memory instrumentation (off except in memory passes) ----
window.__trackMem = false;
const memByOwner = { cherry: { gpu: 0, peak: 0 }, three: { gpu: 0, peak: 0 } };
let memOwner = 'cherry';
const trackMem = (delta) => {
  if (!window.__trackMem) return;
  const m = memByOwner[memOwner];
  m.gpu = Math.max(0, m.gpu + delta);
  if (m.gpu > m.peak) m.peak = m.gpu;
};
const formatBytes = f => {
  const b = (f && typeof f === 'object' && 'byteLength' in f) ? f.byteLength :
    (typeof f === 'number' ? f : 0);
  return b;
};
{
  const orig = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
    const ctx = orig.call(this, kind, ...rest);
    if (kind === 'webgl2' && ctx && !ctx.__scoreWrapped) {
      ctx.__scoreWrapped = true;
      const sizes = new WeakMap();
      const current = () => {
        const a = ctx.getParameter(ctx.ARRAY_BUFFER_BINDING);
        const e = ctx.getParameter(ctx.ELEMENT_ARRAY_BUFFER_BINDING);
        return { a, e };
      };
      for (const [mk, dk] of [['createBuffer', 'deleteBuffer'], ['createTexture', 'deleteTexture'],
        ['createRenderbuffer', 'deleteRenderbuffer']]) {
        const f = ctx[mk].bind(ctx);
        ctx[mk] = (...args) => { const o = f(...args); if (o) sizes.set(o, 0); return o; };
        const d = ctx[dk].bind(ctx);
        ctx[dk] = (...args) => { for (const o of args) if (sizes.has(o)) { trackMem(-sizes.get(o)); sizes.delete(o); } return d(...args); };
      }
      const ob = ctx.bufferData.bind(ctx);
      ctx.bufferData = (target, data, ...r) => {
        const o = current()[target === ctx.ELEMENT_ARRAY_BUFFER ? 'e' : 'a'];
        const sz = formatBytes(data);
        if (o && sizes.has(o)) { trackMem(sz - sizes.get(o)); sizes.set(o, sz); }
        return ob(target, data, ...r);
      };
      const oti = ctx.texImage2D.bind(ctx);
      ctx.texImage2D = (target, level, ...r) => {
        const o = ctx.getParameter(ctx.TEXTURE_BINDING_2D);
        const w = r[(r.length > 6 ? 2 : 1)], h = r[(r.length > 6 ? 3 : 2)];
        if (o && sizes.has(o) && typeof w === 'number' && typeof h === 'number') {
          const sz = Math.max(4, w * h * 4);
          trackMem(sz - sizes.get(o)); sizes.set(o, sz);
        }
        return oti(target, level, ...r);
      };
      const ots = ctx.texStorage2D.bind(ctx);
      ctx.texStorage2D = (target, levels, internal, w, h) => {
        const o = ctx.getParameter(ctx.TEXTURE_BINDING_2D);
        let sz = 0; for (let i = 0; i < levels; i++) sz += Math.max(1, w >> i) * Math.max(1, h >> i) * 4;
        if (o && sizes.has(o)) { trackMem(sz - sizes.get(o)); sizes.set(o, sz); }
        return ots(target, levels, internal, w, h);
      };
      for (const m of ['renderbufferStorage', 'renderbufferStorageMultisample']) {
        const f = ctx[m].bind(ctx);
        ctx[m] = (target, ...r) => {
          const o = ctx.getParameter(ctx.RENDERBUFFER_BINDING);
          const samples = m.endsWith('Multisample') ? r[0] : 1;
          const w = r[m.endsWith('Multisample') ? 2 : 1], h = r[m.endsWith('Multisample') ? 3 : 2];
          const sz = (typeof w === 'number' && typeof h === 'number') ? w * h * 4 * samples : 0;
          if (o && sizes.has(o)) { trackMem(sz - sizes.get(o)); sizes.set(o, sz); }
          return f(target, ...r);
        };
      }
    }
    return ctx;
  };
}
if (typeof GPUDevice !== 'undefined') {
  const gpuSizes = new WeakMap();
  const fmtBpp = f => {
    if (!f) return 4;
    if (/rgba8|bgra8/.test(f)) return 4;
    if (/rgba16|rg32/.test(f)) return 8;
    if (/rgba32/.test(f)) return 16;
    if (/depth24plus|depth32float|r32float/.test(f)) return 4;
    return 4;
  };
  const oc = GPUDevice.prototype.createBuffer;
  GPUDevice.prototype.createBuffer = function (d) {
    const b = oc.call(this, d);
    gpuSizes.set(b, d.size || 0); trackMem(d.size || 0);
    const od = b.destroy.bind(b);
    b.destroy = (...a) => { if (gpuSizes.has(b)) { trackMem(-gpuSizes.get(b)); gpuSizes.delete(b); } return od(...a); };
    return b;
  };
  const ot = GPUDevice.prototype.createTexture;
  GPUDevice.prototype.createTexture = function (d) {
    const t = ot.call(this, d);
    const s = d.size || {}, w = typeof s === 'number' ? s : (s.width || 1),
      h = typeof s === 'number' ? s : (s.height || 1), dep = typeof s === 'number' ? 1 : (s.depthOrArrayLayers || 1);
    let sz = w * h * dep * fmtBpp(d.format) * (d.sampleCount || 1);
    if (d.mipLevelCount && d.mipLevelCount > 1) sz = Math.round(sz * 4 / 3);
    gpuSizes.set(t, sz); trackMem(sz);
    const od = t.destroy.bind(t);
    t.destroy = (...a) => { if (gpuSizes.has(t)) { trackMem(-gpuSizes.get(t)); gpuSizes.delete(t); } return od(...a); };
    return t;
  };
}

// ---- WebGPU canvas texture capture (headless Chrome cannot composite Vulkan canvases) ----
const gpuCanvasInfo = new WeakMap();
if (typeof GPUCanvasContext !== 'undefined') {
  const oConf = GPUCanvasContext.prototype.configure;
  GPUCanvasContext.prototype.configure = function (d) {
    if (this.canvas) gpuCanvasInfo.set(this.canvas, { context: this, device: d.device, format: d.format });
    return oConf.call(this, d);
  };
}
async function grabGpuTexture(canvas) {
  const info = gpuCanvasInfo.get(canvas);
  if (!info) return null;
  const { context, device, format } = info;
  const tex = context.getCurrentTexture();
  const w = tex.width, h = tex.height, row = (w * 4 + 255) & ~255;
  const buf = device.createBuffer({ size: row * h, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const enc = device.createCommandEncoder();
  enc.copyTextureToBuffer({ texture: tex }, { buffer: buf, bytesPerRow: row }, [w, h]);
  device.queue.submit([enc.finish()]);
  await buf.mapAsync(GPUMapMode.READ);
  const src = new Uint8Array(buf.getMappedRange()), out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) out.set(src.subarray(y * row, y * row + w * 4), y * w * 4);
  if (format.startsWith('bgra'))
    for (let i = 0; i < out.length; i += 4) { const r = out[i]; out[i] = out[i + 2]; out[i + 2] = r; }
  buf.unmap(); buf.destroy();
  return out;
}

// ---- WebGPU timestamp-query instrumentation (off except in GPU timing passes) ----
window.__wgPending = [];
window.__wgTimingOn = false;
// Both engines get the same timestamp-query capability, even when one of them
// does not request optional features on its own (measurement-only hook).
if (typeof GPUAdapter !== 'undefined') {
  const oReq = GPUAdapter.prototype.requestDevice;
  GPUAdapter.prototype.requestDevice = function (d = {}) {
    if (this.features.has('timestamp-query')) {
      const f = [...new Set([...(d.requiredFeatures || []), 'timestamp-query'])];
      return oReq.call(this, { ...d, requiredFeatures: f });
    }
    return oReq.call(this, d);
  };
}
if (typeof GPUCommandEncoder !== 'undefined') {
  const oBeginR = GPUCommandEncoder.prototype.beginRenderPass;
  GPUCommandEncoder.prototype.beginRenderPass = function (...a) { if (this.__wgMark) this.__wgMark(); return oBeginR.apply(this, a); };
  const oBeginC = GPUCommandEncoder.prototype.beginComputePass;
  GPUCommandEncoder.prototype.beginComputePass = function (...a) { if (this.__wgMark) this.__wgMark(); return oBeginC.apply(this, a); };
  const oCopy = GPUCommandEncoder.prototype.copyBufferToBuffer;
  GPUCommandEncoder.prototype.copyBufferToBuffer = function (...a) { if (this.__wgMark) this.__wgMark(); return oCopy.apply(this, a); };
  const oFinish = GPUCommandEncoder.prototype.finish;
  GPUCommandEncoder.prototype.finish = function (...a) {
    if (this.__wgEnd) this.__wgEnd();
    return oFinish.apply(this, a);
  };
  const oCreate = GPUDevice.prototype.createCommandEncoder;
  GPUDevice.prototype.createCommandEncoder = function (...a) {
    const enc = oCreate.apply(this, a);
    if (window.__wgTimingOn && this.features.has('timestamp-query')) {
      const qset = this.createQuerySet({ type: 'timestamp', count: 2 });
      const res = this.createBuffer({ size: 16, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
      let started = false;
      enc.__wgMark = () => { if (!started) { started = true; enc.writeTimestamp(qset, 0); } };
      enc.__wgEnd = () => {
        if (!started) enc.writeTimestamp(qset, 0);
        enc.writeTimestamp(qset, 1);
        enc.resolveQuerySet(qset, 0, 2, res, 0);
        const mapbuf = this.createBuffer({ size: 16, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
        enc.copyBufferToBuffer(res, 0, mapbuf, 0, 16);
        window.__wgPending.push({ mapbuf, qset, res });
      };
    }
    return enc;
  };
}
async function drainGpuTimings() {
  const list = window.__wgPending.splice(0);
  const out = [];
  await Promise.all(list.map(async p => {
    try {
      await p.mapbuf.mapAsync(GPUMapMode.READ);
      const t = new BigUint64Array(p.mapbuf.getMappedRange());
      out.push(Number(t[1] - t[0]) / 1e6);
      p.mapbuf.unmap();
    } catch {} finally {
      p.qset.destroy(); p.res.destroy(); p.mapbuf.destroy();
    }
  }));
  return out;
}

// ---- shared engine wrappers ----
const dbOf = app => new Uint8Array(app.bridge.exports.memory.buffer, app.bridge.state.db, 67108864);
function wrapCherry(canvas, app, extra = {}) {
  const bridge = app.bridge;
  const backend = bridge.backend || 'webgl2';
  const gl = backend === 'webgpu' ? null : canvas.getContext('webgl2');
  let frameNo = 0;
  return {
    canvas, bridge, backend, app, gl,
    device: bridge.device || null,
    step: (t) => app.frame(t === undefined ? frameNo++ * DT : t),
    info: () => {
      const si = app.si(), out = new Uint32Array(bridge.exports.memory.buffer, bridge.state.out, 8);
      return { draws: si[15], fallback: out[4], dropped: out[5],
        wasmBytes: bridge.exports.memory.buffer.byteLength, ...extra };
    },
    dispose: () => { try { app.dispose(); } catch {} canvas.remove(); },
  };
}
async function cherryBase(backend, opts = {}) {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  if (backend === 'webgpu') c.dataset.backend = 'webgpu';
  const cam = opts.camera || { position: [camDist(opts.n || 1) * Math.cos(PITCH) * Math.sin(YAW),
    camDist(opts.n || 1) * Math.sin(PITCH), camDist(opts.n || 1) * Math.cos(PITCH) * Math.cos(YAW)],
    target: [0, 0, 0], fov: 0.9, near: 0.5, far: 4000 };
  const app = await createScene(c, {
    wasmUrl: WASM, backend: backend === 'webgpu' ? 'webgpu' : undefined,
    gltf: opts.gltf, env: opts.env, autoStart: false,
    camera: cam,
    light: { ambient: AMB, direction: LDIR, color: [1, 1, 1], clear: CLEAR },
  });
  app.pause();
  await app.whenReady();
  app.si()[800] = 0xFFFFFFFF;
  app.si()[8230] = 0;
  return wrapCherry(c, app);
}
async function threeBase(backend, n = 1) {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  let renderer;
  if (backend === 'webgpu') {
    renderer = new THREE_WGPU.WebGPURenderer({ canvas: c, antialias: false, alpha: false });
    await renderer.init();
  } else {
    renderer = new THREE.WebGLRenderer({ canvas: c, antialias: false, alpha: false, preserveDrawingBuffer: true });
  }
  renderer.setPixelRatio(1); renderer.setSize(W, H, false);
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setClearColor(new THREE.Color().setRGB(CLEAR[0], CLEAR[1], CLEAR[2], THREE.LinearSRGBColorSpace), 1);
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(0.9 * 180 / Math.PI, W / H, 0.5, 4000);
  const d = camDist(n), cp = Math.cos(PITCH);
  cam.position.set(d * cp * Math.sin(YAW), d * Math.sin(PITCH), d * cp * Math.cos(YAW));
  cam.lookAt(0, 0, 0); cam.updateMatrixWorld(true);
  const sun = new THREE.DirectionalLight(0xffffff, Math.PI);
  sun.position.set(...LDIR); scene.add(sun);
  const amb = new THREE.AmbientLight(0xffffff, Math.PI);
  amb.color.setRGB(AMB[0], AMB[1], AMB[2], THREE.LinearSRGBColorSpace); scene.add(amb);
  return { canvas: c, renderer, scene, cam, sun, ambient: amb, backend,
    gl: backend === 'webgpu' ? null : renderer.getContext(),
    device: backend === 'webgpu' ? (renderer.backend?.device || null) : null };
}
function wrapThree(b, update, extra = {}) {
  let f = 0;
  return {
    canvas: b.canvas, renderer: b.renderer, backend: b.backend, gl: b.gl, device: b.device,
    step: (t) => { const tt = t === undefined ? f++ * DT : t; if (update) update(tt); b.renderer.render(b.scene, b.cam); },
    info: () => ({ draws: b.renderer.info?.render?.calls ?? 0,
      geometries: b.renderer.info?.memory?.geometries ?? 0,
      textures: b.renderer.info?.memory?.textures ?? 0, ...extra }),
    dispose: () => { try { b.renderer.dispose(); } catch {} if (b.backend === 'webgl2') { try { b.renderer.forceContextLoss(); } catch {} } b.canvas.remove(); },
  };
}
const geomsOf = () => [new THREE.BoxGeometry(0.8, 0.8, 0.8), new THREE.SphereGeometry(0.45, 8, 6)];
const matsOf = () => COLORS.map(c => new THREE.MeshLambertMaterial({ color: linColor(c) }));

// ---- reusable crowd builder (from bench-crowd.mjs) ----
function crowdThree(b, n, moving, transparent = false) {
  const geoms = geomsOf(), mats = matsOf();
  if (transparent) for (const m of mats) { m.transparent = true; m.opacity = 0.5; m.depthWrite = false; }
  const meshes = [], rot = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const p = place(i, n), m = new THREE.Mesh(geoms[p.geom], mats[p.mat]);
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
async function crowdCherry(backend, n, moving, transparent = false) {
  const c = await cherryBase(backend, { n });
  c.app.crowd(n, (moving ? 1 : 0) | (transparent ? 4 : 0));
  return c;
}

// ---- post chain (from bench-post.mjs; SSAO/TAA shaders are the r187 stock
// passes copied there because r188 no longer ships them) ----
const SSAO_SHADER = {
  uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, size: { value: new THREE.Vector2(W, H) },
    bias: { value: 0.01 }, intensity: { value: 0.75 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `precision highp float; uniform sampler2D tDiffuse, tDepth; uniform vec2 size;
    uniform float bias, intensity; varying vec2 vUv;
    void main() {
      vec2 texel = 1.0 / size; float cd = texture2D(tDepth, vUv).r;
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
    }`,
};
const TAA_SHADER = {
  uniforms: { tDiffuse: { value: null }, tHistory: { value: null }, blend: { value: 0.1 },
    texel: { value: new THREE.Vector2(1 / W, 1 / H) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `precision highp float; uniform sampler2D tDiffuse, tHistory; uniform float blend;
    uniform vec2 texel; varying vec2 vUv;
    void main() {
      vec3 cur = texture2D(tDiffuse, vUv).rgb, hist = texture2D(tHistory, vUv).rgb;
      vec3 lo = cur, hi = cur;
      for (int dy = -1; dy <= 1; dy++) for (int dx = -1; dx <= 1; dx++) {
        vec3 s = texture2D(tDiffuse, vUv + vec2(float(dx), float(dy)) * texel).rgb;
        lo = min(lo, s); hi = max(hi, s);
      }
      hist = clamp(hist, lo, hi);
      gl_FragColor = vec4(cur * blend + hist * (1.0 - blend), 1.0);
    }`,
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
  dispose() { this.quad.dispose(); this.mat.dispose(); this.rt.dispose(); }
}
function threePost(b) {
  const composer = new EffectComposer(b.renderer);
  composer.addPass(new RenderPass(b.scene, b.cam));
  const depth = new THREE.DepthTexture(W, H);
  composer.renderTarget1.depthTexture = depth;
  const ssao = new ShaderPass(SSAO_SHADER);
  ssao.uniforms.tDepth.value = depth;
  composer.addPass(ssao);
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(W, H), 0.8, 0.4, 0.9));
  composer.addPass(new BokehPass(b.scene, b.cam, { focus: 4, aperture: 0.00015, maxblur: 0.01 }));
  const history = new THREE.WebGLRenderTarget(W, H);
  const taa = new ShaderPass(TAA_SHADER);
  taa.uniforms.tHistory.value = history.texture;
  composer.addPass(taa);
  composer.addPass(new HistoryPass(history));
  composer.addPass(new FXAAPass());
  composer.addPass(new OutputPass());
  return wrapThree(b, () => composer.render(), { postPasses: composer.passes.length });
}

// ---- GLB / HDR helper ----
async function loadGltfScene(url) {
  const g = await new GLTFLoader().loadAsync(url);
  return g;
}
function gltfBox(g, scale = 1, shadows = false) {
  const root = g.scene;
  root.traverse(o => { if (o.isMesh) {
    if (shadows) { o.castShadow = true; o.receiveShadow = true; }
  }});
  return root;
}

// ---- case builders: id -> async (backend, spec) => {cherry, three} ----
const builders = {
  first_frame: async (backend, spec) => {
    const cherry = await cherryBase(backend, { n: 1, gltf: spec.gltf, env: spec.env });
    cherry.step(0);
    const b = await threeBase(backend, 1);
    const g = await loadGltfScene(spec.gltf);
    b.scene.add(g.scene);
    if (spec.env) {
      const hdr = await new HDRLoader().loadAsync(spec.env);
      const pm = new THREE.PMREMGenerator(b.renderer);
      b.scene.environment = pm.fromEquirectangular(hdr).texture;
      b.scene.environmentIntensity = 1;
      hdr.dispose(); pm.dispose();
    }
    return { cherry, three: wrapThree(b) };
  },
  meshes_1: async (backend) => {
    const cherry = await cherryBase(backend, { n: 1 });
    const g = cherry.app.geometry({ box: [1, 1, 1] });
    const m = cherry.app.material([0.90, 0.38, 0.12, 1]);
    const mesh = cherry.app.mesh({ geometry: g, material: m });
    const b = await threeBase(backend, 1);
    b.scene.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshLambertMaterial({ color: linColor(COLORS[0]) })));
    return { cherry, three: wrapThree(b) };
  },
  meshes_400: async (backend) => ({
    cherry: await crowdCherry(backend, 400, false),
    three: crowdThree(await threeBase(backend, 400), 400, false),
  }),
  meshes_10000: async (backend) => ({
    cherry: await crowdCherry(backend, 10000, false),
    three: crowdThree(await threeBase(backend, 10000), 10000, false),
  }),
  instanced: async (backend) => {
    const n = 4000;
    const cherry = await crowdCherry(backend, n, false);
    const b = await threeBase(backend, n);
    const geoms = geomsOf(), mats = [new THREE.MeshLambertMaterial({ color: 0xffffff })];
    const items = [[], []];
    for (let i = 0; i < n; i++) items[place(i, n).geom].push(place(i, n));
    const o = new THREE.Object3D();
    for (let g = 0; g < 2; g++) {
      const im = new THREE.InstancedMesh(geoms[g], mats[0], items[g].length);
      items[g].forEach((p, k) => {
        o.position.set(p.x, 0, p.z); o.rotation.set(0, p.rot, 0); o.updateMatrix();
        im.setMatrixAt(k, o.matrix); im.setColorAt(k, linColor(COLORS[p.mat]));
      });
      b.scene.add(im);
    }
    return { cherry, three: wrapThree(b, null, { idiomatic: 'InstancedMesh' }) };
  },
  moving_10000: async (backend) => ({
    cherry: await crowdCherry(backend, 10000, true),
    three: crowdThree(await threeBase(backend, 10000), 10000, true),
  }),
  materials_many: async (backend) => {
    const b = await threeBase(backend, 64);
    const g = new THREE.BoxGeometry(0.7, 0.7, 0.7);
    for (let i = 0; i < 64; i++) {
      const p = place(i, 64);
      const m = new THREE.MeshLambertMaterial({ color: linColor([(i % 8) / 8, (Math.floor(i / 8)) / 8, (i * 7 % 11) / 11]) });
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(p.x, 0, p.z); b.scene.add(mesh);
    }
    const three = wrapThree(b, null, { materials: 64 });
    // cherry3d web runtime caps MAX_MATERIALS at 32 (examples/web-runtime/abi.blood).
    const cherry = { unsupported: 'MAX_MATERIALS=32 en examples/web-runtime/abi.blood (64 solicitados)' };
    return { cherry, three };
  },
  transparent: async (backend) => ({
    cherry: await crowdCherry(backend, 400, false, true),
    three: crowdThree(await threeBase(backend, 400), 400, false, true),
  }),
  skinning_1: async (backend, spec) => skinningCase(backend, spec, 1),
  skinning_50: async (backend, spec) => skinningCase(backend, spec, 50),
  skinning_200: async (backend, spec) => skinningCase(backend, spec, 200),
  morph: async (backend, spec) => {
    const cherry = await cherryBase(backend, { n: 1, gltf: spec.morphGltf });
    const b = await threeBase(backend, 1);
    const g = await loadGltfScene(spec.morphGltf);
    b.scene.add(g.scene);
    const mixer = g.animations?.length ? new THREE.AnimationMixer(g.scene) : null;
    if (mixer) mixer.clipAction(g.animations[0]).play();
    return { cherry, three: wrapThree(b, t => { if (mixer) mixer.setTime(t); }) };
  },
  shadows: async (backend, spec) => {
    // Equivalente declarado: cherry3d usa 2 cascadas, three.js r188 una sola
    // DirectionalLight con shadow map 512 (la diferencia visual se publica).
    const cherry = await cherryBase(backend, { n: 1, gltf: spec.gltf });
    cherry.app.light({ cascades: 2 });
    const b = await threeBase(backend, 1);
    b.renderer.shadowMap.enabled = true; b.renderer.shadowMap.type = THREE.PCFShadowMap;
    const g = await loadGltfScene(spec.gltf);
    gltfBox(g, 1, true);
    b.scene.add(g.scene);
    b.sun.castShadow = true; b.sun.shadow.mapSize.set(512, 512); b.sun.shadow.bias = -0.0015;
    const sc = b.sun.shadow.camera;
    sc.left = -6; sc.right = 6; sc.top = 6; sc.bottom = -6; sc.near = 0.1; sc.far = 40;
    return { cherry, three: wrapThree(b) };
  },
  lights_1: async (backend, spec) => lightsCase(backend, spec, 1),
  lights_64: async (backend, spec) => lightsCase(backend, spec, 64),
  lights_256: async (backend, spec) => lightsCase(backend, spec, 256),
  post: async (backend, spec) => {
    const cherry = await cherryBase(backend, { n: 1, gltf: spec.gltf });
    const f = cherry.app.sf(), i = cherry.app.si();
    i[8230] = 1 | 2 | 4 | 8 | 16 | 32;
    f[56] = 1; f[57] = 1; f[58] = 0.8; f[59] = 0.01; f[60] = 0.75;
    f[61] = 0.1; f[62] = 0.4; f[63] = 12; i[8240] = 3;
    const b = await threeBase(backend, 1);
    b.scene.add(gltfBox(await loadGltfScene(spec.gltf)));
    if (backend === 'webgpu') return { cherry, three: { unsupported: 'EffectComposer (WebGL2) no compostea sobre WebGPURenderer en r188' } };
    return { cherry, three: threePost(b) };
  },
  lines: async (backend) => {
    const cherry = await cherryBase(backend, { n: 1 });
    const a = dbOf(cherry.app);
    const base = 10485760;
    for (let k = 0; k < 400; k++) {
      const f = new Float32Array(a.buffer, a.byteOffset + base + k * 64, 16);
      const x = -2 + (k % 20) * 0.2, y = -1.8 + Math.floor(k / 20) * 0.18;
      f.set([x, y, 0, 6, x + 0.14, y + 0.1, 0, 0, 0.9, 0.5, 0.2, 1, 0, 0, 1, 0]);
    }
    cherry.app.si()[8250] = 400;
    const b = await threeBase(backend, 1);
    const pts = [];
    for (let k = 0; k < 400; k++) {
      const x = -2 + (k % 20) * 0.2, y = -1.8 + Math.floor(k / 20) * 0.18;
      pts.push(x, y, 0, x + 0.14, y + 0.1, 0);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    b.scene.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xe68033 })));
    return { cherry, three: wrapThree(b) };
  },
  points: async (backend) => {
    const cherry = await cherryBase(backend, { n: 1 });
    const a = dbOf(cherry.app);
    const base = 16925760;
    for (let k = 0; k < 1000; k++) {
      const f = new Float32Array(a.buffer, a.byteOffset + base + k * 64, 16);
      const x = -2 + (k % 40) * 0.1, y = -1.8 + Math.floor(k / 40) * 0.14;
      f.set([x, y, 0, 12, 0, 0, 2, 0.1, 1, 0.1, 0.8, 1, 0, 0, 1, 1]);
    }
    cherry.app.si()[8251] = 1000;
    const b = await threeBase(backend, 1);
    const pts = new Float32Array(1000 * 3);
    for (let k = 0; k < 1000; k++) {
      pts[k * 3] = -2 + (k % 40) * 0.1; pts[k * 3 + 1] = -1.8 + Math.floor(k / 40) * 0.14;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
    b.scene.add(new THREE.Points(geo, new THREE.PointsMaterial({ size: 8, sizeAttenuation: false, color: 0x1affcc })));
    return { cherry, three: wrapThree(b) };
  },
  sprites: async (backend) => {
    const cherry = await cherryBase(backend, { n: 1 });
    const a = dbOf(cherry.app);
    for (let k = 0; k < 600; k++) {
      const f = new Float32Array(a.buffer, a.byteOffset + 16925760 + k * 64, 16);
      const x = -2 + (k % 30) * 0.13, y = -1.7 + Math.floor(k / 30) * 0.17;
      f.set([x, y, 0, 24, 24, 0, 0, 2, 0.2, 0.8, 1, 0.7, 0, 0, 1, 1]);
    }
    cherry.app.si()[8251] = 600;
    cherry.app.si()[11000] = 0; // particles off, sprite point batch only
    const b = await threeBase(backend, 1);
    const mat = new THREE.SpriteMaterial({ color: linColor([0.2, 0.8, 1]), transparent: true, opacity: 0.7 });
    for (let k = 0; k < 600; k++) {
      const s = new THREE.Sprite(mat);
      s.position.set(-2 + (k % 30) * 0.13, -1.7 + Math.floor(k / 30) * 0.17, 0);
      s.scale.set(0.24, 0.24, 1); b.scene.add(s);
    }
    return { cherry, three: wrapThree(b) };
  },
  text: async (backend, spec) => {
    const cherry = await cherryBase(backend, { n: 1 });
    const a = dbOf(cherry.app);
    const url = '/repo/js/web/assets/dejavu_sdf.bin';
    for (let k = 0; k < url.length; k++) a[25165568 + k] = url.charCodeAt(k);
    a[25165568 + url.length] = 0;
    cherry.app.si()[8276] = 1536; cherry.app.si()[8277] = 1536;
    cherry.app.si()[8278] = 0; cherry.app.si()[8279] = url.length + 1;
    cherry.app.sf()[11000] = 48; cherry.app.sf()[11001] = 0;
    cherry.app.sf()[11002] = 0.4; cherry.app.sf()[11003] = 0;
    cherry.app.sf()[11004] = 1; cherry.app.sf()[11005] = 1;
    cherry.app.sf()[11006] = 1; cherry.app.sf()[11007] = 1;
    const bytes = new TextEncoder().encode('Cherry3D 0123456789\nPBR score');
    a.set(bytes, 23400000);
    cherry.app.si()[8252] = bytes.length;
    cherry.app.si()[8256] = 1;
    await cherry.bridge.whenReady();
    const b = await threeBase(backend, 1);
    // three.js r188 core has no SDF text primitive; TextGeometry requires a
    // typeface JSON + FontLoader (not shipped with r188).
    return { cherry, three: { unsupported: 'sin primitiva de texto SDF en three.js r188 core (requiere TextGeometry + fuente JSON externa)' } };
  },
  picking: async (backend, spec) => {
    const cherry = await cherryBase(backend, { n: 1 });
    const g = cherry.app.geometry({ sphere: [2.0, 32, 24] });
    const m = cherry.app.material([0.90, 0.38, 0.12, 1]);
    cherry.app.mesh({ geometry: g, material: m });
    const b = await threeBase(backend, 1);
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(2, 32, 24),
      new THREE.MeshLambertMaterial({ color: linColor(COLORS[0]) }));
    b.scene.add(mesh);
    const raycaster = new THREE.Raycaster(), target = new THREE.Vector2(0, 0);
    return { cherry, three: wrapThree(b, () => { raycaster.setFromCamera(target, b.cam); raycaster.intersectObject(mesh); },
      { idiomatic: 'Raycaster.intersectObject' }) };
  },
  dyn_geometry: async (backend) => {
    const cherry = await cherryBase(backend, { n: 1 });
    const g = cherry.app.geometry({ box: [1, 1, 1] });
    const m = cherry.app.material([0.90, 0.38, 0.12, 1]);
    cherry.app.mesh({ geometry: g, material: m });
    const sf = cherry.app.sf();
    const idx = 2240 + g * 12;
    const c = wrapCherry(cherry.canvas, cherry.app, { idiomatic: 'custom geometry slot rewrite' });
    const origStep = c.step;
    c.step = (t) => { sf[idx] = 1 + 0.3 * Math.sin((t || 0) * 3); sf[idx + 1] = 1 + 0.2 * Math.cos((t || 0) * 3); origStep(t); };
    const b = await threeBase(backend, 1);
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const pos = geo.attributes.position, base = new Float32Array(pos.array);
    b.scene.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: linColor(COLORS[0]) })));
    return { cherry: c, three: wrapThree(b, t => {
      for (let k = 0; k < pos.count; k++) {
        pos.array[k * 3] = base[k * 3] * (1 + 0.3 * Math.sin(t * 3));
        pos.array[k * 3 + 1] = base[k * 3 + 1] * (1 + 0.2 * Math.cos(t * 3));
      }
      pos.needsUpdate = true;
      geo.computeVertexNormals();
    }, { idiomatic: 'BufferAttribute.needsUpdate' }) };
  },
  textures_large: async (backend, spec) => {
    const cherry = await cherryBase(backend, { n: 1, gltf: spec.bigtexGltf });
    const b = await threeBase(backend, 1);
    b.scene.add(gltfBox(await loadGltfScene(spec.bigtexGltf)));
    return { cherry, three: wrapThree(b) };
  },
  resize: async (backend) => {
    const cherry = await cherryBase(backend, { n: 1 });
    const g = cherry.app.geometry({ box: [1, 1, 1] });
    cherry.app.mesh({ geometry: g, material: cherry.app.material([0.90, 0.38, 0.12, 1]) });
    const b = await threeBase(backend, 1);
    b.scene.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshLambertMaterial({ color: linColor(COLORS[0]) })));
    const sizes = [[640, 360], [480, 270], [640, 360], [512, 288]];
    let k = 0;
    const origC = cherry.step;
    const ct = wrapThree(b);
    const origT = ct.step;
    cherry.step = (t) => {
      const [w, h] = sizes[k % sizes.length];
      cherry.canvas.style.width = w + 'px'; cherry.canvas.style.height = h + 'px';
      origC(t);
    };
    ct.step = (t) => {
      const [w, h] = sizes[k % sizes.length];
      b.renderer.setSize(w, h, false);
      b.cam.aspect = w / h; b.cam.updateProjectionMatrix();
      origT(t); k++;
    };
    return { cherry, three: ct };
  },
  leaks: async (backend) => {
    // Idiomatic create/destroy of geometries, materials and meshes on a scene
    // (scoreResourceCycle below measures full engine create+dispose).
    const cherry = await cherryBase(backend, { n: 1 });
    const g = cherry.app.geometry({ box: [0.2, 0.2, 0.2] });
    const m = cherry.app.material([0.9, 0.4, 0.1, 1]);
    const si = cherry.app.si(), sf = cherry.app.sf();
    const cstep = cherry.step;
    cherry.step = (t) => {
      // api.js has no mesh/geometry/material deletion (fixed 128/32/32 slots;
      // mesh.dispose() only sets visible=0). Recycle a ring of 20 mesh slots,
      // writing the same state words api.js.mesh() writes, to keep the
      // create/destroy loop bounded and comparable to three.js.
      for (let k = 0; k < 20; k++) {
        const slot = 32 + k;
        si[320 + slot * 2] = g; si[320 + slot * 2 + 1] = m;
        si[576 + slot] = 0;
        sf[192 + slot * 16] = 1; sf[192 + slot * 16 + 5] = 1;
        sf[192 + slot * 16 + 10] = 1; sf[192 + slot * 16 + 15] = 1;
        sf[192 + slot * 16 + 12] = (k - 10) * 0.3;
        si[576 + slot] = 1;
        si[576 + slot] = 0;
      }
      cstep(t);
    };
    const b = await threeBase(backend, 1);
    const ct = wrapThree(b);
    const origT = ct.step;
    ct.step = (t) => {
      for (let k = 0; k < 20; k++) {
        const geo = new THREE.BoxGeometry(0.2, 0.2, 0.2);
        const mat = new THREE.MeshLambertMaterial({ color: 0xff8800 });
        const m = new THREE.Mesh(geo, mat); b.scene.add(m);
        b.scene.remove(m); geo.dispose(); mat.dispose();
      }
      origT(t);
    };
    return { cherry, three: ct };
  },
  pbr_accuracy: async (backend, spec) => {
    const cherry = await cherryBase(backend, { n: 1, gltf: spec.gltf, env: spec.env });
    const b = await threeBase(backend, 1);
    const camPos = cherry.app.camera.position;
    b.cam.position.set(...camPos); b.cam.lookAt(0, 0, 0); b.cam.updateMatrixWorld();
    b.renderer.outputColorSpace = THREE.SRGBColorSpace;
    b.renderer.setClearColor(new THREE.Color().setRGB(CLEAR[0], CLEAR[1], CLEAR[2], THREE.SRGBColorSpace), 1);
    const hdr = await new HDRLoader().loadAsync(spec.env);
    const pm = new THREE.PMREMGenerator(b.renderer);
    b.scene.environment = pm.fromEquirectangular(hdr).texture;
    b.scene.environmentIntensity = 1;
    hdr.dispose(); pm.dispose();
    const g = await loadGltfScene(spec.gltf);
    gltfBox(g);
    b.scene.add(g.scene);
    b.sun.intensity = 1;
    b.ambient.intensity = 0.25;
    return { cherry, three: wrapThree(b) };
  },
};

async function skinningCase(backend, spec, count) {
  const cherry = await cherryBase(backend, { n: count, gltf: spec.skinGltf });
  cherry.app.crowd(count, 0);
  const b = await threeBase(backend, count);
  const g = await loadGltfScene(spec.skinGltf);
  const clip = g.animations?.[0];
  const mixers = [];
  const root = new THREE.Group();
  // crowd_gltf spaces instances by sf[F_BOUNDS_R] * 1.6; use the same step.
  const step = cherry.app.sf()[35] * 1.6 || 1.4;
  const s = sideOf(count);
  for (let i = 0; i < count; i++) {
    const clone = cloneSkinned(g.scene);
    const col = i % s, row = Math.floor(i / s);
    clone.position.set((col - (s - 1) * 0.5) * step, 0, (row - (s - 1) * 0.5) * step);
    root.add(clone);
    if (clip) {
      const mixer = new THREE.AnimationMixer(clone);
      mixer.clipAction(clip).play();
      mixers.push(mixer);
    }
  }
  b.scene.add(root);
  const sf = cherry.app.sf();
  const d = sf[5], cp = Math.cos(sf[4]);
  b.cam.position.set(d * cp * Math.sin(sf[3]), d * Math.sin(sf[4]), d * cp * Math.cos(sf[3]));
  b.cam.lookAt(sf[6], sf[7], sf[8]); b.cam.updateMatrixWorld();
  return { cherry, three: wrapThree(b, t => { for (const m of mixers) m.setTime(t); }) };
}

async function lightsCase(backend, spec, n) {
  const cherry = await cherryBase(backend, { n: 1, gltf: spec.gltf });
  const side = Math.round(Math.sqrt(n));
  const lights = [];
  for (let i = 0; i < n; i++) {
    const gx = i % side, gy = (i / side) | 0;
    lights.push({ pos: [-2.0 + gx * 4 / Math.max(1, side - 1), -1.2 + gy * 2.4 / Math.max(1, side - 1), 0.6],
      color: [0.16, 0.14 + 0.03 * (gx / side), 0.12 + 0.03 * (gy / side)], distance: 2.8, decay: 2 });
  }
  const df = cherry.app.df(), si = cherry.app.si();
  si[I_LIGHT_COUNT] = n; si[I_CASCADES] = 0;
  cherry.app.sf()[19] = 0; cherry.app.sf()[20] = 0; cherry.app.sf()[21] = 0;
  lights.forEach((L, i) => {
    const o = DIR_LIGHT_STATE + i * LIGHT_STRIDE;
    df.set([L.pos[0], L.pos[1], L.pos[2], L.distance, L.color[0], L.color[1], L.color[2],
      0, 0, 0, 1, L.decay, 0, 0, -1, 1], o);
  });
  const b = await threeBase(backend, 1);
  b.sun.intensity = 0; b.ambient.intensity = 0;
  b.scene.add(gltfBox(await loadGltfScene(spec.gltf)));
  const three = wrapThree(b);
  const batch = n > 64 ? 64 : 0;
  if (batch) {
    // Same depth pre-pass + additive accumulation fallback as lights-bench.mjs,
    // the largest shader three.js r188 can compile on this GPU.
    const rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, format: THREE.RGBAFormat });
    const pre = new THREE.Scene();
    const depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false });
    const src = b.scene.children[0];
    const dclone = src.clone(); dclone.traverse(o => { if (o.isMesh) o.material = depthOnly; });
    pre.add(dclone);
    const qcam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quad = new THREE.Scene();
    quad.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: { t: { value: rt.texture } },
      vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: 'precision highp float;uniform sampler2D t;vec3 srgb(vec3 c){return mix(1.055*pow(max(c,vec3(0.)),vec3(0.4166666667))-0.055,c*12.92,vec3(lessThanEqual(c,vec3(0.0031308))));}void main(){gl_FragColor=vec4(srgb(clamp(texture(t,gl_FragCoord.xy/vec2(' + W + '.0,' + H + '.0)).rgb,0.,1.)),1.);}',
    })));
    const passes = [];
    for (let k = 0; k < n; k += batch) {
      const part = new THREE.Scene();
      const clone = src.clone();
      clone.traverse(o => { if (o.isMesh) { o.material = o.material.clone();
        o.material.blending = THREE.AdditiveBlending; o.material.transparent = false; o.material.depthWrite = false; } });
      part.add(clone);
      lights.slice(k, k + batch).forEach(L => {
        const p = new THREE.PointLight(linColor(L.color), 1, L.distance, L.decay);
        p.position.set(...L.pos); part.add(p);
      });
      passes.push(part);
    }
    three.step = () => {
      b.renderer.setRenderTarget(rt); b.renderer.autoClear = false; b.renderer.clear(true, true, true);
      b.renderer.render(pre, b.cam);
      for (const part of passes) b.renderer.render(part, b.cam);
      b.renderer.setRenderTarget(null); b.renderer.autoClear = true;
      b.renderer.render(quad, qcam);
    };
    three.info().threePath = 'depth pre-pass + ' + Math.ceil(n / batch) + ' additive passes of ' + batch + ' lights';
  } else {
    lights.forEach(L => {
      const p = new THREE.PointLight(linColor(L.color), 1, L.distance, L.decay);
      p.position.set(...L.pos); b.scene.add(p);
    });
  }
  return { cherry, three };
}

// ---- measurement protocol ----
const median = xs => { const s = xs.slice().sort((a, b) => a - b); return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2; };
const px4 = new Uint8Array(4);
function syncGl(gl) { gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px4); }
async function syncEngine(e) {
  if (e.backend === 'webgpu') {
    if (e.device) await e.device.queue.onSubmittedWorkDone();
  } else syncGl(e.gl);
}
async function grabEngine(e) {
  if (e.backend === 'webgpu') return await grabGpuTexture(e.canvas);
  const gl = e.gl, w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
  const out = new Uint8Array(w * h * 4);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, out);
  return out;
}
async function measureGpu(e, frames) {
  if (e.backend === 'webgl2') {
    const gl = e.gl, ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    if (!ext) return null;
    const q = gl.createQuery();
    gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
    for (let i = 0; i < frames; i++) e.step((i + 1) * DT);
    gl.endQuery(ext.TIME_ELAPSED_EXT);
    let out = null;
    for (let k = 0; k < 60; k++) {
      await new Promise(r => setTimeout(r, 5));
      if (gl.getParameter(ext.GPU_DISJOINT_EXT)) break;
      if (gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) {
        out = +(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6 / frames).toFixed(4); break;
      }
    }
    gl.deleteQuery(q);
    return out;
  }
  window.__wgPending = [];
  window.__wgTimingOn = true;
  for (let i = 0; i < frames; i++) e.step((i + 1) * DT);
  await syncEngine(e);
  window.__wgTimingOn = false;
  const xs = await drainGpuTimings();
  return xs.length ? +median(xs).toFixed(4) : null;
}

window.scoreSetup = async (spec) => {
  if (window.score) {
    try { window.score.cherry?.dispose?.(); } catch {}
    try { window.score.three?.dispose?.(); } catch {}
    window.score = null;
  }
  window.__err.length = 0;
  const builder = builders[spec.id];
  if (!builder) throw new Error('unknown scoreboard case: ' + spec.id);
  const build = builder(spec.backend, spec);
  const result = await Promise.race([build, new Promise((_, j) => setTimeout(() => j(new Error('setup timeout')), 45000))]);
  window.score = { spec, ...result };
  // Warm up shaders once, uniformly.
  if (result.cherry && !result.cherry.unsupported) {
    for (let i = 0; i < 2; i++) result.cherry.step(i * DT);
    await syncEngine(result.cherry);
  }
  if (result.three && !result.three.unsupported) {
    for (let i = 0; i < 2; i++) result.three.step(i * DT);
    await syncEngine(result.three);
  }
  return { cherry: result.cherry?.unsupported || null, three: result.three?.unsupported || null };
};

window.scoreMeasure = async (which, frames, opts = {}) => {
  const e = window.score[which];
  if (!e || e.unsupported) return null;
  const out = { backend: e.backend, info: e.info(), frames };
  // Wall time: N frames with one GPU sync at the end (CPU submission + GPU tail).
  for (let i = 0; i < 2; i++) e.step(i * DT);
  await syncEngine(e);
  const t0 = performance.now();
  for (let i = 0; i < frames; i++) e.step((i + 2) * DT);
  await syncEngine(e);
  out.wallMs = +((performance.now() - t0) / frames).toFixed(4);
  // CPU submission only (no GPU sync inside the timed region).
  const t1 = performance.now();
  for (let i = 0; i < frames; i++) e.step((i + 2) * DT);
  const submit = (performance.now() - t1) / frames;
  await syncEngine(e);
  out.cpuMs = +submit.toFixed(4);
  // GPU time via EXT_disjoint_timer_query_webgl2 / WebGPU timestamp-query.
  if (opts.gpu !== false) out.gpuMs = await measureGpu(e, frames);
  // Stability: one sync per frame, p95/p99 and frames over the 16.67 ms budget.
  if (opts.stability !== false) {
    const per = [];
    for (let i = 0; i < 12; i++) {
      const a = performance.now();
      e.step((i + 2) * DT);
      await syncEngine(e);
      per.push(+(performance.now() - a).toFixed(3));
    }
    const s = per.slice().sort((a, b) => a - b);
    const q = p => +s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)].toFixed(3);
    out.stability = { samples: per, p50: q(0.5), p95: q(0.95), p99: q(0.99),
      dropped: per.filter(v => v > 16.67).length };
  }
  // Garbage generated per frame (JS heap delta, GC before the batch).
  if (opts.garbage !== false && typeof gc === 'function' && performance.memory) {
    gc(); await new Promise(r => setTimeout(r, 0));
    const b0 = performance.memory.usedJSHeapSize;
    for (let i = 0; i < frames; i++) e.step((i + 2) * DT);
    await syncEngine(e);
    out.garbageBytesPerFrame = Math.round((performance.memory.usedJSHeapSize - b0) / frames);
  }
  out.jsHeapBytes = performance.memory ? performance.memory.usedJSHeapSize : null;
  out.wasmBytes = e.info().wasmBytes || null;
  return out;
};

window.scoreMemory = async (which) => {
  const e = window.score[which];
  if (!e || e.unsupported) return null;
  memOwner = which;
  memByOwner[which] = { gpu: 0, peak: 0 };
  window.__trackMem = true;
  const prev = window.score;
  // Rebuild the case once with tracking enabled so every allocation is seen.
  const spec = window.score.spec;
  const builder = builders[spec.id];
  const built = await builder(spec.backend, spec);
  const fresh = built[which];
  if (fresh && !fresh.unsupported) {
    for (let i = 0; i < 2; i++) fresh.step(i * DT);
    await syncEngine(fresh);
  }
  window.__trackMem = false;
  const out = { gpuAllocBytes: memByOwner[which].gpu, gpuPeakBytes: memByOwner[which].peak,
    canvasBytes: W * H * 8, wasmBytes: fresh?.info?.().wasmBytes || null,
    jsHeapBytes: performance.memory ? performance.memory.usedJSHeapSize : null };
  fresh?.dispose?.();
  if (built.cherry && built.cherry !== fresh) built.cherry.dispose?.();
  if (built.three && built.three !== fresh) built.three.dispose?.();
  window.score = prev;
  return out;
};

window.scorePixels = async () => {
  const a = window.score.cherry, b = window.score.three;
  if (!a || !b || a.unsupported || b.unsupported) return null;
  a.step(0);
  const pa = await grabEngine(a);
  b.step(0);
  const pb = await grabEngine(b);
  const n = Math.min(pa.length, pb.length);
  let sum = 0, max = 0, exact = 0, lit = 0;
  for (let i = 0; i < n; i += 4) {
    let d = 0;
    for (let k = 0; k < 3; k++) {
      const x = Math.abs(pa[i + k] - pb[i + k]);
      sum += x; if (x > d) d = x;
    }
    if (d > max) max = d;
    if (d === 0) exact++;
    if (pa[i] + pa[i + 1] + pa[i + 2] > 12) lit++;
  }
  return { mae: +(sum / ((n / 4) * 3)).toFixed(4), max, exactRatio: +(exact / (n / 4)).toFixed(4),
    litPixels: lit, totalPixels: n / 4, comparable: n === pa.length && n === pb.length };
};

window.scoreEnvironment = async () => {
  const gl = document.createElement('canvas').getContext('webgl2');
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  let gpu = null;
  try { const a = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
    gpu = a ? { vendor: a.info?.vendor, architecture: a.info?.architecture, timestamp: a.features.has('timestamp-query') } : null;
  } catch {}
  return { threeVersion: THREE.REVISION,
    webglRenderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
    timerQuery: !!gl.getExtension('EXT_disjoint_timer_query_webgl2'),
    webgpu: gpu, preciseMemory: !!performance.memory, gc: typeof gc === 'function' };
};
// Time from the call (immediately after page/module load) to one complete,
// GPU-synchronised first frame of a single engine, alternating engine order.
window.scoreFirstFrame = async (backend, spec, which) => {
  const t0 = performance.now();
  const r = await builders[spec.id](backend, spec);
  const e = r[which];
  if (!e || e.unsupported) return { unsupported: e?.unsupported || 'setup failed', ms: null };
  e.step(0);
  await syncEngine(e);
  const ms = +(performance.now() - t0).toFixed(3);
  const info = e.info();
  e.dispose?.();
  if (r.cherry && r.cherry !== e) r.cherry.dispose?.();
  if (r.three && r.three !== e) r.three.dispose?.();
  return { ms, info };
};

// Full engine create + dispose cycle (leak check), same work on both sides.
window.scoreResourceCycle = async (which, backend, rounds = 8) => {
  memOwner = which;
  memByOwner[which] = { gpu: 0, peak: 0 };
  window.__trackMem = true;
  if (typeof gc === 'function') gc();
  await new Promise(r => setTimeout(r, 0));
  const h0 = performance.memory ? performance.memory.usedJSHeapSize : 0;
  const t0 = performance.now();
  for (let k = 0; k < rounds; k++) {
    const c = document.createElement('canvas'); c.width = 128; c.height = 128;
    if (which === 'cherry') {
      if (backend === 'webgpu') c.dataset.backend = 'webgpu';
      const a = await createScene(c, { wasmUrl: WASM,
        backend: backend === 'webgpu' ? 'webgpu' : undefined, autoStart: false });
      const g = a.geometry({ box: [1, 1, 1] });
      a.mesh({ geometry: g, material: a.material([0.9, 0.4, 0.1, 1]) });
      a.frame(0);
      a.dispose();
    } else {
      const r = backend === 'webgpu' ? new THREE_WGPU.WebGPURenderer({ canvas: c, antialias: false })
        : new THREE.WebGLRenderer({ canvas: c, antialias: false });
      if (backend === 'webgpu') await r.init();
      r.setSize(128, 128, false);
      const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
      cam.position.z = 4;
      const geo = new THREE.BoxGeometry(1, 1, 1), mat = new THREE.MeshLambertMaterial({ color: 0xff8833 });
      sc.add(new THREE.Mesh(geo, mat));
      r.render(sc, cam);
      if (backend === 'webgpu') await r.backend.device.queue.onSubmittedWorkDone();
      geo.dispose(); mat.dispose(); r.dispose();
      if (backend === 'webgl2') r.forceContextLoss();
    }
    c.remove();
  }
  const ms = +(performance.now() - t0).toFixed(3);
  const h1 = performance.memory ? performance.memory.usedJSHeapSize : 0;
  window.__trackMem = false;
  return { msPerCycle: +(ms / rounds).toFixed(3), heapGrowthBytes: Math.round((h1 - h0) / rounds),
    gpuAllocBytes: memByOwner[which].gpu };
};

window.__err = [];
window.scoreReady = true;
