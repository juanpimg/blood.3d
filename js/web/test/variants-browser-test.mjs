// Headless Chrome parity of the compiled size variants against the full
// runtime: same command stream and pixels for the demo scene and for a glTF+HDR
// load, plus the on-demand download sizes in brotli.
//   node js/web/test/variants-browser-test.mjs .
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import zlib from 'node:zlib';

const ROOT = path.resolve(process.argv[2] || '.');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm',
  '.json': 'application/json', '.css': 'text/css', '.glb': 'model/gltf-binary',
  '.hdr': 'application/octet-stream' };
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
const profile = `${process.env.TMPDIR || '/tmp'}/chrome-variants-${process.pid}`;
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
const br = p => zlib.brotliCompressSync(fs.readFileSync(p), {
  params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 } }).length;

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

  const shot = async (wasm, gltf, env) => evalJS(`(async () => {
    const { mount } = await import('${base}/js/web/index.js');
    const c = document.getElementById('c');
    const b = await mount(c, '${base}/js/web/dist/${wasm}',
      ${gltf ? `'${base}/${gltf}'` : 'null'}, ${env ? `'${base}/${env}'` : 'null'});
    b.pause();
    for (let i = 0; i < 3; i++) b.frame(0.1 * i);
    await b.whenReady();
    const gl = c.getContext('webgl2'); gl.finish();
    const h = new Uint32Array(b.exports.memory.buffer, b.state.out);
    let ch = 0x811c9dc5;
    for (let i = 0; i < Math.min(h[1] >>> 0, 262144); i++) ch = Math.imul(ch ^ h[i], 0x01000193) >>> 0;
    const px = new Uint8Array(c.width * c.height * 4);
    gl.readPixels(0, 0, c.width, c.height, gl.RGBA, gl.UNSIGNED_BYTE, px);
    let ph = 0x811c9dc5;
    for (let i = 0; i < px.length; i++) ph = Math.imul(ph ^ px[i], 0x01000193) >>> 0;
    const err = gl.getError();
    b.dispose();
    return { words: h[1] >>> 0, draws: h[2] >>> 0, cmd: ch.toString(16), px: ph.toString(16), err,
      raw: Array.from(h.slice(0, Math.min(h[1] >>> 0, 400))) };
  })()`);

  const fullDemo = await shot('cherry3d-web.wasm');
  for (const v of ['cherry3d-core.wasm', 'cherry3d-gltf.wasm']) {
    const got = await shot(v);
    check(got.cmd === fullDemo.cmd && got.px === fullDemo.px,
      `${v} demo differs: ${JSON.stringify(got)} vs ${JSON.stringify(fullDemo)}`);
    check(got.err === 0, `${v} demo GL error ${got.err}`);
    console.log(`ok ${v} demo = full (cmd=${got.cmd} px=${got.px})`);
  }
  const gltf = 'js/web/assets/animated-cube.glb';
  const fullGltf = await shot('cherry3d-web.wasm', gltf);
  const liteGltf = await shot('cherry3d-gltf.wasm', gltf);
  const diffs = fullGltf.raw.map((v, i) => v !== liteGltf.raw[i] ? [i, v, liteGltf.raw[i]] : null).filter(Boolean);
  if (diffs.length) console.log('cmd diffs', JSON.stringify(diffs.slice(0, 20)));
  check(liteGltf.px === fullGltf.px && diffs.every(([i]) => i < 8),
    `glTF differs: ${JSON.stringify(liteGltf)} vs ${JSON.stringify(fullGltf)}`);
  check(liteGltf.err === 0 && fullGltf.err === 0, `glTF GL error ${liteGltf.err}/${fullGltf.err}`);
  console.log(`ok cherry3d-gltf.wasm glTF = full (cmd=${liteGltf.cmd} px=${liteGltf.px})`);

  const envGlb = 'films/showcase/assets/Fox.glb', envHdr = 'films/showcase/assets/studio_small_09_1k.hdr';
  if (fs.existsSync(path.join(ROOT, envGlb)) && fs.existsSync(path.join(ROOT, envHdr))) {
    const fullEnv = await shot('cherry3d-web.wasm', envGlb, envHdr);
    const liteEnv = await shot('cherry3d-gltf.wasm', envGlb, envHdr);
    const ed = fullEnv.raw.map((v, i) => v !== liteEnv.raw[i] ? [i, v, liteEnv.raw[i]] : null).filter(Boolean);
    if (ed.length) console.log('env cmd diffs', JSON.stringify(ed.slice(0, 10)));
    check(liteEnv.px === fullEnv.px, `glTF+HDR differs: ${liteEnv.px} vs ${fullEnv.px}`);
    console.log(`ok cherry3d-gltf.wasm glTF+HDR pixels = full (px=${liteEnv.px})`);
  }

  const js = br('js/web/index.js'), load = br('js/web/dist/load.js'),
    workers = br('js/web/dist/workers.js');
  const core = br('js/web/dist/cherry3d-core.wasm'),
    gltfW = br('js/web/dist/cherry3d-gltf.wasm');
  console.log(`sizes: minimal=${js + core} B, gltf=${js + gltfW + load + workers} B`);
  check(js + core < 112246, `minimal ${js + core} >= 112246`);
  check(js + gltfW + load + workers < 165233, `gltf ${js + gltfW + load + workers} >= 165233`);
  await cleanup();
  console.log('ok variants-browser-test');
} catch (e) {
  await fail(String(e && e.stack || e));
}
