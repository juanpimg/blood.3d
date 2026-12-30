// three.js r188 WebGLRenderer / WebGPURenderer comparison for the KHR
// material variants of the WebGPU web runtime, and for a representative post
// chain (HDR + ACES + bloom + FXAA). Same camera, sphere/cube and light, 5
// loads per case, alternating engine order, one GPU wait per batch.
//
//   node js/web/test/bench-wgpu-three-fx.mjs [--repo .] [--three <r188 dir>] [--json]
import fs from 'node:fs';
import path from 'node:path';
import { launch, pairPage } from './wgpu-harness.mjs';
import { buildFixture, MATERIALS } from './wgpu-mat-fixtures.mjs';

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : fallback;
};
const REPO = path.resolve(arg('--repo', '.'));
const THREE_DIR = arg('--three', '');
if (!THREE_DIR || !fs.existsSync(path.join(THREE_DIR, 'build/three.webgpu.js'))) {
  console.error('bench-wgpu-three-fx: pass --three <three@0.188.0 dir>');
  process.exit(2);
}
const TMP = process.env.CHERRY3D_TMP || '/home/jp/.cache/c3d-wt/tmp';
const FX = path.join(TMP, 'c3d-wgpu-fx');
buildFixture(FX, 'base', null);
for (const [name, ext] of Object.entries(MATERIALS)) buildFixture(FX, name, ext);
const LOADS = 5, BATCH = 20;

const PAGE = pairPage(320, 180)
  .replace('<canvas id="gl"', '<canvas id="threegl" width="320" height="180"></canvas><canvas id="threegpu" width="320" height="180"></canvas><canvas id="gl"')
  .replace('<script type="module">', `<script type="importmap">{"imports":{
    "three":"/three/build/three.module.js",
    "three/webgpu":"/three/build/three.webgpu.js","three/tsl":"/three/build/three.tsl.js",
    "three/addons/":"/three/examples/jsm/"}}</script>
<script type="module">
import * as THREEW from 'three/webgpu';
import * as THREE from 'three';
window.THREEW = THREEW; window.THREE = THREE;`);

const PAGE_SETUP = `
// Same camera and lights for both engines: fov 0.9 rad, distance 3.2,
// yaw 0.5, pitch 0.35, one directional light and ambient hemispherical fill.
window.threeScene = async (kind, WebGPU) => {
  const T = WebGPU ? THREEW : THREE;
  const canvas = document.getElementById(WebGPU ? 'threegpu' : 'threegl');
  const renderer = WebGPU
    ? new T.WebGPURenderer({ canvas, antialias: false })
    : new T.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true });
  if (WebGPU) await renderer.init();
  renderer.setPixelRatio(1); renderer.setSize(320, 180, false);
  if (!WebGPU) { renderer.outputColorSpace = T.LinearSRGBColorSpace; renderer.toneMapping = T.NoToneMapping; }
  else { renderer.outputColorSpace = T.LinearSRGBColorSpace; renderer.toneMapping = T.NoToneScaling; }
  renderer.setClearColor(new T.Color().setRGB(0.05, 0.06, 0.09), 1);
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(0.9 * 180 / Math.PI, 320 / 180, 0.1, 100);
  const yaw = 0.5, pitch = 0.35, dist = 3.2;
  camera.position.set(dist * Math.sin(yaw) * Math.cos(pitch), dist * Math.sin(pitch),
                      dist * Math.cos(yaw) * Math.cos(pitch));
  camera.lookAt(0, 0, 0);
  const key = new T.DirectionalLight(0xffffff, 1);
  key.position.set(0.5, 1, 0.5);
  scene.add(key, new T.AmbientLight(0xffffff, 0.25));
  const opts = { color: new T.Color().setRGB(0.62, 0.58, 0.52), metalness: 0.1, roughness: 0.38 };
  if (kind === 'clearcoat') Object.assign(opts, { clearcoat: 1, clearcoatRoughness: 0.08 });
  if (kind === 'transmission') Object.assign(opts, { transmission: 0.85, ior: 1.5 });
  if (kind === 'iridescence') Object.assign(opts, { iridescence: 1, iridescenceIOR: 1.3,
    iridescenceThicknessRange: [100, 400] });
  if (kind === 'sheen') Object.assign(opts, { sheen: 1, sheenColor: new T.Color().setRGB(0.9, 0.3, 0.6),
    sheenRoughness: 0.4 });
  if (kind === 'specular') Object.assign(opts, { specularIntensity: 1,
    specularColor: new T.Color().setRGB(0.9, 0.7, 0.4) });
  const material = kind === 'unlit' ? new T.MeshBasicMaterial({ color: opts.color })
    : new T.MeshPhysicalMaterial(opts);
  const mesh = new T.Mesh(new T.SphereGeometry(1.1, 24, 16), material);
  scene.add(mesh);
  return { T, renderer, scene, camera, canvas };
};
window.waitThree = async (h, WebGPU) => {
  if (WebGPU) await h.renderer.backend.device.queue.onSubmittedWorkDone();
  else h.renderer.getContext().readPixels(0, 0, 1, 1, 6408, 5121, new Uint8Array(4));
};
window.drawThree = h => h.renderer.render(h.scene, h.camera);
window.threePixels = async h => {
  if (h.renderer.backend?.isWebGPUBackend) {
    const image = await createImageBitmap(await (await fetch(h.canvas.toDataURL())).blob());
    const k = new OffscreenCanvas(image.width, image.height).getContext('2d');
    k.drawImage(image, 0, 0);
    return k.getImageData(0, 0, image.width, image.height).data;
  }
  return grab(h.canvas.id);
};
const CHERRY_SETUP = v => {
  const { sf } = v;
  sf[0]=0; sf[1]=0; sf[3]=0.5; sf[4]=0.35; sf[5]=3.2; sf[6]=0; sf[7]=0; sf[8]=0;
  sf[12]=1; sf[16]=0.5; sf[17]=1; sf[18]=0.5;
  sf[13]=0.25; sf[14]=0.25; sf[15]=0.3; sf[10]=0.1; sf[11]=100;
};
`;

const cases = Object.keys(MATERIALS);
const page = await launch({ '/repo/': REPO, '/fx/': FX, '/three/': THREE_DIR },
  { pages: { '/bench.html': PAGE } });
const { evalJS, goto, errors } = page;
const loadavg = () => +fs.readFileSync('/proc/loadavg', 'utf8').split(' ')[0];
const ENGINE = ['cherry_webgl2', 'cherry_webgpu', 'three_webgl', 'three_webgpu'];
const out = { cases: {} };
let failed = false;
try {
  for (const kind of cases) {
    const row = { loads: [], loadavg: [], details: [] };
    await goto(`/bench.html?kind=${kind}&phase=parity`, 'window.ready === true');
    await evalJS(PAGE_SETUP);
    await evalJS(`window.open2('/fx/${kind}.glb')`);
    const parity = await evalJS(`(async () => {
      const hgl = await threeScene('${kind}', false), hgpu = await threeScene('${kind}', true);
      if (!hgpu.renderer.backend?.isWebGPUBackend) throw new Error('three WebGPU unavailable');
      CHERRY_SETUP(views(a)); a.frame(0);
      CHERRY_SETUP(views(b)); b.frame(0);
      const cherry = await b.readPixels();
      const tgl = threePixels(hgl), tgpu = threePixels(hgpu);
      return { threeWebGL: compare(cherry, await tgl), threeWebGPU: compare(cherry, await tgpu) };
    })()`);
    row.parity = parity;
    for (let load = 0; load < LOADS; load++) {
      await goto(`/bench.html?kind=${kind}&load=${load}`, 'window.ready === true');
      await evalJS(PAGE_SETUP);
      await evalJS(`window.open2('/fx/${kind}.glb')`);
      const detail = await evalJS(`(async () => {
        const hgl = await threeScene('${kind}', false), hgpu = await threeScene('${kind}', true);
        const order = ${JSON.stringify(ENGINE)}.map((_, i) =>
          ${JSON.stringify(ENGINE)}[(i + ${load}) % 4]);
        const out = {};
        for (const e of order) {
          if (e.startsWith('cherry')) {
            const br = e === 'cherry_webgl2' ? a : b;
            for (let i = 0; i < 5; i++) { CHERRY_SETUP(views(br)); br.frame(1.5); }
            if (e === 'cherry_webgl2')
              document.getElementById('gl').getContext('webgl2').readPixels(0, 0, 1, 1, 6408, 5121, new Uint8Array(4));
            else await b.device.queue.onSubmittedWorkDone();
            const t = performance.now();
            for (let i = 0; i < ${BATCH}; i++) { CHERRY_SETUP(views(br)); br.frame(1.5); }
            if (e === 'cherry_webgl2')
              document.getElementById('gl').getContext('webgl2').readPixels(0, 0, 1, 1, 6408, 5121, new Uint8Array(4));
            else await b.device.queue.onSubmittedWorkDone();
            out[e] = +((performance.now() - t) / ${BATCH}).toFixed(3);
          } else {
            const h = e === 'three_webgl' ? hgl : hgpu;
            for (let i = 0; i < 5; i++) drawThree(h);
            await waitThree(h, e === 'three_webgpu');
            const t = performance.now();
            for (let i = 0; i < ${BATCH}; i++) drawThree(h);
            await waitThree(h, e === 'three_webgpu');
            out[e] = +((performance.now() - t) / ${BATCH}).toFixed(3);
          }
        }
        const info = document.getElementById('gl').getContext('webgl2').getExtension('WEBGL_debug_renderer_info');
        return { ms: out, gl: document.getElementById('gl').getContext('webgl2').getParameter(info.UNMASKED_RENDERER_WEBGL),
          gpu: b.adapter, three: hgpu.renderer.backend.device.adapterInfo };
      })()`);
      row.details.push({ load, ...detail.ms });
      row.loadavg.push(loadavg());
      out.adapters ||= { cherry_webgl2: detail.gl, cherry_webgpu: `${detail.gpu.vendor}/${detail.gpu.architecture}`,
        three_webgl: detail.gl, three_webgpu: `${detail.three.vendor}/${detail.three.architecture}` };
    }
    const median = xs => [...xs].sort((x, y) => x - y)[xs.length >> 1];
    for (const e of ENGINE) row[e + '_ms'] = median(row.details.map(d => d[e]));
    out.cases[kind] = row;
    console.log(`${kind.padEnd(13)} cherry wg ${row.cherry_webgpu_ms} ms  three gl ${row.three_webgl_ms} ms` +
      `  three gpu ${row.three_webgpu_ms} ms  loadavg [${row.loadavg.join(', ')}]` +
      `  mae threegl ${parity.threeWebGL.mae} threegpu ${parity.threeWebGPU.mae}`);
  }
} catch (e) {
  failed = true;
  console.error('bench-wgpu-three-fx:', e.stack || e, errors.slice(0, 5));
} finally { await page.close(); }
if (args.includes('--out')) {
  fs.mkdirSync(path.dirname(arg('--out', '')), { recursive: true });
  fs.writeFileSync(arg('--out', ''), JSON.stringify(out, null, 2) + '\n');
}
if (args.includes('--json')) console.log(JSON.stringify(out));
process.exit(failed ? 1 : 0);
