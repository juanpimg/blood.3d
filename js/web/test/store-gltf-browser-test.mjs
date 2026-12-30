// Pixel parity of GLB instances in the mesh store: one instanced PBR draw per
// primitive and pass, on WebGL2 and WebGPU, still/moving/hidden and with IBL.
//
//   node js/web/test/store-gltf-browser-test.mjs [repo]
import path from 'node:path';
import { launch, PAIR_PAGE } from './wgpu-harness.mjs';

const ROOT = path.resolve(process.argv[2] || '.');
const page = await launch({ '/repo/': ROOT }, { pages: { '/pair.html': PAIR_PAGE } });
const { evalJS, goto, errors } = page;
const MODEL = '/repo/pkg/cherry3d/loaders/gltf/corpus/multi_primitives.glb';
const HELMET = '/repo/films/showcase/assets/DamagedHelmet.glb';
const HDR = '/repo/films/showcase/assets/studio_small_09_1k.hdr';
let failed = false;

try {
  await goto('/pair.html', 'window.ready === true');
  const cases = [
    ['multi_primitives still', MODEL, null, 12, 0, 0],
    ['multi_primitives moving', MODEL, null, 12, 1, 0.6],
    ['multi_primitives hidden', MODEL, null, 12, 8, 0],
    ['DamagedHelmet hemisphere', HELMET, null, 9, 1, 0.6],
    ['DamagedHelmet + HDR', HELMET, HDR, 9, 1, 0.6],
  ];
  for (const [name, model, env, n, flags, time] of cases) {
    const r = await evalJS(`(async () => {
      const opened = await open2(${JSON.stringify(model)}, ${JSON.stringify(env)} ?? undefined);
      const setup = v => {
        v.sf[3] = 0.55; v.sf[4] = 0.30; v.sf[5] = ${n < 10 ? 8 : 14};
        v.sf[6] = 0; v.sf[7] = 0; v.sf[8] = 0; v.sf[11] = 1000;
        v.si[8293] = ${n}; v.si[8294] = ${flags};
      };
      await shot(setup, 0);
      const s = await shot(setup, ${time});
      return { backend: opened.b, adapter: opened.adapter,
        draws: [views(window.a).si[15], views(window.b).si[15]],
        glError: document.getElementById('gl').getContext('webgl2').getError(),
        ...compare(s.a, s.b) };
    })()`);
    const ok = r.backend === 'webgpu' && r.glError === 0 && r.draws[0] === r.draws[1]
      && r.draws[0] <= 8 && r.fg > 1500 && r.mae < 0.5 && r.farPct < 1;
    console.log(`${ok ? 'ok' : 'FAIL'}: ${name} ${JSON.stringify(r)}`);
    if (!ok) failed = true;
  }
  if (errors.length) { failed = true; console.log('FAIL: console errors', errors.slice(0, 6).join(' | ')); }
  if (!failed) console.log('ALL STORE GLTF CHECKS PASSED');
} catch (e) {
  failed = true;
  console.error(String(e.stack || e));
  if (errors.length) console.error('PAGE ERRORS:', errors.slice(0, 8).join(' | '));
} finally { await page.close(); }
process.exit(failed ? 1 : 0);
