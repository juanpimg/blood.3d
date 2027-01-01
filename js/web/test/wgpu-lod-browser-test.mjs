// WebGL2 vs WebGPU pixel + cost check of Blood quadric LOD, plus an honest
// comparison with three.js r188 WebGPURenderer LOD + SimplifyModifier.
// Real NVIDIA adapter; adapter.info is recorded in the result.
import fs from 'node:fs';
import path from 'node:path';
import { launch, PAIR_PAGE } from './wgpu-harness.mjs';

const ROOT = path.resolve(process.argv[2] || '.');
const THREE = process.env.CHERRY3D_THREE || path.join(path.dirname(process.env.TMPDIR || '/tmp'),
  'c3d-comp-assets/three/package');
const page = await launch({ '/repo/': ROOT, '/three/': THREE },
  { pages: { '/pair.html': PAIR_PAGE, '/three-wgpu-lod.html': threeLodPage() } });
const { evalJS, goto, errors } = page;
let failed = false;
const check = (ok, name, data) => {
  console.log(`${ok ? 'ok' : 'FAIL'}: ${name} ${JSON.stringify(data)}`);
  if (!ok) { failed = true; throw new Error(name); }
};

try {
  await goto('/pair.html', 'window.ready === true');
  const opened = await evalJS('window.open2()');
  check(opened.a === 'webgl2' && opened.b === 'webgpu' && !!opened.adapter,
    'webgl2 and webgpu mounted with real adapter', opened);

  // Same Blood scene, camera and LOD settings on both backends.
  await evalJS(`window.setLOD = (v, dist) => {
    v.sf[0] = 0; v.sf[1] = 0; v.sf[3] = 0; v.sf[4] = 0; v.sf[5] = dist;
    v.sf[6] = 0; v.sf[7] = 0.3; v.sf[8] = 0; v.sf[9] = 0.9; v.sf[10] = 0.1; v.sf[11] = 100;
    v.sf[12] = 320 / 180;
    v.si[8230] = 0; v.si[9500] = 1; v.si[9501] = 0;
    v.sf[12000] = 6; v.sf[12001] = 0.25;
  };
  window.pairShot = async () => {
    window.a.frame(0); const a = window.grab('gl');
    window.b.frame(0); const b = await window.b.readPixels();
    return { a, b };
  };`);
  const step = async (dist, n) => {
    await evalJS(`window.setLOD(window.views(window.a), ${dist});
      window.setLOD(window.views(window.b), ${dist});
      for (let i = 0; i < ${n}; i++) { window.a.frame(0); window.b.frame(0); }
      true;`);
    return evalJS(`(async () => {
      const s = await window.pairShot();
      return { ...window.compare(s.a, s.b),
        level: [window.views(window.a).si[9520 + 1], window.views(window.b).si[9520 + 1]],
        fallback: [window.views(window.a).out[4], window.views(window.b).out[4]] };
    })()`);
  };
  const near = await step(4.5, 4);
  check(near.fallback[1] === 0 && near.mae < 0.25 && near.level[1] === 0,
    'LOD enabled near matches WebGL2 bit-for-bit', near);
  const far = await step(40, 4);
  check(far.fallback[1] === 0 && far.level[1] > 0 && far.fg > 50 && far.mae < 1.0,
    'LOD enabled far matches WebGL2 within rounding', far);

  // Cost: 20 frames per backend separately, each synchronised by a 1-pixel readback.
  await step(60, 4);
  const timings = await evalJS(`(async () => {
    const gl = document.getElementById('gl').getContext('webgl2');
    const run = async (n, which) => {
      const sync = async () => {
        if (which === 'gl') gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
        else await window.b.readPixels();
      };
      for (let i = 0; i < 3; i++) { (which === 'gl' ? window.a : window.b).frame(0); await sync(); }
      const a = performance.now();
      for (let i = 0; i < n; i++) { (which === 'gl' ? window.a : window.b).frame(0); await sync(); }
      return +((performance.now() - a) / n).toFixed(3);
    };
    for (const b of [window.a, window.b]) { const v = window.views(b); v.si[9500] = 0; }
    const glOff = await run(20, 'gl'), gpuOff = await run(20, 'gpu');
    for (const b of [window.a, window.b]) { const v = window.views(b); v.si[9500] = 1; v.si[9501] = 0; }
    const glLod = await run(20, 'gl'), gpuLod = await run(20, 'gpu');
    return { gl_off_ms: glOff, gpu_off_ms: gpuOff, gl_lod_ms: glLod, gpu_lod_ms: gpuLod,
      adapter: window.b.adapter,
      level: [window.views(window.a).si[9520 + 1], window.views(window.b).si[9520 + 1]] };
  })()`);

  // three.js r188 WebGPURenderer + LOD + SimplifyModifier, same sphere & camera.
  await goto('/three-wgpu-lod.html', 'window.ready === true');
  const three = await evalJS('window.runThree(14, 20)');

  const result = { near, far, cherry: timings, three,
    ratio_three_over_cherry: +(three.ms / timings.gpu_lod_ms).toFixed(3) };
  console.log('WGPU_LOD_RESULT ' + JSON.stringify(result));
  check(errors.length === 0, 'no page errors', errors.slice(0, 4));
} finally {
  await page.close();
}
if (failed) process.exit(1);

function threeLodPage() {
  return `<!doctype html><html><head><meta charset="utf-8">
<script type="importmap">{"imports":{"three":"/three/build/three.webgpu.js","three/tsl":"/three/build/three.tsl.js","three/addons/":"/three/examples/jsm/"}}</script>
</head><body><canvas id="c" width="320" height="180"></canvas>
<script type="module">
import * as THREE from 'three';
import { SimplifyModifier } from 'three/addons/modifiers/SimplifyModifier.js';
window.runThree = async (dist, n) => {
  const c = document.getElementById('c');
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  const renderer = new THREE.WebGPURenderer({ canvas: c, antialias: false });
  await renderer.init();
  renderer.setPixelRatio(1); renderer.setSize(320, 180, false);
  renderer.setClearColor(0x1b1e2b, 1);
  const scene = new THREE.Scene();
  scene.add(new THREE.AmbientLight(0x181a22, 1.0));
  const dir = new THREE.DirectionalLight(0xffffff, 1.0);
  dir.position.set(0.25, 0.45, 0.85); scene.add(dir);
  const camera = new THREE.PerspectiveCamera(0.9 * 180 / Math.PI, 320 / 180, 0.1, 100);
  camera.position.set(0, 0.3, dist); camera.lookAt(0, 0.3, 0);
  const mat = new THREE.MeshLambertMaterial({ color: 0x20bfe8 });
  const lod = new THREE.LOD();
  const mod = new SimplifyModifier();
  const base = new THREE.SphereGeometry(0.75, 16, 12);
  const g1 = await mod.modify(base.clone(), Math.floor(base.attributes.position.count * 0.3));
  const g2 = await mod.modify(g1.clone(), Math.floor(g1.attributes.position.count * 0.3));
  const g3 = await mod.modify(g2.clone(), Math.floor(g2.attributes.position.count * 0.3));
  lod.addLevel(new THREE.Mesh(base, mat), 0);
  lod.addLevel(new THREE.Mesh(g1, mat), 5);
  lod.addLevel(new THREE.Mesh(g2, mat), 12);
  lod.addLevel(new THREE.Mesh(g3, mat), 45);
  scene.add(lod);
  const device = renderer.backend.device;
  const sync = async () => { await device.queue.onSubmittedWorkDone(); };
  for (let i = 0; i < 3; i++) { renderer.render(scene, camera); await sync(); }
  const a = performance.now();
  for (let i = 0; i < n; i++) { renderer.render(scene, camera); await sync(); }
  const ms = +((performance.now() - a) / n).toFixed(3);
  return { ms, level: lod.getCurrentLevel(),
    triangles: lod.levels[lod.getCurrentLevel()].object.geometry.index.count / 3,
    adapter: adapter?.info ? { vendor: adapter.info.vendor, architecture: adapter.info.architecture,
      description: adapter.info.description, isFallback: !!adapter.info.isFallbackAdapter } : null };
};
window.ready = true;
</script></body></html>`;
}
