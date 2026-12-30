// Frame time of many static meshes: cherry3d WebGL2, cherry3d WebGPU and
// three.js r188 WebGPURenderer on the same adapter, same scene (alternating box
// and sphere so consecutive draws never merge), same orbiting camera.
// 5 page loads, engine order rotated per load, one GPU wait per batch; every
// load is published with its loadavg.
//
//   node js/web/test/bench-wgpu.mjs --three <three@0.188.0 dir> [--repo .] [--json]
import fs from 'node:fs';
import path from 'node:path';
import { launch, PAIR_PAGE, GRID_SETUP } from './wgpu-harness.mjs';

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : fallback;
};
const REPO = path.resolve(arg('--repo', '.'));
const THREE_DIR = arg('--three', '');
if (!THREE_DIR || !fs.existsSync(path.join(THREE_DIR, 'build/three.webgpu.js'))) {
  console.error('bench-wgpu: pass --three <three@0.188.0 dir>');
  process.exit(2);
}
const SIZES = [400, 2000, 10000], FRAMES = { 400: 60, 2000: 30, 10000: 10 }, LOADS = 5;

const THREE_PAGE = PAIR_PAGE
  .replace('<canvas id="gl"', '<canvas id="three" width="320" height="180"></canvas><canvas id="gl"')
  .replace('<script type="module">', `<script type="importmap">{"imports":{"three/webgpu":"/three/build/three.webgpu.js","three/tsl":"/three/build/three.tsl.js"}}</script>
<script type="module">
import * as THREE from 'three/webgpu';
window.THREE = THREE;`);

// Runs in the page after GRID_SETUP: builds the three.js twin of `grid(n)` and
// times one batch of one engine.
const PAGE_BENCH = `
window.threeSetup = async n => {
  if (!window.renderer) {
    window.renderer = new THREE.WebGPURenderer({ canvas: document.getElementById('three'), antialias: false });
    await renderer.init();
    renderer.setPixelRatio(1); renderer.setSize(320, 180, false);
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setClearColor(new THREE.Color().setRGB(0.05, 0.06, 0.09), 1);
  }
  const scene = window.scene = new THREE.Scene();
  window.camera = new THREE.PerspectiveCamera(0.9 * 180 / Math.PI, 16 / 9, 0.1, 100);
  const geometries = [new THREE.BoxGeometry(1.2, 1.2, 1.2), new THREE.SphereGeometry(0.75, 16, 12)];
  const colour = (r, g, b) => new THREE.MeshLambertMaterial({ color: new THREE.Color().setRGB(r, g, b) });
  const orange = colour(0.9, 0.38, 0.12), grey = colour(0.17, 0.18, 0.21);
  const cols = Math.ceil(Math.sqrt(n * 16 / 9)), rows = Math.ceil(n / cols);
  const step = Math.min(14 / cols, 8 / rows), s = step / 1.6;
  for (let i = 0; i < n; i++) {
    const mesh = new THREE.Mesh(geometries[i & 1], i % 3 === 1 ? grey : orange);
    mesh.scale.setScalar(s / (i & 1 ? 1.5 : 1.2));
    mesh.position.set((i % cols - (cols - 1) / 2) * step, (Math.floor(i / cols) - (rows - 1) / 2) * step, 0);
    scene.add(mesh);
  }
  const sun = new THREE.DirectionalLight(0xffffff, Math.PI);
  sun.position.set(0.25, 0.45, 0.85);
  scene.add(sun, new THREE.AmbientLight(new THREE.Color().setRGB(0.14, 0.15, 0.18), Math.PI));
};
const yawAt = i => 0.002 * (i % 50);
window.draw = (engine, i) => {
  const yaw = yawAt(i);
  if (engine === 'three') {
    camera.position.set(10 * Math.sin(yaw), 0, 10 * Math.cos(yaw));
    camera.lookAt(0, 0, 0);
    renderer.render(scene, camera);
  } else {
    const br = engine === 'webgl2' ? a : b;
    new Float32Array(br.exports.memory.buffer, br.state.sf, 8)[3] = yaw;
    br.frame(1.5);
  }
};
const px = new Uint8Array(4);
window.wait = async engine => {
  if (engine === 'webgl2') {
    const gl = document.getElementById('gl').getContext('webgl2');
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  } else await (engine === 'webgpu' ? b.device : renderer.backend.device).queue.onSubmittedWorkDone();
};
window.batch = async (engine, frames) => {
  for (let i = 0; i < 5; i++) draw(engine, i);
  await wait(engine);
  if (engine === 'three') renderer.info.reset();
  const t = performance.now();
  for (let i = 0; i < frames; i++) draw(engine, i);
  // Read before yielding: three's internal animation loop resets its counters.
  const draws = engine === 'three' ? renderer.info.render.drawCalls / frames : views(engine === 'webgl2' ? a : b).si[15];
  await wait(engine);
  return { ms: (performance.now() - t) / frames, draws };
};
`;

const page = await launch({ '/repo/': REPO, '/three/': THREE_DIR }, { pages: { '/bench.html': THREE_PAGE } });
const { evalJS, goto, errors } = page;
const loadavg = () => +fs.readFileSync('/proc/loadavg', 'utf8').split(' ')[0];
const ENGINES = ['webgl2', 'webgpu', 'three'];
try {
  const results = {}, parity = {};
  let adapter;
  for (let load = 0; load < LOADS; load++) {
    await goto(`/bench.html?load=${load}`, 'window.ready === true');
    adapter = (await evalJS('window.open2()')).adapter;
    await evalJS(GRID_SETUP);
    await evalJS(PAGE_BENCH);
    for (const n of SIZES) {
      await evalJS(`(async () => {
        await threeSetup(${n});
        if (!renderer.backend.isWebGPUBackend) throw new Error('three.js fell back to WebGL');
        for (const br of [a, b]) { grid(${n})(views(br), br); br.frame(1.5); }
      })()`);
      const order = ENGINES.map((_, i) => ENGINES[(i + load) % ENGINES.length]);
      const row = results[n] ||= { webgl2: [], webgpu: [], three: [], loadavg: [] };
      row.loadavg.push(loadavg());
      for (const engine of order) {
        const run = await evalJS(`batch('${engine}', ${FRAMES[n]})`);
        if (run.draws !== n) throw new Error(`${engine} ${n}: ${run.draws} draws`);
        row[engine].push(+run.ms.toFixed(3));
      }
      if (load === 0) parity[n] = await evalJS(`(async () => {
        draw('webgl2', 0); const gl = grab('gl');
        draw('webgpu', 0);
        return compare(gl, await b.readPixels());
      })()`);
    }
  }
  if (errors.length) console.error('page messages:', errors.slice(0, 5));
  const median = xs => [...xs].sort((x, y) => x - y)[xs.length >> 1];
  const table = SIZES.map(n => ({ meshes: n, frames: FRAMES[n], loadavg: results[n].loadavg,
    ...Object.fromEntries(ENGINES.map(e => [e, { median: median(results[n][e]), loads: results[n][e] }])),
    parity: parity[n] }));
  if (args.includes('--json')) console.log(JSON.stringify({ adapter, table }));
  else {
    console.log(`adapter=${adapter.vendor}/${adapter.architecture} fallback=${adapter.isFallback} loads=${LOADS} sync=1 GPU wait/batch`);
    for (const r of table) {
      for (const e of ENGINES) console.log(`${r.meshes} ${e.padEnd(7)} median ${r[e].median} ms  loads [${r[e].loads.join(', ')}]`);
      console.log(`${r.meshes} loadavg [${r.loadavg.join(', ')}] webgpu-vs-webgl2 mae ${r.parity.mae} max ${r.parity.max}`);
    }
  }
} catch (e) {
  console.error('bench-wgpu:', e.stack || e, errors.slice(0, 5));
  process.exitCode = 1;
} finally { await page.close(); }
