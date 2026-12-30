// Frame time of many static meshes: cherry3d WebGL2 and WebGPU (mesh store,
// instanced) against three.js r188 WebGPURenderer with one Mesh per object and
// with one InstancedMesh per geometry. Same scene (`crowd.blood` and its three
// twin: boxes and spheres in a grid, four colours), same orbiting camera, every
// mesh on screen. 5 page loads, engine order rotated per load, one GPU wait per
// batch; every load is published with its loadavg and every row with the
// adapter that engine reports.
//
//   node js/web/test/bench-wgpu.mjs --three <three@0.188.0 dir> [--repo .] [--sizes 400,2000] [--json]
import fs from 'node:fs';
import path from 'node:path';
import { launch, PAIR_PAGE, CROWD_SETUP } from './wgpu-harness.mjs';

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
const SIZES = arg('--sizes', '400,2000,10000,50000').split(',').map(Number), LOADS = 5;
const framesFor = n => n <= 400 ? 60 : n <= 2000 ? 30 : n <= 10000 ? 10 : 5;

const THREE_PAGE = PAIR_PAGE
  .replace('<canvas id="gl"', '<canvas id="three" width="320" height="180"></canvas><canvas id="gl"')
  .replace('<script type="module">', `<script type="importmap">{"imports":{"three/webgpu":"/three/build/three.webgpu.js","three/tsl":"/three/build/three.tsl.js"}}</script>
<script type="module">
import * as THREE from 'three/webgpu';
window.THREE = THREE;`);

// Runs in the page after CROWD_SETUP: builds the three.js twins of the crowd
// and times one batch of one engine.
const PAGE_BENCH = `
const COLORS = [[0.90, 0.38, 0.12], [0.20, 0.75, 0.95], [0.35, 0.80, 0.30], [0.80, 0.80, 0.82]];
const sideOf = n => Math.ceil(Math.sqrt(n));
const distOf = n => sideOf(n) * 2.6;
window.threeSetup = async n => {
  if (!window.renderer) {
    window.renderer = new THREE.WebGPURenderer({ canvas: document.getElementById('three'), antialias: false });
    await renderer.init();
    renderer.setPixelRatio(1); renderer.setSize(320, 180, false);
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setClearColor(new THREE.Color().setRGB(0.05, 0.06, 0.09), 1);
  }
  window.camera = new THREE.PerspectiveCamera(0.9 * 180 / Math.PI, 16 / 9, 0.1, 1000);
  const side = sideOf(n), half = (side - 1) * 0.5;
  const geometries = [new THREE.BoxGeometry(0.8, 0.8, 0.8), new THREE.SphereGeometry(0.45, 8, 6)];
  const linear = c => new THREE.Color().setRGB(c[0], c[1], c[2]);
  const item = i => {
    const o = new THREE.Object3D();
    o.position.set((i % side - half) * 1.5, 0, (Math.floor(i / side) - half) * 1.5);
    o.rotation.y = (i % 628) * 0.01;
    o.updateMatrix();
    return { o, shape: (i % side + Math.floor(i / side)) % 2, color: (i * 7 + Math.floor(i / 13)) % 4 };
  };
  const lit = scene => {
    const sun = new THREE.DirectionalLight(0xffffff, Math.PI);
    sun.position.set(0.25, 0.45, 0.85);
    scene.add(sun, new THREE.AmbientLight(new THREE.Color().setRGB(0.14, 0.15, 0.18), Math.PI));
    return scene;
  };
  const meshes = lit(new THREE.Scene()), instanced = lit(new THREE.Scene());
  const materials = COLORS.map(c => new THREE.MeshLambertMaterial({ color: linear(c) }));
  const items = Array.from({ length: n }, (_, i) => item(i));
  for (const { o, shape, color } of items) {
    const mesh = new THREE.Mesh(geometries[shape], materials[color]);
    mesh.position.copy(o.position);
    mesh.rotation.copy(o.rotation);
    meshes.add(mesh);
  }
  for (const shape of [0, 1]) {
    const mine = items.filter(x => x.shape === shape);
    const mesh = new THREE.InstancedMesh(geometries[shape], new THREE.MeshLambertMaterial(), mine.length);
    mine.forEach((x, k) => { mesh.setMatrixAt(k, x.o.matrix); mesh.setColorAt(k, linear(COLORS[x.color])); });
    mesh.computeBoundingSphere();
    instanced.add(mesh);
  }
  window.scenes = { three: meshes, instanced };
  window.size = n;
};
const yawAt = i => 0.6 + 0.002 * (i % 50);
window.draw = (engine, i) => {
  const yaw = yawAt(i), pitch = 0.55, dist = distOf(size);
  if (engine in scenes) {
    camera.position.set(dist * Math.sin(yaw) * Math.cos(pitch), dist * Math.sin(pitch), dist * Math.cos(yaw) * Math.cos(pitch));
    camera.lookAt(0, 0, 0);
    renderer.render(scenes[engine], camera);
  } else {
    const br = engine === 'webgl2' ? a : b, v = views(br);
    v.sf[3] = yaw; v.sf[4] = pitch; v.sf[5] = dist;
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
window.adapterOf = engine => {
  if (engine === 'webgl2') {
    const gl = document.getElementById('gl').getContext('webgl2');
    return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL);
  }
  const info = engine === 'webgpu' ? b.adapter : renderer.backend.device.adapterInfo;
  return info.vendor + '/' + info.architecture + (info.isFallbackAdapter || info.isFallback ? ' (fallback)' : '');
};
window.batch = async (engine, frames) => {
  for (let i = 0; i < 5; i++) draw(engine, i);
  await wait(engine);
  if (engine in scenes) renderer.info.reset();
  const t = performance.now();
  for (let i = 0; i < frames; i++) draw(engine, i);
  // Read before yielding: three's internal animation loop resets its counters.
  const br = engine === 'webgl2' ? a : b;
  const count = engine in scenes ? { draws: renderer.info.render.drawCalls / frames }
    : { draws: views(br).si[15], visible: views(br).si[8295] };
  await wait(engine);
  return { ms: (performance.now() - t) / frames, ...count };
};
`;

const page = await launch({ '/repo/': REPO, '/three/': THREE_DIR }, { pages: { '/bench.html': THREE_PAGE } });
const { evalJS, goto, errors } = page;
const loadavg = () => +fs.readFileSync('/proc/loadavg', 'utf8').split(' ')[0];
const ENGINES = ['webgl2', 'webgpu', 'three', 'instanced'];
const DRAWS = { webgl2: () => 2, webgpu: () => 2, three: n => n, instanced: () => 2 };
try {
  const results = {}, parity = {}, adapters = {};
  for (let load = 0; load < LOADS; load++) {
    for (const n of SIZES) {
      // A new pair per size: the crowd is built once per bridge.
      await goto(`/bench.html?load=${load}&n=${n}`, 'window.ready === true');
      await evalJS('window.open2()');
      await evalJS(CROWD_SETUP);
      await evalJS(PAGE_BENCH);
      await evalJS(`(async () => {
        await threeSetup(${n});
        if (!renderer.backend.isWebGPUBackend) throw new Error('three.js fell back to WebGL');
        for (const br of [a, b]) { crowd(${n})(views(br), br); br.frame(1.5); br.frame(1.5); }
      })()`);
      const order = ENGINES.map((_, i) => ENGINES[(i + load) % ENGINES.length]);
      const row = results[n] ||= { ...Object.fromEntries(ENGINES.map(e => [e, []])), loadavg: [] };
      row.loadavg.push(loadavg());
      for (const engine of order) {
        const run = await evalJS(`batch('${engine}', ${framesFor(n)})`);
        if (run.draws !== DRAWS[engine](n) || (run.visible !== undefined && run.visible !== n))
          throw new Error(`${engine} ${n}: ${JSON.stringify(run)}`);
        const adapter = await evalJS(`adapterOf('${engine}')`);
        adapters[engine] ||= adapter;
        if (adapters[engine] !== adapter) throw new Error(`${engine} changed adapter: ${adapter}`);
        row[engine].push(+run.ms.toFixed(3));
      }
      if (load === 0) parity[n] = await evalJS(`(async () => {
        draw('webgl2', 0); const gl = grab('gl');
        draw('webgpu', 0); const gpu = await b.readPixels();
        // A Vulkan WebGPU canvas reads back through its data URL, not drawImage.
        draw('three', 0);
        const image = await createImageBitmap(await (await fetch(document.getElementById('three').toDataURL())).blob());
        const k = new OffscreenCanvas(image.width, image.height).getContext('2d');
        k.drawImage(image, 0, 0);
        const three = k.getImageData(0, 0, image.width, image.height).data;
        return { webgpu: compare(gl, gpu), three: compare(gl, three) };
      })()`);
    }
  }
  if (errors.length) console.error('page messages:', errors.slice(0, 5));
  const median = xs => [...xs].sort((x, y) => x - y)[xs.length >> 1];
  const table = SIZES.map(n => ({ meshes: n, frames: framesFor(n), loadavg: results[n].loadavg,
    ...Object.fromEntries(ENGINES.map(e => [e,
      { adapter: adapters[e], median: median(results[n][e]), loads: results[n][e] }])),
    parity: parity[n] }));
  if (args.includes('--json')) console.log(JSON.stringify({ table }));
  else {
    console.log(`loads=${LOADS} sync=1 GPU wait/batch`);
    for (const r of table) {
      for (const e of ENGINES)
        console.log(`${r.meshes} ${e.padEnd(9)} median ${r[e].median} ms  loads [${r[e].loads.join(', ')}]  adapter ${r[e].adapter}`);
      console.log(`${r.meshes} loadavg [${r.loadavg.join(', ')}] mae vs webgl2: webgpu ${r.parity.webgpu.mae} three ${r.parity.three.mae}`);
    }
  }
} catch (e) {
  console.error('bench-wgpu:', e.stack || e, errors.slice(0, 5));
  process.exitCode = 1;
} finally { await page.close(); }
