// Headless Chrome pixel check of @cherry3d/web installed from npm pack in a
// Vite project: dev server and production build + preview. Node built-ins only.
//   node js/web/test/api-vite-test.mjs --dir /path/to/vite-consumer
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i < 0 ? d : process.argv[i + 1]; };
const DIR = path.resolve(arg('--dir', ''));
if (!DIR) { console.error('usage: --dir <vite consumer project>'); process.exit(2); }
const viteBin = path.join(DIR, 'node_modules/vite/bin/vite.js');
if (!fs.existsSync(viteBin)) { console.error('missing vite in', DIR); process.exit(2); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const freePort = () => new Promise(r => {
  const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); });
});
const profile = `${process.env.TMPDIR || '/tmp'}/chrome-vite-${process.pid}`;
let server, chrome, ws, closed = false;
const cleanup = async () => {
  if (closed) return; closed = true;
  try { ws?.close(); } catch {}
  try { server?.kill('SIGTERM'); } catch {}
  try { chrome?.kill('SIGTERM'); } catch {}
  await sleep(200);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
};
process.on('exit', () => { try { server?.kill('SIGTERM'); chrome?.kill('SIGTERM'); } catch {} });
const fail = async msg => { console.error('FAIL:', msg); await cleanup(); process.exit(1); };

async function runMode(mode) {
  const port = await freePort(), cdpPort = await freePort();
  const args = mode === 'dev' ? ['--host', '127.0.0.1', '--port', String(port), '--strictPort']
    : ['preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'];
  server = spawn(process.execPath, [viteBin, ...args], { cwd: DIR, stdio: ['ignore', 'pipe', 'pipe'] });
  let viteLog = '';
  server.stdout.on('data', d => { viteLog += d; });
  server.stderr.on('data', d => { viteLog += d; });
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(`http://127.0.0.1:${port}/`); if (r.ok) break; } catch {}
    if (i === 99) await fail(`${mode}: vite did not start: ${viteLog.slice(-500)}`);
    await sleep(100);
  }
  chrome = spawn('google-chrome-stable', [
    '--headless=new', '--use-angle=gl', '--no-sandbox', '--disable-dev-shm-usage',
    `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${profile}`,
    '--window-size=800,600', 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  const errors = [], urls = [];
  let target = null;
  for (let i = 0; i < 100 && !target; i++) {
    try { const l = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json();
      target = l.find(t => t.type === 'page'); } catch {}
    if (!target) await sleep(100);
  }
  if (!target) await fail(`${mode}: Chrome CDP did not start`);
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
    } else if (m.method === 'Network.responseReceived') {
      urls.push(m.params.response.url);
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
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await cdp('Page.navigate', { url: `http://127.0.0.1:${port}/` });
  for (let i = 0; i < 80 && !(await evalJS(`window.app && window.app.frames > 2`)); i++) await sleep(100);
  const info = await evalJS(`(() => {
    window.app.pause(); window.app.frame(0); window.app.frame(0);
    const c = document.querySelector('canvas'), gl = c.getContext('webgl2');
    const b = new Uint8Array(c.width * c.height * 4);
    gl.readPixels(0,0,c.width,c.height,gl.RGBA,gl.UNSIGNED_BYTE,b);
    let orange=0; for(let i=0;i<b.length;i+=4)
      if(Math.abs(b[i]-228)<=12 && Math.abs(b[i+1]-97)<=12 && Math.abs(b[i+2]-32)<=12) orange++;
    return { orange, bg:[b[0],b[1],b[2]], err: gl.getError(), frames: window.app.frames };
  })()`);
  if (info.orange < 10000 || info.err !== 0 || errors.length)
    await fail(`${mode}: ${JSON.stringify(info)} errors=${errors.slice(0, 4).join(' | ')}`);
  if (mode === 'build' && !urls.some(u => /\.wasm/.test(u)))
    await fail(`${mode}: no wasm request observed`);
  console.log(`ok: vite ${mode}`, JSON.stringify(info));
  try { ws.close(); } catch {}
  ws = null;
  chrome.kill('SIGTERM'); chrome = null;
  server.kill('SIGTERM'); server = null;
  await sleep(300);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
  await sleep(200);
}

try {
  await runMode('dev');
  const r = spawn(process.execPath, [viteBin, 'build'], { cwd: DIR, stdio: 'pipe' });
  let log = '';
  r.stdout.on('data', d => { log += d; }); r.stderr.on('data', d => { log += d; });
  const code = await new Promise(res => r.on('exit', res));
  if (code !== 0) await fail(`build failed: ${log.slice(-600)}`);
  await runMode('build');
  console.log('ALL VITE CHECKS PASSED');
  await cleanup();
} catch (e) { await fail(String(e.stack || e)); }
