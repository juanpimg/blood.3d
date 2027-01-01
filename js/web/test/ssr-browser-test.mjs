// Headless pixel + cost checks of Blood-driven hierarchical SSR in the web
// runtime, including roughness blend and IBL cubemap fallback.
// three.js r188 has no WebGL2 SSRPass; the like-for-like WebGPU SSRNode
// comparison lives in wgpu-ssr-browser-test.mjs.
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
const hp = await freePort(), cp = await freePort(), profile = `${process.env.TMPDIR || '/tmp'}/chrome-ssr-${process.pid}`;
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
  await sleep(450);

  const result = await evalJS(`(async () => {
    const c = document.getElementById('c');
    const bridge = await window.mount(c, '../dist/cherry3d-web.wasm'); bridge.pause();
    const gl = c.getContext('webgl2');
    const px = () => { const b = new Uint8Array(c.width * c.height * 4);
      gl.readPixels(0, 0, c.width, c.height, gl.RGBA, gl.UNSIGNED_BYTE, b); return b; };
    const hash = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))]
      .map(x => x.toString(16).padStart(2, '0')).join('');
    const fresh = () => { const m = bridge.exports.memory.buffer, s = bridge.state;
      return { sf: new Float32Array(m, s.sf, 12288), si: new Uint32Array(m, s.si, 16384) }; };
    const { sf, si } = fresh();
    sf[0] = 0; sf[1] = 0; sf[3] = 0; sf[4] = 0; sf[5] = 4.5;
    sf[6] = 0; sf[7] = 0.3; sf[8] = 0; sf[9] = 0.9; sf[10] = 0.1; sf[11] = 100;
    sf[12] = c.width / c.height;
    si[8230] = 0;
    for (let i = 0; i < 3; i++) bridge.frame(0);
    const offHash = await hash(px());
    const offErr = gl.getError();
    // HDR only (baseline for SSR cost)
    fresh().si[8230] = 1;
    for (let i = 0; i < 3; i++) bridge.frame(0);
    const hdrHash = await hash(px());
    // HDR + SSR
    fresh().si[8230] = 257;
    for (let i = 0; i < 3; i++) bridge.frame(0);
    const ssrHash = await hash(px());
    const ssrErr = gl.getError();
    // Roughness blend: smooth vs rough change the reflection energy.
    fresh().sf[64] = 0.05; bridge.frame(0);
    const smoothHash = await hash(px());
    fresh().sf[64] = 0.9; bridge.frame(0);
    const roughHash = await hash(px());
    fresh().sf[64] = 0.25;
    // IBL fallback with a real HDR cubemap loaded into the runtime.
    const hdr = new Uint8Array(await (await fetch('/films/showcase/assets/studio_small_09_1k.hdr')).arrayBuffer());
    const at = bridge.exports.blood_alloc(hdr.length, 16) >>> 0;
    new Uint8Array(bridge.exports.memory.buffer).set(hdr, at);
    const code = bridge.exports.cherry3d_sdk_load_env(
      bridge.state.si >>> 0, 16384, bridge.state.db >>> 0, 67108864, at, hdr.length) >>> 0;
    bridge.exports.blood_free(at, hdr.length);
    for (let i = 0; i < 3; i++) bridge.frame(0);
    const envHash = await hash(px());
    const envErr = gl.getError();
    // Cost: 20 frames with one readPixels sync per frame.
    const bench = () => {
      for (let i = 0; i < 3; i++) { bridge.frame(0);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); }
      const a = performance.now();
      for (let i = 0; i < 20; i++) { bridge.frame(0);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); }
      return +((performance.now() - a) / 20).toFixed(3);
    };
    const hdrMs = bench();
    fresh().si[8230] = 257;
    const ssrMs = bench();
    // WebGPU SSR is native: no WG_NO_EFFECTS decline.
    const why = bridge.exports.cherry3d_sdk_set_backend(
      bridge.state.si >>> 0, 16384, 1) >>> 0;
    return { offHash, hdrHash, ssrHash, smoothHash, roughHash, envHash,
      offErr, ssrErr, envErr, code, hdrMs, ssrMs, why,
      renderer: gl.getParameter(gl.RENDERER) };
  })()`);

  if (result.offErr || result.ssrErr || result.envErr)
    fail('GL error: ' + JSON.stringify(result));
  if (result.offHash === result.ssrHash) fail('SSR did not change pixels');
  if (result.smoothHash === result.roughHash) fail('roughness did not blend the reflection');
  if (result.code !== 0) fail('HDR env load failed: ' + result.code);
  if (result.why !== 0) fail('WebGPU declined SSR: ' + result.why);
  console.log('SSR_RESULT ' + JSON.stringify(result));
  if (errors.length) fail('page errors: ' + errors.slice(0, 4).join(' | '));
} finally {
  cleanup();
}
