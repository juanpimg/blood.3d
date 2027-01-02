// Every post effect and KHR_materials_* extension stays on WebGPU and matches
// WebGL2; the remaining fallbacks are a canvas already holding another context
// and missing WGSL shader files.
//
//   node js/web/test/wgpu-fallback-browser-test.mjs [repo]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { launch, pairPage } from './wgpu-harness.mjs';

const ROOT = path.resolve(process.argv[2] || '.');
const TMP = process.env.CHERRY3D_TMP || os.tmpdir();
const FX = path.join(TMP, 'c3d-gltf-fixtures');
execFileSync(process.execPath, [path.join(ROOT, 'js/web/test/gltf-browser-test.mjs'), ROOT, '--fixtures-only']);

// The textured fixture with a clearcoat added to every material.
function addPhysical(source, target, key, ext) {
  const glb = fs.readFileSync(source), length = glb.readUInt32LE(12);
  const text = glb.subarray(20, 20 + length).toString();
  const doc = JSON.parse(text.slice(0, text.lastIndexOf("}") + 1));
  for (const m of doc.materials) m.extensions = { [key]: ext };
  doc.extensionsUsed = [key];
  let json = Buffer.from(JSON.stringify(doc));
  json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
  const header = Buffer.from(glb.subarray(0, 20)), rest = glb.subarray(20 + length);
  header.writeUInt32LE(20 + json.length + rest.length, 8);
  header.writeUInt32LE(json.length, 12);
  fs.writeFileSync(target, Buffer.concat([header, json, rest]));
}
addPhysical(path.join(FX, 'texture.glb'), path.join(FX, 'clearcoat.glb'),
  'KHR_materials_clearcoat', { clearcoatFactor: 1 });
addPhysical(path.join(FX, 'texture.glb'), path.join(FX, 'transmission.glb'),
  'KHR_materials_transmission', { transmissionFactor: 0.85 });
addPhysical(path.join(FX, 'texture.glb'), path.join(FX, 'iridescence.glb'),
  'KHR_materials_iridescence', { iridescenceFactor: 1 });
addPhysical(path.join(FX, 'texture.glb'), path.join(FX, 'sheen.glb'),
  'KHR_materials_sheen', { sheenColorFactor: [0.9, 0.3, 0.6] });
addPhysical(path.join(FX, 'texture.glb'), path.join(FX, 'specular.glb'),
  'KHR_materials_specular', { specularFactor: 0.5 });
addPhysical(path.join(FX, 'texture.glb'), path.join(FX, 'unlit.glb'),
  'KHR_materials_unlit', {});

const page = await launch({ '/repo/': ROOT, '/fx/': FX }, { pages: { '/pair.html': pairPage(320, 180) } });
const { evalJS, goto, errors } = page;
let failed = false;
const check = (name, ok, detail) => {
  console.log(`${ok ? 'ok' : 'FAIL'}: ${name} ${JSON.stringify(detail)}`);
  if (!ok) failed = true;
};
// Console warnings seen since the previous call.
const drain = () => errors.splice(0);

try {
  await goto('/pair.html', 'window.ready === true');
  drain();

  // A canvas cannot change context type: each case starts on a fresh element.
  await evalJS(`window.fresh = () => { const c = document.getElementById('gpu'); c.replaceWith(c.cloneNode()); }`);

  for (const material of ['clearcoat', 'transmission', 'iridescence', 'sheen', 'specular', 'unlit']) {
    const cc = await evalJS(`(async () => {
      window.a?.dispose(); window.b?.dispose(); window.a = window.b = null; fresh();
      const opened = await open2('/fx/${material}.glb');
      const setup = v => { v.sf[3] = 0; v.sf[4] = 0; v.sf[5] = 2.8; v.sf[12] = 1; };
      setup(views(a)); a.frame(0); setup(views(b)); b.frame(0);
      setup(views(a)); a.frame(0); const x = grab('gl'); setup(views(b)); b.frame(0); const y = await b.readPixels();
      return { backend: opened.b, ...compare(x, y) };
    })()`);
    const onCc = drain();
    check(`KHR_materials_${material} is drawn natively by WebGPU`,
      cc.backend === 'webgpu' && cc.mae <= 0.5 && cc.farPct <= 0.1 && cc.fg > 500 && onCc.length === 0,
      { ...cc, warnings: onCc });
  }

  const physGi = await evalJS(`(async () => {
    const out = {};
    for (const material of ['clearcoat', 'transmission', 'iridescence', 'sheen', 'specular']) {
      window.a?.dispose(); window.b?.dispose(); window.a = window.b = null; fresh();
      const opened = await open2('/fx/' + material + '.glb');
      const setup = (v, br) => {
        v.br = br;
        v.sf[3] = 0; v.sf[4] = 0; v.sf[5] = 2.8; v.sf[12] = 1;
        v.si[9000] = 1;
        new Float32Array(br.exports.memory.buffer, br.state.df, 131072)
          .set([1.5, 1.2, 2.2, 8.0, 1.0, 0.8, 0.6, 0, 0, -1, 0, 2, 0.8, 0.9, -1, 1], 70000);
        v.si[11050] = 1; v.sf[12020] = 0.6;
      };
      setup(views(a), a); a.frame(0); setup(views(b), b); b.frame(0);
      await new Promise(r => setTimeout(r, 400));
      for (let i = 0; i < 3; i++) {
        setup(views(a), a); a.frame(0); setup(views(b), b); b.frame(0);
      }
      setup(views(a), a); a.frame(0); const x = grab('gl');
      setup(views(b), b); b.frame(0); const y = await b.readPixels();
      out[material] = { backend: opened.b,
        glErr: document.getElementById('gl').getContext('webgl2').getError(),
        ready: [views(a).si[11051], views(b).si[11051]], ...compare(x, y) };
    }
    return out;
  })()`);
  for (const [material, r] of Object.entries(physGi)) {
    const onCc = drain();
    check(`KHR_materials_${material} with GI + punctual lights matches WebGL2/WebGPU`,
      r.backend === 'webgpu' && r.glErr === 0 && r.ready[0] === 1 && r.ready[1] === 1
        && r.mae <= 0.5 && r.farPct <= 0.5 && r.fg > 500 && onCc.length === 0,
      { ...r, warnings: onCc });
  }

  const late = await evalJS(`(async () => {
    window.a.dispose(); window.b.dispose(); window.a = window.b = null; fresh();
    const before = document.getElementById('gpu');
    const opened = await open2();
    await shot(null, 0);
    const state = b.state, exports = b.exports;
    const drew = views(b).out[1] > 8;
    let event = null;
    document.addEventListener('cherry3d:fallback', e => { event = e.detail.reasons; }, { once: true });
    // The complete post chain enabled after WebGPU has drawn stays on WebGPU.
    const post = v => { v.si[8230] = 127; v.si[8231] = 2; v.sf[56] = 1; v.sf[58] = 0.8; v.sf[60] = 0.75; };
    for (let i = 0; i < 4; i++) { post(views(a)); a.frame(0.5); post(views(b)); b.frame(0.5); }
    const after = document.getElementById('gpu');
    post(views(a)); a.frame(0.5); const x = grab('gl'); post(views(b)); b.frame(0.5); const y = await b.readPixels();
    return { first: opened.b, drew, event, backend: b.backend, sameCanvas: after === before && b.canvas === before,
      sameState: b.exports === exports && b.state.si === state.si, words: views(b).out[1], ...compare(x, y) };
  })()`);
  const onEffect = drain();
  check('the whole post chain enabled later stays on WebGPU without falling back',
    late.first === 'webgpu' && late.drew && late.backend === 'webgpu' && late.sameCanvas && late.sameState
      && late.words > 500 && late.mae < 2 && late.fg > 500 && late.event === null
      && onEffect.length === 0, { ...late, warnings: onEffect });

  const prims = await evalJS(`(async () => {
    window.a.dispose(); window.b.dispose(); window.a = window.b = null; fresh();
    const opened = await open2();
    const setup = (v, br) => {
      const f = new Float32Array(br.exports.memory.buffer, br.state.db + 10485760, 16);
      f.set([-1, 0, 0, 12, 1, 0, 0, 0, 1, 0.1, 0.1, 1, 0, 0, 1, 0]);
      v.si[8250] = 1;
    };
    await shot(setup, 0);
    const s = await shot(setup, 0.2);
    return { backend: opened.b, drew: [views(a).si[8255], views(b).si[8255]], ...compare(s.a, s.b) };
  })()`);
  const onPrims = drain();
  check('instanced lines are drawn by WebGPU without falling back',
    prims.backend === 'webgpu' && prims.drew[0] === 1 && prims.drew[1] === 1
      && prims.mae < 0.5 && prims.fg > 100 && onPrims.length === 0,
    { ...prims, warnings: onPrims });

  const lights = await evalJS(`(async () => {
    window.a.dispose(); window.b?.dispose(); window.a = window.b = null; fresh();
    const before = document.getElementById('gpu');
    const opened = await open2();
    let event = null;
    document.addEventListener('cherry3d:fallback', e => { event = e.detail.reasons; }, { once: true });
    const setup = v => {
      v.si[9000] = 1;
      const light = [0.6, 0.4, 1.4, 4.0, 0.8, 0.6, 0.5, 0, 0, 0, 1, 2, 0, 0, 0, 1];
      for (const br of [a, b]) {
        new Float32Array(br.exports.memory.buffer, br.state.df, 131072).set(light, 70000);
      }
    };
    setup(views(b)); b.frame(0.5); const skipped = views(b).out[4];
    await b.whenReady();
    const after = document.getElementById('gpu');
    setup(views(a)); a.frame(0.5); const x = grab('gl');
    setup(views(b)); b.frame(0.5);
    const yp = views(b).out[4] === 0 ? b.readPixels() : null;
    await b.whenReady();
    const y = yp ? await yp : grab('gpu');
    return { first: opened.b, skipped, event, backend: b.backend, sameCanvas: after === before && b.canvas === before,
      ...compare(x, y) };
  })()`);
  const onLights = drain();
  check('punctual lights are drawn natively by WebGPU and match WebGL2',
    lights.first === 'webgpu' && lights.skipped === 0 && lights.backend === 'webgpu' && lights.sameCanvas
      && lights.mae < 0.6 && lights.fg > 500 && lights.event === null && onLights.length === 0,
    { ...lights, warnings: onLights });

  const taken = await evalJS(`(async () => {
    window.a.dispose(); window.b?.dispose(); window.a = window.b = null; fresh();
    document.getElementById('gpu').getContext('webgl2');
    await open2();
    b.frame(0);
    await b.whenReady();
    b.frame(0);
    const draws = views(b).si[15];
    b.dispose();
    return { backend: b.backend, draws };
  })()`);
  const onTaken = drain();
  check('a canvas that already holds a GL context is drawn with WebGL2',
    taken.backend === 'webgl2' && taken.draws === 3 && onTaken.length === 1 && onTaken[0].includes('other contexts'),
    { ...taken, warnings: onTaken });

  const missing = await evalJS(`(async () => {
    window.a.dispose(); window.b?.dispose(); window.a = window.b = null; fresh();
    const real = window.fetch;
    window.fetch = (url, ...rest) => String(url).endsWith('.wgsl')
      ? Promise.resolve(new Response('', { status: 404 })) : real(url, ...rest);
    try { await open2(); } finally { window.fetch = real; }
    b.frame(0);
    const draws = views(b).si[15];
    b.dispose();
    return { backend: b.backend || 'webgl2', draws };
  })()`);
  const onMissing = drain();
  check('without its shader files WebGPU falls back to WebGL2, with a warning',
    missing.backend === 'webgl2' && missing.draws === 3 && onMissing.length === 1 && onMissing[0].includes('.wgsl'),
    { ...missing, warnings: onMissing });

  if (!failed) console.log('ALL WEBGPU FALLBACK CHECKS PASSED');
} catch (e) {
  failed = true;
  console.error(String(e.message || e));
  if (errors.length) console.error('PAGE ERRORS:', errors.slice(0, 8).join(' | '));
} finally { await page.close(); }
process.exit(failed ? 1 : 0);
