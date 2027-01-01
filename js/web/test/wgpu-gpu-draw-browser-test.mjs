// Correctness of the WebGPU GPU-driven mesh store path:
// compute frustum culling + drawIndexedIndirect, with optional temporal Hi-Z.
// Verifies the visible instance set is exactly the CPU culling set (no lost
// objects) and that the rendered pixels match WebGL2.
//
//   node js/web/test/wgpu-gpu-draw-browser-test.mjs [repo]
import path from 'node:path';
import { launch, PAIR_PAGE, CROWD_SETUP } from './wgpu-harness.mjs';

const ROOT = path.resolve(process.argv[2] || '.');
const page = await launch({ '/repo/': ROOT }, { pages: { '/pair.html': PAIR_PAGE } });
const { evalJS, goto, errors } = page;
let failed = false;
const check = (name, ok, detail) => {
  console.log(`${ok ? 'ok' : 'FAIL'}: ${name} ${JSON.stringify(detail)}`);
  if (!ok) failed = true;
};

// Compares the GPU compute visible slot list with the CPU gathered records in
// `db` at the staging cursor, by translation (x, z) and record order.
const VISIBLE_CHECK = `(n, hiz) => (async () => {
  const setup = crowd(n, 0);
  setup(views(a), a); a.frame(0);  // builds the crowd
  setup(views(a), a); a.frame(0);  // draws it
  const cpuVisible = views(a).si[8295], gl = grab('gl');
  views(b).si[27] = 1; views(b).si[29] = hiz ? 1 : 0;
  setup(views(b), b); b.frame(0);  // builds the crowd
  const frames = hiz ? 4 : 1;
  for (let f = 0; f < frames; f++) {
    setup(views(a), a); a.frame(f / 60);
    setup(views(b), b); b.frame(f / 60);
  }
  const yp = b.readPixels();
  await b.whenReady();
  const gpu = await yp, cull = await b.readGpuCull();
  const stageA = (views(a).si[8201] + 15) & ~15;
  const stageB = 32 * 1024 * 1024;
  const f = new Float32Array(a.exports.memory.buffer, a.state.db + stageA, n * 16);
  const cpu = [];
  for (let r = 0; r < cpuVisible; r++) {
    cpu.push([f[r * 16 + 9], f[r * 16 + 10], f[r * 16 + 11]].map(v => v.toFixed(2)).join(','));
  }
  const all = new Float32Array(b.exports.memory.buffer, b.state.db + stageB, n * 16);
  const got = cull.visible.map(s =>
    [all[s * 16 + 9], all[s * 16 + 10], all[s * 16 + 11]].map(v => v.toFixed(2)).join(','));
  cpu.sort(); got.sort();
  let exact = got.length === cpu.length;
  for (let i = 0; exact && i < cpu.length; i++) exact = cpu[i] === got[i];
  return { cpuVisible, gpuVisible: got.length, exact, hiz,
    stage: [stageA, stageB], ...compare(gl, gpu), adapter: b.adapter };
})()`;

try {
  await goto('/pair.html', 'window.ready === true');
  await evalJS(CROWD_SETUP);
  const opened = await evalJS('window.open2()');
  check('real WebGPU adapter', opened.b === 'webgpu' && opened.adapter
    && !opened.adapter.isFallback, opened.adapter);

  for (const n of [100, 400, 1000, 50000]) {
    await evalJS('window.open2()');
    const r = await evalJS(`(${VISIBLE_CHECK})(${n}, false)`);
    check(`${n} compute frustum + drawIndexedIndirect matches CPU visible set`,
      r.exact && r.gpuVisible === r.cpuVisible && r.mae <= 0.05 && r.farPct <= 0.1, r);
  }
  for (const n of [1000, 50000]) {
    await evalJS('window.open2()');
    const r = await evalJS(`(${VISIBLE_CHECK})(${n}, true)`);
    check(`${n} + Hi-Z occlusion keeps the exact CPU visible set`,
      r.exact && r.gpuVisible === r.cpuVisible && r.mae <= 0.05 && r.farPct <= 0.1, r);
  }
  check('no page errors', errors.length === 0, errors.slice(0, 6));
  if (!failed) console.log('ALL WEBGPU GPU-DRAW CHECKS PASSED');
} catch (e) {
  failed = true;
  console.error(String(e.message || e));
  if (errors.length) console.error('PAGE ERRORS:', errors.slice(0, 8).join(' | '));
} finally { await page.close(); }
process.exit(failed ? 1 : 0);
