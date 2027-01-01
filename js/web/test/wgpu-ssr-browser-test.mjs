// WebGL2 vs WebGPU pixel + cost check of Blood hierarchical SSR with per-pixel
// roughness, plus an honest comparison with three.js r188 WebGPURenderer SSRNode.
// Real NVIDIA adapter; adapter.info is recorded in the result.
import path from 'node:path';
import { launch, PAIR_PAGE } from './wgpu-harness.mjs';

const ROOT = path.resolve(process.argv[2] || '.');
const THREE = process.env.CHERRY3D_THREE || path.join(path.dirname(process.env.TMPDIR || '/tmp'),
  'c3d-comp-assets/three/package');
const page = await launch({ '/repo/': ROOT, '/three/': THREE },
  { pages: { '/pair.html': PAIR_PAGE, '/three-wgpu-ssr.html': threeSsrPage() } });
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

  // Same HDR environment and scene on both backends.
  const env = await evalJS(`(async () => {
    const hdr = new Uint8Array(await (await fetch('/repo/films/showcase/assets/studio_small_09_1k.hdr')).arrayBuffer());
    const out = [];
    for (const b of [window.a, window.b]) {
      const at = b.exports.blood_alloc(hdr.length, 16) >>> 0;
      new Uint8Array(b.exports.memory.buffer).set(hdr, at);
      const code = b.exports.cherry3d_sdk_load_env(
        b.state.si >>> 0, 16384, b.state.db >>> 0, 67108864, at, hdr.length) >>> 0;
      b.exports.blood_free(at, hdr.length);
      out.push(code);
    }
    return out;
  })()`);
  check(env[0] === 0 && env[1] === 0, 'HDR environment loaded on both backends', env);

  await evalJS(`window.pairShot = async () => {
    window.a.frame(0); const a = window.grab('gl');
    window.b.frame(0); const b = await window.b.readPixels();
    return { a, b };
  };
  window.setSSR = (v, flags) => {
    v.sf[0] = 0; v.sf[1] = 0; v.sf[3] = 0; v.sf[4] = 0; v.sf[5] = 4.5;
    v.sf[6] = 0; v.sf[7] = 0.3; v.sf[8] = 0; v.sf[9] = 0.9; v.sf[10] = 0.1; v.sf[11] = 100;
    v.sf[12] = 320 / 180; v.si[8230] = flags; v.sf[64] = 0.25;
  };
  window.setSSR(window.views(window.a), 1);
  window.setSSR(window.views(window.b), 1);
  for (let i = 0; i < 3; i++) { window.a.frame(0); window.b.frame(0); }
  true;`);
  const base = await evalJS(`(async () => {
    const s = await window.pairShot();
    return { ...window.compare(s.a, s.b), fallback: window.views(window.b).out[4] };
  })()`);
  await evalJS(`(async () => {
    window.setSSR(window.views(window.a), 257);
    window.setSSR(window.views(window.b), 257);
    window.a.frame(0); window.b.frame(0);
    await new Promise(r => setTimeout(r, 200)); // lazy ssr.wgsl fetch
    return true;
  })()`);
  const on = await evalJS(`(async () => {
    for (let i = 0; i < 4; i++) { window.a.frame(0); window.b.frame(0); }
    const s = await window.pairShot();
    return { ...window.compare(s.a, s.b), fallback: window.views(window.b).out[4] };
  })()`);
  check(on.fallback === 0 && base.mae < 0.5 && on.mae < 10.0,
    'WebGPU SSR renders natively close to WebGL2', { base, on });

  // Per-pixel roughness: changing the G-buffer roughness changes reflections
  // without changing the global roughness uniform of the material shader.
  const rough = await evalJS(`(async () => {
    const shot = async roughVal => {
      for (const b of [window.a, window.b]) window.views(b).sf[64] = roughVal;
      window.a.frame(0); const a = window.grab('gl');
      window.b.frame(0); const b = await window.b.readPixels();
      return { a, b };
    };
    const s1 = await shot(0.04), s2 = await shot(0.95);
    return { glMae: window.compare(s1.a, s2.a).mae, gpuMae: window.compare(s1.b, s2.b).mae };
  })()`);
  check(rough.glMae > 0.1 && rough.gpuMae > 0.1, 'per-pixel roughness modulates both backends', rough);

  // Cost: 20 frames per backend, separate readbacks.
  const timing = await evalJS(`(async () => {
    const gl = document.getElementById('gl').getContext('webgl2');
    const run = async (n, which) => {
      for (let i = 0; i < 3; i++) { (which === 'gl' ? window.a : window.b).frame(0);
        await (which === 'gl' ? Promise.resolve(gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)))
          : window.b.device.queue.onSubmittedWorkDone()); }
      const a = performance.now();
      for (let i = 0; i < n; i++) { (which === 'gl' ? window.a : window.b).frame(0);
        await (which === 'gl' ? Promise.resolve(gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)))
          : window.b.device.queue.onSubmittedWorkDone()); }
      return +((performance.now() - a) / n).toFixed(3);
    };
    for (const b of [window.a, window.b]) window.views(b).sf[64] = 0.25;
    const glHdr = await run(20, 'gl'), gpuHdr = await run(20, 'gpu');
    for (const b of [window.a, window.b]) window.views(b).si[8230] = 257;
    const glSsr = await run(20, 'gl'), gpuSsr = await run(20, 'gpu');
    return { gl_hdr_ms: glHdr, gpu_hdr_ms: gpuHdr, gl_ssr_ms: glSsr, gpu_ssr_ms: gpuSsr,
      adapter: window.b.adapter };
  })()`);

  // three.js r188 WebGPURenderer + TSL SSRNode, same sphere/camera/resolution.
  await goto('/three-wgpu-ssr.html', 'window.ready === true');
  const three = await evalJS('window.runThree(20)');
  const result = { base, on, rough, cherry: timing, three,
    ratio_three_over_cherry: +(three.ms / timing.gpu_ssr_ms).toFixed(3) };
  console.log('WGPU_SSR_RESULT ' + JSON.stringify(result));
  check(errors.length === 0, 'no page errors', errors.slice(0, 4));
} finally {
  await page.close();
}
if (failed) process.exit(1);

function threeSsrPage() {
  return `<!doctype html><html><head><meta charset="utf-8">
<script type="importmap">{"imports":{"three":"/three/build/three.webgpu.js","three/webgpu":"/three/build/three.webgpu.js","three/tsl":"/three/build/three.tsl.js","three/addons/":"/three/examples/jsm/"}}</script>
</head><body><canvas id="c" width="320" height="180"></canvas>
<script type="module">
import * as THREE from 'three';
import { pass, mrt, normalView, builtinIndirectSpecularContext } from 'three/tsl';
import { ssr } from 'three/addons/tsl/display/SSRNode.js';
window.runThree = async n => {
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  const c = document.getElementById('c');
  const renderer = new THREE.WebGPURenderer({ canvas: c, antialias: false });
  await renderer.init(); renderer.setPixelRatio(1); renderer.setSize(320, 180, false);
  const scene = new THREE.Scene();
  scene.add(new THREE.AmbientLight(0x24262e, 1));
  const dir = new THREE.DirectionalLight(0xffffff, 1);
  dir.position.set(0.25, 0.45, 0.85); scene.add(dir);
  const camera = new THREE.PerspectiveCamera(0.9 * 180 / Math.PI, 320 / 180, 0.1, 100);
  camera.position.set(0, 0.3, 4.5); camera.lookAt(0, 0.3, 0);
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(0.75, 16, 12),
    new THREE.MeshStandardNodeMaterial({ color: 0x20bfe8, roughness: 0.25, metalness: 0.5 })));
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(8, 8),
    new THREE.MeshStandardNodeMaterial({ color: 0x3060a0, roughness: 0.25 })));
  const prePass = pass(scene, camera); prePass.transparent = false;
  prePass.setMRT(mrt({ output: normalView }));
  const prePassNormal = prePass.getTextureNode();
  const prePassDepth = prePass.getTextureNode('depth');
  const scenePass = pass(scene, camera);
  const reflection = ssr(scenePass.getTextureNode('output'), prePassDepth, prePassNormal,
    { camera, reflectNonMetals: true, binaryRefine: true });
  reflection.maxDistance.value = 8;
  reflection.quality.value = 0.67; // 16/24 steps, comparable to cherry3d's 16
  scenePass.contextNode = builtinIndirectSpecularContext(reflection);
  const pipeline = new THREE.RenderPipeline(renderer);
  pipeline.outputNode = scenePass;
  const device = renderer.backend.device;
  const sync = async () => await device.queue.onSubmittedWorkDone();
  for (let i = 0; i < 3; i++) { pipeline.render(); await sync(); }
  const a = performance.now();
  for (let i = 0; i < n; i++) { pipeline.render(); await sync(); }
  const ms = +((performance.now() - a) / n).toFixed(3);
  return { ms, adapter: adapter?.info ? { vendor: adapter.info.vendor,
    architecture: adapter.info.architecture, description: adapter.info.description,
    isFallback: !!adapter.info.isFallbackAdapter } : null };
};
window.ready = true;
</script></body></html>`;
}
