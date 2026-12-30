// Headless pixel checks of Blood-driven pixel-width lines (web runtime).
// Instances live in wasm linear memory at PRIM_LINE_DB; Blood expands one
// instanced quad per segment in the vertex shader, with round caps/joins and
// screen-space dashes. No npm dependencies: Node built-ins + Chrome CDP.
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
const profile = `${process.env.TMPDIR || '/tmp'}/chrome-lines-${process.pid}`;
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
    // Plain camera at +Z, no meshes.
    a.sf[0] = 0; a.sf[1] = 0; a.sf[3] = 0; a.sf[4] = 0; a.sf[5] = 4; a.sf[6] = 0; a.sf[7] = 0; a.sf[8] = 0;
    a.sf[9] = 0.9; a.sf[10] = 0.1; a.sf[11] = 100; a.sf[12] = c.width / c.height;
    a.sf[22] = 0.05; a.sf[23] = 0.06; a.sf[24] = 0.09;
    a.si[6] = 0; a.si[8230] = 0;
    window.lineBase = 10485760;
    window.putLine = (i, v) => {
      const f = new Float32Array(a.db.buffer, a.db.byteOffset + window.lineBase + i * 64, 16);
      f.set(v);
    };
    window.px = () => { const b = new Uint8Array(c.width * c.height * 4);
      gl.readPixels(0, 0, c.width, c.height, gl.RGBA, gl.UNSIGNED_BYTE, b); return b; };
    window.at = (b, x, y) => { const i = ((c.height - 1 - y) * c.width + x) * 4; return [b[i], b[i+1], b[i+2]]; };
    // 1) Horizontal thick line, 12 px wide, red, from x=-1 to x=1 at y=0, z=0.
    window.putLine(0, [-1, 0, 0, 12,  1, 0, 0, 0,  1, 0.1, 0.1, 1,  0, 0, 1, 0]);
    // 2) Same width at z=0.6 (further away): must still be ~12 px thick.
    window.putLine(1, [-1, 0.55, 0.6, 12,  1, 0.55, 0.6, 0,  0.1, 1, 0.1, 1,  0, 0, 1, 0]);
    // 3) Dashed line: period 24 px, on 12 px, at y=-0.55.
    window.putLine(2, [-1, -0.55, 0, 12,  1, -0.55, 0, 0,  0.1, 0.2, 1, 1,  24, 12, 1, 0]);
    // 4) Bent polyline with round join at (0, -1.1): two segments + join disc.
    window.putLine(3, [-0.8, -1.45, 0, 10,  0, -1.1, 0, 0,  1, 0.8, 0, 1,  0, 0, 1, 0]);
    window.putLine(4, [0, -1.1, 0, 10,  0.8, -1.45, 0, 0,  1, 0.8, 0, 1,  0, 0, 1, 0]);
    window.putLine(5, [0, -1.1, 0, 10,  0, -1.1, 0, 0,  1, 0.8, 0, 1,  0, 0, 1, 0]);
    a.si[8250] = 6;
    bridge.frame(0); bridge.frame(0);
    return { words: a.out[1], draws: a.si[15], primDraws: a.si[8255], err: gl.getError() };
  })()`);
  if (setup.err !== 0 || setup.primDraws < 1)
    fail(`lines did not draw: ${JSON.stringify(setup)}`);
  console.log('ok: instanced line batch emitted', JSON.stringify(setup));

  const pixels = await evalJS(`(() => {
    const c = document.getElementById('c'), b = window.px();
    const bright = (x, y) => { const p = window.at(b, x, y); return p[0] + p[1] + p[2] > 110; };
    const isRed = (x, y) => { const p = window.at(b, x, y); return p[0] > 140 && p[1] < 100; };
    const isGreen = (x, y) => { const p = window.at(b, x, y); return p[1] > 140 && p[0] < 100; };
    const isBlue = (x, y) => { const p = window.at(b, x, y); return p[2] > 140 && p[0] < 100; };
    // Measure vertical thickness of the red line at x=320 (near screen centre).
    let thick = 0, ys = [];
    for (let y = 150; y < 210; y++) if (isRed(320, y)) { thick++; ys.push(y); }
    let thickFar = 0;
    for (let y = 60; y < 210; y++) if (isGreen(320, y)) thickFar++;
    // Dashes along the blue line at y ~ 231 (world y=-0.55).
    let dashOn = 0, dashOff = 0, transitions = 0, prev = false;
    for (let x = 280; x < 360; x++) {
      const on = isBlue(x, 231);
      if (on) dashOn++; else dashOff++;
      if (on !== prev) { transitions++; prev = on; }
    }
    // Join coverage at the vertex (world 0,-1.1) ~ screen (320, 282).
    const joint = window.at(b, 320, 282);
    const inner = window.at(b, 320, 180);
    return { thick, ys: [ys[0], ys[ys.length - 1]], thickFar, dashOn, dashOff, transitions, joint, inner };
  })()`);
  if (Math.abs(pixels.thick - 12) > 2 || Math.abs(pixels.thickFar - 12) > 2)
    fail(`line width wrong (must be 12 px at both depths): ${JSON.stringify(pixels)}`);
  if (pixels.dashOn < 30 || pixels.dashOff < 30 || pixels.transitions < 4)
    fail(`dashes missing: ${JSON.stringify(pixels)}`);
  if (pixels.joint[0] < 140 || pixels.joint[1] < 120)
    fail(`round join missing: ${JSON.stringify(pixels)}`);
  console.log('ok: 12 px lines, depth-invariant width, dashes, round joins', JSON.stringify(pixels));

  if (errors.length) fail(`console/page errors: ${errors.slice(0, 8).join(' | ')}`);
  console.log('ALL LINE CHECKS PASSED');
  cleanup();
} catch (e) { fail(String(e.stack || e)); }
