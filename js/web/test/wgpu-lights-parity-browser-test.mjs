// Pixel parity of the WebGPU punctual/cascade/shadow path against WebGL2.
// Same wasm, same GLB, same light state, two canvases; 1, 16, 64 and 256 lights
// with and without spot, point and cascade shadows.
//
//   node js/web/test/wgpu-lights-parity-browser-test.mjs [repo]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, PAIR_PAGE } from './wgpu-harness.mjs';
import { makeHeavyGlb } from './wgpu-lights-fixtures.mjs';

const ROOT = path.resolve(process.argv[2] || '.');
const TMP = process.env.CHERRY3D_TMP || os.tmpdir();
const FX = path.join(TMP, 'c3d-wgpu-lights-fixtures');
makeHeavyGlb(path.join(FX, 'heavy.glb'));

const page = await launch({ '/repo/': ROOT, '/fx/': FX }, { pages: { '/pair.html': PAIR_PAGE } });
const { evalJS, goto, errors } = page;
let failed = false;
const check = (name, ok, detail) => {
  console.log(`${ok ? 'ok' : 'FAIL'}: ${name} ${JSON.stringify(detail)}`);
  if (!ok) failed = true;
};

const SETUP = `(kind, n) => {
  const W = 320, H = 180, DIR = [0.25, 0.55, 0.8];
  const unit = v => { const l = Math.hypot(...v); return v.map(x => x / l); };
  const lights = [], shadows = kind.includes('shadow');
  const side = Math.round(Math.sqrt(n));
  for (let i = 0; i < n; i++) {
    const gx = i % side, gy = (i / side) | 0;
    lights.push({ pos: [-3.0 + gx * 6 / Math.max(1, side - 1),
      -1.7 + gy * 3.4 / Math.max(1, side - 1), 0.6],
      color: [0.16, 0.14 + 0.03 * (gx / side), 0.12 + 0.03 * (gy / side)],
      distance: 2.8, decay: 2, spot: 0, shadow: 0 });
  }
  if (shadows) {
    lights.push({ pos: [1.4, 1.1, 2.4], color: [6, 5.6, 5], distance: 8, decay: 2,
      spot: { dir: unit([1.4, 1.1, 2.4]), angle: 0.75, penumbra: 0.3 }, shadow: 1 });
    lights.push({ pos: [0.3, 0.2, 1.6], color: [3, 2.8, 2.5], distance: 8, decay: 2,
      spot: 0, shadow: 2 });
  }
  const setup = br => {
    const m = br.exports.memory.buffer, s = br.state;
    const sf = new Float32Array(m, s.sf, 12288), si = new Uint32Array(m, s.si, 16384);
    const df = new Float32Array(m, s.df, 131072);
    sf[0] = 0; sf[1] = 1 / 60; sf[3] = 0; sf[4] = 0; sf[5] = 3;
    sf[6] = 0; sf[7] = 0; sf[8] = 0; sf[9] = 0.9; sf[10] = 0.1;
    sf[11] = 40; sf[12] = W / H; sf[13] = 0; sf[14] = 0; sf[15] = 0;
    sf[16] = DIR[0]; sf[17] = DIR[1]; sf[18] = DIR[2];
    const d = shadows ? 1 : 0;
    sf[19] = d; sf[20] = d; sf[21] = d; sf[22] = 0; sf[23] = 0; sf[24] = 0;
    si[9000] = lights.length; si[9006] = shadows ? 2 : 0;
    lights.forEach((L, i) => {
      const o = 70000 + i * 16, sp = L.spot;
      df.set([L.pos[0], L.pos[1], L.pos[2], L.distance, L.color[0], L.color[1], L.color[2],
        sp ? 1 : 0, ...(sp ? sp.dir : [0, 0, 1]), L.decay, sp ? Math.cos(sp.angle) : 0,
        sp ? Math.cos(sp.angle * (1 - sp.penumbra)) : 0, L.shadow || 0, 1], o);
    });
  };
  return { setup, count: lights.length, shadows };
}`;

try {
  await goto('/pair.html', 'window.ready === true');
  const opened = await evalJS('window.open2("/fx/heavy.glb")');
  check('adapter is present', opened.a === 'webgl2' && opened.b === 'webgpu' && !!opened.adapter, opened);
  const errorsBefore = errors.length;
  for (const n of [1, 16, 64, 256]) for (const shadows of [false, true]) {
    const kind = shadows ? 'shadow' : 'plain';
    const info = await evalJS(`(async () => {
      const { setup, count } = (${SETUP})('${kind}', ${n});
      window.a?.dispose(); window.b?.dispose(); window.a = window.b = null;
      const fresh = document.getElementById('gpu'); fresh.replaceWith(fresh.cloneNode());
      const opened = await open2('/fx/heavy.glb');
      for (let i = 0; i < 3; i++) { setup(a); a.frame(i / 60); setup(b); b.frame(i / 60); }
      setup(a); a.frame(0.5); const x = grab('gl');
      setup(b); b.frame(0.5);
      const yp = views(b).out[4] === 0 ? b.readPixels() : null;
      await b.whenReady();
      const y = yp ? await yp : grab('gpu');
      return { backend: opened.b, adapter: opened.adapter, count, shadows: ${shadows},
        tiled: [views(a).si[9019], views(b).si[9019]],
        flags: [views(a).si[9014], views(b).si[9014]],
        ...compare(x, y) };
    })()`);
    check(`${n} lights ${kind}`, info.backend === 'webgpu' && info.fg > 500
      && info.mae <= (shadows ? 1.0 : 0.6) && info.farPct <= (shadows ? 3 : 1),
      info);
  }
  // Larger canvas: the CPU light builder switches to per-tile bit masks, which
  // the WGSL fragment loop must decode with the same GL bottom-left tile origin.
  await page.cdp('Emulation.setDeviceMetricsOverride',
    { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  await evalJS(`for (const id of ['gl', 'gpu'])
    Object.assign(document.getElementById(id).style, { width: '1600px', height: '900px' })`);
  const tiled = await evalJS(`(async () => {
    const { setup } = (${SETUP})('plain', 64);
    const setupT = br => {
      setup(br);
      const df = new Float32Array(br.exports.memory.buffer, br.state.df, 131072);
      for (let i = 0; i < 64; i++) df[70000 + i * 16 + 3] = 0.4;
    };
    window.a?.dispose(); window.b?.dispose(); window.a = window.b = null;
    const fresh = document.getElementById('gpu'); fresh.replaceWith(fresh.cloneNode());
    const opened = await open2('/fx/heavy.glb');
    for (let i = 0; i < 3; i++) { setupT(a); a.frame(i / 60); setupT(b); b.frame(i / 60); }
    setupT(a); a.frame(0.5); const x = grab('gl');
    setupT(b); b.frame(0.5);
    const yp = views(b).out[4] === 0 ? b.readPixels() : null;
    await b.whenReady();
    const y = yp ? await yp : grab('gpu');
    return { backend: opened.b, tiled: [views(a).si[9019], views(b).si[9019]],
      ...compare(x, y) };
  })()`);
  check('64 tiled lights at 1600x900', tiled.backend === 'webgpu'
    && tiled.tiled[0] === 1 && tiled.tiled[1] === 1
    && tiled.mae <= 0.6 && tiled.farPct <= 1, tiled);

  check('no page errors', errors.length === errorsBefore, errors.slice(errorsBefore));
  if (!failed) console.log('ALL WEBGPU LIGHT PARITY CHECKS PASSED');
} catch (e) {
  failed = true;
  console.error(String(e.message || e));
  if (errors.length) console.error('PAGE ERRORS:', errors.slice(0, 8).join(' | '));
} finally { await page.close(); }
process.exit(failed ? 1 : 0);
