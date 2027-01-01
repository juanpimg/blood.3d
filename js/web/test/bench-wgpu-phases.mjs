// Lightweight phase profile (no timestamp-query instrumentation) and fair
// three.js r188 comparison for the 50k WebGPU stress scene.
//
//   node js/web/test/bench-wgpu-phases.mjs [repo] [three-dir] [--counts=50000]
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
// Wrap wasm exports to time cherry3d_sdk_frame alone.
window.profile = { wasm: 0 };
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
window.__diagSkipCull = ${process.argv.includes('--skip-cull')};
const W = ${W}, H = ${H}, FOV = 0.9, DT = 1 / 60;
const COLORS = [[0.90, 0.38, 0.12], [0.20, 0.75, 0.95], [0.35, 0.80, 0.30], [0.80, 0.80, 0.82]];
const color = i => (i * 7 + Math.floor(i / 13)) % 4;
window.setupCherry = async (n, gpuDraw, hiz, moving) => {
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
  v.si[27] = gpuDraw ? 1 : 0; v.si[29] = hiz ? 1 : 0;
  v.si[8294] = moving ? 1 : 0; // CROWD_MOVE
  window.cb = cb;
  cb.exports.cherry3d_sdk_gpu_stress(s.sf, 12288, s.si, 16384, s.db, 67108864, n);
  const origFrame = cb.frame;
  cb.frame = t => { window.profile.js = 0; origFrame(t); window.profile.js = performance.now() - window.profile.t0 - window.profile.wasm; };
  cb.frame(0);
  await cb.device.queue.onSubmittedWorkDone();
  const nv = views();
  return { backend: cb.backend, camera: Array.from(nv.sf.slice(25, 28)),
    visible: nv.si[8295], draws: nv.si[15] };
};
window.runCherry = async (frames, moving, drain = false) => {
  const cb = window.cb, wasm = [], js = [], cpu = [], wait = [], total = [];
  const s = cb.state;
  for (let k = 0; k < frames + ${WARMUP}; k++) {
    if (drain) await cb.device.queue.onSubmittedWorkDone();
    const v = new Float32Array(cb.exports.memory.buffer, s.sf, 12288);
    if (moving) v[3] = 0.6 + (k % 2) * 0.0005; // slight camera change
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
    visible: new Uint32Array(cb.exports.memory.buffer, s.si, 16384)[8295] };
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
  const inst = [box, sphere].map(g => mats.map(mat => {
    const im = new THREE.InstancedMesh(g, mat, n);
    im.frustumCulled = false;
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(im);
    return im;
  }));
  const side = Math.ceil(Math.sqrt(n)), step = mode === 'mesh' ? 2.0 : 2.0, half = (side - 1) * 0.5;
  const box3 = new THREE.Box3();
  const boxGeo = [new THREE.Box3(new THREE.Vector3(-0.4, -0.4, -0.4), new THREE.Vector3(0.4, 0.4, 0.4)),
    new THREE.Box3(new THREE.Vector3(-0.45, -0.45, -0.45), new THREE.Vector3(0.45, 0.45, 0.45))];
  const mat4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3();
  const sc = new THREE.Vector3(1, 1, 1), yAxis = new THREE.Vector3(0, 1, 0);
  let individual = null, batch = null, items = [];
  if (mode === 'mesh') {
    individual = new Array(n);
    for (let i = 0; i < n; i++) {
      const col = i % side, row = Math.floor(i / side), x = (col - half) * step, z = (row - half) * step;
      const g = (col + row) % 2, c = color(i);
      const m = new THREE.Mesh(geoms[g], mats[c]);
      m.position.set(x, 0, z); m.rotation.y = (i % 628) * 0.01;
      m.updateMatrixWorld(); scene.add(m); individual[i] = m;
    }
  } else if (mode === 'batched') {
    batch = new THREE.BatchedMesh(n, n * geoms[0].attributes.position.count,
      n * geoms[0].index.count, mats);
    batch.frustumCulled = false;
    for (let g = 0; g < 2; g++) batch.addGeometry(geoms[g]);
    for (let i = 0; i < n; i++) {
      const col = i % side, row = Math.floor(i / side), x = (col - half) * step, z = (row - half) * step;
      mat4.compose(p.set(x, 0, z), q.setFromAxisAngle(yAxis, (i % 628) * 0.01), sc);
      batch.addInstance((col + row) % 2, mat4);
    }
    scene.add(batch);
  } else {
    for (let i = 0; i < n; i++) {
      const col = i % side, row = Math.floor(i / side), x = (col - half) * step, z = (row - half) * step;
      mat4.compose(p.set(x, 0, z), q.setFromAxisAngle(yAxis, (i % 628) * 0.01), sc);
      const g = (col + row) % 2, c = color(i);
      box3.copy(boxGeo[g]).applyMatrix4(mat4);
      items.push({ g, c, mat: mat4.clone(), box: box3.clone() });
    }
  }
  const frustum = new THREE.Frustum();
  const vp = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  const redraw = () => {
    frustum.setFromProjectionMatrix(vp);
    const counts = [[0, 0, 0, 0], [0, 0, 0, 0]];
    for (const it of items) {
      if (frustum.intersectsBox(it.box)) inst[it.g][it.c].setMatrixAt(counts[it.g][it.c]++, it.mat);
    }
    for (let g = 0; g < 2; g++) for (let c = 0; c < 4; c++) {
      inst[g][c].count = counts[g][c];
      inst[g][c].instanceMatrix.needsUpdate = true;
    }
  };
  if (mode === 'instanced') redraw();
  renderer.info.autoReset = false;
  renderer.info.reset();
  renderer.render(scene, cam);
  const dev = renderer.backend.device;
  const row = (W * 4 + 255) & ~255;
  const buf = dev.createBuffer({ size: row * H, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
  const enc = dev.createCommandEncoder();
  enc.copyTextureToBuffer({ texture: renderer.getContext().getCurrentTexture() }, { buffer: buf, bytesPerRow: row }, [W, H]);
  dev.queue.submit([enc.finish()]);
  await buf.mapAsync(GPUMapMode.READ);
  const px = new Uint8Array(buf.getMappedRange());
  let fg = 0, sum = 0;
  for (let y = 0; y < H; y++) for (let x = 1; x < W; x++) {
    const i = y * row + x * 4;
    sum += px[i] + px[i + 1] + px[i + 2];
    if (Math.abs(px[i] - px[y * row]) + Math.abs(px[i + 1] - px[y * row + 1])
      + Math.abs(px[i + 2] - px[y * row + 2]) > 12) fg++;
  }
  const avg = +(sum / (W * (H - 1) * 3)).toFixed(1);
  const corner = [px[0], px[1], px[2], px[3]];
  buf.destroy();
  window.tr = { renderer, scene, cam, redraw, canvas: c, mode, dispose() {
    renderer.dispose(); c.remove(); box.dispose(); sphere.dispose();
    mats.forEach(m => m.dispose());
  } };
  return { visible: mode === 'instanced' ? items.filter(it => frustum.intersectsBox(it.box)).length : n,
    fg, avg, corner, drawCalls: renderer.info.render.drawCalls, triangles: renderer.info.render.triangles,
    counts: mode === 'instanced' ? inst.flat().map(m => m.count) : undefined };
};
window.runThree = async (frames, mode) => {
  const tr = window.tr, cull = [], render = [], wait = [], total = [];
  for (let k = 0; k < frames + ${WARMUP}; k++) {
    const t0 = performance.now();
    if (mode === 'instanced') tr.redraw();
    const t1 = performance.now();
    tr.renderer.render(tr.scene, tr.cam);
    const t2 = performance.now();
    await tr.renderer.backend.device.queue.onSubmittedWorkDone();
    const t3 = performance.now();
    if (k >= ${WARMUP}) { cull.push(t1 - t0); render.push(t2 - t1); wait.push(t3 - t2); total.push(t3 - t0); }
  }
  const med = a => { a.sort((x, y) => x - y); return +a[a.length >> 1].toFixed(3); };
  return { total: med(total), cull: med(cull), render: med(render), wait: med(wait),
    calls: tr.renderer.info.render.drawCalls, tris: tr.renderer.info.render.triangles };
};
window.ready = true;
</script></body></html>`;

const page = await launch({ '/repo/': ROOT, '/three/': THREE }, { pages: { '/phases.html': PAGE } });
const { evalJS, goto, errors } = page;
try {
  await goto('/phases.html', 'window.ready === true');
  for (const n of COUNTS) {
    const info = await evalJS(`window.setupCherry(${n}, false, false, false)`);
    for (const moving of [false, true]) {
      const cpu = await evalJS(`window.runCherry(${FRAMES}, ${moving}, true)`);
      const gpu = await evalJS(`(async()=>{ await window.setupCherry(${n}, true, false, ${moving});
        return window.runCherry(${FRAMES}, ${moving}, true); })()`);
      console.log(JSON.stringify({ n, moving, cherryCpu: cpu, cherryGpu: gpu }));
    }
    for (const mode of ['instanced', 'mesh']) {
      const tInfo = await evalJS(`window.setupThree(${n}, ${JSON.stringify(info.camera)}, '${mode}')`);
      const t = await evalJS(`window.runThree(${FRAMES}, '${mode}')`);
      console.log(JSON.stringify({ n, threeMode: mode, visible: tInfo.visible, fg: tInfo.fg, avg: tInfo.avg,
        calls: tInfo.drawCalls, tris: tInfo.triangles, counts: tInfo.counts, three: t }));
    }
    await evalJS('window.tr?.dispose(); window.cb?.dispose()');
  }
  if (errors.length) console.error('PAGE ERRORS:', errors.slice(0, 8).join(' | '));
} catch (e) {
  console.error(String(e.message || e));
  if (errors.length) console.error('PAGE ERRORS:', errors.slice(0, 8).join(' | '));
  process.exitCode = 1;
} finally { await page.close(); }
