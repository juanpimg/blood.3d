// Pixel tests of the WebGPU GLB path (PBR, textures, IBL, shadows, skinning,
// morph, alpha modes, samplers) against the WebGL2 output of the same wasm.
//
//   node js/web/test/wgpu-gltf-browser-test.mjs [repo]
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { launch, pairPage } from './wgpu-harness.mjs';

const ROOT = path.resolve(process.argv[2] || '.');
const FX = (process.env.TMPDIR || '/tmp') + '/c3d-gltf-fixtures';
execFileSync(process.execPath, [path.join(ROOT, 'js/web/test/gltf-browser-test.mjs'), ROOT, '--fixtures-only']);
const page = await launch({ '/repo/': ROOT, '/fx/': FX }, { pages: { '/pair.html': pairPage(512, 512) } });
const { evalJS, goto, errors } = page;
let failed = false;

const HDR = '/repo/films/showcase/assets/studio_small_09_1k.hdr';
const HELMET = '/repo/films/showcase/assets/DamagedHelmet.glb';
const FOX = '/repo/films/showcase/assets/Fox.glb';
// The shadow fixtures are a ground plane: look down on it, light from a side.
const ABOVE = 'sf[4] = 1.45; sf[5] = 6; sf[16] = 0.5; sf[17] = 1; sf[18] = 0.5;';
// name, model, environment, time, extra state writes
const CASES = [
  ['helmet + HDR IBL', HELMET, HDR, 0],
  ['helmet rear + HDR', HELMET, HDR, 0, 'sf[3] = 2.6; sf[4] = -0.4;'],
  ['helmet hemisphere light', HELMET, null, 0],
  ['fox skinned + HDR + shadow', FOX, HDR, 0.5, null],
  ...['texture', 'mask', 'blend', 'wrap_repeat', 'wrap_clamp', 'filter_nearest', 'filter_linear',
    'xform_rot', 'xform_off', 'texcoord1'].map(f => [f, `/fx/${f}.glb`, null, 0]),
  // With a minimum of pixels that differ from the ground: the shadow itself.
  ...['shadow', 'shadow_skin', 'shadow_morph'].map(f => [f, `/fx/${f}.glb`, null, 0, ABOVE, 100]),
  ['shadow_far (no shadow in view)', '/fx/shadow_far.glb', null, 0, ABOVE],
  ['double sided back face', '/fx/double.glb', null, 0, 'sf[3] = Math.PI;'],
  ['mip trilinear far', '/fx/mip_trilinear.glb', null, 0, 'sf[5] = 8;'],
  ['mip linear far', '/fx/mip_linear.glb', null, 0, 'sf[5] = 8;'],
  ...['skin', 'morph'].map(f => [f, `/fx/${f}.glb`, null, 0.5]),
  ...['shadow_skin', 'shadow_morph'].map(f => [`${f} moved away`, `/fx/${f}.glb`, null, 0.5, ABOVE]),
];

try {
  await goto('/pair.html', 'window.ready === true');
  await evalJS(`(() => {
    window.live = new Set();
    for (const [name, type] of [['createBuffer', GPUBuffer], ['createTexture', GPUTexture]]) {
      const create = GPUDevice.prototype[name], destroy = type.prototype.destroy;
      GPUDevice.prototype[name] = function (d) { const r = create.call(this, d); r.owner = this; window.live.add(r); return r; };
      type.prototype.destroy = function () { window.live.delete(this); destroy.call(this); };
    }
  })()`);
  for (const [name, model, env, time, extra, shadowed = 0] of CASES) {
    const fixed = model.startsWith('/fx/');
    const result = await evalJS(`(async () => {
      const opened = await open2(${JSON.stringify(model)}, ${JSON.stringify(env)} ?? undefined);
      const setup = v => { const sf = v.sf; ${fixed ? 'sf[3] = 0; sf[4] = 0; sf[5] = 2.8; sf[6] = 0; sf[7] = 0; sf[8] = 0;' : ''}
        sf[12] = 1; ${extra || ''} };
      await shot(setup, ${time});
      const s = await shot(setup, ${time});
      // Pixels that are not the clear colour (a ground plane covers the corners).
      let covered = 0;
      for (let i = 0; i < s.a.length; i += 4)
        if (Math.abs(s.a[i] - 20) + Math.abs(s.a[i + 1] - 23) + Math.abs(s.a[i + 2] - 31) > 18) covered++;
      return { backend: opened.b, draws: [views(a).si[15], views(b).si[15]], covered, ...compare(s.a, s.b) };
    })()`);
    const ok = result.backend === 'webgpu' && result.draws[0] === result.draws[1] && result.covered > 1500 && result.fg >= shadowed
      && result.mae < 0.5 && result.farPct < 1;
    console.log(`${ok ? 'ok' : 'FAIL'}: ${name} ${JSON.stringify(result)}`);
    if (!ok) failed = true;
  }

  const recovered = await evalJS(`(async () => {
    await open2(${JSON.stringify(HELMET)}, ${JSON.stringify(HDR)});
    const setup = v => { v.sf[12] = 1; };
    await shot(setup, 0);
    const before = (await shot(setup, 0)).b, old = b.device;
    old.destroy(); await old.lost;
    for (let i = 0; i < 100 && b.isLost(); i++) await new Promise(r => setTimeout(r, 100));
    await shot(setup, 0);
    const s = await shot(setup, 0);
    const device = b.device, mine = () => [...live].filter(r => r.owner === device).length, held = mine();
    b.dispose();
    return { fresh: device !== old, held, left: mine(), ...compare(before, s.b) };
  })()`);
  const ok = recovered.fresh && recovered.max === 0 && recovered.fg > 1500 && recovered.held > 10 && recovered.left === 0;
  console.log(`${ok ? 'ok' : 'FAIL'}: device loss re-uploads textures and env; dispose frees them ${JSON.stringify(recovered)}`);
  if (!ok) failed = true;

  if (errors.length) { failed = true; console.log('FAIL: console errors', errors.slice(0, 6).join(' | ')); }
  if (!failed) console.log('ALL WEBGPU GLTF CHECKS PASSED');
} catch (e) {
  failed = true;
  console.error(String(e.message || e));
  if (errors.length) console.error('PAGE ERRORS:', errors.slice(0, 8).join(' | '));
} finally { await page.close(); }
process.exit(failed ? 1 : 0);
