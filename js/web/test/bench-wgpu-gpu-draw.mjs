// Honest frame-time comparison on a real WebGPU adapter for 50k and 200k
// objects: cherry3d WebGPU CPU-culled path, cherry3d compute frustum +
// drawIndexedIndirect, the same + temporal Hi-Z, and three.js r188
// WebGPURenderer with the same scene, camera, resolution and CPU frustum
// culling (InstancedMesh per geometry).
//
//   node js/web/test/bench-wgpu-gpu-draw.mjs [repo] [three-dir] [--counts=50000,200000]
import path from 'node:path';
import { launch } from './wgpu-harness.mjs';

const ROOT = path.resolve(process.argv[2] || '.');
const THREE = path.resolve(process.argv[3] || (process.env.TMPDIR || '/tmp') + '/node_modules/three');
const countArg = process.argv.find(a => a.startsWith('--counts='));
// 200000 is blocked by the engine's 16-bit mesh id packing in store_order;
// the largest valid store size is 65536.
const COUNTS = (countArg ? countArg.slice(9) : '50000').split(',').map(Number);
const W = 640, H = 360, DT = 1 / 60, FRAMES = 12, WARMUP = 3;

const PAGE = `<!doctype html><html><head><meta charset="utf-8">
<style>canvas{width:${W}px;height:${H}px;display:block}</style>
<script type="importmap">{"imports":{"three":"/three/build/three.webgpu.js"}}</script>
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
window.setupCherry = async (n, gpuDraw, hiz) => {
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
  cb.frame(0); // first draw
  await cb.device.queue.onSubmittedWorkDone();
  v = views();
  return { backend: cb.backend, camera: Array.from(v.sf.slice(25, 28)),
    visible: v.si[8295], draws: v.si[15] };
};
window.runCherry = async (frames) => {
  const cb = window.cb, times = [];
  for (let k = 0; k < frames + ${WARMUP}; k++) {
    const t0 = performance.now();
    cb.frame((k + 10) * DT);
    await cb.device.queue.onSubmittedWorkDone();
    if (k >= ${WARMUP}) times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  return { median: +times[times.length >> 1].toFixed(3),
    min: +times[0].toFixed(3), max: +times[times.length - 1].toFixed(3),
    draws: new Uint32Array(cb.exports.memory.buffer, cb.state.si, 16384)[15] };
};
// Three.js r188 reference: same 2 geometries, 4 materials, same camera and
// same per-instance CPU frustum culling, rendered by WebGPURenderer.
window.setupThree = async (n, cameraPos) => {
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
  const mats = COLORS.map(c => new THREE.MeshLambertMaterial({ color: c }));
  const meshes = [box, sphere].map(g => COLORS.map(mat => {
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
    items.push({ g, c, mat: mat4.clone(), box: box3.clone() });
  }
  const frustum = new THREE.Frustum();
  const vp = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  const redraw = () => {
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
window.runThree = async (frames) => {
  const tr = window.tr, times = [];
  for (let k = 0; k < frames + ${WARMUP}; k++) {
    tr.redraw();
    const t0 = performance.now();
    tr.renderer.render(tr.scene, tr.cam);
    await tr.renderer.backend.device.queue.onSubmittedWorkDone();
    if (k >= ${WARMUP}) times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  return { median: +times[times.length >> 1].toFixed(3),
    min: +times[0].toFixed(3), max: +times[times.length - 1].toFixed(3) };
};
window.ready = true;
</script></body></html>`;

const page = await launch({ '/repo/': ROOT, '/three/': THREE }, { pages: { '/bench.html': PAGE } });
const { evalJS, goto, errors } = page;
try {
  await goto('/bench.html', 'window.ready === true');
  const adapter = await evalJS('window.adapterInfo()');
  console.log('adapter:', JSON.stringify(adapter));
  for (const n of COUNTS) {
    const info = await evalJS(`window.setupCherry(${n}, false, false)`);
    const cpu = await evalJS(`window.runCherry(${FRAMES})`);
    const gpu = await evalJS(`(async()=>{ await window.setupCherry(${n}, true, false);
      return window.runCherry(${FRAMES}); })()`);
    const hiz = await evalJS(`(async()=>{ await window.setupCherry(${n}, true, true);
      return window.runCherry(${FRAMES}); })()`);
    const threeInfo = await evalJS(`window.setupThree(${n}, ${JSON.stringify(info.camera)})`);
    const three = await evalJS(`window.runThree(${FRAMES})`);
    console.log(JSON.stringify({ n, visible: info.visible, threeVisible: threeInfo.visible,
      cherryCpu: cpu, cherryGpuFrustum: gpu, cherryGpuHiz: hiz, threeWebgpu: three }));
    await evalJS('window.tr?.dispose(); window.cb?.dispose()');
  }
  if (errors.length) console.error('PAGE ERRORS:', errors.slice(0, 8).join(' | '));
} catch (e) {
  console.error(String(e.message || e));
  if (errors.length) console.error('PAGE ERRORS:', errors.slice(0, 8).join(' | '));
  process.exitCode = 1;
} finally { await page.close(); }
