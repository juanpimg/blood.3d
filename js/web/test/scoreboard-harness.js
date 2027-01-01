// Browser harness for js/web/test/scoreboard.mjs.
// Adapts the scene descriptions, state offsets and three.js counterparts of
// js/web/test/bench-crowd.mjs, lights-bench.mjs, bench-post.mjs, bench-three.mjs
// and bench/browser/suite-common.js to one shared measurement protocol.
//
// Every scene is validated before timing: non-background pixels, colour
// diversity, animation change, draws/triangles > 0 and equal in both engines,
// GL/shader/console errors, and pixel MAE <= 2. A failing scene is reported as
// "no válida" with a pixel-level explanation, never as a win or loss.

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

const W = 1920, H = 1080, DT = 1 / 60;
const YAW = 0.6, PITCH = 0.5, SPACING = 1.5;
const COLORS = [[0.90, 0.38, 0.12], [0.20, 0.75, 0.95], [0.35, 0.80, 0.30], [0.80, 0.80, 0.82]];
const CLEAR = [0.05, 0.06, 0.09], AMB = [0.14, 0.15, 0.18], LDIR = [0.25, 0.45, 0.85];
const WASM = '/repo/js/web/dist/cherry3d-web.wasm';
const DIR_LIGHT_STATE = 70000, LIGHT_STRIDE = 16, I_LIGHT_COUNT = 9000, I_CASCADES = 9006;
const DF_SHADOW_VP = 5000; // used only for diagnostics if needed
const sideOf = n => Math.ceil(Math.sqrt(n));
// bench-crowd's distance for grids, clamped so a single 1x1x1 object is framed
// instead of putting the camera inside the mesh (the old MAE=0 bug).
const camDist = n => Math.max(4.5, sideOf(n) * SPACING * 1.6);
const linColor = c => new THREE.Color().setRGB(c[0], c[1], c[2], THREE.LinearSRGBColorSpace);
const place = (i, n) => {
  const s = sideOf(n), col = i % s, row = Math.floor(i / s);
  return { x: (col - (s - 1) * 0.5) * SPACING, z: (row - (s - 1) * 0.5) * SPACING,
    geom: (col + row) % 2, mat: (i * 7 + Math.floor(i / 13)) % 4, rot: (i % 628) * 0.01 };
};
const dbOf = app => new Uint8Array(app.bridge.exports.memory.buffer, app.bridge.state.db, 67108864);

// ---- uniform GPU/JS memory instrumentation (off except in memory passes) ----
window.__trackMem = false;
const memByOwner = { cherry: { gpu: 0, peak: 0 }, three: { gpu: 0, peak: 0 } };
let memOwner = 'cherry';
const trackMem = delta => {
  if (!window.__trackMem) return;
  const m = memByOwner[memOwner];
  m.gpu = Math.max(0, m.gpu + delta);
  if (m.gpu > m.peak) m.peak = m.gpu;
};
{
  const orig = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
    const ctx = orig.call(this, kind, ...rest);
    if (kind === 'webgl2' && ctx && !ctx.__scoreWrapped) {
      ctx.__scoreWrapped = true;
      const sizes = new WeakMap();
      const current = () => ({ a: ctx.getParameter(ctx.ARRAY_BUFFER_BINDING),
        e: ctx.getParameter(ctx.ELEMENT_ARRAY_BUFFER_BINDING) });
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
        const sz = (data && typeof data === 'object' && 'byteLength' in data) ? data.byteLength : (typeof data === 'number' ? data : 0);
        if (o && sizes.has(o)) { trackMem(sz - sizes.get(o)); sizes.set(o, sz); }
        return ob(target, data, ...r);
      };
      const oti = ctx.texImage2D.bind(ctx);
      ctx.texImage2D = (target, level, ...r) => {
        const o = ctx.getParameter(ctx.TEXTURE_BINDING_2D);
        const w = r[(r.length > 6 ? 2 : 1)], h = r[(r.length > 6 ? 3 : 2)];
        if (o && sizes.has(o) && typeof w === 'number' && typeof h === 'number') {
          const sz = Math.max(4, w * h * 4); trackMem(sz - sizes.get(o)); sizes.set(o, sz);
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
          const ms = m.endsWith('Multisample') ? r[0] : 1;
          const w = r[m.endsWith('Multisample') ? 2 : 1], h = r[m.endsWith('Multisample') ? 3 : 2];
          const sz = (typeof w === 'number' && typeof h === 'number') ? w * h * 4 * ms : 0;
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
  const fmtBpp = f => /rgba16|rg32/.test(f || '') ? 8 : /rgba32/.test(f || '') ? 16 : 4;
  const oc = GPUDevice.prototype.createBuffer;
  GPUDevice.prototype.createBuffer = function (d) {
    const b = oc.call(this, d); gpuSizes.set(b, d.size || 0); trackMem(d.size || 0);
    const od = b.destroy.bind(b);
    b.destroy = (...a) => { if (gpuSizes.has(b)) { trackMem(-gpuSizes.get(b)); gpuSizes.delete(b); } return od(...a); };
    return b;
  };
  const ot = GPUDevice.prototype.createTexture;
  GPUDevice.prototype.createTexture = function (d) {
    const t = ot.call(this, d), s = d.size || {};
    const w = typeof s === 'number' ? s : (s.width || 1), h = typeof s === 'number' ? s : (s.height || 1);
    const dep = typeof s === 'number' ? 1 : (s.depthOrArrayLayers || 1);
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
    // The readback needs COPY_SRC, which neither engine has to request.
    return oConf.call(this, { ...d, usage: (d.usage ?? GPUTextureUsage.RENDER_ATTACHMENT) | GPUTextureUsage.COPY_SRC });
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

// ---- WebGPU draw/triangle counters (per engine, same protocol as WebGL2 out buffer) ----
window.__gpuOwner = null;
const gpuDraws = { cherry: 0, three: 0 }, gpuTris = { cherry: 0, three: 0 };
const isBundle = p => typeof GPURenderBundleEncoder !== 'undefined' && p instanceof GPURenderBundleEncoder;
function tally(pass, triangles) {
  if (isBundle(pass)) { const t = pass.__tally ||= { draws: 0, tris: 0 }; t.draws++; t.tris += triangles; return; }
  const o = window.__gpuOwner;
  if (o) { gpuDraws[o]++; gpuTris[o] += triangles; }
}
if (typeof GPURenderBundleEncoder !== 'undefined') {
  const oFinishB = GPURenderBundleEncoder.prototype.finish;
  GPURenderBundleEncoder.prototype.finish = function (...a) {
    const bundle = oFinishB.apply(this, a); bundle.__tally = this.__tally; return bundle;
  };
  const oExec = GPURenderPassEncoder.prototype.executeBundles;
  GPURenderPassEncoder.prototype.executeBundles = function (list) {
    const o = window.__gpuOwner;
    if (o) for (const b of list) { gpuDraws[o] += b.__tally?.draws || 0; gpuTris[o] += b.__tally?.tris || 0; }
    return oExec.call(this, list);
  };
}
for (const Klass of [typeof GPURenderPassEncoder !== 'undefined' ? GPURenderPassEncoder : null,
  typeof GPURenderBundleEncoder !== 'undefined' ? GPURenderBundleEncoder : null]) {
  if (!Klass) continue;
  const oDraw = Klass.prototype.drawIndexed;
  Klass.prototype.drawIndexed = function (indexCount, instanceCount = 1, ...r) {
    tally(this, indexCount / 3 * (instanceCount || 1));
    return oDraw.call(this, indexCount, instanceCount, ...r);
  };
  const oPlain = Klass.prototype.draw;
  Klass.prototype.draw = function (vertexCount, instanceCount = 1, ...r) {
    tally(this, vertexCount / 3 * (instanceCount || 1));
    return oPlain.call(this, vertexCount, instanceCount, ...r);
  };
  const oDrawInd = Klass.prototype.drawIndexedIndirect;
  if (oDrawInd) Klass.prototype.drawIndexedIndirect = function (...r) {
    tally(this, 0);
    return oDrawInd.apply(this, r);
  };
}

// ---- WebGPU timestamp-query instrumentation ----
window.__wgPending = [];
window.__wgTimingOn = false;
if (typeof GPUAdapter !== 'undefined') {
  const oReq = GPUAdapter.prototype.requestDevice;
  GPUAdapter.prototype.requestDevice = function (d = {}) {
    if (this.features.has('timestamp-query')) {
      return oReq.call(this, { ...d, requiredFeatures: [...new Set([...(d.requiredFeatures || []), 'timestamp-query'])] });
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
  GPUCommandEncoder.prototype.finish = function (...a) { if (this.__wgEnd) this.__wgEnd(); return oFinish.apply(this, a); };
  const oCreate = GPUDevice.prototype.createCommandEncoder;
  GPUDevice.prototype.createCommandEncoder = function (...a) {
    const enc = oCreate.apply(this, a);
    if (window.__wgTimingOn && this.features.has('timestamp-query')) {
      try {
        const qset = this.createQuerySet({ type: 'timestamp', count: 2 });
        const res = this.createBuffer({ size: 16, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
        let started = false, done = false;
        enc.__wgMark = () => { try { if (!done && !started) { started = true; enc.writeTimestamp(qset, 0); } } catch { done = true; } };
        enc.__wgEnd = () => {
          if (done) return;
          try {
            if (!started) enc.writeTimestamp(qset, 0);
            enc.writeTimestamp(qset, 1);
            enc.resolveQuerySet(qset, 0, 2, res, 0);
            const mapbuf = this.createBuffer({ size: 16, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
            enc.copyBufferToBuffer(res, 0, mapbuf, 0, 16);
            window.__wgPending.push({ mapbuf, qset, res, frame: window.__wgFrame ?? -1 });
          } catch { try { qset.destroy(); res.destroy(); } catch {} }
        };
      } catch { /* device lost / no timestamp support: skip this encoder */ }
    }
    return enc;
  };
}
async function drainGpuTimings() {
  // One entry per frame: an engine may submit several command encoders per
  // frame, and their durations add up.
  const list = window.__wgPending.splice(0), frames = new Map();
  await Promise.all(list.map(async p => {
    try {
      await p.mapbuf.mapAsync(GPUMapMode.READ);
      const t = new BigUint64Array(p.mapbuf.getMappedRange());
      frames.set(p.frame, (frames.get(p.frame) || 0) + Number(t[1] - t[0]) / 1e6);
      p.mapbuf.unmap();
    } catch {} finally { try { p.qset.destroy(); p.res.destroy(); p.mapbuf.destroy(); } catch {} }
  }));
  return [...frames].sort((a, b) => a[0] - b[0]).map(x => x[1]);
}

// ---- shared engine wrappers ----
function cherryTriangles(out) {
  let tri = 0, draws = 0;
  for (let u = 8; u < out[1];) {
    const e = out[u], t = out[u + 1], r = out[u + 2], a = out[u + 3], n = out[u + 4];
    u += 5;
    if (e === 13 || (e === 23 && n === 6)) u += 1;
    if (e === 10) { draws++; tri += (t / 3) * a; }
    else if (e === 23 && t === 5) { draws++; tri += 2 * a; } // instanced quad batch (lines/points/sprites/text)
    else if (e === 23 && t === 4) { draws++; tri += 1; }     // post fullscreen triangle
    else if (e === 6) u += 16;
    else if (e === 11) u += 12;
    else if (e === 7 || e === 8) u += 4;
    else if (e === 4) u += (n + 3 >> 2);
  }
  return { draws, triangles: Math.round(tri) };
}
function wrapCherry(canvas, app, extra = {}) {
  const bridge = app.bridge, backend = bridge.backend || 'webgl2';
  const gl = backend === 'webgpu' ? null : canvas.getContext('webgl2');
  let frameNo = 0;
  return {
    canvas, bridge, backend, app, gl, device: bridge.device || null,
    step: (t) => {
      const prev = window.__gpuOwner;
      if (backend === 'webgpu') window.__gpuOwner = 'cherry';
      try { return app.frame(t === undefined ? frameNo++ * DT : t); }
      finally { window.__gpuOwner = prev; }
    },
    info: () => {
      const si = app.si(), out = new Uint32Array(bridge.exports.memory.buffer, bridge.state.out, 262144);
      const c = backend === 'webgpu'
        ? { draws: gpuDraws.cherry, triangles: Math.round(gpuTris.cherry) }
        : cherryTriangles(out);
      return { draws: c.draws, triangles: c.triangles, fallback: out[4], dropped: out[5],
        wasmBytes: bridge.exports.memory.buffer.byteLength, ...extra };
    },
    dispose: () => {
      try { app.dispose(); } catch {}
      if (backend !== 'webgpu' && gl) {
        try { gl.getExtension('WEBGL_lose_context')?.loseContext(); } catch {}
      }
      canvas.remove();
    },
  };
}
async function cherryBase(backend, opts = {}) {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  if (backend === 'webgpu') c.dataset.backend = 'webgpu';
  const d = camDist(opts.n || 1), cp = Math.cos(PITCH);
  const cam = opts.camera || { position: [d * cp * Math.sin(YAW), d * Math.sin(PITCH), d * cp * Math.cos(YAW)],
    target: [0, 0, 0], fov: 0.9, near: 0.5, far: opts.far || 4000 };
  const app = await createScene(c, {
    wasmUrl: WASM, backend: backend === 'webgpu' ? 'webgpu' : undefined,
    gltf: opts.gltf, env: opts.env, autoStart: false, camera: cam,
    light: { ambient: AMB, direction: LDIR, color: [1, 1, 1], clear: CLEAR },
  });
  app.pause(); await app.whenReady();
  app.si()[800] = 0xFFFFFFFF; app.si()[8230] = 0;
  return wrapCherry(c, app);
}
function srgbOutput(b) {
  b.renderer.outputColorSpace = THREE.SRGBColorSpace;
  b.renderer.setClearColor(new THREE.Color().setRGB(CLEAR[0], CLEAR[1], CLEAR[2], THREE.SRGBColorSpace), 1);
}
// Without an environment map the glTF PBR pass lights ambient as a hemisphere
// (sky amb*1.25, ground amb*0.45); give three.js the same light.
function hemisphereAmbient(b) {
  const linear = k => new THREE.Color().setRGB(AMB[0] * k, AMB[1] * k, AMB[2] * k, THREE.LinearSRGBColorSpace);
  b.scene.remove(b.ambient);
  b.scene.add(new THREE.HemisphereLight(linear(1.25), linear(0.45), Math.PI));
}
// The glTF PBR pass writes sRGB, divides punctual light by PI as three.js does
// and, without an environment map, lights ambient as a hemisphere. Cases that
// load a GLB give three.js exactly that.
function gltfLighting(b) {
  srgbOutput(b);
  hemisphereAmbient(b);
  b.sun.intensity = 1;
}
// WebGPURenderer needs its own PMREMGenerator: the WebGL one leaves it unlit.
const pmremOf = b => new (b.backend === 'webgpu' ? THREE_WGPU : THREE).PMREMGenerator(b.renderer);
async function threeBase(backend, n = 1, far = 4000) {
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
  renderer.info.autoReset = false;
  renderer.setClearColor(new THREE.Color().setRGB(CLEAR[0], CLEAR[1], CLEAR[2], THREE.LinearSRGBColorSpace), 1);
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(0.9 * 180 / Math.PI, W / H, 0.5, far);
  const d = camDist(n), cp = Math.cos(PITCH);
  cam.position.set(d * cp * Math.sin(YAW), d * Math.sin(PITCH), d * cp * Math.cos(YAW));
  cam.lookAt(0, 0, 0); cam.updateMatrixWorld(true);
  // Cherry's Lambert: albedo * (amb + lc*ndl). three's physically based lights
  // divide by PI, so intensity PI reproduces the same irradiance.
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
    step: (t) => {
      const tt = t === undefined ? f++ * DT : t;
      const prev = window.__gpuOwner;
      if (b.backend === 'webgpu') {
        // WebGPURenderer advances NodeFrame.frameId (used by skeleton/morph
        // per-frame caches) only from its requestAnimationFrame loop. Make
        // every synchronous step a real frame, as WebGLRenderer's per-render
        // frame counter already does.
        const nodeFrame = b.renderer._nodes?.nodeFrame;
        if (!nodeFrame || typeof nodeFrame.update !== 'function') {
          throw new Error('three WebGPURenderer: renderer._nodes.nodeFrame.update is unavailable');
        }
        nodeFrame.update();
        window.__gpuOwner = 'three';
      }
      try {
        if (update) update(tt);
        b.renderer.info.reset();
        b.renderer.render(b.scene, b.cam);
      } finally { window.__gpuOwner = prev; }
    },
    // WebGPURenderer counts render() calls in `calls`; draws are `drawCalls`.
    info: () => ({ draws: b.renderer.info.render.drawCalls ?? b.renderer.info.render.calls,
      triangles: b.renderer.info.render.triangles,
      geometries: b.renderer.info.memory.geometries, textures: b.renderer.info.memory.textures, ...extra }),
    dispose: () => {
      let p = null;
      try { p = b.renderer.dispose(); } catch {}
      if (b.backend === 'webgl2') { try { b.renderer.forceContextLoss(); } catch {} }
      b.canvas.remove();
      return p;
    },
  };
}
const geomsOf = () => [new THREE.BoxGeometry(0.8, 0.8, 0.8), new THREE.SphereGeometry(0.45, 8, 6)];
const matsOf = () => COLORS.map(c => new THREE.MeshLambertMaterial({ color: linColor(c) }));

// ---- three.js best-path variants of the crowd scene (bench-crowd.mjs) ----
function crowdThreeVariant(b, n, moving, transparent, variant) {
  const geoms = geomsOf(), mats = matsOf();
  if (transparent) for (const k of [1, 3]) { mats[k].transparent = true; mats[k].opacity = 0.5; mats[k].depthWrite = false; }
  const dummy = new THREE.Object3D();
  const rot = new Float64Array(n);
  for (let i = 0; i < n; i++) rot[i] = place(i, n).rot;
  const pose = (i, t) => {
    const p = place(i, n);
    dummy.position.set(p.x, moving ? 0.4 * Math.sin(t * 2 + i * 0.37) : 0, p.z);
    dummy.rotation.set(0, rot[i] + (moving ? t : 0), 0);
    dummy.updateMatrix();
    return dummy.matrix;
  };
  if (variant === 'instanced') {
    const items = [[], []];
    for (let i = 0; i < n; i++) items[place(i, n).geom].push(i);
    const imMat = new THREE.MeshLambertMaterial({ color: 0xffffff,
      transparent: !!transparent, depthWrite: !transparent });
    const insts = items.map((list, g) => {
      const im = new THREE.InstancedMesh(geoms[g], imMat, list.length);
      list.forEach((i, k) => {
        im.setMatrixAt(k, pose(i, 0));
        const p = place(i, n), c = COLORS[p.mat];
        im.setColorAt(k, linColor(c));
        if (transparent) im.instanceColor.setW(k, (p.mat === 1 || p.mat === 3) ? 0.5 : 1);
      });
      if (moving) im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      b.scene.add(im); return { im, list };
    });
    return wrapThree(b, moving ? t => {
      for (const { im, list } of insts) {
        for (let k = 0; k < list.length; k++) im.setMatrixAt(k, pose(list[k], t));
        im.instanceMatrix.needsUpdate = true;
      }
    } : null, { variant: 'InstancedMesh' });
  }
  if (variant === 'batched') {
    const vc = geoms.reduce((a, g) => a + g.attributes.position.count, 0);
    const ic = geoms.reduce((a, g) => a + g.index.count, 0);
    const batch = new THREE.BatchedMesh(n, vc, ic, new THREE.MeshLambertMaterial({ color: 0xffffff }));
    batch.sortObjects = false;
    const gids = geoms.map(g => batch.addGeometry(g));
    const ids = [];
    for (let i = 0; i < n; i++) {
      const id = batch.addInstance(gids[place(i, n).geom]);
      batch.setMatrixAt(id, pose(i, 0));
      batch.setColorAt(id, linColor(COLORS[place(i, n).mat]));
      ids.push(id);
    }
    b.scene.add(batch);
    return wrapThree(b, moving ? t => {
      for (let i = 0; i < n; i++) batch.setMatrixAt(ids[i], pose(i, t));
    } : null, { variant: 'BatchedMesh' });
  }
  // variant === 'mesh': one Mesh per object, matrixAutoUpdate=false when static.
  const meshes = [];
  for (let i = 0; i < n; i++) {
    const p = place(i, n), m = new THREE.Mesh(geoms[p.geom], mats[p.mat]);
    m.position.set(p.x, 0, p.z); m.rotation.y = p.rot;
    if (!moving) { m.matrixAutoUpdate = false; m.updateMatrix(); }
    b.scene.add(m); meshes.push(m);
  }
  return wrapThree(b, moving ? t => {
    for (let i = 0; i < n; i++) {
      const m = meshes[i], p = place(i, n);
      m.position.y = 0.4 * Math.sin(t * 2 + i * 0.37); m.rotation.y = rot[i] + t;
    }
  } : null, { variant: moving ? 'Mesh' : 'Mesh(matrixAutoUpdate=false)' });
}
async function crowdCherry(backend, n, moving, transparent = false) {
  const c = await cherryBase(backend, { n });
  c.app.crowd(n, (moving ? 1 : 0) | (transparent ? 4 : 0));
  return c;
}

// ---- post chain (from bench-post.mjs; SSAO/TAA shaders are the r187 stock passes) ----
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
  // Dedicated scene target with depth: never attached to composer buffers, so
  // SSAO can sample depth without a framebuffer feedback loop.
  const depth = new THREE.DepthTexture(W, H);
  const sceneRT = new THREE.WebGLRenderTarget(W, H, { depthTexture: depth });
  const copyMat = new THREE.ShaderMaterial({ uniforms: { tDiffuse: { value: null } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'precision highp float; uniform sampler2D tDiffuse; varying vec2 vUv; void main(){ gl_FragColor = texture2D(tDiffuse, vUv); }' });
  class SceneDepthPass extends Pass {
    render(renderer, writeBuffer, readBuffer) {
      renderer.setRenderTarget(sceneRT); renderer.clear(); renderer.render(b.scene, b.cam);
      renderer.setRenderTarget(this.renderToScreen ? null : readBuffer);
      copyMat.uniforms.tDiffuse.value = sceneRT.texture;
      const q = new FullScreenQuad(copyMat); q.render(renderer); q.dispose();
    }
  }
  const composer = new EffectComposer(b.renderer);
  composer.addPass(new SceneDepthPass());
  const ssao = new ShaderPass(SSAO_SHADER); ssao.uniforms.tDepth.value = depth;
  composer.addPass(ssao);
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(W, H), 0.8, 0.4, 0.9));
  composer.addPass(new BokehPass(b.scene, b.cam, { focus: 4, aperture: 0.00015, maxblur: 0.01 }));
  const history = new THREE.WebGLRenderTarget(W, H);
  const taa = new ShaderPass(TAA_SHADER); taa.uniforms.tHistory.value = history.texture;
  composer.addPass(taa);
  composer.addPass(new HistoryPass(history));
  composer.addPass(new FXAAPass());
  composer.addPass(new OutputPass());
  return wrapThree(b, () => composer.render(), { postPasses: composer.passes.length });
}

async function loadGltfScene(url) { return await new GLTFLoader().loadAsync(url); }
// cherry3d's GLB path always emits a shadow depth pass (OP_SHADOW_INIT). Match
// the draw/triangle count with an intensity-0 directional shadow caster that
// cannot alter the lit image.
function matchShadowPass(b, root) {
  b.renderer.shadowMap.enabled = true;
  b.renderer.shadowMap.type = THREE.PCFShadowMap;
  const s = new THREE.DirectionalLight(0x000000, 0);
  s.castShadow = true; s.shadow.mapSize.set(1, 1);
  s.shadow.camera.left = -1; s.shadow.camera.right = 1;
  s.shadow.camera.top = 1; s.shadow.camera.bottom = -1;
  s.shadow.camera.near = 0.1; s.shadow.camera.far = 100;
  b.scene.add(s);
  root.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return s;
}

// ---- case builders: id -> (backend, spec) => { cherry, three } or { cherry, threeVariants } ----
const builders = {
  first_frame: async (backend, spec) => {
    const cherry = await cherryBase(backend, { n: 1, gltf: spec.gltf, env: spec.env });
    cherry.step(0);
    const b = await threeBase(backend, 1);
    const g0 = (await loadGltfScene(spec.gltf)).scene;
    b.scene.add(g0); matchShadowPass(b, g0);
    if (spec.env) {
      const hdr = await new HDRLoader().loadAsync(spec.env);
      const pm = pmremOf(b);
      b.scene.environment = pm.fromEquirectangular(hdr).texture;
      b.scene.environmentIntensity = 1; hdr.dispose(); pm.dispose();
    }
    return { cherry, three: wrapThree(b) };
  },
  meshes_1: async (backend) => {
    const cherry = await cherryBase(backend, { n: 1 });
    const g = cherry.app.geometry({ box: [1, 1, 1] });
    cherry.app.mesh({ geometry: g, material: cherry.app.material([0.90, 0.38, 0.12, 1]) });
    const b = await threeBase(backend, 1);
    b.scene.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshLambertMaterial({ color: linColor(COLORS[0]) })));
    return { cherry, three: wrapThree(b) };
  },
  meshes_400: async (backend, spec) => crowdCase(backend, 400, false, false, ['mesh', 'instanced', 'batched'], spec),
  meshes_10000: async (backend, spec) => crowdCase(backend, 10000, false, false, ['mesh', 'instanced', 'batched'], spec),
  instanced: async (backend, spec) => crowdCase(backend, 4000, false, false, ['instanced', 'batched', 'mesh'], spec),
  moving_10000: async (backend, spec) => crowdCase(backend, 10000, true, false, ['instanced', 'batched', 'mesh'], spec),
  materials_many: async (backend) => {
    const b = await threeBase(backend, 64);
    const g = new THREE.BoxGeometry(0.7, 0.7, 0.7);
    for (let i = 0; i < 64; i++) {
      const p = place(i, 64), m = new THREE.MeshLambertMaterial({
        color: linColor([(i % 8) / 8, Math.floor(i / 8) / 8, (i * 7 % 11) / 11]) });
      const mesh = new THREE.Mesh(g, m); mesh.position.set(p.x, 0, p.z);
      mesh.matrixAutoUpdate = false; mesh.updateMatrix(); b.scene.add(mesh);
    }
    const c = await cherryBase(backend, { n: 64 });
    const cube = c.app.geometry({ box: [0.7, 0.7, 0.7] });
    for (let i = 0; i < 64; i++) {
      const p = place(i, 64);
      c.app.mesh({ geometry: cube, position: [p.x, 0, p.z],
        material: c.app.material([(i % 8) / 8, Math.floor(i / 8) / 8, (i * 7 % 11) / 11, 1]) });
    }
    return { cherry: c, three: wrapThree(b) };
  },
  // Transparent glass needs cherry's per-mesh depth-sorted draws; three.js
  // 'mesh' variant is the only one that reproduces that ordering.
  transparent: async (backend, spec) => crowdCase(backend, 400, false, true, ['mesh'], spec),
  skinning_1: async (backend, spec) => skinningCase(backend, spec, 1),
  skinning_50: async (backend, spec) => skinningCase(backend, spec, 50),
  skinning_200: async (backend, spec) => skinningCase(backend, spec, 200),
  morph: async (backend, spec) => {
    const cherry = await cherryBase(backend, { n: 1, gltf: spec.morphGltf });
    const b = await threeBase(backend, 1);
    const g = await loadGltfScene(spec.morphGltf);
    b.scene.add(g.scene); matchShadowPass(b, g.scene); gltfLighting(b);
    const mixer = g.animations?.length ? new THREE.AnimationMixer(g.scene) : null;
    if (mixer) mixer.clipAction(g.animations[0]).play();
    return { cherry, three: wrapThree(b, t => { if (mixer) mixer.setTime(t); }) };
  },
  shadows: async (backend, spec) => {
    // Same single directional shadow map: cherry cascades=1 (supported by
    // lights_shadow.blood), three.js one DirectionalLight 1024 shadow map.
    const cherry = await cherryBase(backend, { n: 1, gltf: spec.gltf, far: 40 });
    cherry.app.light({ cascades: 1 });
    const b = await threeBase(backend, 1, 40);
    b.renderer.shadowMap.enabled = true; b.renderer.shadowMap.type = THREE.PCFShadowMap;
    // Static scene: cherry keeps its atlas until something changes, so three.js
    // renders its shadow map once too.
    b.renderer.shadowMap.autoUpdate = false; b.renderer.shadowMap.needsUpdate = true;
    gltfLighting(b);
    const g = await loadGltfScene(spec.gltf);
    g.scene.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    b.scene.add(g.scene);
    // Match cherry's cascade frustum (lights_shadow.blood) exactly.
    const cam = b.cam, fov = cam.fov, aspect = W / H, near = cam.near, far = cam.far;
    const f = 1 / Math.tan(fov / 2);
    const z0 = 0, z1 = 1; // ortho-Z slice of the whole [near, far] cascade
    const corners = [];
    for (const k of [0, 1, 2, 3]) {
      const nx = (k & 1) ? 1 : -1, ny = (k & 2) ? 1 : -1;
      for (const z of [z0, z1]) {
        const v = new THREE.Vector3(nx / (f / aspect), ny / f,
          -(far + near) / (far - near) - 2 * far * near / ((far - near)) * 0);
        // Use unproject for exact NDC -> world.
        v.set(nx, ny, z * 2 - 1).unproject(cam);
        corners.push(v);
      }
    }
    const box = new THREE.Box3().setFromPoints(corners), center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const radius = size.length() * 0.5, margin = Math.max(radius, 10);
    const ldir = new THREE.Vector3(...LDIR).normalize();
    const eye = center.clone().addScaledVector(ldir, radius + margin);
    b.sun.position.copy(eye); b.sun.target.position.copy(center); b.scene.add(b.sun.target);
    b.sun.castShadow = true; b.sun.shadow.mapSize.set(512, 512); // cherry: one 512 atlas slot
    b.sun.shadow.bias = -0.0015; // three adds the bias, cherry subtracts it
    b.sun.shadow.normalBias = 0;
    const sc = b.sun.shadow.camera;
    sc.left = -radius; sc.right = radius; sc.top = radius; sc.bottom = -radius;
    sc.near = 0.01; sc.far = 2 * radius + margin; sc.updateProjectionMatrix();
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
    const gp = (await loadGltfScene(spec.gltf)).scene;
    b.scene.add(gp); matchShadowPass(b, gp);
    if (backend === 'webgpu') return { cherry, three: { unsupported: 'three: EffectComposer (WebGL2) no compostea sobre WebGPURenderer en r188' } };
    return { cherry, three: threePost(b) };
  },
  lines: async (backend) => {
    const cherry = await cherryBase(backend, { n: 1 });
    const a = dbOf(cherry.app), base = 10485760;
    for (let k = 0; k < 400; k++) {
      const f = new Float32Array(a.buffer, a.byteOffset + base + k * 64, 16);
      const x = -3 + (k % 20) * 0.3, y = -2.7 + Math.floor(k / 20) * 0.27;
      f.set([x, y, 0, 6, x + 0.21, y + 0.15, 0, 0, 1, 1, 1, 1, 0, 0, 1, 0]);
    }
    cherry.app.si()[8250] = 400;
    const b = await threeBase(backend, 1);
    const pts = [];
    for (let k = 0; k < 400; k++) {
      const x = -3 + (k % 20) * 0.3, y = -2.7 + Math.floor(k / 20) * 0.27;
      pts.push(x, y, 0, x + 0.21, y + 0.15, 0);
    }
    if (backend === 'webgl2') {
      // three.js core LineBasicMaterial is fixed at 1 px; Line2 is the
      // idiomatic r188 equivalent for cherry3d's 6 px instanced lines.
      const { LineSegments2 } = await import('three/addons/lines/LineSegments2.js');
      const { LineSegmentsGeometry } = await import('three/addons/lines/LineSegmentsGeometry.js');
      const { LineMaterial } = await import('three/addons/lines/LineMaterial.js');
      const lg = new LineSegmentsGeometry(); lg.setPositions(pts);
      const lm = new LineMaterial({ color: 0xffffff, linewidth: 6, resolution: new THREE.Vector2(W, H) });
      b.scene.add(new LineSegments2(lg, lm));
    } else {
      // r188 WebGPU: LineSegments2 + Line2NodeMaterial (three/webgpu).
      const { LineSegments2 } = await import('three/addons/lines/webgpu/LineSegments2.js');
      const { LineSegmentsGeometry } = await import('three/addons/lines/LineSegmentsGeometry.js');
      const lg = new LineSegmentsGeometry(); lg.setPositions(pts);
      const lm = new THREE_WGPU.Line2NodeMaterial({ color: 0xffffff, linewidth: 6 });
      b.scene.add(new LineSegments2(lg, lm));
    }
    return { cherry, three: wrapThree(b) };
  },
  points: async (backend) => {
    const cherry = await cherryBase(backend, { n: 1 });
    const a = dbOf(cherry.app), base = 16925760;
    for (let k = 0; k < 1000; k++) {
      const f = new Float32Array(a.buffer, a.byteOffset + base + k * 64, 16);
      const x = -3 + (k % 40) * 0.15, y = -2.7 + Math.floor(k / 40) * 0.21;
      f.set([x, y, 0, 12, 0, 0, 0, 2, 0.1, 1, 0.8, 1, 0, 0, 1, 1]);
    }
    cherry.app.si()[8251] = 1000;
    const b = await threeBase(backend, 1);
    const pts = new Float32Array(1000 * 3);
    for (let k = 0; k < 1000; k++) {
      pts[k * 3] = -3 + (k % 40) * 0.15; pts[k * 3 + 1] = -2.7 + Math.floor(k / 40) * 0.21;
    }
    if (backend === 'webgpu') {
      // r188 WebGPU: sized points via instanced Sprite + PointsNodeMaterial.
      const { instancedBufferAttribute, float } = await import('three/tsl');
      const geo = new THREE_WGPU.BufferGeometry();
      geo.setAttribute('position', new THREE_WGPU.InstancedBufferAttribute(pts, 3));
      const mat = new THREE_WGPU.PointsNodeMaterial({
        positionNode: instancedBufferAttribute(geo.getAttribute('position')),
        sizeNode: float(12),
        sizeAttenuation: false,
        color: new THREE_WGPU.Color(0.1, 1, 0.8),
        transparent: true,
        opacity: 1,
        depthWrite: true,
      });
      const sprite = new THREE_WGPU.Sprite(mat);
      sprite.count = 1000;
      sprite.frustumCulled = false;
      b.scene.add(sprite);
      return { cherry, three: wrapThree(b) };
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
    b.scene.add(new THREE.Points(geo, new THREE.PointsMaterial({ size: 12, sizeAttenuation: false,
      color: linColor([0.1, 1, 0.8]), transparent: true, opacity: 1 })));
    return { cherry, three: wrapThree(b) };
  },
  sprites: async (backend) => {
    const cherry = await cherryBase(backend, { n: 1 });
    const a = dbOf(cherry.app);
    for (let k = 0; k < 600; k++) {
      const f = new Float32Array(a.buffer, a.byteOffset + 16925760 + k * 64, 16);
      const x = -3 + (k % 30) * 0.2, y = -2.6 + Math.floor(k / 30) * 0.26;
      f.set([x, y, 0, 24, 24, 0, 0, 2, 0.2, 0.8, 1, 0.7, 0, 0, 1, 0]);
    }
    cherry.app.si()[8251] = 600;
    const b = await threeBase(backend, 1);
    // Cherry sprites are screen-space pixels (a1.y==0). In three.js
    // sizeAttenuation=false multiplies scale by -mvPosition.z, so scale must be
    // the world size at distance 1 that equals 24 px: 24 * 2*tan(fov/2) / H.
    const px = 24 * (2 * Math.tan((0.9 / 2))) / H;
    const mat = new THREE.SpriteMaterial({ color: linColor([0.2, 0.8, 1]), transparent: true,
      opacity: 0.7, depthWrite: false, sizeAttenuation: false });
    for (let k = 0; k < 600; k++) {
      const s = new THREE.Sprite(mat);
      s.position.set(-3 + (k % 30) * 0.2, -2.6 + Math.floor(k / 30) * 0.26, 0);
      s.scale.set(px, px, 1); b.scene.add(s);
    }
    return { cherry, three: wrapThree(b) };
  },
  text: async (backend) => {
    const cherry = await cherryBase(backend, { n: 1 });
    const a = dbOf(cherry.app), url = '/repo/js/web/assets/dejavu_sdf.bin';
    for (let k = 0; k < url.length; k++) a[25165568 + k] = url.charCodeAt(k);
    a[25165568 + url.length] = 0;
    cherry.app.si()[8276] = 1536; cherry.app.si()[8277] = 1536;
    cherry.app.si()[8278] = 0; cherry.app.si()[8279] = url.length + 1;
    cherry.app.sf()[11000] = 48; cherry.app.sf()[11001] = 0;
    cherry.app.sf()[11002] = 0.4; cherry.app.sf()[11003] = 0;
    cherry.app.sf()[11004] = 1; cherry.app.sf()[11005] = 1;
    cherry.app.sf()[11006] = 1; cherry.app.sf()[11007] = 1;
    const bytes = new TextEncoder().encode('Cherry3D 0123456789\nPBR score');
    a.set(bytes, 23400000); cherry.app.si()[8252] = bytes.length; cherry.app.si()[8256] = 1;
    await cherry.bridge.whenReady();
    return { cherry, three: { unsupported: 'three: sin primitiva de texto SDF en r188 core (requiere TextGeometry + fuente JSON externa)' } };
  },
  picking: async (backend) => {
    const cherry = await cherryBase(backend, { n: 1 });
    const g = cherry.app.geometry({ sphere: [2.0, 32, 24] });
    cherry.app.mesh({ geometry: g, material: cherry.app.material([0.90, 0.38, 0.12, 1]) });
    const b = await threeBase(backend, 1);
    b.cam.position.set(0, 0, 5); b.cam.lookAt(0, 0, 0); b.cam.updateMatrixWorld();
    cherry.app.camera.position = [0, 0, 5];
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(2, 32, 24),
      new THREE.MeshLambertMaterial({ color: linColor(COLORS[0]) }));
    b.scene.add(mesh);
    const raycaster = new THREE.Raycaster(), target = new THREE.Vector2(0, 0);
    return { cherry, three: wrapThree(b, () => { raycaster.setFromCamera(target, b.cam); raycaster.intersectObject(mesh); }) };
  },
  dyn_geometry: async (backend) => {
    const cherry = await cherryBase(backend, { n: 1 });
    const g = cherry.app.geometry({ box: [1, 1, 1] });
    cherry.app.mesh({ geometry: g, material: cherry.app.material([0.90, 0.38, 0.12, 1]) });
    const idx = 2240 + g * 12;
    const c = wrapCherry(cherry.canvas, cherry.app);
    const origStep = c.step;
    c.step = (t) => {
      const sf = cherry.app.sf(), si = cherry.app.si(); // fresh views (wasm memory may grow)
      sf[idx] = 1 + 0.3 * Math.sin((t || 0) * 3);
      sf[idx + 1] = 1 + 0.2 * Math.cos((t || 0) * 3);
      si[32 + g] = 0; // invalidate GL geometry cache so the new vertices upload
      origStep(t);
    };
    const b = await threeBase(backend, 1);
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const pos = geo.attributes.position, base = new Float32Array(pos.array);
    b.scene.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: linColor(COLORS[0]) })));
    return { cherry: c, three: wrapThree(b, t => {
      for (let k = 0; k < pos.count; k++) {
        pos.array[k * 3] = base[k * 3] * (1 + 0.3 * Math.sin(t * 3));
        pos.array[k * 3 + 1] = base[k * 3 + 1] * (1 + 0.2 * Math.cos(t * 3));
      }
      pos.needsUpdate = true; geo.computeVertexNormals();
    }) };
  },
  textures_large: async (backend, spec) => {
    const cherry = await cherryBase(backend, { n: 1, gltf: spec.bigtexGltf });
    const b = await threeBase(backend, 1);
    const gt = (await loadGltfScene(spec.bigtexGltf)).scene;
    b.scene.add(gt); matchShadowPass(b, gt); gltfLighting(b);
    return { cherry, three: wrapThree(b) };
  },
  resize: async (backend) => {
    const cherry = await cherryBase(backend, { n: 1 });
    const g = cherry.app.geometry({ box: [1, 1, 1] });
    cherry.app.mesh({ geometry: g, material: cherry.app.material([0.90, 0.38, 0.12, 1]) });
    const b = await threeBase(backend, 1);
    b.scene.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshLambertMaterial({ color: linColor(COLORS[0]) })));
    // Cherry's ge() reads clientWidth/clientHeight: canvases must be in layout.
    for (const cv of [cherry.canvas, b.canvas]) {
      cv.style.cssText = 'position:fixed;left:-4000px;top:0;';
      document.body.appendChild(cv);
    }
    const sizes = [[W, H], [1280, 720], [800, 450], [960, 540]];
    const sizeAt = t => sizes[Math.floor((t || 0) * 3) % sizes.length];
    const origC = cherry.step, ct = wrapThree(b), origT = ct.step;
    let lastC = '', lastT = '';
    cherry.step = (t) => {
      const [w, h] = sizeAt(t), key = w + 'x' + h;
      if (key !== lastC) { lastC = key; cherry.canvas.style.width = w + 'px'; cherry.canvas.style.height = h + 'px'; }
      origC(t);
    };
    ct.step = (t) => {
      const [w, h] = sizeAt(t), key = w + 'x' + h;
      if (key !== lastT) {
        lastT = key;
        b.renderer.setSize(w, h, false);
        b.cam.aspect = w / h; b.cam.updateProjectionMatrix();
      }
      origT(t);
    };
    return { cherry, three: ct };
  },
  leaks: async (backend) => {
    const cherry = await cherryBase(backend, { n: 1 });
    const g = cherry.app.geometry({ box: [0.2, 0.2, 0.2] });
    const m = cherry.app.material([0.9, 0.4, 0.1, 1]);
    cherry.app.mesh({ geometry: g, material: m });
    const cstep = cherry.step;
    cherry.step = (t) => {
      const si = cherry.app.si(), sf = cherry.app.sf();
      for (let k = 0; k < 20; k++) {
        const slot = 32 + k;
        si[320 + slot * 2] = g; si[320 + slot * 2 + 1] = m;
        si[576 + slot] = 0;
        sf[192 + slot * 16] = 1; sf[192 + slot * 16 + 5] = 1;
        sf[192 + slot * 16 + 10] = 1; sf[192 + slot * 16 + 15] = 1;
        sf[192 + slot * 16 + 12] = (k - 10) * 0.3;
        si[576 + slot] = 1;
      }
      cstep(t);
    };
    const b = await threeBase(backend, 1);
    b.scene.add(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2),
      new THREE.MeshLambertMaterial({ color: linColor(COLORS[0]) })));
    const ct = wrapThree(b), origT = ct.step;
    ct.step = (t) => {
      for (let k = 0; k < 20; k++) {
        const geo = new THREE.BoxGeometry(0.2, 0.2, 0.2);
        const mat = new THREE.MeshLambertMaterial({ color: 0xff8800 });
        const mesh = new THREE.Mesh(geo, mat); b.scene.add(mesh);
        b.scene.remove(mesh); geo.dispose(); mat.dispose();
      }
      origT(t);
    };
    return { cherry, three: ct };
  },
  pbr_accuracy: async (backend, spec) => {
    const cherry = await cherryBase(backend, { n: 1, gltf: spec.gltf, env: spec.env });
    const b = await threeBase(backend, 1);
    b.cam.position.set(...cherry.app.camera.position); b.cam.lookAt(0, 0, 0); b.cam.updateMatrixWorld();
    b.renderer.outputColorSpace = THREE.SRGBColorSpace;
    b.renderer.setClearColor(new THREE.Color().setRGB(CLEAR[0], CLEAR[1], CLEAR[2], THREE.SRGBColorSpace), 1);
    const hdr = await new HDRLoader().loadAsync(spec.env);
    const pm = pmremOf(b);
    b.scene.environment = pm.fromEquirectangular(hdr).texture;
    b.scene.environmentIntensity = 1; hdr.dispose(); pm.dispose();
    const gpbr = (await loadGltfScene(spec.gltf)).scene;
    b.scene.add(gpbr); matchShadowPass(b, gpbr);
    b.sun.intensity = 1; b.ambient.intensity = 0.25;
    return { cherry, three: wrapThree(b) };
  },
};

async function crowdCase(backend, n, moving, transparent, variants, spec = {}) {
  const cherry = await crowdCherry(backend, n, moving, transparent);
  if (spec.allVariants) {
    const threeVariants = {};
    for (const v of variants) threeVariants[v] = crowdThreeVariant(await threeBase(backend, n), n, moving, transparent, v);
    return { cherry, threeVariants };
  }
  const v = variants.includes(spec.variant) ? spec.variant : variants[0];
  return { cherry, three: crowdThreeVariant(await threeBase(backend, n), n, moving, transparent, v), variant: v };
}
async function skinningCase(backend, spec, count) {
  const cherry = await cherryBase(backend, { n: count, gltf: spec.skinGltf });
  cherry.app.crowd(count, 0);
  const b = await threeBase(backend, count);
  const g = await loadGltfScene(spec.skinGltf);
  const clip = g.animations?.[0];
  const mixers = [], root = new THREE.Group();
  const step = cherry.app.sf()[35] * 1.6 || 1.4, s = sideOf(count);
  for (let i = 0; i < count; i++) {
    const clone = cloneSkinned(g.scene);
    const col = i % s, row = Math.floor(i / s);
    clone.position.set((col - (s - 1) * 0.5) * step, 0, (row - (s - 1) * 0.5) * step);
    clone.rotation.y = (i % 628) * 0.01;
    root.add(clone);
    if (clip) { const mixer = new THREE.AnimationMixer(clone); mixer.clipAction(clip).play(); mixers.push(mixer); }
  }
  b.scene.add(root); matchShadowPass(b, root); gltfLighting(b);
  const sf = cherry.app.sf(), d = sf[5], cp = Math.cos(sf[4]);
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
  const df = cherry.app.df(), si = cherry.app.si(), sf = cherry.app.sf();
  si[I_LIGHT_COUNT] = n; si[I_CASCADES] = 0;
  sf[13] = 0; sf[14] = 0; sf[15] = 0; // zero ambient, matching three.js lightsCase
  sf[19] = 0; sf[20] = 0; sf[21] = 0;
  lights.forEach((L, i) => {
    const o = DIR_LIGHT_STATE + i * LIGHT_STRIDE;
    df.set([L.pos[0], L.pos[1], L.pos[2], L.distance, L.color[0], L.color[1], L.color[2],
      0, 0, 0, 1, L.decay, 0, 0, -1, 1], o);
  });
  // Forward single-pass PointLights in three.js r188: intensity PI matches
  // cherry's punctual irradiance (no 1/PI factor in its shader).
  const b = await threeBase(backend, 1);
  b.sun.intensity = 0; b.ambient.intensity = 0;
  // Cherry writes the glTF PBR pass sRGB encoded, as lights-bench.mjs expects.
  b.renderer.outputColorSpace = THREE.SRGBColorSpace;
  b.renderer.setClearColor(new THREE.Color().setRGB(CLEAR[0], CLEAR[1], CLEAR[2], THREE.SRGBColorSpace), 1);
  b.scene.add((await loadGltfScene(spec.gltf)).scene);
  lights.forEach(L => {
    // Same convention as lights-bench.mjs: cherry's lights_prepare already
    // converts df colour into three.js r188 PointLight candela units.
    const p = new THREE.PointLight(linColor(L.color), 1, L.distance, L.decay);
    p.position.set(...L.pos); b.scene.add(p);
  });
  const three = wrapThree(b);
  // Detect r188 forward WebGL2 shader-limit failure (no fallback tricks).
  if (backend === 'webgl2') {
    const errs = [];
    b.renderer.debug.onShaderError = (gl, program, vs, fs) => {
      errs.push(String(gl.getProgramInfoLog(program) || gl.getShaderInfoLog(fs) || 'shader error').slice(0, 300));
    };
    three.step(0);
    const glErr = b.gl.getError();
    if (errs.length || glErr !== 0) {
      return { cherry, three: { unsupported: 'three: forward WebGL2 no compila ' + n + ' PointLights (límite de uniforms): '
        + (errs[0] || ('gl.getError=' + glErr)) } };
    }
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
    for (let k = 0; k < 80; k++) {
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
  for (let i = 0; i < frames; i++) { window.__wgFrame = i; e.step((i + 1) * DT); }
  await syncEngine(e);
  window.__wgTimingOn = false;
  const xs = await drainGpuTimings();
  return xs.length ? +median(xs).toFixed(4) : null;
}

window.scoreSetup = async (spec) => {
  if (window.score) {
    for (const e of Object.values(window.score.engines || {})) { try { e?.dispose?.(); } catch {} }
    window.score = null;
  }
  window.__err.length = 0;
  const builder = builders[spec.id];
  if (!builder) throw new Error('unknown scoreboard case: ' + spec.id);
  const r = await Promise.race([builder(spec.backend, spec),
    new Promise((_, j) => setTimeout(() => j(new Error('setup timeout')), 60000))]);
  const engines = { cherry: r.cherry };
  if (r.threeVariants) {
    for (const [k, v] of Object.entries(r.threeVariants)) engines['three:' + k] = v;
  } else {
    engines['three:' + (r.variant || spec.variant || 'default')] = r.three;
    engines['three:default'] = r.three;
  }
  window.score = { spec, engines, variants: r.threeVariants ? Object.keys(r.threeVariants) : ['default'] };
  for (const [k, e] of Object.entries(engines)) {
    if (!e || e.unsupported) continue;
    for (let i = 0; i < 2; i++) e.step(i * DT);
    await syncEngine(e);
  }
  return { cherry: r.cherry?.unsupported || null,
    three: r.three?.unsupported || (r.threeVariants ? null : 'unknown') };
};

window.scoreMeasure = async (which, frames, opts = {}) => {
  const e = window.score.engines[which];
  if (!e || e.unsupported) return null;
  const out = { backend: e.backend, frames };
  for (let i = 0; i < 2; i++) e.step(i * DT);
  await syncEngine(e);
  // On WebGPU the primary cost is CPU submission + GPU timestamp-query;
  // onSubmittedWorkDone() is only a fence, not included in the timed region.
  const t0 = performance.now();
  for (let i = 0; i < frames; i++) e.step((i + 2) * DT);
  await syncEngine(e);
  out.wallMs = +((performance.now() - t0) / frames).toFixed(4);
  const t1 = performance.now();
  for (let i = 0; i < frames; i++) e.step((i + 2) * DT);
  const submit = (performance.now() - t1) / frames;
  await syncEngine(e);
  out.cpuMs = +submit.toFixed(4);
  if (opts.gpu !== false) out.gpuMs = await measureGpu(e, frames);
  if (opts.stability !== false) {
    const per = [];
    if (e.backend === 'webgpu') {
      window.__wgPending = []; window.__wgTimingOn = true;
      for (let i = 0; i < 12; i++) {
        window.__wgFrame = i;
        const a = performance.now(); e.step((i + 2) * DT);
        per.push(+(performance.now() - a).toFixed(3));
      }
      await syncEngine(e);
      window.__wgTimingOn = false;
      const gpus = await drainGpuTimings();
      for (let i = 0; i < per.length; i++) per[i] = +Math.max(per[i], gpus[i] || 0).toFixed(3);
    } else {
      for (let i = 0; i < 12; i++) {
        window.__wgFrame = i;
        const a = performance.now(); e.step((i + 2) * DT); await syncEngine(e);
        per.push(+(performance.now() - a).toFixed(3));
      }
    }
    const s = per.slice().sort((a, b) => a - b);
    const q = p => +s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)].toFixed(3);
    out.stability = { samples: per, p50: q(0.5), p95: q(0.95), p99: q(0.99),
      dropped: per.filter(v => v > 16.67).length };
  }
  if (opts.garbage !== false && typeof gc === 'function' && performance.memory) {
    gc(); await new Promise(r => setTimeout(r, 0));
    const b0 = performance.memory.usedJSHeapSize;
    for (let i = 0; i < frames; i++) e.step((i + 2) * DT);
    await syncEngine(e);
    out.garbageBytesPerFrame = Math.round((performance.memory.usedJSHeapSize - b0) / frames);
  }
  out.jsHeapBytes = performance.memory ? performance.memory.usedJSHeapSize : null;
  if (e.backend === 'webgpu') { gpuDraws.cherry = gpuDraws.three = gpuTris.cherry = gpuTris.three = 0; e.step(999 * DT); await syncEngine(e); }
  else e.step(999 * DT);
  out.info = e.info();
  return out;
};

const pixelStats = px => {
  const n = px.length / 4, bg = [px[0], px[1], px[2]];
  let nonBg = 0; const colors = new Set(); let sum = 0;
  for (let i = 0; i < px.length; i += 4) {
    const d = Math.max(Math.abs(px[i] - bg[0]), Math.abs(px[i + 1] - bg[1]), Math.abs(px[i + 2] - bg[2]));
    if (d > 6) nonBg++;
    sum += px[i] + px[i + 1] + px[i + 2];
    colors.add(((px[i] >> 3) << 10) | ((px[i + 1] >> 3) << 5) | (px[i + 2] >> 3));
  }
  return { background: bg, nonBg, nonBgPct: +(100 * nonBg / Math.max(1, n)).toFixed(3),
    distinctColors: colors.size, meanLum: +(sum / (Math.max(1, n) * 3)).toFixed(2) };
};
window.scoreValidate = async (whichThree, animated, minNonBg = 300) => {
  const a = window.score.engines.cherry, b = window.score.engines[whichThree];
  if (!a || !b || a.unsupported || b.unsupported) {
    return { valid: false, reason: 'unsupported', unsupported: a?.unsupported || b?.unsupported };
  }
  const zeroGpu = () => { gpuDraws.cherry = gpuDraws.three = gpuTris.cherry = gpuTris.three = 0; };
  zeroGpu(); a.step(0);
  const ia = a.info();
  zeroGpu(); b.step(0);
  const ib = b.info();
  const [pa, pb] = await Promise.all([grabEngine(a), grabEngine(b)]);
  let pa1 = null, pb1 = null;
  if (animated) { zeroGpu(); a.step(0.35); zeroGpu(); b.step(0.35);
    [pa1, pb1] = await Promise.all([grabEngine(a), grabEngine(b)]); }
  const w = a.canvas.width, h = a.canvas.height;
  const sa = pixelStats(pa), sb = pixelStats(pb);
  const isResize = window.score.spec.id === 'resize';
  let sum = 0, max = 0, exact = 0, darkBias = 0, brightBias = 0, diffPixels = 0;
  const n = Math.min(pa.length, pb.length), np = n / 4;
  for (let i = 0; i < n; i += 4) {
    let d = 0, sgn = 0;
    for (let k = 0; k < 3; k++) {
      const x = pa[i + k] - pb[i + k]; sum += Math.abs(x); sgn += x; if (Math.abs(x) > d) d = Math.abs(x);
    }
    if (d > max) max = d;
    if (d === 0) exact++;
    if (d > 6) { diffPixels++; if (sgn < 0) darkBias++; else brightBias++; }
  }
  const animDiff = (x, y) => {
    if (!x || !y) return null;
    const n = Math.min(x.length, y.length);
    let s = 0; for (let i = 0; i < n; i += 4)
      s += Math.abs(x[i] - y[i]) + Math.abs(x[i + 1] - y[i + 1]) + Math.abs(x[i + 2] - y[i + 2]);
    return +(s / (n / 4) / 3).toFixed(3);
  };
  const glErrA = a.gl ? a.gl.getError() : 0, glErrB = b.gl ? b.gl.getError() : 0;
  const problems = [];
  const size0 = [a.canvas.width, a.canvas.height], sizeT = [a.canvas.width, a.canvas.height];
  if (isResize) {
    // Sizes are driven deterministically by `t`, so compare both engines at
    // the same logical time and check the drawing buffers actually change.
    a.step(0); b.step(0); const c0 = [a.canvas.width, a.canvas.height], t0 = [b.canvas.width, b.canvas.height];
    a.step(0.35); b.step(0.35); const c1 = [a.canvas.width, a.canvas.height], t1 = [b.canvas.width, b.canvas.height];
    size0.splice(0, 2, ...c0); sizeT.splice(0, 2, ...c1);
    if (String(c0) !== String(t0) || String(c1) !== String(t1))
      problems.push(`redimensionado desincronizado c=${c0}/${c1} t=${t0}/${t1}`);
    if (String(c0) === String(c1)) problems.push('el buffer de dibujo no cambió de tamaño');
  }
  const out = {
    mae: +(sum / (np * 3)).toFixed(4), max, exactRatio: +(exact / np).toFixed(4),
    resizeSizes: isResize ? { cherry: [size0, sizeT], three: [size0, sizeT] } : null,
    diffPixels, darkBias, brightBias,
    cherry: { ...sa, draws: ia.draws, triangles: ia.triangles, glError: glErrA,
      animDiff: animDiff(pa, pa1), animValid: animated ? (animDiff(pa, pa1) > 0.2) : null },
    three: { ...sb, draws: ib.draws, triangles: ib.triangles, glError: glErrB,
      animDiff: animDiff(pb, pb1), animValid: animated ? (animDiff(pb, pb1) > 0.2) : null },
    sameImage: sum / (np * 3) <= 2,
  };
  if (glErrA || glErrB) problems.push(`gl.getError c=${glErrA} t=${glErrB}`);
  if (window.__err.length) problems.push('consola/shader: ' + window.__err.slice(0, 2).join(' | ').slice(0, 180));
  if (ia.draws <= 0 || ib.draws <= 0) problems.push(`draws c=${ia.draws} t=${ib.draws}`);
  // Draw and triangle counts only explain a mismatch: with the same image,
  // batching or culling differently is a legitimate engine optimisation.
  if (!(sum / (np * 3) <= 2) && (ia.draws !== ib.draws || ia.triangles !== ib.triangles))
    problems.push(`trabajo distinto: draws c=${ia.draws} t=${ib.draws}, triángulos c=${ia.triangles} t=${ib.triangles}`);
  if (sa.nonBg < minNonBg || sb.nonBg < minNonBg) {
    const headless = a.backend === 'webgpu' && sb.nonBg === 0 && sa.nonBg >= minNonBg
      ? ' (three.js WebGPURenderer no presenta píxeles en canvas headless Vulkan; paridad no verificable)' : '';
    problems.push(`píxeles no fondo c=${sa.nonBg} t=${sb.nonBg} (mín ${minNonBg})${headless}`);
  }
  if (sa.distinctColors < 2 || sb.distinctColors < 2) problems.push(`pocos colores c=${sa.distinctColors} t=${sb.distinctColors}`);
  if (animated && !isResize && (out.cherry.animDiff <= 0.2 || out.three.animDiff <= 0.2))
    problems.push(`sin cambio entre frames c=${out.cherry.animDiff} t=${out.three.animDiff}`);
  if (!out.sameImage && !isResize) problems.push(`MAE=${out.mae} > 2 (${out.diffPixels} píxeles difieren >6; cherry más oscuro en ${out.darkBias}, más claro en ${out.brightBias}; luminancia media c=${sa.meanLum} t=${sb.meanLum})`);
  out.valid = problems.length === 0;
  out.problems = problems;
  return out;
};

window.scoreFramePng = async (which, time = 0) => {
  const e = window.score.engines[which];
  e.step(time);
  const px = await grabEngine(e);
  const cv = new OffscreenCanvas(e.canvas.width, e.canvas.height), k = cv.getContext('2d');
  const im = k.createImageData(e.canvas.width, e.canvas.height);
  for (let y = 0; y < e.canvas.height; y++)
    im.data.set(px.subarray(y * e.canvas.width * 4, (y + 1) * e.canvas.width * 4),
      (e.canvas.height - 1 - y) * e.canvas.width * 4);
  k.putImageData(im, 0, 0);
  const blob = await cv.convertToBlob({ type: 'image/png' });
  const u = new Uint8Array(await blob.arrayBuffer());
  let str = ''; for (let i = 0; i < u.length; i += 8192) str += String.fromCharCode.apply(null, u.subarray(i, i + 8192));
  return btoa(str);
};

// Full engine create + dispose cycle (leak check), same work on both sides.
window.scoreResourceCycle = async (which, backend, rounds = 8) => {
  memOwner = which; memByOwner[which] = { gpu: 0, peak: 0 };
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
      a.frame(0); a.dispose();
    } else {
      const r = backend === 'webgpu' ? new THREE_WGPU.WebGPURenderer({ canvas: c, antialias: false })
        : new THREE.WebGLRenderer({ canvas: c, antialias: false });
      if (backend === 'webgpu') await r.init();
      r.setSize(128, 128, false);
      const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
      cam.position.z = 4;
      const geo = new THREE.BoxGeometry(1, 1, 1), mat = new THREE.MeshLambertMaterial({ color: 0xff8833 });
      sc.add(new THREE.Mesh(geo, mat)); r.render(sc, cam);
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

window.scoreFirstFrame = async (backend, spec, which) => {
  const t0 = performance.now();
  const r = await builders[spec.id](backend, spec);
  const e = which === 'cherry' ? r.cherry : (r.three || r.threeVariants?.default);
  if (!e || e.unsupported) return { unsupported: e?.unsupported || 'setup failed', ms: null };
  e.step(0); await syncEngine(e);
  const ms = +(performance.now() - t0).toFixed(3);
  const info = e.info();
  for (const x of [r.cherry, r.three, ...Object.values(r.threeVariants || {})]) x?.dispose?.();
  return { ms, info };
};

window.scoreMemory = async (which) => {
  const e = window.score.engines[which];
  if (!e || e.unsupported) return null;
  memOwner = which; memByOwner[which] = { gpu: 0, peak: 0 };
  window.__trackMem = true;
  const spec = window.score.spec, builder = builders[spec.id];
  const built = await builder(spec.backend, spec);
  const fresh = which === 'cherry' ? built.cherry : (built.three || built.threeVariants?.default);
  if (fresh && !fresh.unsupported) { for (let i = 0; i < 2; i++) fresh.step(i * DT); await syncEngine(fresh); }
  window.__trackMem = false;
  const out = { gpuAllocBytes: memByOwner[which].gpu, gpuPeakBytes: memByOwner[which].peak,
    canvasBytes: W * H * 8, wasmBytes: fresh?.info?.().wasmBytes || null,
    jsHeapBytes: performance.memory ? performance.memory.usedJSHeapSize : null };
  for (const x of [built.cherry, built.three, ...Object.values(built.threeVariants || {})]) x?.dispose?.();
  return out;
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
window.__gc = () => { if (typeof gc === 'function') gc(); };
window.__err = [];
// Release every engine (and its GPU device/context) before the scoreboard
// navigates to a fresh document. Chrome keeps GPU-process memory of pages that
// were navigated away until GC; without this, repeated loads exhaust the
// process and WebGPU instances are dropped mid-case.
window.scoreDispose = async () => {
  const sc = window.score;
  window.score = null;
  if (sc) await Promise.all([...new Set(Object.values(sc.engines || {}))].map(async e => {
    try { await e?.dispose?.(); } catch {}
  }));
  if (typeof gc === 'function') { gc(); await new Promise(r => setTimeout(r, 0)); }
};
window.scoreReady = true;
