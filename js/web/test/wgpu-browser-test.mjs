// Pixel tests of the WebGPU backend of the web runtime against its WebGL2
// output: same wasm, same Blood scene, two canvases.
//
//   node js/web/test/wgpu-browser-test.mjs [repo]
import path from 'node:path';
import { launch, PAIR_PAGE } from './wgpu-harness.mjs';

const ROOT = path.resolve(process.argv[2] || '.');
const page = await launch({ '/repo/': ROOT }, { pages: { '/pair.html': PAIR_PAGE } });
const { evalJS, goto, errors } = page;
let failed = false;
const check = (ok, name, data) => {
  console.log(`${ok ? 'ok' : 'FAIL'}: ${name} ${JSON.stringify(data)}`);
  if (!ok) { failed = true; throw new Error(name); }
};

try {
  await goto('/pair.html', 'window.ready === true');
  const opened = await evalJS('window.open2()');
  check(opened.a === 'webgl2' && opened.b === 'webgpu' && !!opened.adapter, 'webgl2 by default, webgpu on request', opened);

  // Opaque meshes: rotating cube and floor with directional + ambient light.
  const opaque = await evalJS(`(async () => {
    const s = await shot(v => { v.si[577] = 0; }, 1.5);
    return { ...compare(s.a, s.b), draws: [views(a).si[15], views(b).si[15]] };
  })()`);
  check(opaque.draws[1] === 2 && opaque.fg > 2000 && opaque.mae < 0.25 && opaque.farPct < 0.5,
    'opaque meshes match webgl2', opaque);

  if (errors.length) check(false, 'no console errors', errors.slice(0, 5));
  console.log('ALL WEBGPU CHECKS PASSED');
} catch (e) {
  failed = true;
  console.error(String(e.message || e));
  if (errors.length) console.error('PAGE ERRORS:', errors.slice(0, 8).join(' | '));
} finally { await page.close(); }
process.exit(failed ? 1 : 0);
