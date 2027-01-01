// WebGL2 vs WebGPU pixel + determinism + cost check of Blood-driven GPU
// particles (WebGL2 transform feedback vs WebGPU compute), plus an honest
// comparison with three.js r188 WebGPURenderer TSL compute particles.
// Real NVIDIA adapter; adapter.info is recorded in the result.
import path from 'node:path';
import { launch, PAIR_PAGE } from './wgpu-harness.mjs';

const ROOT = path.resolve(process.argv[2] || '.');
const THREE = process.env.CHERRY3D_THREE || path.join(path.dirname(process.env.TMPDIR || '/tmp'),
  'c3d-comp-assets/three/package');
const page = await launch({ '/repo/': ROOT, '/three/': THREE },
  { pages: { '/pair.html': PAIR_PAGE, '/three-wgpu-particles.html': threeParticlesPage() } });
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

  await evalJS(`window.setParticles = (v, n) => {
    v.sf[0] = 0; v.sf[1] = 0; v.sf[3] = 0; v.sf[4] = 0; v.sf[5] = 4.5;
    v.sf[6] = 0; v.sf[7] = 0.3; v.sf[8] = 0; v.sf[9] = 0.9; v.sf[10] = 0.1; v.sf[11] = 100;
    v.sf[12] = 320 / 180;
    v.si[8230] = 0; v.si[9500] = 0;
    v.sf[12010] = -1034230707; v.sf[12011] = 1 / 60; v.sf[12012] = 3;
    v.si[11002] = n; v.si[11000] = 1; v.si[11001] = 0; v.si[11003] = 0;
  };
  window.pairShot = async () => {
    window.a.frame(0); const a = window.grab('gl');
    window.b.frame(0); const b = await window.b.readPixels();
    return { a, b };
  };`);
  await evalJS(`window.setParticles(window.views(window.a), 10000);
    window.setParticles(window.views(window.b), 10000);
    window.a.frame(0); window.b.frame(0);
    true;`);
  await new Promise(r => setTimeout(r, 300)); // lazy effects.js + particles.wgsl
  await evalJS(`for (const b of [window.a, window.b]) { const v = window.views(b);
      v.si[11001] = 0; v.si[11003] = 0; }
    for (let i = 0; i < 3; i++) { window.a.frame(0); window.b.frame(0); } true;`);
  const shot = await evalJS(`(async () => {
    const s = await window.pairShot();
    return { ...window.compare(s.a, s.b),
      fallback: [window.views(window.a).out[4], window.views(window.b).out[4]],
      step: [window.views(window.a).si[11003], window.views(window.b).si[11003]] };
  })()`);
  let lit = 0;
  const litCount = await evalJS(`(async () => {
    const s = await window.pairShot();
    let a = 0, b = 0;
    for (let i = 0; i < s.a.length; i += 4) {
      if (s.a[i] > 30 || s.a[i + 1] > 30 || s.a[i + 2] > 30) a++;
      if (s.b[i] > 30 || s.b[i + 1] > 30 || s.b[i + 2] > 30) b++;
    }
    return { a, b };
  })()`);
  check(shot.fallback[1] === 0 && litCount.a > 1000 && litCount.b > 1000,
    'WebGPU compute particles render natively', { shot, litCount });

  // Seed/step determinism on WebGPU: reset and replay the same 3 steps.
  const det = await evalJS(`(async () => {
    window.b.frame(0);
    const step0 = window.views(window.b).si[11003];
    const before = await window.b.readPixels();
    const v = window.views(window.b);
    v.si[11001] = 0; v.si[11003] = 0;
    for (let i = 0; i < step0; i++) window.b.frame(0);
    const after = await window.b.readPixels();
    let diff = 0, max = 0;
    for (let i = 0; i < before.length; i++) {
      const d = Math.abs(before[i] - after[i]); diff += d; max = Math.max(max, d);
    }
    return { mae: +(diff / Math.max(1, before.length)).toFixed(4), max, step0,
      step: window.views(window.b).si[11003] };
  })()`);
  check(det.mae < 0.1, 'WebGPU particles deterministic by seed and fixed step', det);

  // Cost: separate 20-frame batches, 1x1 readPixels sync on WebGL2 and
  // onSubmittedWorkDone on WebGPU.
  const timing = await evalJS(`(async () => {
    const gl = document.getElementById('gl').getContext('webgl2');
    const sync = async which => {
      if (which === 'gl') gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      else await window.b.device.queue.onSubmittedWorkDone();
    };
    const bench = async (n, which) => {
      for (let i = 0; i < 3; i++) { (which === 'gl' ? window.a : window.b).frame(0); await sync(which); }
      const a = performance.now();
      for (let i = 0; i < n; i++) { (which === 'gl' ? window.a : window.b).frame(0); await sync(which); }
      return +((performance.now() - a) / n).toFixed(3);
    };
    const out = { adapter: window.b.adapter };
    for (const count of [10000, 100000]) {
      window.setParticles(window.views(window.a), count);
      window.setParticles(window.views(window.b), count);
      out['gl_' + count + '_ms'] = await bench(20, 'gl');
      out['gpu_' + count + '_ms'] = await bench(20, 'gpu');
    }
    return out;
  })()`);

  // three.js r188 WebGPURenderer + TSL compute particles, same count & step.
  await goto('/three-wgpu-particles.html', 'window.ready === true');
  const three = await evalJS('window.runThree(10000, 20)');

  const result = { shot, litCount, det, cherry: timing, three,
    ratio_three_over_cherry: +(three.ms_10k / timing.gpu_10000_ms).toFixed(3) };
  console.log('WGPU_PARTICLES_RESULT ' + JSON.stringify(result));
  check(errors.length === 0, 'no page errors', errors.slice(0, 4));
} finally {
  await page.close();
}
if (failed) process.exit(1);

function threeParticlesPage() {
  return `<!doctype html><html><head><meta charset="utf-8">
<script type="importmap">{"imports":{"three":"/three/build/three.webgpu.js","three/tsl":"/three/build/three.tsl.js","three/addons/":"/three/examples/jsm/"}}</script>
</head><body><canvas id="c" width="320" height="180"></canvas>
<script type="module">
import * as THREE from 'three';
import { Fn, If, float, vec3, vec4, uint, instanceIndex, storage, uniform, hash } from 'three/tsl';
window.runThree = async (n, frames) => {
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  const c = document.getElementById('c');
  const renderer = new THREE.WebGPURenderer({ canvas: c, antialias: false });
  await renderer.init(); renderer.setPixelRatio(1); renderer.setSize(320, 180, false);
  renderer.setClearColor(0x1b1e2b, 1);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(0.9 * 180 / Math.PI, 320 / 180, 0.1, 100);
  camera.position.set(0, 0.3, 4.5); camera.lookAt(0, 0.3, 0);
  const posBuf = storage(new THREE.StorageInstancedBufferAttribute(n, 4), 'vec4', n);
  const velBuf = storage(new THREE.StorageInstancedBufferAttribute(n, 4), 'vec4', n);
  const dt = uniform(1 / 60), stepU = uniform(0);
  const seed = uniform(0x1a2b3c4d);
  const rnd = Fn(([s, id, st, salt]) => hash(uint(s).xor(
    uint(id).mul(uint(747796405)).add(uint(st).mul(uint(2891336453))).add(uint(salt).mul(uint(277803737)))
  )));
  const init = Fn(() => {
    const id = uint(instanceIndex);
    const a = rnd(seed, id, uint(0), uint(1)).mul(Math.PI * 2);
    const b = rnd(seed, id, uint(0), uint(2)).mul(2).sub(1);
    const r = float(0.25).add(rnd(seed, id, uint(0), uint(3)).mul(0.75));
    const s = float(1).sub(b.mul(b)).max(0).sqrt();
    const p = vec3(s.mul(a.cos()), b, s.mul(a.sin())).mul(r);
    const v = vec3(rnd(seed, id, uint(0), uint(4)).sub(0.5),
      rnd(seed, id, uint(0), uint(5)).sub(0.5),
      rnd(seed, id, uint(0), uint(6)).sub(0.5)).mul(0.4);
    posBuf.element(id).assign(vec4(p, rnd(seed, id, uint(0), uint(7)).mul(0.8).add(0.2)));
    velBuf.element(id).assign(vec4(v, rnd(seed, id, uint(0), uint(8))));
  })().compute(n);
  const step = Fn(() => {
    const id = uint(instanceIndex);
    const pl = posBuf.element(id), vs = velBuf.element(id);
    const p = pl.xyz.toVar(), life = pl.w.toVar(), v = vs.xyz.toVar(), k = vs.w;
    const t = float(stepU).mul(dt);
    const swirl = vec3(p.z.negate(), float(0.15).mul(t.mul(0.7).add(k.mul(Math.PI * 2)).sin()), p.x);
    const jitter = vec3(rnd(seed, id, stepU, uint(11)).sub(0.5),
      rnd(seed, id, stepU, uint(12)).sub(0.5),
      rnd(seed, id, stepU, uint(13)).sub(0.5)).mul(0.25);
    v.assign(v.add(swirl.mul(0.8).add(jitter).mul(dt)).mul(0.999));
    p.addAssign(v.mul(dt)); life.subAssign(dt.mul(float(0.25).add(k.mul(0.5))));
    If(life.lessThanEqual(0), () => {
      const a = rnd(seed, id, stepU, uint(21)).mul(Math.PI * 2);
      const b = rnd(seed, id, stepU, uint(22)).mul(2).sub(1);
      const r = float(0.25).add(rnd(seed, id, stepU, uint(23)).mul(0.75));
      const s = float(1).sub(b.mul(b)).max(0).sqrt();
      p.assign(vec3(s.mul(a.cos()), b, s.mul(a.sin())).mul(r));
      v.assign(vec3(rnd(seed, id, stepU, uint(24)).sub(0.5),
        rnd(seed, id, stepU, uint(25)).sub(0.5),
        rnd(seed, id, stepU, uint(26)).sub(0.5)).mul(0.4));
      life.assign(rnd(seed, id, stepU, uint(27)).mul(0.5).add(0.5));
    });
    pl.assign(vec4(p, life)); vs.assign(vec4(v, k));
  })().compute(n);
  const geo = new THREE.PlaneGeometry(0.02, 0.02);
  const mat = new THREE.SpriteNodeMaterial({ transparent: true, blending: THREE.AdditiveBlending,
    depthWrite: false });
  mat.positionNode = posBuf.element(instanceIndex).xyz;
  const mesh = new THREE.Sprite(mat); mesh.count = n; scene.add(mesh);
  const device = renderer.backend.device;
  const sync = async () => await device.queue.onSubmittedWorkDone();
  renderer.compute(init); await sync();
  for (let i = 0; i < 3; i++) { stepU.value = i + 1; renderer.compute(step); renderer.render(scene, camera); await sync(); }
  const a = performance.now();
  for (let i = 0; i < frames; i++) { stepU.value++; renderer.compute(step); renderer.render(scene, camera); await sync(); }
  const ms_10k = +((performance.now() - a) / frames).toFixed(3);
  return { ms_10k, adapter: adapter?.info ? { vendor: adapter.info.vendor,
    architecture: adapter.info.architecture, description: adapter.info.description,
    isFallback: !!adapter.info.isFallbackAdapter } : null };
};
window.ready = true;
</script></body></html>`;
}
