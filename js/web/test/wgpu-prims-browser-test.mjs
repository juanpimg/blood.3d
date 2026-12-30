// Pixel parity of primitive batches (lines, points/sprites, SDF text) between
// WebGL2 and WebGPU from the same wasm state.
//
//   node js/web/test/wgpu-prims-browser-test.mjs [repo]
import path from 'node:path';
import { launch, PAIR_PAGE } from './wgpu-harness.mjs';

const ROOT = path.resolve(process.argv[2] || '.');
const page = await launch({ '/repo/': ROOT }, { pages: { '/pair.html': PAIR_PAGE } });
const { evalJS, goto, errors } = page;
let failed = false;

try {
  await goto('/pair.html', 'window.ready === true');
  await evalJS(`(() => {
    window.setupPrims = (v, br) => {
      const db = new Uint8Array(br.exports.memory.buffer, br.state.db);
      const f32 = (at, a) => new Float32Array(db.buffer, db.byteOffset + at, a.length).set(a);
      v.sf[3] = 0; v.sf[4] = 0; v.sf[5] = 4;
      v.sf[6] = 0; v.sf[7] = 0; v.sf[8] = 0;
      v.sf[9] = 0.9; v.sf[10] = 0.1; v.sf[11] = 100; v.sf[12] = 320 / 180;
      v.sf[22] = 0.05; v.sf[23] = 0.06; v.sf[24] = 0.09;
      v.si[6] = 0; v.si[8230] = 0;
      // Lines: thick, dashed and round-capped.
      f32(10485760 + 0 * 64, [-1, 0.25, 0, 10, 1, 0.25, 0, 0, 1, 0.1, 0.1, 1, 0, 0, 1, 0]);
      f32(10485760 + 1 * 64, [-1, -0.25, 0, 8, 1, -0.25, 0, 0, 0.1, 0.2, 1, 1, 24, 12, 1, 0]);
      v.si[8250] = 2;
      // Solid square and round points, no atlas needed.
      f32(16925760 + 0 * 64, [-0.5, 0.6, 0, 20, 20, 0, 0, 4, 0.2, 1, 0.2, 1, 0, 0, 0, 0]);
      f32(16925760 + 1 * 64, [0.5, 0.6, 0, 20, 20, 0, 0, 4, 0.2, 0.8, 1, 1, 0, 0, 0, 0]);
      v.si[8251] = 2;
      // SDF text with the DejaVu atlas in db at PRIM_URL_DB.
      const url = '/repo/js/web/assets/dejavu_sdf.bin';
      for (let i = 0; i < url.length; i++) db[25165568 + i] = url.charCodeAt(i);
      db[25165568 + url.length] = 0;
      v.si[8276] = 1536; v.si[8277] = 1536; v.si[8278] = 0; v.si[8279] = url.length + 1;
      const text = new TextEncoder().encode('Hola');
      db.set(text, 23400000);
      v.si[8252] = text.length;
      v.si[8256] = 1;
      v.sf[11000] = 40; v.sf[11001] = 0; v.sf[11002] = -0.55; v.sf[11003] = 0;
      v.sf[11004] = 1; v.sf[11005] = 1; v.sf[11006] = 1; v.sf[11007] = 1;
      v.sf[11008] = 1.3; v.sf[11009] = 0; v.sf[11010] = 0;
    };
  })()`);

  for (const [name, setup] of [
    ['lines', 'v.si[8250] = 2; v.si[8251] = 0; v.si[8252] = 0; v.si[8257] = 0;'],
    ['points', 'v.si[8250] = 0; v.si[8251] = 2; v.si[8252] = 0; v.si[8257] = 0;'],
    ['text', 'v.si[8250] = 0; v.si[8251] = 0; v.si[8257] = 0;'],
    ['all three', ''],
  ]) {
    const r = await evalJS(`(async () => {
      const opened = await open2();
      const setup = (v, br) => { window.setupPrims(v, br); ${setup} };
      await shot(setup, 0);
      await Promise.all([a.whenReady(), b.whenReady()]);
      const s = await shot(setup, 0);
      return { backend: opened.b, adapter: opened.adapter,
        draws: [views(a).si[15], views(b).si[15]],
        primDraws: [views(a).si[8255], views(b).si[8255]],
        glError: document.getElementById('gl').getContext('webgl2').getError(),
        ...compare(s.a, s.b) };
    })()`);
    const ok = r.backend === 'webgpu' && r.glError === 0 && r.draws[0] === r.draws[1]
      && r.primDraws[0] === r.primDraws[1] && r.fg > 100 && r.mae < 0.5 && r.farPct < 1;
    console.log(`${ok ? 'ok' : 'FAIL'}: ${name} ${JSON.stringify(r)}`);
    if (!ok) failed = true;
  }
  if (errors.length) { failed = true; console.log('FAIL: console errors', errors.slice(0, 6).join(' | ')); }
  if (!failed) console.log('ALL WEBGPU PRIMS CHECKS PASSED');
} catch (e) {
  failed = true;
  console.error(String(e.stack || e));
  if (errors.length) console.error('PAGE ERRORS:', errors.slice(0, 8).join(' | '));
} finally { await page.close(); }
process.exit(failed ? 1 : 0);
