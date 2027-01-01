// GPU-driven WebGPU stress measurement at 1 M meshes (above the CPU instanced
// staging capacity of the 64 MiB `db`), static and moving.
//
//   node js/web/test/bench-wgpu-1m.mjs [repo] [count]
import path from 'node:path';
import { launch } from './wgpu-harness.mjs';

const ROOT = path.resolve(process.argv[2] || '.');
const N = Number(process.argv[3] || 1048576);
const PAGE = `<!doctype html><html><body><canvas id="cc" width="640" height="360"></canvas>
<script type="module">
import { mount } from '/repo/js/web/index.js';
const N = ${N}, DT = 1 / 60;
window.setup = async (moving) => {
  window.cb?.dispose();
  const c = document.getElementById('cc'); c.dataset.backend = 'webgpu';
  const cb = await mount(c, '/repo/js/web/dist/cherry3d-web.wasm'); cb.pause();
  const s = cb.state, si = new Uint32Array(cb.exports.memory.buffer, s.si, 16384);
  si[6] = 0; si[800] = 0xFFFFFFFF; si[27] = 1; si[29] = 0; si[31] = moving ? 1 : 0;
  cb.exports.cherry3d_sdk_gpu_stress(s.sf, 12288, s.si, 16384, s.db, 67108864, N);
  cb.frame(0); await cb.device.queue.onSubmittedWorkDone();
  const cull = await cb.readGpuCull();
  window.cb = cb;
  return { backend: cb.backend, visible: cull.counts.reduce((a, b) => a + b, 0), draws: si[15] };
};
window.run = async frames => {
  const t = [];
  for (let k = 0; k < frames; k++) {
    const t0 = performance.now();
    window.cb.frame((k + 10) * DT);
    await window.cb.device.queue.onSubmittedWorkDone();
    t.push(performance.now() - t0);
  }
  t.sort((a, b) => a - b);
  return { median: +t[t.length >> 1].toFixed(3), min: +t[0].toFixed(3), max: +t[t.length - 1].toFixed(3) };
};
window.ready = true;
</script></body></html>`;

const page = await launch({ '/repo/': ROOT }, { pages: { '/1m.html': PAGE } });
try {
  await page.goto('/1m.html', 'window.ready === true');
  for (const moving of [false, true]) {
    const info = await page.evalJS(`window.setup(${moving})`);
    const run = await page.evalJS('window.run(8)');
    console.log(JSON.stringify({ n: N, moving, ...info, run }));
  }
  if (page.errors.length) console.error('PAGE ERRORS:', page.errors.slice(0, 8).join(' | '));
} finally { await page.close(); }
