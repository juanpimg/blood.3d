// Headless Chrome check of on-demand material growth past the inline 32:
// 64 and 1000 distinct materials, distinct rendered colours and setColor.
//   node js/web/test/materials-browser-test.mjs .
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';

const ROOT = path.resolve(process.argv[2] || '.');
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
const profile = `${process.env.TMPDIR || '/tmp'}/chrome-materials-${process.pid}`;
await new Promise(r => server.listen(hp, '127.0.0.1', r));
const chrome = spawn('google-chrome-stable', [
  '--headless=new', '--use-angle=gl', '--no-sandbox', '--disable-dev-shm-usage',
  `--remote-debugging-port=${cp}`, `--user-data-dir=${profile}`,
  '--window-size=640,360', 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });
const errors = [];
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
const fail = async msg => {
  console.error('FAIL:', msg);
  if (errors.length) console.error('PAGE ERRORS:', errors.slice(0, 8).join(' | '));
  await cleanup(); process.exit(1);
};
const check = (cond, msg) => { if (!cond) throw new Error(msg); };

try {
  let target = null;
  for (let i = 0; i < 100 && !target; i++) {
    try { const l = await (await fetch(`http://127.0.0.1:${cp}/json/list`)).json();
      target = l.find(t => t.type === 'page'); } catch {}
    if (!target) await sleep(100);
  }
  if (!target) await fail('Chrome CDP did not start');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let seq = 0; const pending = new Map();
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { r, j } = pending.get(m.id); pending.delete(m.id);
      m.error ? j(new Error(JSON.stringify(m.error))) : r(m.result);
    } else if (m.method === 'Runtime.exceptionThrown') {
      errors.push(m.params.exceptionDetails.text + ' ' + (m.params.exceptionDetails.exception?.description || ''));
    } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      errors.push(m.params.args.map(a => a.value || a.description).join(' '));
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
  const base = `http://127.0.0.1:${hp}`;
  await cdp('Page.navigate', { url: `${base}/js/web/test/harness.html` });
  await sleep(400);

  for (const count of [64, 1000]) {
    const result = await evalJS(`(async () => {
      const { createScene } = await import('${base}/js/web/api.js');
      const c = document.getElementById('c');
      const app = await createScene(c, {
        autoStart: false,
        camera: { position: [0, 0, 8], target: [0, 0, 0], fov: 1.2 },
      });
      const cols = 10, rows = 10;
      const geo = app.geometry({ size: [0.55, 0.55, 0.55] });
      const mats = [];
      for (let k = 0; k < ${count}; k++) {
        const color = [(k % 17) / 17, (Math.floor(k / 17) % 17) / 17, 0.3 + (k % 7) / 10, 1];
        mats.push(app.material(color));
      }
      const meshes = [];
      for (let k = 0; k < 100; k++) {
        const gx = (k % cols) / (cols - 1) - 0.5;
        const gy = Math.floor(k / cols) / (rows - 1) - 0.5;
        const mid = Math.floor(k * (${count} - 1) / 99);
        meshes.push(app.mesh({ geometry: geo, material: mid,
          position: [gx * 11, gy * 7, 0] }));
      }
      app.frame(0);
      app.frame(0);
      const gl = c.getContext('webgl2');
      const b = new Uint8Array(c.width * c.height * 4);
      gl.readPixels(0, 0, c.width, c.height, gl.RGBA, gl.UNSIGNED_BYTE, b);
      const random = new Set();
      for (let i = 0; i < b.length; i += 4 * 37)
        if (b[i + 3] > 0) random.add((b[i] << 16) | (b[i + 1] << 8) | b[i + 2]);
      const matCount = app.si()[7];
      // Recolour material 999 through the extended-table export.
      meshes[99].setColor([1, 0, 1, 1]);
      app.frame(0);
      const after = new Uint8Array(c.width * c.height * 4);
      gl.readPixels(0, 0, c.width, c.height, gl.RGBA, gl.UNSIGNED_BYTE, after);
      let magenta = 0;
      for (let i = 0; i < after.length; i += 4)
        if (after[i] > 180 && after[i + 1] < 80 && after[i + 2] > 180) magenta++;
      const err = gl.getError();
      const sceneErr = app.si()[8600];
      app.dispose();
      return { matCount, meshCount: app.si()[6], distinct: random.size, magenta, err, sceneErr };
    })()`);
    check(result.matCount === count, `${count} materials: got ${result.matCount}, meshes=${result.meshCount} ${result.trace} ${result.pre}`);
    check(result.distinct > 20, `${count} materials: only ${result.distinct} distinct colours`);
    check(result.magenta > 0, `${count} materials: setColor not visible (0 magenta pixels)`);
    check(result.err === 0, `${count} materials: GL error ${result.err}`);
    check(result.sceneErr === 0, `${count} materials: scene error ${result.sceneErr}`);
    console.log(`ok ${count} materials: distinct=${result.distinct} magenta=${result.magenta}`);
  }
  await cleanup();
  console.log('ok materials-browser-test');
} catch (e) {
  await fail(String(e && e.stack || e));
}
