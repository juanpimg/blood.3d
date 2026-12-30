// Lifecycle checks for the on-demand load pipeline: repeated loads in one
// document, dispose between mounts, and cancelling a load by navigating away
// mid-decode. Verifies that no worker or page error is left behind and that the
// final frame is unchanged.
//
// Usage: node load-lifecycle-browser-test.mjs <repo root> <assets dir>
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';

const REPO = path.resolve(process.argv[2] || '.');
const ASSETS = path.resolve(process.argv[3] || '.');
const MODEL = 'CarConcept-Draco-KTX2.glb';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary' };
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><script>
window.active = 0; window.created = 0; window.terminated = 0;
const W = window.Worker;
window.Worker = class extends W {
  constructor(...a) { super(...a); window.active++; window.created++ }
  terminate() { window.terminated++; window.active--; return super.terminate() }
};
</script></head><body><canvas width="512" height="512"></canvas>
<script type="module">
import { mount } from '/js/web/index.js';
const c = document.querySelector('canvas');
window.load = async () => {
  const b = await mount(c, '/js/web/dist/cherry3d-web.wasm', '/assets/${MODEL}');
  b.pause(); b.frame(0);
  const gl = c.getContext('webgl2');
  const px = new Uint8Array(512 * 512 * 4);
  gl.readPixels(0, 0, 512, 512, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', px));
  const hash = Array.from(h.subarray(0, 8), v => v.toString(16).padStart(2, '0')).join('');
  window.bridge = b;
  return hash;
};
window.start = () => { window.pending = mount(c, '/js/web/dist/cherry3d-web.wasm',
  '/assets/${MODEL}').catch(() => {}); };
window.ready = true;
</script></body></html>`;

const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  if (url === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
    res.end(PAGE);
    return;
  }
  const roots = { '/js/': path.join(REPO, 'js'), '/assets/': ASSETS };
  const prefix = Object.keys(roots).find(k => url.startsWith(k));
  const file = prefix && path.join(roots[prefix], url.slice(prefix.length));
  if (!file || !file.startsWith(roots[prefix]) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); res.end('not found'); return;
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
    'Content-Length': fs.statSync(file).size, 'Cache-Control': 'max-age=86400' });
  fs.createReadStream(file).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const freePort = () => new Promise(r => {
  const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); });
});
const port = await freePort();
const dir = fs.mkdtempSync(path.join(process.env.TMPDIR || '/home/jp/.cache/c3d-wt/tmp', 'life-'));
const chrome = spawn('google-chrome-stable', ['--headless=new', '--use-angle=gl', '--no-sandbox',
  '--disable-dev-shm-usage', '--window-size=700,700', `--remote-debugging-port=${port}`,
  `--user-data-dir=${dir}/profile`, 'about:blank'],
  { stdio: 'ignore', env: { ...process.env, MESA_SHADER_CACHE_DIR: `${dir}/mesa`, TMPDIR: dir } });
const exited = new Promise(r => chrome.once('exit', r));
let target = null;
for (let i = 0; i < 100 && !target; i++) {
  try { target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === 'page'); } catch {}
  if (!target) await sleep(100);
}
if (!target) throw new Error('Chrome CDP did not start');
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let seq = 0; const pending = new Map(), errors = [];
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
let n = 0;
const open = async () => {
  await cdp('Page.navigate', { url: `${base}/index.html?n=${++n}` });
  for (let i = 0; i < 200; i++) {
    if (await evalJS(`location.search === '?n=${n}' && window.ready === true`).catch(() => false)) return;
    await sleep(25);
  }
  throw new Error('page not ready');
};
const settle = async () => {
  for (let i = 0; i < 40; i++) {
    if (await evalJS('window.active') === 0) return;
    await sleep(10);
  }
  throw new Error(`workers left behind: ${await evalJS('window.active')}`);
};
try {
  await open();
  const hashes = [];
  for (let i = 0; i < 3; i++) {
    hashes.push(await evalJS('window.load()'));
    await evalJS('window.bridge.dispose(); window.bridge = null');
    await settle();
  }
  if (new Set(hashes).size !== 1) throw new Error(`unstable hashes: ${hashes}`);
  console.log('ok: three repeated loads + dispose with identical frame', hashes[0]);
  // Cancel by navigating away while codecs are in flight.
  await evalJS('window.start()');
  await sleep(20);
  await cdp('Page.navigate', { url: 'about:blank' });
  await sleep(100);
  await open();
  const after = await evalJS('window.load()');
  await settle();
  if (after !== hashes[0]) throw new Error(`hash changed after cancel: ${after}`);
  if (errors.length) throw new Error(`uncaught errors: ${errors.join(' | ')}`);
  console.log('ok: cancel mid-load leaves no workers or page errors, next load identical');
} finally {
  try { ws.close(); } catch {}
  chrome.kill('SIGTERM');
  await Promise.race([exited, sleep(3000).then(() => chrome.kill('SIGKILL'))]);
  await exited;
  server.close();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
