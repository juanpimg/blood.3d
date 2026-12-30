// Shared headless Chrome + CDP plumbing for the WebGPU tests and benchmarks of
// the web runtime. No npm dependencies (Node 24 WebSocket and fetch).
//
// WebGPU needs a real adapter. On hybrid laptops the integrated GPU loses the
// device when presenting headless, so the PRIME offload variables are set (they
// are ignored elsewhere). Headless Chrome also restarts its GPU process once on
// the first Vulkan initialisation, losing every WebGL context, so `launch`
// warms it up before handing out the page; and it cannot composite a Vulkan
// WebGPU canvas, so pixels are read back from the texture, not from the canvas.
// The profile is always a fresh directory.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import os from 'node:os';
import { spawn } from 'node:child_process';

export const CHROME_FLAGS = ['--headless=new', '--use-angle=gl', '--enable-unsafe-webgpu',
  '--enable-features=Vulkan', '--ignore-gpu-blocklist', '--no-sandbox', '--disable-dev-shm-usage',
  '--window-size=1400,1000'];

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm',
  '.json': 'application/json', '.css': 'text/css' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const freePort = () => new Promise(r => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); });
});

/** Serves `roots` (URL prefix -> directory) and returns a CDP-driven page.
 *  `env.CHERRY3D_TMP` selects where the throwaway profile is created. */
export async function launch(roots, { pages = {}, flags = [] } = {}) {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    if (url === '/warmup') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(''); return; }
    if (pages[url]) { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(pages[url]); return; }
    const prefix = Object.keys(roots).filter(k => url.startsWith(k)).sort((a, b) => b.length - a.length)[0];
    const root = prefix && path.resolve(roots[prefix]);
    const file = root && path.join(root, url.slice(prefix.length));
    if (!file || !file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404); res.end('not found'); return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port, cdpPort = await freePort();
  const tmp = process.env.CHERRY3D_TMP || os.tmpdir();
  fs.mkdirSync(tmp, { recursive: true });
  const profile = fs.mkdtempSync(path.join(tmp, 'chrome-wgpu-'));
  const chrome = spawn('google-chrome-stable',
    [...CHROME_FLAGS, ...flags, `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${profile}`, 'about:blank'],
    { stdio: 'ignore', env: { ...process.env, DRI_PRIME: '1', __NV_PRIME_RENDER_OFFLOAD: '1' } });
  const exited = new Promise(r => chrome.once('exit', r));
  let ws;
  const close = async () => {
    try { ws?.close(); } catch {}
    chrome.kill('SIGTERM');
    await Promise.race([exited, sleep(3000).then(() => chrome.kill('SIGKILL'))]);
    server.close();
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  };
  try {
    let target = null;
    for (let i = 0; i < 100 && !target; i++) {
      try { target = (await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json()).find(t => t.type === 'page'); }
      catch {}
      if (!target) await sleep(100);
    }
    if (!target) throw new Error('Chrome CDP did not start');
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    let seq = 0;
    const pending = new Map(), errors = [];
    ws.onmessage = ev => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) {
        const { r, j } = pending.get(m.id);
        pending.delete(m.id);
        m.error ? j(new Error(JSON.stringify(m.error))) : r(m.result);
      } else if (m.method === 'Runtime.exceptionThrown') {
        errors.push(m.params.exceptionDetails.text + ' ' + (m.params.exceptionDetails.exception?.description || ''));
      } else if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) {
        errors.push(m.params.args.map(a => a.value || a.description).join(' '));
      }
    };
    const cdp = (method, params = {}) => new Promise((r, j) => {
      const id = ++seq;
      pending.set(id, { r, j });
      ws.send(JSON.stringify({ id, method, params }));
    });
    const evalJS = async expression => {
      const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    await cdp('Page.enable');
    await cdp('Runtime.enable');
    await cdp('Page.navigate', { url: `http://127.0.0.1:${port}/warmup` });
    await sleep(300);
    await evalJS(`(async () => { for (let i = 0; i < 2; i++) {
      if (await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' })) break;
      await new Promise(r => setTimeout(r, 1000)); } })()`);
    errors.length = 0;
    const goto = async (url, ready) => {
      await cdp('Page.navigate', { url: `http://127.0.0.1:${port}${url}` });
      for (let i = 0; i < 100; i++) {
        try { if (await evalJS(ready)) return; } catch {}
        await sleep(100);
      }
      throw new Error(`page did not become ready: ${url} ${errors.join(' | ')}`);
    };
    return { cdp, evalJS, goto, errors, close, sleep };
  } catch (e) { await close(); throw e; }
}

/** Page script: `crowd(n, flags)` asks a bridge for Blood's stress scene of
 *  `n` boxes and spheres in the mesh store (`crowd.blood`; flags: 1 move,
 *  2 classic per-mesh state, 4 transparent, 16 overlapping). The scene is built
 *  once per bridge, so open a new pair for another size. */
export const CROWD_SETUP = `window.crowd = (n, flags = 0) => v => {
  v.sf[3] = 0.6; v.sf[4] = 0.55; v.sf[5] = Math.ceil(Math.sqrt(n)) * 0.9; v.sf[6] = 0; v.sf[7] = 0; v.sf[8] = 0; v.sf[11] = 1000;
  if (v.si[8297] !== n) v.si[6] = 0; // no demo meshes
  v.si[800] = 0xFFFFFFFF; // no demo animation
  v.si[8293] = n; v.si[8294] = flags;
};`;

/** Page with one canvas per backend and pixel helpers shared by the tests.
 *  `open2` disposes the previous pair before mounting a new one. */
export const pairPage = (width, height) => `<!doctype html><html><head><meta charset="utf-8">
<style>html,body{margin:0}canvas{width:${width}px;height:${height}px;display:inline-block}</style></head><body>
<canvas id="gl" width="${width}" height="${height}"></canvas><canvas id="gpu" width="${width}" height="${height}" data-backend="webgpu"></canvas>
<script type="module">
import { mount } from '/repo/js/web/index.js';
const WASM = '/repo/js/web/dist/cherry3d-web.wasm';
window.open2 = async (gltf, env) => {
  window.a?.dispose(); window.b?.dispose();
  window.a = await mount(document.getElementById('gl'), WASM, gltf, env); window.a.pause();
  window.b = await mount(document.getElementById('gpu'), WASM, gltf, env); window.b.pause();
  return { a: window.a.backend || 'webgl2', b: window.b.backend || 'webgl2', adapter: window.b.adapter || null };
};
window.views = br => { const m = br.exports.memory.buffer, s = br.state;
  return { sf: new Float32Array(m, s.sf, 12288), si: new Uint32Array(m, s.si, 16384),
    out: new Uint32Array(m, s.out, 262144) }; };
// Both reads run in the same task as the frame: a WebGPU texture expires on yield.
window.grab = id => { const c = document.getElementById(id), k = new OffscreenCanvas(c.width, c.height).getContext('2d');
  k.drawImage(c, 0, 0); return k.getImageData(0, 0, c.width, c.height).data; };
window.shot = async (setup, time) => {
  setup?.(window.views(window.a), window.a); window.a.frame(time);
  const a = window.grab('gl');
  setup?.(window.views(window.b), window.b); window.b.frame(time);
  const b = await (window.b.readPixels ? window.b.readPixels() : window.grab('gpu'));
  return { a, b };
};
window.compare = (a, b) => {
  let sum = 0, max = 0, far = 0, fg = 0;
  for (let i = 0; i < a.length; i += 4) {
    let d = 0;
    for (let k = 0; k < 3; k++) { const x = Math.abs(a[i + k] - b[i + k]); sum += x; d = Math.max(d, x); }
    max = Math.max(max, d); if (d > 2) far++;
    if (Math.abs(a[i] - a[0]) + Math.abs(a[i + 1] - a[1]) + Math.abs(a[i + 2] - a[2]) > 12) fg++;
  }
  const n = a.length / 4;
  return { w: n, mae: +(sum / (n * 3)).toFixed(4), max, farPct: +(100 * far / n).toFixed(3), fg };
};
window.px = (buf, x, y, w) => Array.from(buf.slice((y * w + x) * 4, (y * w + x) * 4 + 3));
window.ready = true;
</script></body></html>`;
export const PAIR_PAGE = pairPage(320, 180);
