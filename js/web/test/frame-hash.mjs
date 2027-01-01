// Headless Chrome: command-stream hash, pixel digest and frame timing of the
// demo scene for one wasm build. Used to verify variant parity against full.
//   node js/web/test/frame-hash.mjs . /js/web/dist/cherry3d-web.wasm
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';

const ROOT = path.resolve(process.argv[2] || '.');
const WASM = process.argv[3] || '/js/web/dist/cherry3d-web.wasm';
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm',
  '.json': 'application/json', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) {
    res.writeHead(404); res.end('not found'); return;
  }
  res.writeHead(200, { 'Content-Type': mime[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});
const freePort = () => new Promise(r => {
  const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); });
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const hp = await freePort(), cp = await freePort();
const profile = `${process.env.TMPDIR || '/tmp'}/chrome-hash-${process.pid}`;
await new Promise(r => server.listen(hp, '127.0.0.1', r));
const chrome = spawn('google-chrome-stable', [
  '--headless=new', '--use-angle=gl', '--no-sandbox', '--disable-dev-shm-usage',
  `--remote-debugging-port=${cp}`, `--user-data-dir=${profile}`,
  '--window-size=640,360', 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });
let ws, closed = false;
const cleanup = async () => {
  if (closed) return;
  closed = true;
  try { ws?.close(); } catch {}
  const gone = new Promise(r => chrome.once('exit', r));
  chrome.kill('SIGTERM');
  await Promise.race([gone, sleep(3000)]);
  server.close();
  await sleep(200);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
};
process.on('exit', () => chrome.kill('SIGTERM'));
try {
  let target = null;
  for (let i = 0; i < 100 && !target; i++) {
    try { const l = await (await fetch(`http://127.0.0.1:${cp}/json/list`)).json();
      target = l.find(t => t.type === 'page'); } catch {}
    if (!target) await sleep(100);
  }
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let seq = 0; const pending = new Map();
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { r, j } = pending.get(m.id); pending.delete(m.id);
      m.error ? j(new Error(JSON.stringify(m.error))) : r(m.result);
    }
  };
  const cdp = (method, params = {}) => new Promise((r, j) => {
    const id = ++seq; pending.set(id, { r, j });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evalJS = async expr => {
    const r = await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  await cdp('Page.enable'); await cdp('Runtime.enable');
  await cdp('Page.navigate', { url: `http://127.0.0.1:${hp}/js/web/test/harness.html` });
  await sleep(400);
  const out = await evalJS(`(async () => {
    const { mount } = await import('${`http://127.0.0.1:${hp}`}/js/web/index.js');
    const c = document.getElementById('c');
    const b = await mount(c, '${`http://127.0.0.1:${hp}`}${WASM}');
    b.pause();
    const times = [];
    const gl = c.getContext('webgl2');
    for (let i = 0; i < 205; i++) {
      const t0 = performance.now();
      b.frame(i === 0 ? 0 : 0.016 * i);
      gl.finish();
      if (i >= 5) times.push(performance.now() - t0);
    }
    const s = b.state, h = new Uint32Array(b.exports.memory.buffer, s.out);
    let hash = 0x811c9dc5;
    const n = h[2 + 0] || (h[1] >>> 0);
    for (let i = 0; i < Math.min(h[1] >>> 0, 262144); i++) {
      hash = Math.imul(hash ^ h[i], 0x01000193) >>> 0;
    }
    const px = new Uint8Array(c.width * c.height * 4);
    c.getContext('webgl2').readPixels(0, 0, c.width, c.height, c.getContext('webgl2').RGBA,
      c.getContext('webgl2').UNSIGNED_BYTE, px);
    let ph = 0x811c9dc5;
    for (let i = 0; i < px.length; i++) ph = Math.imul(ph ^ px[i], 0x01000193) >>> 0;
    times.sort((a, b) => a - b);
    const mean_ms = times.reduce((a, b) => a + b, 0) / times.length;
    return { words: h[1] >>> 0, draws: h[2] >>> 0, cmdHash: hash.toString(16),
      pxHash: ph.toString(16), median_ms: times[times.length >> 1], mean_ms,
      err: gl.getError() };
  })()`);
  console.log(JSON.stringify(out));
  await cleanup();
} catch (e) { console.error('FAIL', e); await cleanup(); process.exit(1); }
