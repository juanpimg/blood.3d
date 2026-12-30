// Regressions of the web runtime seen on real pages: batches clobbering each
// other's buffers or the mesh VAO, stale depth after transparents, primitives
// lost with the GL context, unbounded canvas growth and silently dropped
// commands.
//
//   node js/web/test/runtime-bugs-browser-test.mjs [repo]
import path from 'node:path';
import { launch } from './wgpu-harness.mjs';

const ROOT = path.resolve(process.argv[2] || '.');

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0}</style></head><body>
<script type="module">
import { mount } from '/repo/js/web/index.js';
const WASM = '/repo/js/web/dist/cherry3d-web.wasm';
// A new bridge on a new canvas. \`css\` is its style; '' sizes it by attribute only.
window.fresh = async ({ css = 'width:320px;height:180px', backend, attached = true } = {}) => {
  window.bridge?.dispose();
  document.body.innerHTML = '';
  const c = document.createElement('canvas');
  c.width = 320; c.height = 180; c.style.cssText = css;
  if (backend) c.dataset.backend = backend;
  if (attached) document.body.append(c);
  window.canvas = c;
  window.bridge = await mount(c, WASM);
  window.bridge.pause();
  return c;
};
window.arrays = () => { const m = bridge.exports.memory.buffer, s = bridge.state;
  return { sf: new Float32Array(m, s.sf, 12288), si: new Uint32Array(m, s.si, 16384),
    out: new Uint32Array(m, s.out, 1638400), db: new Uint8Array(m, s.db, 26214400) }; };
window.put = (at, values) => { const { db } = arrays();
  new Float32Array(db.buffer, db.byteOffset + at, values.length).set(values); };
// One red horizontal line across the centre and one green 40 px square point.
window.line = () => { put(10485760, [-1, 0.3, 0, 12, 1, 0.3, 0, 0, 1, 0.1, 0.1, 1, 0, 0, 1, 0]); arrays().si[8250] = 1; };
window.point = () => { put(16925760, [-1, 1.2, 0, 40, 40, 0, 0, 2, 0.1, 1, 0.1, 1, 0, 0, 1, 1]); arrays().si[8251] = 1; };
window.text = () => {
  const { si, sf, db } = arrays(), url = '../assets/dejavu_sdf.bin';
  db.set(new TextEncoder().encode(url + '\\0'), 25165568);
  si[8276] = 1536; si[8277] = 1536; si[8278] = 0; si[8279] = url.length + 1;
  sf.set([48, 0, -0.6, 0, 1, 1, 1, 1, 0, 0, 0], 11000);
  db.set(new TextEncoder().encode('cherry'), 23400000);
  si[8252] = 6; si[8256] = 1;
};
window.pixels = () => { const k = new OffscreenCanvas(canvas.width, canvas.height).getContext('2d');
  k.drawImage(canvas, 0, 0); return k.getImageData(0, 0, canvas.width, canvas.height).data; };
window.draw = () => { bridge.frame(0.5); return pixels(); };
window.differ = (a, b) => { let n = 0; for (let i = 0; i < a.length; i += 4)
  if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 6) n++; return n; };
window.lit = a => { let n = 0; for (let i = 0; i < a.length; i += 4)
  if (Math.abs(a[i] - a[0]) + Math.abs(a[i + 1] - a[1]) + Math.abs(a[i + 2] - a[2]) > 12) n++; return n; };
window.ready = true;
</script></body></html>`;

const page = await launch({ '/repo/': ROOT }, { pages: { '/repo/js/web/test/bugs.html': PAGE } });
const { cdp, evalJS, goto, errors, sleep } = page;
let failed = false;
const check = (name, ok, detail) => {
  console.log(`${ok ? 'ok' : 'FAIL'}: ${name} ${JSON.stringify(detail)}`);
  if (!ok) failed = true;
};
const run = async (name, body, ok) => {
  errors.length = 0;
  try {
    const result = await evalJS(`(async () => { ${body} })()`);
    check(name, ok(result) && !errors.length, errors.length ? { ...result, console: errors.slice(0, 3) } : result);
  } catch (e) { check(name, false, String(e.message || e).split('\n')[0]); }
};

try {
  await goto('/repo/js/web/test/bugs.html', 'window.ready === true');

  await run('lines and points keep their own instance data on later frames', `
    await fresh(); const { si } = arrays(); si[6] = 0; line(); point();
    const a = draw(), b = draw();
    return { changed: differ(a, b), lit: lit(b), err: canvas.getContext('webgl2').getError() };`,
    r => r.changed === 0 && r.lit > 1500 && r.err === 0);

  await run('a single mesh is still drawn after a line batch', `
    await fresh(); arrays().si[6] = 1; line();
    const a = draw(), b = draw();
    return { changed: differ(a, b), lit: lit(b), err: canvas.getContext('webgl2').getError() };`,
    r => r.changed === 0 && r.lit > 3000 && r.err === 0);

  await run('a single mesh is still drawn on the second post-processed frame', `
    await fresh(); const { si } = arrays(); si[6] = 1; si[8230] = 8;
    const a = draw(), b = draw();
    return { changed: differ(a, b), lit: lit(b), err: canvas.getContext('webgl2').getError() };`,
    r => r.changed === 0 && r.lit > 3000 && r.err === 0);

  await run('uploading geometry again does not leave the draw without a vertex array', `
    await fresh(); arrays().si[6] = 1;
    const a = draw(); arrays().si[32] = 0; const b = draw();
    return { changed: differ(a, b), lit: lit(b), err: canvas.getContext('webgl2').getError() };`,
    r => r.changed === 0 && r.lit > 3000 && r.err === 0);

  await run('depth is cleared after a frame that ended with transparents', `
    await fresh(); draw(); arrays().sf[3] = 2.4; const moved = draw();
    await fresh(); arrays().sf[3] = 2.4; const clean = draw();
    return { changed: differ(moved, clean), lit: lit(clean) };`,
    r => r.changed === 0 && r.lit > 3000);

  await run('lines, points and text survive a lost context', `
    await fresh(); arrays().si[6] = 1; line(); point(); text();
    draw(); await bridge.whenReady(); const a = draw();
    const lose = canvas.getContext('webgl2').getExtension('WEBGL_lose_context');
    const wait = () => new Promise(r => setTimeout(r, 200));
    lose.loseContext(); await wait(); lose.restoreContext(); await wait();
    draw(); await bridge.whenReady(); draw(); const b = draw();
    return { changed: differ(a, b), lit: lit(a), err: canvas.getContext('webgl2').getError() };`,
    r => r.changed === 0 && r.lit > 3000 && r.err === 0);

  await cdp('Emulation.setDeviceMetricsOverride', { width: 800, height: 600, deviceScaleFactor: 3, mobile: false });
  for (const backend of ['webgl2', 'webgpu']) {
    const option = backend === 'webgpu' ? ", backend: 'webgpu'" : '';
    const size = `{ w: canvas.width, h: canvas.height, css: [canvas.clientWidth, canvas.clientHeight] }`;
    await run(`${backend}: a canvas without CSS size does not grow frame after frame`, `
      await fresh({ css: ''${option} });
      for (let i = 0; i < 6; i++) bridge.frame(i / 60);
      return { ...${size}, backend: bridge.backend || 'webgl2' };`,
      r => r.backend === backend && r.w === 960 && r.h === 540 && r.css[0] === 320 && r.css[1] === 180);

    await run(`${backend}: a detached canvas keeps its size`, `
      await fresh({ attached: false${option} });
      for (let i = 0; i < 6; i++) bridge.frame(i / 60);
      return ${size};`,
      r => r.w === 320 && r.h === 180);

    await run(`${backend}: the backing store is capped keeping the aspect, and the viewport follows`, `
      await fresh({ css: 'width:6000px;height:300px'${option} });
      bridge.frame(0); bridge.frame(0.1);
      const gl = bridge.backend === 'webgpu' ? null : canvas.getContext('webgl2');
      return { ...${size}, viewport: gl ? Array.from(gl.getParameter(gl.VIEWPORT)).slice(2) : null };`,
      r => r.w === 8192 && r.h === 410 && (!r.viewport || (r.viewport[0] === r.w && r.viewport[1] === r.h)));
  }
  await cdp('Emulation.clearDeviceMetricsOverride');
  await sleep(100);

  // The overflow flag of the frame header, forced from the page.
  for (const backend of ['webgl2', 'webgpu']) {
    errors.length = 0;
    const words = await evalJS(`(async () => {
      const real = WebAssembly.instantiate;
      WebAssembly.instantiate = async (...args) => {
        const made = await real(...args), x = { ...made.instance.exports };
        const frame = x.cherry3d_sdk_frame;
        x.cherry3d_sdk_frame = (...a) => { const n = frame(...a);
          new Uint32Array(x.memory.buffer)[(a[6] >>> 2) + 5] = 1; return n; };
        return { instance: { exports: x } };
      };
      try { await fresh(${backend === 'webgpu' ? "{ backend: 'webgpu' }" : ''}); }
      finally { WebAssembly.instantiate = real; }
      for (let i = 0; i < 3; i++) bridge.frame(i / 60);
      return bridge.backend || 'webgl2';
    })()`);
    await sleep(50);
    check(`${backend}: dropped commands are reported once`,
      words === backend && errors.length === 1 && errors[0].includes('dropped'), { backend: words, console: errors.slice(0, 4) });
  }

  if (!failed) console.log('ALL RUNTIME REGRESSION CHECKS PASSED');
} catch (e) {
  failed = true;
  console.error(String(e.message || e));
  if (errors.length) console.error('PAGE ERRORS:', errors.slice(0, 8).join(' | '));
} finally { await page.close(); }
process.exit(failed ? 1 : 0);
