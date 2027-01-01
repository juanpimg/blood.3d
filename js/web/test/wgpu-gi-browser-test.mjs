// WebGL2 vs WebGPU pixel + cost checks of Blood SH9 probe-grid GI, including
// GI + punctual lights, GI + instanced GLB store, and an honest comparison
// with three.js r188 WebGPURenderer LightProbeGrid (WebGPU/TSL).
// Real NVIDIA adapter; adapter.info is recorded in the result.
import path from 'node:path';
import { launch, PAIR_PAGE } from './wgpu-harness.mjs';

const ROOT = path.resolve(process.argv[2] || '.');
const THREE = process.env.CHERRY3D_THREE || path.join(path.dirname(process.env.TMPDIR || '/tmp'),
  'c3d-comp-assets/three/package');
const MODEL = '/repo/films/showcase/assets/DamagedHelmet.glb';
const HDR = '/repo/films/showcase/assets/studio_small_09_1k.hdr';
const GI_PAIR = `<!doctype html><html><head><meta charset="utf-8">
<style>html,body{margin:0}canvas{width:320px;height:180px;display:inline-block}</style></head><body>
<canvas id="gl" width="320" height="180"></canvas><canvas id="gpu" width="320" height="180" data-backend="webgpu"></canvas>
<script type="module">
import { mount } from '/repo/js/web/index.js';
const WASM = '/repo/js/web/dist/cherry3d-web.wasm';
window.open2 = async (gltf, env) => {
  window.a?.dispose(); window.b?.dispose();
  window.a = await mount(document.getElementById('gl'), WASM, gltf, env); window.a.pause();
  window.b = await mount(document.getElementById('gpu'), WASM, gltf, env); window.b.pause();
  return { a: window.a.backend || 'webgl2', b: window.b.backend || 'webgl2',
    adapter: window.b.adapter || null };
};
window.views = br => { const m = br.exports.memory.buffer, s = br.state;
  return { sf: new Float32Array(m, s.sf, 12288), si: new Uint32Array(m, s.si, 16384),
    df: new Float32Array(m, s.df, 131072), out: new Uint32Array(m, s.out, 262144) }; };
window.grab = id => { const c = document.getElementById(id), k = new OffscreenCanvas(c.width, c.height).getContext('2d');
  k.drawImage(c, 0, 0); return k.getImageData(0, 0, c.width, c.height).data; };
window.shot = async () => { window.a.frame(0); const a = window.grab('gl');
  window.b.frame(0); const b = await (window.b.readPixels ? window.b.readPixels()
    : Promise.resolve(window.grab('gpu'))); return { a, b }; };
window.compare = (a, b) => { let sum = 0, max = 0, far = 0, fg = 0;
  for (let i = 0; i < a.length; i += 4) { let d = 0;
    for (let k = 0; k < 3; k++) { const x = Math.abs(a[i + k] - b[i + k]); sum += x; d = Math.max(d, x); }
    max = Math.max(max, d); if (d > 2) far++;
    if (Math.abs(a[i] - a[0]) + Math.abs(a[i + 1] - a[1]) + Math.abs(a[i + 2] - a[2]) > 12) fg++; }
  const n = a.length / 4;
  return { mae: +(sum / (n * 3)).toFixed(4), max, farPct: +(100 * far / n).toFixed(3), fg }; };
window.ready = true;
</script></body></html>`;
const page = await launch({ '/repo/': ROOT, '/three/': THREE },
  { pages: { '/pair-gi.html': GI_PAIR, '/three-wgpu-gi.html': threeGiPage() } });
const { evalJS, goto, errors } = page;
let failed = false;
const check = (ok, name, data) => {
  console.log(`${ok ? 'ok' : 'FAIL'}: ${name} ${JSON.stringify(data)}`);
  if (!ok) { failed = true; throw new Error(name); }
};

try {
  await goto('/pair-gi.html', 'window.ready === true');
  const opened = await evalJS(`window.open2(${JSON.stringify(MODEL)}, ${JSON.stringify(HDR)})`);
  check(opened.a === 'webgl2' && opened.b === 'webgpu' && !!opened.adapter,
    'webgl2 and webgpu mounted with real adapter', opened);

  await evalJS(`window.setup = v => {
    v.sf[0] = 0; v.sf[1] = 0; v.sf[3] = 0; v.sf[4] = 0; v.sf[5] = 2.8;
    v.sf[6] = 0; v.sf[7] = 0; v.sf[8] = 0; v.sf[12] = 320 / 180;
    v.si[8230] = 0; v.si[8293] = 0; v.si[9000] = 0;
    v.si[11050] = 0; v.sf[12020] = 0.6;
  };
  window.setup(window.views(window.a)); window.setup(window.views(window.b));
  for (let i = 0; i < 3; i++) { window.a.frame(0); window.b.frame(0); }
  true;`);
  const base = await evalJS(`(async () => {
    const s = await window.shot(); return { ...window.compare(s.a, s.b),
      fallback: window.views(window.b).out[4] };
  })()`);

  // Enable GI: WGSL gi.wgsl is fetched lazily on the first GI frame.
  await evalJS(`(async () => {
    for (const b of [window.a, window.b]) window.views(b).si[11050] = 1;
    window.a.frame(0); window.b.frame(0);
    await new Promise(r => setTimeout(r, 250));
    for (let i = 0; i < 3; i++) { window.a.frame(0); window.b.frame(0); }
    return true;
  })()`);
  const gi = await evalJS(`(async () => {
    const s = await window.shot(); return { ...window.compare(s.a, s.b),
      fallback: window.views(window.b).out[4],
      ready: [window.views(window.a).si[11051], window.views(window.b).si[11051]] };
  })()`);
  check(gi.fallback === 0 && gi.ready[0] === 1 && gi.ready[1] === 1 && gi.mae < 3.0,
    'WebGPU SH9 probe GI renders natively close to WebGL2', { base, gi });
  const cherryFrame = await evalJS(`(async () => {
    window.b.frame(0);
    const px = await window.b.readPixels();
    return { w: 320, h: 180, px: Array.from(px) };
  })()`);

  // GI strength modulates WebGPU lighting natively.
  const strength = await evalJS(`(async () => {
    const strong = await window.shot();
    for (const b of [window.a, window.b]) window.views(b).sf[12020] = 0.05;
    window.a.frame(0); window.b.frame(0);
    const weak = await window.shot();
    for (const b of [window.a, window.b]) window.views(b).sf[12020] = 0.6;
    return { glMae: window.compare(strong.a, weak.a).mae, gpuMae: window.compare(strong.b, weak.b).mae };
  })()`);
  check(strength.gpuMae > 0.5, 'WebGPU GI strength modulates irradiance', strength);

  // GI + punctual lights (previously mutually exclusive).
  const lit = await evalJS(`(async () => {
    for (const b of [window.a, window.b]) {
      const v = window.views(b);
      const o = 70000;
      v.df.set([1.5, 1.2, 2.2, 8.0, 1.0, 0.8, 0.6, 0, 0, -1, 0, 2, 0.8, 0.9, -1, 1], o);
      v.si[9000] = 1;
    }
    for (let i = 0; i < 3; i++) { window.a.frame(0); window.b.frame(0); }
    const s = await window.shot();
    return { ...window.compare(s.a, s.b), fallback: window.views(window.b).out[4] };
  })()`);
  check(lit.fallback === 0 && lit.mae < 3.0,
    'GI combines with punctual lights on both backends', lit);

  // GI + instanced GLB mesh store (previously mutually exclusive).
  const inst = await evalJS(`(async () => {
    for (const b of [window.a, window.b]) {
      const v = window.views(b);
      v.si[9000] = 0; v.si[8293] = 9; v.si[8294] = 1; v.sf[5] = 14;
    }
    for (let i = 0; i < 3; i++) { window.a.frame(0); window.b.frame(0); }
    const s = await window.shot();
    return { ...window.compare(s.a, s.b), fallback: window.views(window.b).out[4],
      draws: [window.views(window.a).si[15], window.views(window.b).si[15]] };
  })()`);
  check(inst.fallback === 0 && inst.draws[0] === inst.draws[1] && inst.draws[0] <= 8 && inst.mae < 3.0,
    'GI combines with the instanced GLB store on both backends', inst);

  // Cost: 20 frames each, GI on and off, separate readbacks.
  const timing = await evalJS(`(async () => {
    const gl = document.getElementById('gl').getContext('webgl2');
    const run = async (n, which) => {
      const sync = async () => {
        if (which === 'gl') gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
        else await window.b.device.queue.onSubmittedWorkDone();
      };
      for (let i = 0; i < 3; i++) { (which === 'gl' ? window.a : window.b).frame(0); await sync(); }
      const a = performance.now();
      for (let i = 0; i < n; i++) { (which === 'gl' ? window.a : window.b).frame(0); await sync(); }
      return +((performance.now() - a) / n).toFixed(3);
    };
    for (const b of [window.a, window.b]) {
      const v = window.views(b); v.si[8293] = 0; v.si[9000] = 0; v.sf[5] = 2.8; v.si[11050] = 0;
    }
    const glOff = await run(20, 'gl'), gpuOff = await run(20, 'gpu');
    for (const b of [window.a, window.b]) window.views(b).si[11050] = 1;
    const glGi = await run(20, 'gl'), gpuGi = await run(20, 'gpu');
    return { gl_off_ms: glOff, gpu_off_ms: gpuOff, gl_gi_ms: glGi, gpu_gi_ms: gpuGi,
      adapter: window.b.adapter };
  })()`);

  // three.js r188 WebGPURenderer + LightProbeGrid (8x8x8, bake once), same scene.
  await goto('/three-wgpu-gi.html', 'window.ready === true');
  const three = await evalJS('window.runThree(20)');
  const threePx = three.px; delete three.px;
  let sum = 0, max = 0, far = 0;
  let cSum = 0, tSum = 0;
  for (let i = 0; i < cherryFrame.px.length; i += 4) {
    cSum += cherryFrame.px[i] + cherryFrame.px[i+1] + cherryFrame.px[i+2];
    tSum += threePx[i] + threePx[i+1] + threePx[i+2];
    let d = 0;
    for (let k = 0; k < 3; k++) { const x = Math.abs(cherryFrame.px[i + k] - threePx[i + k]); sum += x; d = Math.max(d, x); }
    max = Math.max(max, d); if (d > 2) far++;
  }
  const npx = cherryFrame.px.length / 4;
  const parityThree = { mae: +(sum / (npx * 3)).toFixed(4), max, farPct: +(100 * far / npx).toFixed(3),
    cherryAvg: +(cSum/(npx*3)).toFixed(2), threeAvg: +(tSum/(npx*3)).toFixed(2) };
  const result = { base, gi, lit, inst, parityThree, cherry: timing, three,
    ratio_three_over_cherry: +(three.frame_ms / timing.gpu_gi_ms).toFixed(3) };
  console.log('WGPU_GI_RESULT ' + JSON.stringify(result));
  check(errors.length === 0, 'no page errors', errors.slice(0, 4));
} finally {
  await page.close();
}
if (failed) process.exit(1);

function threeGiPage() {
  return `<!doctype html><html><head><meta charset="utf-8">
<script type="importmap">{"imports":{"three":"/three/build/three.webgpu.js","three/webgpu":"/three/build/three.webgpu.js","three/tsl":"/three/build/three.tsl.js","three/addons/":"/three/examples/jsm/"}}</script>
</head><body><canvas id="c" width="320" height="180"></canvas>
<script type="module">
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { LightProbeGrid } from 'three/addons/lighting/LightProbeGrid.js';
window.runThree = async n => {
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  const c = document.getElementById('c');
  const renderer = new THREE.WebGPURenderer({ canvas: c, antialias: false });
  await renderer.init(); renderer.setPixelRatio(1); renderer.setSize(320, 180, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.setClearColor(0x1b1e2b, 1);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(0.9 * 180 / Math.PI, 320 / 180, 0.1, 100);
  camera.position.set(0, 0, 2.8); camera.lookAt(0, 0, 0);
  const [gltf, hdr] = await Promise.all([
    new GLTFLoader().loadAsync(${JSON.stringify(MODEL)}),
    new HDRLoader().loadAsync(${JSON.stringify(HDR)}),
  ]);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromEquirectangular(hdr).texture;
  scene.environment = env;
  hdr.dispose(); pmrem.dispose();
  scene.add(gltf.scene);
  // Match cherry: 8x8x8 probes over [-4,4]^3 (512 probes), same as gi.blood.
  const grid = new LightProbeGrid(8, 8, 8, 8, 8, 8);
  grid.intensity = 0.6; scene.add(grid);
  const device = renderer.backend.device;
  const sync = async () => await device.queue.onSubmittedWorkDone();
  const t0 = performance.now();
  await grid.bake(renderer, scene, { cubemapSize: 8, bounces: 0 });
  await sync();
  const bake_ms = +(performance.now() - t0).toFixed(3);
  for (let i = 0; i < 3; i++) { renderer.render(scene, camera); await sync(); }
  const a = performance.now();
  for (let i = 0; i < n; i++) { renderer.render(scene, camera); await sync(); }
  const frame_ms = +((performance.now() - a) / n).toFixed(3);
  renderer.render(scene, camera); await sync();
  const rt = new THREE.RenderTarget(c.width, c.height);
  renderer.setRenderTarget(rt);
  renderer.render(scene, camera);
  const buf = await renderer.readRenderTargetPixelsAsync(rt, 0, 0, c.width, c.height);
  renderer.setRenderTarget(null);
  const id = new Uint8Array(buf.buffer);
  let avg = 0; for (let i = 0; i < id.length; i += 4) avg += id[i] + id[i+1] + id[i+2];
  const px = Array.from(id);
  return { bake_ms, frame_ms, probes: 512, px, pxAvg: +(avg/(id.length/4*3)).toFixed(2),
    adapter: adapter?.info ? { vendor: adapter.info.vendor,
    architecture: adapter.info.architecture, description: adapter.info.description,
    isFallback: !!adapter.info.isFallbackAdapter } : null };
};
window.ready = true;
</script></body></html>`;
}
