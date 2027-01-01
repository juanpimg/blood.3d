// Regresión de la ABI del controlador de resolución dinámica: el puente JS
// ofrece `exports.cherry3d_sdk_dynres(si, enabled)` con la longitud de `si`
// ya resuelta, igual que `setImports`, en WebGL2 y en WebGPU. Si se pasa la
// longitud cruda del slice wasm (ptr, len, enabled), el índice 9100 traptea con
// `unreachable` y ninguna demo del escaparate arranca.
//
//   node js/web/test/dynres-browser-test.mjs [repo]
import path from 'node:path';
import { launch } from './wgpu-harness.mjs';

const ROOT = path.resolve(process.argv[2] || '.');
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0}canvas{width:320px;height:180px;display:block}</style></head><body>
<canvas id="gl" width="320" height="180"></canvas>
<canvas id="gpu" width="320" height="180" data-backend="webgpu"></canvas>
<script type="module">
import { mount } from '/repo/js/web/index.js';
const WASM = '/repo/js/web/dist/cherry3d-web.wasm';
window.a = await mount(document.getElementById('gl'), WASM);
window.a.pause();
window.b = await mount(document.getElementById('gpu'), WASM);
window.b.pause();
window.si = br => new Uint32Array(br.exports.memory.buffer, br.state.si, 16384);
window.ready = true;
</script></body></html>`;

const page = await launch({ '/repo/': ROOT }, { pages: { '/repo/js/web/test/dynres.html': PAGE } });
const { evalJS, goto, errors } = page;
let failed = false;
const check = (name, ok, detail) => {
  console.log(`${ok ? 'ok' : 'FAIL'}: ${name} ${JSON.stringify(detail)}`);
  if (!ok) failed = true;
};
try {
  await goto('/repo/js/web/test/dynres.html', 'window.ready === true');
  errors.length = 0;
  for (const [name, br] of [['webgl2', 'a'], ['webgpu', 'b']]) {
    const res = await evalJS(`(() => {
      const br = window.${br}, r = { backend: br.backend || 'webgl2' };
      r.enabled = br.exports.cherry3d_sdk_dynres(br.state.si, 1);
      r.siOn = si(br)[9100];
      r.scale = si(br)[9101];
      r.disabled = br.exports.cherry3d_sdk_dynres(br.state.si, 0);
      r.siOff = si(br)[9100];
      return r;
    })()`);
    check(`${name} dynres ABI accepts (si, enabled) without a wasm trap`,
      res.backend === name && res.enabled === 1 && res.siOn === 1 && res.scale === 100
        && res.disabled === 0 && res.siOff === 0 && !errors.length,
      { ...res, errors: errors.slice(0, 3) });
  }
  if (!failed) console.log('ALL DYNRES ABI CHECKS PASSED');
} catch (e) {
  failed = true;
  console.error('FAIL: dynres ABI', String(e.message || e).split('\n')[0]);
  if (errors.length) console.error('PAGE ERRORS:', errors.slice(0, 4).join(' | '));
} finally { await page.close(); }
process.exit(failed ? 1 : 0);
