// GLB loading pipeline in headless Chrome: KTX2 and Draco decode off the main
// thread, GPU format choice, images and error codes. Assets are synthesized
// here, so nothing with a licence of its own has to be committed.
// Usage: node load-browser-test.mjs <repo root>   (after bash js/web/build.sh)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';

const ROOT = path.resolve(process.argv[2] || '.');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm' };

const PAGE = `<!doctype html><html><head><meta charset="utf-8">
<style>canvas{width:256px;height:256px;display:block}</style><script>
// Codec modules instantiated by the main thread (workers have their own globals).
window.mainCodecs = 0; window.formats = [];
const instantiate = WebAssembly.instantiate;
WebAssembly.instantiate = async (src, imports) => {
  const r = await instantiate(src, imports);
  if ((r.instance || r).exports.c3d_decode) window.mainCodecs++;
  return r;
};
const G = WebGL2RenderingContext.prototype, upload = G.compressedTexImage2D;
G.compressedTexImage2D = function (...a) { window.formats.push(a[2]); return upload.apply(this, a); };
</script></head><body><canvas width="256" height="256"></canvas>
<script type="module">
import { mount } from '/js/web/index.js';
const WASM = '/js/web/dist/cherry3d-web.wasm';
const canvas = document.querySelector('canvas');
const bytes = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};
const u32 = (...v) => new Uint8Array(new Uint32Array(v).buffer);
const pad = (b, fill = 0) => bytes(b, new Uint8Array((4 - b.length % 4) % 4).fill(fill));
const glb = (doc, views) => {
  const bin = bytes(...views.map(v => pad(v)));
  let at = 0;
  doc.bufferViews = views.map(v => { const r = { buffer: 0, byteOffset: at, byteLength: v.length }; at += pad(v).length; return r; });
  doc.buffers = [{ byteLength: bin.length }];
  doc.asset = { version: '2.0' };
  const json = pad(new TextEncoder().encode(JSON.stringify(doc)), 32);
  return bytes(u32(0x46546C67, 2, 28 + json.length + bin.length, json.length, 0x4E4F534A), json,
    u32(bin.length, 0x004E4942), bin);
};
// A 4x4 UASTC KTX2 image made of one block repeating 'fill' after byte 'first'.
window.ktx = (first, fill) => {
  const b = new Uint8Array(168), v = new DataView(b.buffer);
  b.set([0xAB, 0x4B, 0x54, 0x58, 0x20, 0x32, 0x30, 0xBB, 0x0D, 0x0A, 0x1A, 0x0A]);
  [0, 1, 4, 4, 0, 0, 1, 1, 0].forEach((x, i) => v.setUint32(12 + 4 * i, x, true));
  v.setUint32(48, 104, true); v.setUint32(52, 44, true);
  v.setUint32(80, 152, true); v.setUint32(88, 16, true); v.setUint32(96, 16, true);
  [44, 0, 2 | (40 << 16), 166 | (1 << 8) | (2 << 16), 3 | (3 << 8), 16, 0, 127 << 16, 0, 0, 0xFFFFFFFF]
    .forEach((x, i) => v.setUint32(104 + 4 * i, x >>> 0, true));
  b.fill(fill, 152); b[152] = first;
  return b;
};
const quad = [new Uint8Array(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]).buffer),
  new Uint8Array(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]).buffer),
  new Uint8Array(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]).buffer),
  new Uint8Array(new Uint16Array([0, 1, 2, 0, 2, 3]).buffer)];
const unlit = (pbr) => [{ doubleSided: true, pbrMetallicRoughness: pbr, extensions: { KHR_materials_unlit: {} } }];
// A textured unlit quad; 'image' is the glTF image object for view 4.
window.textured = (image, source) => {
  const ktx2 = image.mimeType === 'image/ktx2';
  return glb({
    scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
    materials: unlit({ baseColorTexture: { index: 0 } }),
    textures: [ktx2 ? { extensions: { KHR_texture_basisu: { source: 0 } } } : { source: 0 }],
    images: [image], extensionsUsed: ['KHR_materials_unlit', ...(ktx2 ? ['KHR_texture_basisu'] : [])],
    accessors: [{ bufferView: 0, componentType: 5126, count: 4, type: 'VEC3', min: [-1, -1, 0], max: [1, 1, 0] },
      { bufferView: 1, componentType: 5126, count: 4, type: 'VEC3' },
      { bufferView: 2, componentType: 5126, count: 4, type: 'VEC2' },
      { bufferView: 3, componentType: 5123, count: 6, type: 'SCALAR' }],
  }, source ? [...quad, source] : quad);
};
// cube_att.obj.sequential.cl3.2.2.drc from Draco 1.5.9 testdata (Apache-2.0).
window.CUBE = 'CUBE_BASE64';
window.draco = stream => glb({
  scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0,
    extensions: { KHR_draco_mesh_compression: { bufferView: 0, attributes: { POSITION: 0 } } } }] }],
  materials: unlit({ baseColorFactor: [1, 0, 0, 1] }),
  extensionsUsed: ['KHR_materials_unlit', 'KHR_draco_mesh_compression'],
  accessors: [{ componentType: 5126, count: 24, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 1] },
    { componentType: 5123, count: 36, type: 'SCALAR' }],
}, [stream]);
let bridge;
window.open1 = async data => {
  bridge?.dispose(); bridge = null;
  window.mainCodecs = 0; window.formats = [];
  const url = URL.createObjectURL(new Blob([data]));
  try {
    bridge = await mount(canvas, WASM, url);
    bridge.pause(); bridge.frame(0);
    const gl = canvas.getContext('webgl2'), px = new Uint8Array(4);
    gl.readPixels(128, 128, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const s = gl.getSupportedExtensions();
    return { px: Array.from(px), mainCodecs: window.mainCodecs, formats: window.formats, err: gl.getError(),
      emulated: /Linux/.test(navigator.platform) && !/Android/.test(navigator.userAgent)
        && s.includes('WEBGL_compressed_texture_astc') && s.includes('EXT_texture_compression_bptc') };
  } catch (e) { return { error: String(e.message || e) }; }
  finally { URL.revokeObjectURL(url); }
};
window.ready = true;
</script></body></html>`;

const CUBE = 'RFJBQ08CAgEAAAAMGAEAAQIAAwEEBQYEBwUICQoICwkMDQ4MDg8QERIQEhMUFRYUFhcBAwAJAwAAAwkCAAEBCQMAAgICAwABAQEBA5EjHQ9VDQ+jA6dCc5hoeARwu8H/QqoAAAAA//8PAAABAQEBA1UVVRVZFQxU7vMvAMaPQGswR4UAAAAA/w8AAAADAQANAwEwIwEIAQgGAAjxc2+AAACAgP8DIPB/AAD/BwAAgAAA/P//AP8PAAD/BwAAAAAAAAAAAAAAAAAAAACAPxQAAAAAAAAAAAAAgD8MDA==';
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  if (url === '/') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(PAGE.replace('CUBE_BASE64', CUBE)); return; }
  const file = path.join(ROOT, url);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); res.end('not found'); return;
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
const freePort = () => new Promise(r => {
  const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); });
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
await new Promise(r => server.listen(0, '127.0.0.1', r));
const cdpPort = await freePort();
const tmp = process.env.CHERRY3D_TMP || os.tmpdir();
fs.mkdirSync(tmp, { recursive: true });
const profile = fs.mkdtempSync(path.join(tmp, 'chrome-load-'));
const chrome = spawn('google-chrome-stable', ['--headless=new', '--use-angle=gl', '--no-sandbox',
  '--disable-dev-shm-usage', `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${profile}`, 'about:blank'],
  { stdio: 'ignore' });
const exited = new Promise(r => chrome.once('exit', r));
let ws, failed = 0;
const errors = [];
const close = async () => {
  try { ws?.close(); } catch {}
  chrome.kill('SIGTERM');
  await Promise.race([exited, sleep(3000).then(() => chrome.kill('SIGKILL'))]);
  server.close();
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
};
const check = (ok, name, detail) => {
  console.log(`${ok ? 'ok' : 'FAIL'}: ${name}${ok ? '' : ' ' + JSON.stringify(detail)}`);
  if (!ok) failed++;
};
try {
  let target = null;
  for (let i = 0; i < 100 && !target; i++) {
    try { target = (await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json()).find(t => t.type === 'page'); } catch {}
    if (!target) await sleep(100);
  }
  if (!target) throw new Error('Chrome CDP did not start');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let seq = 0;
  const pending = new Map();
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { r, j } = pending.get(m.id); pending.delete(m.id);
      m.error ? j(new Error(JSON.stringify(m.error))) : r(m.result);
    } else if (m.method === 'Runtime.exceptionThrown') {
      errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    }
  };
  const cdp = (method, params = {}) => new Promise((r, j) => {
    const id = ++seq; pending.set(id, { r, j }); ws.send(JSON.stringify({ id, method, params }));
  });
  const evalJS = async expression => {
    const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  await cdp('Page.enable'); await cdp('Runtime.enable');
  await cdp('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/` });
  for (let i = 0; i < 100 && !(await evalJS('window.ready === true').catch(() => false)); i++) await sleep(100);

  const view = (first, fill) => `textured({ bufferView: 4, mimeType: 'image/ktx2' }, ktx(${first}, ${fill}))`;
  const open = expr => evalJS(`window.open1(${expr})`);

  const green = await open(view(27, 0x40));
  check(!green.error && green.px[1] > 200 && green.px[0] < 80 && green.err === 0, 'KTX2 texture renders', green);
  check(green.mainCodecs === 0, 'KTX2 transcodes off the main thread', green);
  check(green.formats?.length > 0 && !(green.emulated && green.formats.some(f => f === 37808 || f === 37840)),
    'no ASTC upload where Mesa only emulates it', green);
  // Same byte layout, other texels: a cache keyed by offset would repeat green.
  const orange = await open(view(7, 0x80));
  check(!orange.error && orange.px[0] > orange.px[1] + 80, 'another GLB with the same layout gets its own texels', orange);
  // A data: URI image is not pre-transcoded; the main-thread path still serves it.
  const uri = await open(`textured({ uri: 'data:image/ktx2;base64,' + btoa(String.fromCharCode(...ktx(27, 0x40))), mimeType: 'image/ktx2' })`);
  check(!uri.error && uri.px[1] > 200 && uri.px[0] < 80, 'data URI KTX2 falls back to the main thread', uri);

  const cube = await open(`draco(Uint8Array.from(atob(CUBE), c => c.charCodeAt(0)))`);
  check(!cube.error && cube.px[0] > 200 && cube.px[1] < 40, 'Draco mesh renders', cube);
  check(cube.mainCodecs === 0, 'Draco decodes off the main thread', cube);

  const badKtx = await open(`textured({ bufferView: 4, mimeType: 'image/ktx2' }, (b => (b.fill(255, 20, 152), b))(ktx(27, 64)))`);
  check(badKtx.error?.includes('C3D-0082'), 'corrupt KTX2 reports C3D-0082', badKtx);
  const badDraco = await open(`draco(new Uint8Array(200).fill(7))`);
  check(badDraco.error?.includes('C3D-0081'), 'corrupt Draco reports C3D-0081', badDraco);
  const cut = await open(`${view(27, 64)}.subarray(0, 400)`);
  check(cut.error?.includes('C3D-0040'), 'truncated GLB reports C3D-0040', cut);
  const again = await open(view(27, 0x40));
  check(!again.error && again.px[1] > 200, 'loading still works after the failures', again);

  check(errors.length === 0, 'no uncaught page errors', errors.slice(0, 3));
} catch (e) {
  console.error('FAIL:', e.message, errors.slice(0, 5).join(' | '));
  failed++;
}
await close();
process.exit(failed ? 1 : 0);
