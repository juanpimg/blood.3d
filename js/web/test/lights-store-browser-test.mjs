// Punctual lights with the mesh store drawn natively by WebGPU (no fallback).
//
//   node js/web/test/lights-store-browser-test.mjs [repo]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';

const ROOT = path.resolve(process.argv[2] || '.');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm' };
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
const profile = `${process.env.TMPDIR || '/tmp'}/chrome-lights-store-${process.pid}`;
await new Promise(r => server.listen(hp, '127.0.0.1', r));
const chrome = spawn('google-chrome-stable', [
  '--headless=new', '--use-angle=gl', '--enable-unsafe-webgpu',
  '--enable-features=Vulkan', '--ignore-gpu-blocklist', '--no-sandbox', '--disable-dev-shm-usage',
  `--remote-debugging-port=${cp}`, `--user-data-dir=${profile}`,
  '--window-size=800,600', 'about:blank',
], { stdio: ['ignore', 'ignore', 'ignore'] });
const errors = [], warnings = [];
let ws, closed = false;
const cleanup = async () => {
  if (closed) return;
  closed = true;
  try { ws?.close(); } catch {}
  server.close();
  const gone = new Promise(r => chrome.once('exit', r));
  chrome.kill('SIGTERM');
  await Promise.race([gone, sleep(3000)]);
  await sleep(300);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
};
process.on('exit', () => chrome.kill('SIGTERM'));
const fail = async msg => {
  console.error('FAIL:', msg);
  if (errors.length) console.error('PAGE ERRORS:', errors.slice(0, 8).join(' | '));
  await cleanup(); process.exit(1);
};
try {
  let target = null;
  for (let i = 0; i < 100 && !target; i++) {
    try {
      const l = await (await fetch(`http://127.0.0.1:${cp}/json/list`)).json();
      target = l.find(t => t.type === 'page');
    } catch {}
    if (!target) await sleep(100);
  }
  if (!target) await fail('Chrome CDP did not start');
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
      errors.push(m.params.exceptionDetails.text + ' ' + (m.params.exceptionDetails.exception?.description || ''));
    } else if (m.method === 'Runtime.consoleAPICalled') {
      const text = m.params.args.map(a => a.value || a.description).join(' ');
      if (m.params.type === 'error') errors.push(text);
      if (m.params.type === 'warning') warnings.push(text);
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
  for (let i = 0; i < 100; i++) { if (await evalJS(`typeof window.mount === 'function'`)) break; await sleep(100); }

  const scene = `(() => {
    const c = document.getElementById('c'); c.dataset.backend = 'webgpu';
    return { w: c.clientWidth, h: c.clientHeight };
  })()`;
  await evalJS(scene);
  const r = await evalJS(`(async () => {
    const setup = br => {
      const a = window.arraysOf(br);
      a.sf[3] = 0.6; a.sf[4] = 0.55; a.sf[5] = 9;
      a.si[6] = 0; a.si[800] = 0xFFFFFFFF;
      a.si[8293] = 16; a.si[8294] = 0;
      a.si[9000] = 1;
      a.df.set([1.2, 0.8, 3.0, 12, 4, 3.5, 3, 0, 0, 0, 1, 2, 0, 0, 1, 1], 70000);
    };
    let fell = false;
    document.addEventListener('cherry3d:fallback', () => { fell = true; }, { once: true });
    const c = document.getElementById('c');
    const gpu = await window.mount(c, '../dist/cherry3d-web.wasm');
    gpu.pause(); window.bridge = gpu;
    for (let i = 0; i < 4; i++) { setup(gpu); gpu.frame(i / 60); }
    setup(gpu); gpu.frame(0.5);
    const a = window.arraysOf(gpu);
    return { fell, backend: gpu.backend, lights: a.si[9000], visible: a.si[8295],
      flags: a.si[9014], draws: a.si[15], words: a.out[1] };
  })()`);
  if (r.backend !== 'webgpu' || r.fell || r.lights !== 1 || r.visible === 0
      || r.words <= 8 || warnings.some(w => w.includes('no punctual lights'))) {
    await fail(`lights + store on WebGPU: ${JSON.stringify(r)} warnings=${JSON.stringify(warnings)}`);
  }
  console.log(`ok: punctual lights with mesh store drawn natively by WebGPU ${JSON.stringify(r)}`);
  if (errors.length) await fail(`page errors: ${errors.slice(0, 4).join(' | ')}`);
  await cleanup();
} catch (e) { await fail(String(e.stack || e)); }
