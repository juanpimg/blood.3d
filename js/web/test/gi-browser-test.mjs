// Headless pixel + cost checks of the Blood precomputed SH irradiance probe
// grid mixed into the glTF PBR shader. three.js r188 LightProbeGrid requires
// WebGPU/TSL (no WebGL2 path) and LightProbe is a single point probe, so no
// like-for-like WebGL2 grid comparison is made.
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
const hp = await freePort(), cp = await freePort(), profile = `${process.env.TMPDIR || '/tmp'}/chrome-gi-${process.pid}`;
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
  await cdp('Page.navigate', { url: `${base}/js/web/test/gltf-harness.html` });
  await sleep(450);

  const result = await evalJS(`(async () => {
    await window.mountGltf('/films/showcase/assets/DamagedHelmet.glb');
    const bridge = window.bridge, gl = window.gl;
    const hash = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))]
      .map(x => x.toString(16).padStart(2, '0')).join('');
    const fresh = () => window.arrays();
    const { sf } = fresh();
    sf[0] = 0; sf[1] = 0; sf[3] = 0; sf[4] = 0; sf[5] = 2.8;
    sf[6] = 0; sf[7] = 0; sf[8] = 0; sf[12] = 1;
    for (let i = 0; i < 3; i++) bridge.frame(0);
    const offHash = await hash(window.pixels());
    const offErr = gl.getError();
    // Enable the precomputed irradiance probe grid.
    fresh().si[11050] = 1;
    for (let i = 0; i < 3; i++) bridge.frame(0);
    const onPx = window.pixels();
    const onHash = await hash(onPx);
    const onErr = gl.getError();
    // Strength must modulate the probe contribution.
    fresh().sf[12020] = 0.05;
    bridge.frame(0);
    const weakPx = window.pixels();
    const weakHash = await hash(weakPx);
    let mae = 0;
    for (let i = 0; i < onPx.length; i += 4)
      mae += Math.abs(onPx[i] - weakPx[i]) + Math.abs(onPx[i + 1] - weakPx[i + 1])
        + Math.abs(onPx[i + 2] - weakPx[i + 2]);
    mae = +(mae / (onPx.length / 4)).toFixed(3);
    fresh().sf[12020] = 0.6;
    // Cost: 20 frames, one readPixels sync per frame.
    const bench = () => {
      for (let i = 0; i < 3; i++) { bridge.frame(0);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); }
      const a = performance.now();
      for (let i = 0; i < 20; i++) { bridge.frame(0);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); }
      return +((performance.now() - a) / 20).toFixed(3);
    };
    fresh().si[11050] = 0;
    const offMs = bench();
    fresh().si[11050] = 1;
    const onMs = bench();
    const benchErr = gl.getError();
    const why = bridge.exports.cherry3d_sdk_set_backend(
      bridge.state.si >>> 0, 16384, 1) >>> 0;
    return { offHash, onHash, weakHash, mae, offErr, onErr, benchErr,
      offMs, onMs, why, renderer: gl.getParameter(gl.RENDERER) };
  })()`);
  if (result.offErr || result.onErr || result.benchErr)
    fail('GL error: ' + JSON.stringify(result));
  if (result.offHash === result.onHash) fail('probe GI did not change pixels');
  if (result.onHash === result.weakHash) fail('GI strength did not modulate lighting');
  if (result.why !== 16) fail('WebGPU did not decline GI: ' + result.why);
  console.log('GI_RESULT ' + JSON.stringify(result));
  if (errors.length) fail('page errors: ' + errors.slice(0, 4).join(' | '));
} finally {
  cleanup();
}
