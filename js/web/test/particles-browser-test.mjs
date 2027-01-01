// Headless pixel + determinism + timing checks of Blood-driven GPU particles
// (WebGL2 transform feedback). effects.js is imported lazily by index.js.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';

const ROOT = path.resolve(process.argv[2] || '.');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary', '.hdr': 'application/octet-stream' };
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
const hp = await freePort(), cp = await freePort(), profile = `${process.env.TMPDIR || '/tmp'}/chrome-particles-${process.pid}`;
await new Promise(r => server.listen(hp, '127.0.0.1', r));
const chrome = spawn('google-chrome-stable', [
  '--headless=new', '--use-angle=gl', '--no-sandbox', '--disable-dev-shm-usage',
  `--remote-debugging-port=${cp}`, `--user-data-dir=${profile}`,
  '--window-size=800,600', 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });
const errors = [];
const cleanup = () => {
  try { ws?.close(); } catch {}
  chrome.kill('SIGTERM'); server.close();
  setTimeout(() => { try { fs.rmSync(profile, { recursive: true, force: true }); } catch {} }, 200);
};
process.on('exit', cleanup);
const fail = msg => {
  console.error('FAIL:', msg);
  if (errors.length) console.error('PAGE ERRORS:', errors.slice(0, 8).join(' | '));
  cleanup(); process.exit(1);
};
let ws;
try {
  let target = null;
  for (let i = 0; i < 60 && !target; i++) {
    try {
      const l = await (await fetch(`http://127.0.0.1:${cp}/json/list`)).json();
      target = l.find(t => t.type === 'page');
    } catch {}
    if (!target) await sleep(100);
  }
  if (!target) fail('Chrome CDP did not start');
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
  await sleep(500);

  const result = await evalJS(`(async () => {
    const c = document.getElementById('c');
    const bridge = await window.mount(c, '../dist/cherry3d-web.wasm');
    bridge.pause();
    const gl = c.getContext('webgl2');
    const px = () => { const b = new Uint8Array(c.width * c.height * 4);
      gl.readPixels(0, 0, c.width, c.height, gl.RGBA, gl.UNSIGNED_BYTE, b); return b; };
    const hash = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))]
      .map(x => x.toString(16).padStart(2, '0')).join('');
    const fresh = () => { const m = bridge.exports.memory.buffer, s = bridge.state;
      return { sf: new Float32Array(m, s.sf, 12288), si: new Uint32Array(m, s.si, 16384) }; };
    const { sf, si } = fresh();
    sf[0] = 0; sf[1] = 0; sf[3] = 0; sf[4] = 0; sf[5] = 4.5;
    sf[12010] = -1034230707; // arbitrary fixed seed as f32 bits
    sf[12011] = 1 / 60; sf[12012] = 3;
    for (let i = 0; i < 3; i++) bridge.frame(0);
    const offHash = await hash(px());
    const offErr = gl.getError();
    const shInfo = (() => { const w = new Uint32Array(bridge.exports.memory.buffer, bridge.state.si, 16384);
      return { ready: w[11004], base: Array.from(w.slice(11010, 11020)) }; })();
    // Enable 10k particles.
    fresh().si[11002] = 10000; fresh().si[11000] = 1; fresh().si[11001] = 0;
    try {
      bridge.frame(0);
      await new Promise(r => setTimeout(r, 120)); // lazy effects.js import
      fresh().si[11001] = 0; fresh().si[11003] = 0;
      for (let i = 0; i < 3; i++) bridge.frame(0);
    } catch (e) { return { shInfo, error: String(e) }; }
    const onPixels = px();
    const onHash = await hash(onPixels);
    const basePixels = px;
    let lit = 0;
    for (let i = 0; i < onPixels.length; i += 4)
      if (onPixels[i] > 30 || onPixels[i + 1] > 30 || onPixels[i + 2] > 30) lit++;
    const onErr = gl.getError();
    const step1 = fresh().si[11003];
    bridge.frame(0);
    const movedHash = await hash(px());
    // Determinism: reset seed/step and replay the same fixed steps.
    fresh().si[11001] = 0; fresh().si[11003] = 0;
    for (let i = 0; i < 3; i++) bridge.frame(0);
    const repeatHash = await hash(px());
    const repeatErr = gl.getError();
    // Timing at 10k, 100k and 1M particles (20 frames, one sync per frame).
    const bench = async n => {
      const { si, sf } = fresh();
      si[11002] = n; si[11000] = 1; si[11001] = 0; si[11003] = 0;
      for (let i = 0; i < 4; i++) { bridge.frame(0);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); }
      const a = performance.now();
      for (let i = 0; i < 20; i++) { bridge.frame(0);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); }
      return +((performance.now() - a) / 20).toFixed(3);
    };
    const ms10k = await bench(10000);
    const ms100k = await bench(100000);
    const ms1m = await bench(1000000);
    const benchErr = gl.getError();
    // WebGPU particles are native: no WG_NO_EFFECTS decline.
    const why = bridge.exports.cherry3d_sdk_set_backend(
      bridge.state.si >>> 0, 16384, 1) >>> 0;
    return { shInfo, offHash, onHash, repeatHash, movedHash, lit, offErr, onErr, repeatErr, benchErr,
      step1, ms10k, ms100k, ms1m, why,
      renderer: gl.getParameter(gl.RENDERER) };
  })()`);
  if (result.offErr || result.onErr || result.repeatErr || result.benchErr)
    fail('GL error: ' + JSON.stringify(result));
  if (result.offHash === result.onHash) fail('particles did not change pixels');
  if (result.onHash !== result.repeatHash) fail('particles are not deterministic by seed/step');
  if (result.movedHash === result.repeatHash) fail('fixed-step simulation did not advance');
  if (result.lit < 100) fail('too few lit pixels: ' + result.lit);
  if (result.step1 !== 3) fail('fixed step counter wrong: ' + result.step1);
  if (result.why !== 0) fail('WebGPU declined particles: ' + result.why);
  console.log('PARTICLES_RESULT ' + JSON.stringify(result));
  if (errors.length) fail('page errors: ' + errors.slice(0, 4).join(' | '));
} finally {
  cleanup();
}
