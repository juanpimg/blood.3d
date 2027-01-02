// Pixel tests of the WebGPU backend of the web runtime against its WebGL2
// output: same wasm, same Blood scene, two canvases.
//
//   node js/web/test/wgpu-browser-test.mjs [repo]
import fs from 'node:fs';
import path from 'node:path';
import { launch, PAIR_PAGE, CROWD_SETUP } from './wgpu-harness.mjs';

const ROOT = path.resolve(process.argv[2] || '.');
const page = await launch({ '/repo/': ROOT }, { pages: { '/pair.html': PAIR_PAGE } });
const { evalJS, goto, errors } = page;
let failed = false;
const check = (ok, name, data) => {
  console.log(`${ok ? 'ok' : 'FAIL'}: ${name} ${JSON.stringify(data)}`);
  if (!ok) { failed = true; throw new Error(name); }
};

try {
  // The shaders are fetched by the WebGPU bridge, so WebGL2 pages do not pay for them.
  const wasm = fs.readFileSync(path.join(ROOT, 'js/web/dist/cherry3d-web.wasm'));
  check(!wasm.includes('@vertex') && !wasm.includes('@fragment'), 'the wasm carries no WGSL', { bytes: wasm.length });
  await goto('/pair.html', 'window.ready === true');
  // Live GPU buffers and textures, to prove that dispose releases all of them.
  await evalJS(`(() => {
    window.live = new Set();
    window.layouts = [];
    for (const [name, type] of [['createBuffer', GPUBuffer], ['createTexture', GPUTexture]]) {
      const create = GPUDevice.prototype[name], destroy = type.prototype.destroy;
      GPUDevice.prototype[name] = function (d) { const r = create.call(this, d); r.owner = this; window.live.add(r); return r; };
      type.prototype.destroy = function () { window.live.delete(this); destroy.call(this); };
    }
    const cbl = GPUDevice.prototype.createBindGroupLayout;
    GPUDevice.prototype.createBindGroupLayout = function (d) {
      window.layouts.push((d.entries || []).map(e => e.binding).sort((a, b) => a - b).join(','));
      return cbl.call(this, d);
    };
  })()`);
  const opened = await evalJS('window.open2()');
  check(opened.a === 'webgl2' && opened.b === 'webgpu' && !!opened.adapter, 'webgl2 by default, webgpu on request', opened);
  const layouts = await evalJS('window.layouts');
  check(layouts.includes('0,1') && layouts.includes('0,6'),
    'flat mesh variant uses its own two-binding layouts', layouts);

  // Opaque meshes: rotating cube and floor with directional + ambient light.
  const opaque = await evalJS(`(async () => {
    const s = await shot(v => { v.si[577] = 0; }, 1.5);
    return { ...compare(s.a, s.b), draws: [views(a).si[15], views(b).si[15]] };
  })()`);
  check(opaque.draws[1] === 2 && opaque.fg > 2000 && opaque.mae < 0.25 && opaque.farPct < 0.5,
    'opaque meshes match webgl2', opaque);

  // Three overlapping transparent spheres and a box added out of depth order:
  // only back-to-front blending reproduces the WebGL2 composition.
  await evalJS(`window.glass = v => {
    v.sf[3] = 0; v.sf[4] = 0;
    v.si[7] = 5; v.sf.set([1, 0.15, 0.1, 0.5], 64 + 3 * 4); v.sf.set([0.1, 1, 0.2, 0.5], 64 + 4 * 4);
    v.si[6] = 6; v.si[577] = 1;
    for (const [id, geometry, material, z] of [[3, 1, 3, 0.9], [4, 1, 4, 1.9], [5, 0, 4, 0.2]]) {
      v.si.set([geometry, material], 320 + id * 2); v.si[576 + id] = 1;
      v.sf.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0.6, z, 1], 192 + id * 16);
    }
  }`);
  const blend = await evalJS(`(async () => {
    const s = await shot(glass, 1.5);
    return { ...compare(s.a, s.b), draws: views(b).si[15], centre: [px(s.a, 160, 90, 320), px(s.b, 160, 90, 320)] };
  })()`);
  check(blend.draws === 6 && blend.mae < 0.25 && blend.farPct < 0.5, 'sorted transparency matches webgl2', blend);

  // Pointer input reaches Blood through the WebGPU bridge too.
  const box = await evalJS(`(() => { const r = document.getElementById('gpu').getBoundingClientRect(); return [r.x, r.y]; })()`);
  const mouse = (type, x, y, extra = {}) => page.cdp('Input.dispatchMouseEvent',
    { type, x: box[0] + x, y: box[1] + y, button: 'left', clickCount: 1, buttons: type === 'mouseReleased' ? 0 : 1, ...extra });
  await mouse('mousePressed', 100, 90);
  await mouse('mouseMoved', 160, 70);
  await mouse('mouseReleased', 160, 70);
  const orbit = await evalJS(`(() => { const before = views(b).sf[3]; b.frame(1.5); return [before, views(b).sf[3]]; })()`);
  check(Math.abs(orbit[1] - orbit[0]) > 0.01, 'orbit drag on the webgpu canvas', orbit);

  // devicePixelRatio change and CSS resize on both backends.
  await page.cdp('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 2, mobile: false });
  await evalJS(`for (const id of ['gl', 'gpu']) Object.assign(document.getElementById(id).style, { width: '400px', height: '240px' })`);
  await evalJS('window.same = v => { v.sf[3] = 0.55; v.sf[4] = 0.3; v.si[6] = 3; v.sf[5] = 4.5; }');
  const resized = await evalJS(`(async () => {
    await shot(same, 1.5);
    const s = await shot(same, 1.5), w = id => document.getElementById(id).width;
    return { ...compare(s.a, s.b), widths: [w('gl'), w('gpu')], si: [views(b).si[3], views(b).si[4]], dpr: devicePixelRatio };
  })()`);
  check(resized.widths[0] === 800 && resized.widths[1] === 800 && resized.w === 800 * 480 && resized.mae < 0.25,
    'resize with devicePixelRatio 2', resized);

  // Device loss: the bridge gets a new device and Blood re-sends everything.
  const recovered = await evalJS(`(async () => {
    const before = (await shot(same, 1.5)).b, old = b.device;
    old.destroy();
    await old.lost;
    const during = { lost: b.isLost(), words: b.frame(1.5) };
    for (let i = 0; i < 100 && b.isLost(); i++) await new Promise(r => setTimeout(r, 100));
    const s = await shot(same, 1.5);
    return { during, lost: b.isLost(), fresh: b.device !== old, ...compare(before, s.b) };
  })()`);
  check(recovered.during.lost && recovered.during.words === 0 && !recovered.lost && recovered.fresh
    && recovered.max === 0 && recovered.fg > 2000, 'device lost and recovered', recovered);

  // The mesh store on both backends: instanced, order preserving and exact
  // against the per-mesh path of the same backend.
  await page.cdp('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });
  await evalJS(`for (const id of ['gl', 'gpu']) Object.assign(document.getElementById(id).style, { width: '320px', height: '180px' })`);
  await evalJS(CROWD_SETUP);
  const crowded = (n, flags, times = [0, 0]) => evalJS(`(async () => {
    await open2();
    let s;
    for (const t of ${JSON.stringify(times)}) s = await shot(crowd(${n}, ${flags}), t);
    window.last = s;
    return { ...compare(s.a, s.b), draws: [views(a).si[15], views(b).si[15]],
      visible: [views(a).si[8295], views(b).si[8295]] };
  })()`);
  for (const [name, flags] of [['opaque', 0], ['transparent', 4], ['coplanar', 16], ['moving', 1 | 4]]) {
    const perMesh = await crowded(100, flags | 2);
    await evalJS('window.classic = window.last');
    const store = await crowded(100, flags);
    const exact = await evalJS(`compare(classic.b, last.b).max`);
    check(exact === 0 && perMesh.fg > 2000 && store.draws[0] === store.draws[1] && store.fg > 2000 && store.mae < 0.25 && store.farPct < 0.5,
      `store on webgpu matches its per-mesh draws and webgl2 (${name})`, { exact, ...store });
  }
  for (const n of [400, 10000, 50000]) {
    const many = await crowded(n, 0);
    check(many.draws[1] === 2 && many.visible[1] === many.visible[0] && many.visible[1] > n / 4
      && many.fg > 3000 && many.mae < 0.25 && many.farPct < 0.5, `${n} stored meshes match webgl2`, many);
  }

  const disposed = await evalJS(`(async () => {
    const device = b.device, mine = () => [...live].filter(r => r.owner === device).length, before = mine();
    b.resume(); b.dispose();
    const frames = views(b).si[2];
    await device.lost;
    await new Promise(r => setTimeout(r, 300));
    return { before, after: mine(), ran: views(b).si[2] - frames, words: b.frame(1.5), same: b.device === device };
  })()`);
  check(disposed.before > 3 && disposed.after === 0 && disposed.ran === 0 && disposed.words === 0 && disposed.same,
    'dispose releases every GPU resource', disposed);

  if (errors.length) check(false, 'no console errors', errors.slice(0, 5));
  console.log('ALL WEBGPU CHECKS PASSED');
} catch (e) {
  failed = true;
  console.error(String(e.message || e));
  if (errors.length) console.error('PAGE ERRORS:', errors.slice(0, 8).join(' | '));
} finally { await page.close(); }
process.exit(failed ? 1 : 0);
