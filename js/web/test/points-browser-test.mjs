// Headless pixel checks of Blood-driven points and sprites (web runtime).
// One instanced draw per batch, textured quads with an optional perspective
// size and deterministic back-to-front transparency ordering.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';

const ROOT = path.resolve(process.argv[2] || '.');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm',
  '.bin': 'application/octet-stream', '.png': 'image/png' };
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
const profile = `${process.env.TMPDIR || '/tmp'}/chrome-points-${process.pid}`;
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
  setTimeout(() => { try { fs.rmSync(profile, { recursive: true, force: true }); } catch {} }, 250);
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
  await sleep(400);

  const setup = await evalJS(`(async () => {
    const c = document.getElementById('c');
    window.bridge = await window.mount(c, '../dist/cherry3d-web.wasm');
    window.bridge.pause();
    window.gl = c.getContext('webgl2');
    const a = window.arrays();
    a.sf[0] = 0; a.sf[1] = 0; a.sf[3] = 0; a.sf[4] = 0; a.sf[5] = 4; a.sf[6] = 0; a.sf[7] = 0; a.sf[8] = 0;
    a.sf[9] = 0.9; a.sf[10] = 0.1; a.sf[11] = 100; a.sf[12] = c.width / c.height;
    a.sf[22] = 0.05; a.sf[23] = 0.06; a.sf[24] = 0.09;
    a.si[6] = 0; a.si[8230] = 0;
    window.pointBase = 16925760;
    window.putPoint = (i, v) => {
      const f = new Float32Array(a.db.buffer, a.db.byteOffset + window.pointBase + i * 64, 16);
      f.set(v);
    };
    window.px = () => { const b = new Uint8Array(c.width * c.height * 4);
      gl.readPixels(0, 0, c.width, c.height, gl.RGBA, gl.UNSIGNED_BYTE, b); return b; };
    window.at = (b, x, y) => { const i = ((c.height - 1 - y) * c.width + x) * 4; return [b[i], b[i+1], b[i+2]]; };
    // URL of the 32x32 RGBA8 sprite texture, NUL-terminated in db.
    const url = '../assets/sprite.bin';
    for (let i = 0; i < url.length; i++) a.db[25165568 + i] = url.charCodeAt(i);
    a.db[25165568 + url.length] = 0;
    a.si[8276] = 32; a.si[8277] = 32; a.si[8278] = 1; a.si[8279] = url.length + 1;
    // 1) Overlapping translucent sprites: far red at z=-0.6, near green at z=+0.6.
    // Both 120 px wide, texture alpha disc, added in near-first order to prove sorting.
    window.putPoint(0, [0, 0, 0.6, 120,  0, 0, 0, 2,  0.1, 1, 0.1, 0.5,  0, 0, 1, 1]);
    window.putPoint(1, [0, 0, -0.6, 120,  0, 0, 0, 2,  1, 0.1, 0.1, 0.5,  0, 0, 1, 1]);
    // 2) Perspective size check at screen y ~ 68: world size 0.5 at z=0 and z=1.
    window.putPoint(2, [-0.7, 1.2, 0, 0.5,  0, 1, 0, 2,  1, 1, 1, 1,  0, 0, 1, 1]);
    window.putPoint(3, [0.7, 0.9, 1, 0.5,  0, 1, 0, 2,  1, 1, 1, 1,  0, 0, 1, 1]);
    // 3) Non-perspective 40 px square points at y=-1.2 (bottom half).
    window.putPoint(4, [-0.7, -1.2, 0, 40,  40, 0, 0, 2,  1, 1, 0.2, 1,  0, 0, 1, 1]);
    window.putPoint(5, [0.7, -0.9, 1, 40,  40, 0, 0, 2,  1, 1, 0.2, 1,  0, 0, 1, 1]);
    // 4) Textured sprite at x=-1.1, y=0 (left): full texture, round mask off.
    window.putPoint(6, [-1.1, 0, 0, 80,  80, 0, 0, 0,  1, 1, 1, 1,  0, 0, 1, 1]);
    // 5) Textured round sprite at x=1.1, y=0 (right): corner must be transparent.
    window.putPoint(7, [1.1, 0, 0, 80,  80, 0, 0, 1,  1, 1, 1, 1,  0, 0, 1, 1]);
    a.si[8251] = 8;
    bridge.frame(0);
    await bridge.whenReady();
    bridge.frame(0); bridge.frame(0);
    return { words: a.out[1], draws: a.si[15], primDraws: a.si[8255], err: gl.getError() };
  })()`);
  if (setup.err !== 0 || setup.primDraws !== 1)
    fail(`point batch did not draw: ${JSON.stringify(setup)}`);
  console.log('ok: one instanced point/sprite draw', JSON.stringify(setup));

  const pixels = await evalJS(`(() => {
    const c = document.getElementById('c'), b = window.px();
    const at = (x,y) => window.at(b,x,y);
    const bg = at(10, 10);
    // Overlap at screen centre (320,180): far red must be blended UNDER near green.
    const mid = at(320, 180);
    // Perspective sizes: measure width of bright white squares near y ~ 68.
    const widthAt = (cy, x0, x1) => { let n = 0;
      for (let x = x0; x < x1; x++) { const p = at(x, cy); if (p[0] > 180 && p[1] > 180) n++; }
      return n; };
    const wZ0 = widthAt(68, 140, 280), wZ1 = widthAt(68, 360, 500);
    // Non-perspective 40 px squares near y ~ 292.
    const wFixNear = widthAt(292, 140, 280), wFixFar = widthAt(292, 360, 500);
    // Textured sprite: left half redder than right half (texture gradient).
    const spLeft = at(195, 180), spRight = at(240, 180);
    const roundCorner = at(450, 208), roundCentre = at(422, 180);
    return { bg, mid, wZ0, wZ1, wFixNear, wFixFar, spLeft, spRight, roundCorner, roundCentre };
  })()`);
  if (!(pixels.mid[1] > pixels.mid[0] + 20))
    fail(`transparent order wrong (near green must dominate): ${JSON.stringify(pixels)}`);
  if (!(pixels.wZ1 > pixels.wZ0 + 10))
    fail(`perspective size scaling missing: ${JSON.stringify(pixels)}`);
  if (Math.abs(pixels.wFixNear - 40) > 3 || Math.abs(pixels.wFixFar - 40) > 3)
    fail(`non-perspective size wrong: ${JSON.stringify(pixels)}`);
  if (!(pixels.spLeft[0] > pixels.spLeft[2] + 30 && pixels.spRight[2] > pixels.spRight[0] + 30))
    fail(`sprite texture missing: ${JSON.stringify(pixels)}`);
  if (!(pixels.roundCentre[0] + pixels.roundCentre[1] + pixels.roundCentre[2] > 150
        && pixels.roundCorner[0] + pixels.roundCorner[1] + pixels.roundCorner[2] < 90))
    fail(`round sprite mask wrong: ${JSON.stringify(pixels)}`);
  console.log('ok: transparency order, perspective/non-perspective sizes, texture, round mask', JSON.stringify(pixels));

  if (errors.length) fail(`console/page errors: ${errors.slice(0, 8).join(' | ')}`);
  console.log('ALL POINT/SPRITE CHECKS PASSED');
  cleanup();
} catch (e) { fail(String(e.stack || e)); }
