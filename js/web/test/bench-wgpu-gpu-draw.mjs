// Honest frame-time comparison on a real WebGPU adapter: cherry3d CPU-instanced,
// compute frustum + drawIndexedIndirect (with and without temporal Hi-Z), auto
// mode, and three.js r188 WebGPURenderer with the same scene, camera,
// resolution, geometry, materials, lights and CPU frustum culling.
// Measures static and moving scenes separately and times three's instance
// packing inside the frame (the original benchmark timed only render()).
//
//   node js/web/test/bench-wgpu-gpu-draw.mjs [repo] [three-dir] [--counts=10000,50000,200000]
import path from 'node:path';
import { launch } from './wgpu-harness.mjs';

const ROOT = path.resolve(process.argv[2] || '.');
const THREE = path.resolve(process.argv[3] || (process.env.TMPDIR || '/tmp') + '/node_modules/three');
const countArg = process.argv.find(a => a.startsWith('--counts='));
// Store capacity is 1048576 meshes (26-bit id packing in store_order).
const COUNTS = (countArg ? countArg.slice(9) : '50000').split(',').map(Number);
const W = 640, H = 360, DT = 1 / 60, FRAMES = 12, WARMUP = 3;

const PAGE = `<!doctype html><html><head><meta charset="utf-8">
<style>canvas{width:${W}px;height:${H}px;display:block;position:absolute;left:0;top:0}</style>
<script type="importmap">{"imports":{"three":"/three/build/three.webgpu.js"}}</script>
<script>
// Time the single JS→wasm frame call without touching the runtime exports.
window.profile = { wasm: 0, js: 0 };
const origInst = WebAssembly.instantiate;
WebAssembly.instantiate = async (...args) => {
  const res = await origInst(...args);
  const wrap = inst => {
    const orig = inst.exports.cherry3d_sdk_frame;
    const exports = Object.assign({}, inst.exports, {
      cherry3d_sdk_frame: (...a) => {
        const t0 = performance.now();
        const r = orig(...a);
        window.profile.wasm = performance.now() - t0;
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
    features: [...(a?.features || [])].filter(f => f.includes('indirect')) };
};
window.setupCherry = async (n, drawMode, hiz, moving) => {
  window.cb?.dispose();
  const c = document.getElementById('cc');
  c.dataset.backend = 'webgpu';
  const cb = await mount(c, '/repo/js/web/dist/cherry3d-web.wasm');
  cb.pause();
  const s = cb.state;
  const views = () => { const m = cb.exports.memory.buffer;
    return { sf: new Float32Array(m, s.sf, 12288), si: new Uint32Array(m, s.si, 16384) }; };
  const v = views();
  v.si[6] = 0; v.si[800] = 0xFFFFFFFF;
  v.si[27] = drawMode; v.si[29] = hiz ? 1 : 0;
  v.si[31] = moving ? 1 : 0; // I_STRESS_MOVE
  window.cb = cb;
  cb.exports.cherry3d_sdk_gpu_stress(s.sf, 12288, s.si, 16384, s.db, 67108864, n);
  const origFrame = cb.frame;
  cb.frame = t => { window.profile.js = 0; origFrame(t); window.profile.js = performance.now() - window.profile.t0 - window.profile.wasm; };
  cb.frame(0);
  await cb.device.queue.onSubmittedWorkDone();
  const nv = views(), si = new Uint32Array(cb.exports.memory.buffer, s.si, 16384);
  let visible = si[8295];
  if (drawMode !== 2) {
    const cull = await cb.readGpuCull();
    visible = cull.counts.reduce((a, b) => a + b, 0);
  }
  return { backend: cb.backend, camera: Array.from(nv.sf.slice(25, 28)),
    visible, draws: si[15] };
};
window.runCherry = async (frames) => {
  const cb = window.cb, wasm = [], js = [], cpu = [], wait = [], total = [];
  const s = cb.state;
  for (let k = 0; k < frames + ${WARMUP}; k++) {
    window.profile.t0 = performance.now();
    cb.frame((k + 10) * DT);
    const t1 = performance.now();
    await cb.device.queue.onSubmittedWorkDone();
    const t2 = performance.now();
    if (k >= ${WARMUP}) {
      wasm.push(window.profile.wasm); js.push(window.profile.js);
      cpu.push(t1 - window.profile.t0); wait.push(t2 - t1); total.push(t2 - window.profile.t0);
    }
  }
  const med = a => { a.sort((x, y) => x - y); return +a[a.length >> 1].toFixed(3); };
  return { total: med(total), wasm: med(wasm), js: med(js), cpu: med(cpu), wait: med(wait),
    visible: new Uint32Array(cb.exports.memory.buffer, s.si, 16384)[8295],
    draws: new Uint32Array(cb.exports.memory.buffer, s.si, 16384)[15] };
};
// Three.js r188 reference: same 2 geometries, 4 materials, same camera and
// lights, same lattice and CPU frustum culling for InstancedMesh.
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
  const mats = COLORS.map(v => new THREE.MeshLambertMaterial({
    color: new THREE.Color().setRGB(v[0], v[1], v[2]) }));
  const inst = [box, sphere].map(g => mats.map(mat => {
    const im = new THREE.InstancedMesh(g, mat, n);
    im.frustumCulled = false;
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(im);
    return im;
  }));
  const side = Math.ceil(Math.sqrt(n)), step = 2.0, half = (side - 1) * 0.5;
  const box3 = new THREE.Box3();
  const boxGeo = [new THREE.Box3(new THREE.Vector3(-0.4, -0.4, -0.4), new THREE.Vector3(0.4, 0.4, 0.4)),
    new THREE.Box3(new THREE.Vector3(-0.45, -0.45, -0.45), new THREE.Vector3(0.45, 0.45, 0.45))];
  const mat4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3();
  const sc = new THREE.Vector3(1, 1, 1), yAxis = new THREE.Vector3(0, 1, 0);
  let batch = null, individual = null;
  const items = [];
  for (let i = 0; i < n; i++) {
    const col = i % side, row = Math.floor(i / side);
    const x = (col - half) * step, z = (row - half) * step;
    const g = (col + row) % 2, c = color(i), spin = (i % 628) * 0.01;
    mat4.compose(p.set(x, 0, z), q.setFromAxisAngle(yAxis, spin), sc);
    box3.copy(boxGeo[g]).applyMatrix4(mat4);
    items.push({ g, c, mat: mat4.clone(), box: box3.clone(), x, z, spin, i });
  }
  if (mode === 'mesh') {
    individual = new Array(n);
    for (let i = 0; i < n; i++) {
      const it = items[i], m = new THREE.Mesh(geoms[it.g], mats[it.c]);
      m.position.set(it.x, 0, it.z); m.rotation.y = it.spin;
      scene.add(m); individual[i] = m;
    }
  } else if (mode === 'batched') {
    batch = new THREE.BatchedMesh(n, n * geoms[0].attributes.position.count,
      n * geoms[0].index.count, mats);
    batch.frustumCulled = false;
    for (let g = 0; g < 2; g++) batch.addGeometry(geoms[g]);
    for (let i = 0; i < n; i++) batch.addInstance(items[i].g, items[i].mat);
    scene.add(batch);
  }
  const frustum = new THREE.Frustum();
  const vp = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  const redraw = t => {
    frustum.setFromProjectionMatrix(vp);
    const counts = [[0, 0, 0, 0], [0, 0, 0, 0]];
    let visible = 0;
    for (const it of items) {
      const m = t === 0 ? it.mat : mat4.compose(
        p.set(it.x, 0.4 * Math.sin(t * 2 + it.i * 0.37), it.z),
        q.setFromAxisAngle(yAxis, it.spin + t), sc);
      if (frustum.intersectsBox(t === 0 ? it.box : box3.copy(boxGeo[it.g]).applyMatrix4(m))) {
        inst[it.g][it.c].setMatrixAt(counts[it.g][it.c]++, m);
        visible++;
      }
    }
    for (let g = 0; g < 2; g++) for (let c = 0; c < 4; c++) {
      inst[g][c].count = counts[g][c];
      inst[g][c].instanceMatrix.needsUpdate = true;
    }
    return visible;
  };
  const visible = mode === 'instanced' ? redraw(0) : n;
  renderer.render(scene, cam);
  await renderer.backend.device.queue.onSubmittedWorkDone();
  window.tr = { renderer, scene, cam, redraw, canvas: c, mode, dispose() {
    renderer.dispose(); c.remove(); box.dispose(); sphere.dispose();
    mats.forEach(m => m.dispose());
  } };
  return { visible };
};
window.runThree = async (frames, moving) => {
  const tr = window.tr, cull = [], render = [], wait = [], total = [];
  for (let k = 0; k < frames + ${WARMUP}; k++) {
    const t0 = performance.now();
    const t = moving ? (k + 10) * DT : 0;
    if (tr.mode === 'instanced') tr.redraw(t);
    else if (tr.mode === 'mesh' && moving) {
      for (let i = 0; i < tr.scene.children.length; i++) {
        const o = tr.scene.children[i];
        if (o.isMesh) o.rotation.y += DT;
      }
    }
    const t1 = performance.now();
    tr.renderer.render(tr.scene, tr.cam);
    const t2 = performance.now();
    await tr.renderer.backend.device.queue.onSubmittedWorkDone();
    const t3 = performance.now();
    if (k >= ${WARMUP}) { cull.push(t1 - t0); render.push(t2 - t1); wait.push(t3 - t2); total.push(t3 - t0); }
  }
  const med = a => { a.sort((x, y) => x - y); return +a[a.length >> 1].toFixed(3); };
  return { total: med(total), cull: med(cull), render: med(render), wait: med(wait) };
};
window.ready = true;
</script></body></html>`;

const page = await launch({ '/repo/': ROOT, '/three/': THREE }, { pages: { '/bench.html': PAGE } });
const { evalJS, goto, errors } = page;
try {
  await goto('/bench.html', 'window.ready === true');
  console.log('adapter:', JSON.stringify(await evalJS('window.adapterInfo()')));
  for (const n of COUNTS) {
    const info = await evalJS(`window.setupCherry(${n}, 2, false, false)`);
    for (const moving of [false, true]) {
      const cpu = await evalJS(`window.runCherry(${FRAMES})`);
      const gpu = await evalJS(`(async()=>{ await window.setupCherry(${n}, 1, false, ${moving});
        return window.runCherry(${FRAMES}); })()`);
      const hiz = await evalJS(`(async()=>{ await window.setupCherry(${n}, 1, true, ${moving});
        return window.runCherry(${FRAMES}); })()`);
      const auto = await evalJS(`(async()=>{ await window.setupCherry(${n}, 0, false, ${moving});
        return window.runCherry(${FRAMES}); })()`);
      const gpuVisible = await evalJS(`(async()=>{
        await window.setupCherry(${n}, 1, false, ${moving});
        const c = await window.cb.readGpuCull();
        return c.counts.reduce((a, b) => a + b, 0); })()`);
      const threeModes = n <= 50000 ? ['instanced', 'mesh'] : ['instanced'];
      const three = {};
      for (const mode of threeModes) {
        await evalJS(`window.setupThree(${n}, ${JSON.stringify(info.camera)}, '${mode}')`);
        three[mode] = await evalJS(`window.runThree(${FRAMES}, ${moving})`);
      }
      console.log(JSON.stringify({ n, moving, visibleCpu: info.visible, gpuVisible,
        cherryCpu: cpu, cherryGpuFrustum: gpu, cherryGpuHiz: hiz, cherryAuto: auto, three }));
    }
    await evalJS('window.tr?.dispose(); window.cb?.dispose()');
  }
  if (errors.length) console.error('PAGE ERRORS:', errors.slice(0, 8).join(' | '));
} catch (e) {
  console.error(String(e.message || e));
  if (errors.length) console.error('PAGE ERRORS:', errors.slice(0, 8).join(' | '));
  process.exitCode = 1;
} finally { await page.close(); }
