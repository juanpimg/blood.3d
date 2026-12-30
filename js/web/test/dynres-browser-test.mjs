// Regresión de la ABI del controlador de resolución dinámica: el puente JS
// ofrece `exports.cherry3d_sdk_dynres(si, enabled)` con la longitud de `si`
// ya resuelta, igual que `setImports`. Si se pasa la longitud cruda del slice
// wasm (ptr, len, enabled), el índice 9100 traptea con `unreachable` y ninguna
// demo del escaparate arranca.
//
//   node js/web/test/dynres-browser-test.mjs [repo]
import path from 'node:path';
import { launch } from './wgpu-harness.mjs';

const ROOT = path.resolve(process.argv[2] || '.');
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0}</style></head><body>
<script type="module">
import { mount } from '/repo/js/web/index.js';
const c = document.createElement('canvas');
c.width = 320; c.height = 180;
document.body.append(c);
window.bridge = await mount(c, '/repo/js/web/dist/cherry3d-web.wasm');
window.bridge.pause();
window.si = () => new Uint32Array(bridge.exports.memory.buffer, bridge.state.si, 16384);
window.ready = true;
</script></body></html>`;

const page = await launch({ '/repo/': ROOT }, { pages: { '/repo/js/web/test/dynres.html': PAGE } });
const { cdp, evalJS, goto, errors } = page;
let failed = false;
const check = (name, ok, detail) => {
  console.log(`${ok ? 'ok' : 'FAIL'}: ${name} ${JSON.stringify(detail)}`);
  if (!ok) failed = true;
};
try {
  await goto('/repo/js/web/test/dynres.html', 'window.ready === true');
  errors.length = 0;
  const res = await evalJS(`(() => {
    const r = {};
    r.enabled = bridge.exports.cherry3d_sdk_dynres(bridge.state.si, 1);
    r.siOn = si()[9100];
    r.scale = si()[9101];
    r.disabled = bridge.exports.cherry3d_sdk_dynres(bridge.state.si, 0);
    r.siOff = si()[9100];
    return r;
  })()`);
  check('dynres ABI accepts (si, enabled) without a wasm trap',
    res.enabled === 1 && res.siOn === 1 && res.scale === 100 && res.disabled === 0 && res.siOff === 0 && !errors.length,
    { ...res, errors: errors.slice(0, 3) });
  if (!failed) console.log('ALL DYNRES ABI CHECKS PASSED');
} catch (e) {
  failed = true;
  console.error('FAIL: dynres ABI', String(e.message || e).split('\n')[0]);
  if (errors.length) console.error('PAGE ERRORS:', errors.slice(0, 4).join(' | '));
} finally { await page.close(); }
process.exit(failed ? 1 : 0);
