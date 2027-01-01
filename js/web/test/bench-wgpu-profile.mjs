// Phase profile of the WebGPU GPU-draw path and an honest comparison against
// three.js r188 WebGPURenderer (static vs moving, InstancedMesh vs Mesh).
//
//   node js/web/test/bench-wgpu-profile.mjs [repo] [three-dir] [--counts=50000,200000]
import path from 'node:path';
import { launch } from './wgpu-harness.mjs';

const ROOT = path.resolve(process.argv[2] || '.');
const THREE = path.resolve(process.argv[3] || (process.env.TMPDIR || '/tmp') + '/node_modules/three');
const countArg = process.argv.find(a => a.startsWith('--counts='));
const COUNTS = (countArg ? countArg.slice(9) : '50000').split(',').map(Number);
const W = 640, H = 360, DT = 1 / 60, FRAMES = 12, WARMUP = 3;

const PAGE = `<!doctype html><html><head><meta charset="utf-8">
<style>canvas{width:${W}px;height:${H}px;display:block;position:absolute;left:0;top:0}</style>
<script type="importmap">{"imports":{"three":"/three/build/three.webgpu.js"}}</script>
<script>
// Intercept wasm exports to time cherry3d_sdk_frame without touching the runtime,
// and enable timestamp-query to time each GPU pass.
window.profile = { wasm: 0, js: 0, outWords: 0, gpu: null, pendingReads: [] };
const COUNT = 64, tsDevices = new WeakMap(), encDevice = new WeakMap();
const origCreateEncoder = GPUDevice.prototype.createCommandEncoder;
GPUDevice.prototype.createCommandEncoder = function (...args) {
  const enc = origCreateEncoder.apply(this, args);
  encDevice.set(enc, this);
  return enc;
};
const origRequestDevice = GPUAdapter.prototype.requestDevice;
GPUAdapter.prototype.requestDevice = async function (desc) {
  const features = [...(desc?.requiredFeatures || [])];
  if (this.features.has('timestamp-query')) features.push('timestamp-query');
  const dev = await origRequestDevice.call(this, { ...desc, requiredFeatures: features });
  window.profile.devices = (window.profile.devices || 0) + 1;
  window.profile.hasTs = dev.features.has('timestamp-query');
  if (dev.features.has('timestamp-query')) {
    const qs = dev.createQuerySet({ type: 'timestamp', count: COUNT });
    const resolve = dev.createBuffer({ size: COUNT * 8,
      usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
    tsDevices.set(dev, { qs, resolve, pair: 0, pending: [] });
  }
  return dev;
};
const origBeginRender = GPUCommandEncoder.prototype.beginRenderPass;
const origBeginCompute = GPUCommandEncoder.prototype.beginComputePass;
const origFinish = GPUCommandEncoder.prototype.finish;
for (const [name, orig, kind] of [['beginRenderPass', origBeginRender, 'render'],
                                  ['beginComputePass', origBeginCompute, 'compute']]) {
  GPUCommandEncoder.prototype[name] = function (d) {
    const st = tsDevices.get(encDevice.get(this));
    if (!st) return orig.call(this, d);
    const a = st.pair, b = st.pair + 1;
    st.pair = (st.pair + 2) % (COUNT - 2);
    st.pending.push({ a, b, kind });
    return orig.call(this, { ...d, timestampWrites: { querySet: st.qs,
      beginningOfPassWriteIndex: a, endOfPassWriteIndex: b } });
  };
}
GPUCommandEncoder.prototype.finish = function (...args) {
  const st = tsDevices.get(encDevice.get(this));
  let readPromise = null;
  if (st && st.pending.length) {
    const entries = st.pending; st.pending = [];
    const read = encDevice.get(this).createBuffer({ size: entries.length * 16,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    this.resolveQuerySet(st.qs, 0, COUNT, st.resolve, 0);
    entries.forEach((e, i) => this.copyBufferToBuffer(st.resolve, e.a * 8, read, i * 16, 8));
    entries.forEach((e, i) => this.copyBufferToBuffer(st.resolve, e.b * 8, read, i * 16 + 8, 8));
    readPromise = { read, entries };
  }
  const cmd = origFinish.apply(this, args);
  if (readPromise) window.profile.toMap.push(readPromise);
  return cmd;
};
window.profile.toMap = [];
const origSubmit = GPUQueue.prototype.submit;
GPUQueue.prototype.submit = function (...args) {
  const r = origSubmit.apply(this, args);
  for (const { read, entries } of window.profile.toMap.splice(0)) {
    window.profile.pendingReads.push(read.mapAsync(GPUMapMode.READ).then(() => {
      const u = new BigUint64Array(read.getMappedRange());
      const ms = entries.map((e, i) => ({ kind: e.kind,
        raw: Number(u[i * 2 + 1] - u[i * 2]),
        ms: +Number(u[i * 2 + 1] - u[i * 2]) / 1e6 }));
      read.destroy();
      return ms;
    }));
  }
  return r;
};
const origInstantiate = WebAssembly.instantiate;
WebAssembly.instantiate = async (...args) => {
  const res = await origInstantiate(...args);
  const wrap = inst => {
    const orig = inst.exports.cherry3d_sdk_frame;
    const exports = Object.assign({}, inst.exports, {
      cherry3d_sdk_frame: (...a) => {
        const t0 = performance.now();
        const r = orig(...a);
        window.profile.wasm = performance.now() - t0;
        window.profile.outWords = new Uint32Array(inst.exports.memory.buffer, a[6] >>> 2, 262144)[1];
        return r;
      },
    });
    return Object.create(inst, { exports: { get: () => exports } });
  };
  return res instanceof WebAssembly.Instance ? wrap(res)
    : { module: res.module, instance: wrap(res.instance) };
};
</script>
</head><body><canvas id="cc" width="${W}" height="${H}"></canvas>
<script type="module">
import * as THREE from 'three';
import { mount } from '/repo/js/web/index.js';
const W = ${W}, H = ${H}, FOV = 0.9, DT = 1 / 60;
const COLORS = [[0.90, 0.38, 0.12], [0.20, 0.75, 0.95], [0.35, 0.80, 0.30], [0.80, 0.80, 0.82]];
const color = i => (i * 7 + Math.floor(i / 13)) % 4;
window.adapterInfo = async () => {
  const a = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  const i = a?.info || {};
  return { vendor: i.vendor || '', architecture: i.architecture || '',
    description: i.description || i.device || '', isFallback: !!i.isFallbackAdapter,
    features: [...(a?.features || [])] };
};
window.setupCherry = async (n, gpuDraw, hiz, moving) => {
  window.cb?.dispose();
  const c = document.getElementById('cc');
  c.dataset.backend = 'webgpu';
  const cb = await mount(c, '/repo/js/web/dist/cherry3d-web.wasm');
  cb.pause();
  const s = cb.state;
  const views = () => { const m = cb.exports.memory.buffer;
    return { sf: new Float32Array(m, s.sf, 12288), si: new Uint32Array(m, s.si, 16384) }; };
  let v = views();
  v.si[6] = 0; v.si[800] = 0xFFFFFFFF;
  v.si[27] = gpuDraw ? 1 : 0; v.si[29] = hiz ? 1 : 0;
  window.cb = cb;
  cb.exports.cherry3d_sdk_gpu_stress(s.sf, 12288, s.si, 16384, s.db, 67108864, n);
  // Profile the JS command-stream execution separately from the wasm call.
  window.profile.wasm = 0; window.profile.js = 0; window.profile.outWords = 0;
  const origFrame = cb.frame;
  cb.frame = t => {
    const t0 = performance.now();
    origFrame(t);
    window.profile.js = performance.now() - t0 - window.profile.wasm;
  };
  cb.frame(0);
  await cb.device.queue.onSubmittedWorkDone();
  v = views();
  return { backend: cb.backend, camera: Array.from(v.sf.slice(25, 28)),
    visible: v.si[8295], draws: v.si[15], tris: v.si[15] };
};
window.gpuPasses = async () => {
  const all = await Promise.all(window.profile.pendingReads);
  window.profile.pendingReads = [];
  const perFrame = all.map(frame => {
    const s = { passes: frame.length };
    for (const p of frame) s[p.kind] = (s[p.kind] || 0) + p.ms;
    if (frame.length) s.raw = frame.map(p => p.kind + ':' + p.raw).join(' ');
    return s;
  });
  const med = a => { a.sort((x, y) => x - y); return +a[a.length >> 1].toFixed(3); };
  const out = {};
  for (const k of Object.keys(perFrame[0] || {})) {
    if (k !== 'raw') out[k] = med(perFrame.map(f => f[k] || 0));
  }
  out.raw = perFrame[Math.floor(perFrame.length >> 1)]?.raw;
  return out;
};
window.runCherry = async (frames, moving) => {
  const cb = window.cb, wasm = [], js = [], total = [];
  window.profile.pendingReads = [];
  for (let k = 0; k < frames + ${WARMUP}; k++) {
    if (moving) {
      const v = (() => { const m = cb.exports.memory.buffer, s = cb.state;
        return new Float32Array(m, s.sf, 12288); })();
      v[3] = 0.6 + (k % 2) * 0.001;
    }
    const t0 = performance.now();
    cb.frame((k + 10) * DT);
    const t1 = performance.now();
    await cb.device.queue.onSubmittedWorkDone();
    const t2 = performance.now();
    if (k >= ${WARMUP}) {
      wasm.push(window.profile.wasm); js.push(window.profile.js);
      total.push(t2 - t0);
    }
  }
  const med = a => { a.sort((x, y) => x - y); return +a[a.length >> 1].toFixed(3); };
  return { total: med(total), wasm: med(wasm), js: med(js),
    devices: window.profile.devices, hasTs: window.profile.hasTs,
    gpu: await window.gpuPasses(), outWords: window.profile.outWords,
    draws: new Uint32Array(cb.exports.memory.buffer, cb.state.si, 16384)[15],
    visible: new Uint32Array(cb.exports.memory.buffer, cb.state.si, 16384)[8295] };
};
window.setupThree = async (n, cameraPos, mode) => {
  window.tr?.dispose();
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  document.body.appendChild(c);
  const renderer = new THREE.WebGPURenderer({ canvas: c, antialias: false });
  await renderer.init();
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0.05, 0.06, 0.09);
  const cam = new THREE.PerspectiveCamera(FOV * 180 / Math.PI, W / H, 0.1, 1000);
  cam.position.set(cameraPos[0], cameraPos[1], cameraPos[2]);
  cam.lookAt(0, 0, 0);
  cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  scene.add(new THREE.AmbientLight(0xffffff, 0.16));
  const dir = new THREE.DirectionalLight(0xffffff, 1.0);
  dir.position.set(0.25, 0.45, 0.85);
  scene.add(dir);
  const box = new THREE.BoxGeometry(0.8, 0.8, 0.8);
  const sphere = new THREE.SphereGeometry(0.45, 8, 6);
  const geoms = [box, sphere];
  const mats = COLORS.map(c => new THREE.MeshLambertMaterial({
    color: new THREE.Color().setRGB(c[0], c[1], c[2]) }));
  const meshes = [box, sphere].map(g => mats.map(mat => {
    const im = new THREE.InstancedMesh(g, mat, n);
    im.frustumCulled = false;
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(im);
    return im;
  }));
  const items = [];
  const s = Math.ceil(Math.sqrt(n)), step = 2.0, half = (s - 1) * 0.5;
  const box3 = new THREE.Box3();
  const boxGeo = [new THREE.Box3(new THREE.Vector3(-0.4, -0.4, -0.4), new THREE.Vector3(0.4, 0.4, 0.4)),
    new THREE.Box3(new THREE.Vector3(-0.45, -0.45, -0.45), new THREE.Vector3(0.45, 0.45, 0.45))];
  const mat4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3();
  const sc = new THREE.Vector3(1, 1, 1), yAxis = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < n; i++) {
    const col = i % s, row = Math.floor(i / s);
    const x = (col - half) * step, z = (row - half) * step;
    mat4.compose(p.set(x, 0, z), q.setFromAxisAngle(yAxis, (i % 628) * 0.01), sc);
    const g = (col + row) % 2, c = color(i);
    box3.copy(boxGeo[g]).applyMatrix4(mat4);
    items.push({ g, c, mat: mat4.clone(), box: box3.clone(), x, z });
  }
  const frustum = new THREE.Frustum();
  const vp = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  const redraw = moving => {
    frustum.setFromProjectionMatrix(vp);
    const counts = [[0, 0, 0, 0], [0, 0, 0, 0]];
    for (const it of items) {
      if (frustum.intersectsBox(it.box)) meshes[it.g][it.c].setMatrixAt(counts[it.g][it.c]++, it.mat);
    }
    for (let g = 0; g < 2; g++) for (let c = 0; c < 4; c++) {
      meshes[g][c].count = counts[g][c];
      meshes[g][c].instanceMatrix.needsUpdate = true;
    }
  };
  redraw();
  renderer.render(scene, cam);
  await renderer.backend.device.queue.onSubmittedWorkDone();
  window.tr = { renderer, scene, cam, redraw, canvas: c, dispose() {
    renderer.dispose(); c.remove(); box.dispose(); sphere.dispose();
    mats.forEach(m => m.dispose());
  } };
  return { visible: items.filter(it => frustum.intersectsBox(it.box)).length };
};
window.runThree = async (frames, moving) => {
  const tr = window.tr, cull = [], render = [], total = [];
  window.profile.pendingReads = [];
  for (let k = 0; k < frames + ${WARMUP}; k++) {
    const t0 = performance.now();
    tr.redraw(moving);
    const t1 = performance.now();
    tr.renderer.render(tr.scene, tr.cam);
    const t2 = performance.now();
    await tr.renderer.backend.device.queue.onSubmittedWorkDone();
    const t3 = performance.now();
    if (k >= ${WARMUP}) { cull.push(t1 - t0); render.push(t2 - t1); total.push(t3 - t0); }
  }
  const med = a => { a.sort((x, y) => x - y); return +a[a.length >> 1].toFixed(3); };
  return { total: med(total), cull: med(cull), render: med(render), gpu: await window.gpuPasses() };
};
window.ready = true;
</script></body></html>`;

const page = await launch({ '/repo/': ROOT, '/three/': THREE }, { pages: { '/profile.html': PAGE } });
const { evalJS, goto, errors } = page;
try {
  await goto('/profile.html', 'window.ready === true');
  console.log('adapter:', JSON.stringify(await evalJS('window.adapterInfo()')));
  for (const n of COUNTS) {
    const info = await evalJS(`window.setupCherry(${n}, false, false, false)`);
    for (const moving of [false, true]) {
      const cpu = await evalJS(`window.runCherry(${FRAMES}, ${moving})`);
      const gpu = await evalJS(`(async()=>{ await window.setupCherry(${n}, true, false, ${moving});
        return window.runCherry(${FRAMES}, ${moving}); })()`);
      const hiz = await evalJS(`(async()=>{ await window.setupCherry(${n}, true, true, ${moving});
        return window.runCherry(${FRAMES}, ${moving}); })()`);
      await evalJS(`window.setupThree(${n}, ${JSON.stringify(info.camera)})`);
      const three = await evalJS(`window.runThree(${FRAMES}, ${moving})`);
      console.log(JSON.stringify({ n, moving, visible: info.visible,
        cherryCpu: cpu, cherryGpuFrustum: gpu, cherryGpuHiz: hiz, threeInstanced: three }));
    }
    await evalJS('window.tr?.dispose(); window.cb?.dispose()');
  }
  if (errors.length) console.error('PAGE ERRORS:', errors.slice(0, 8).join(' | '));
} catch (e) {
  console.error(String(e.message || e));
  if (errors.length) console.error('PAGE ERRORS:', errors.slice(0, 8).join(' | '));
  process.exitCode = 1;
} finally { await page.close(); }
