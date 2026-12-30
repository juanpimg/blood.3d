// Headless pixel checks of Blood-driven 2D polygon extrusion in the web
// runtime: cherry3d.geometry.extrude_geometry feeds a custom geometry slot.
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
const profile = `${process.env.TMPDIR || '/tmp'}/chrome-extrude-${process.pid}`;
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
    a.sf[0] = 0; a.sf[1] = 0; a.sf[3] = 0.65; a.sf[4] = 0.32; a.sf[5] = 4; a.sf[6] = 0; a.sf[7] = 0; a.sf[8] = 0;
    a.sf[9] = 0.9; a.sf[10] = 0.1; a.sf[11] = 100; a.sf[12] = c.width / c.height;
    a.sf[13] = 0.14; a.sf[14] = 0.15; a.sf[15] = 0.18;
    a.sf[16] = 0.25; a.sf[17] = 0.45; a.sf[18] = 0.85;
    a.sf[19] = 1; a.sf[20] = 1; a.sf[21] = 1;
    a.sf[22] = 0.05; a.sf[23] = 0.06; a.sf[24] = 0.09;
    a.si[7] = 1; a.si[6] = 1;
    a.sf[64] = 0.8; a.sf[65] = 0.8; a.sf[66] = 0.8; a.sf[67] = 1;
    a.si[320] = 0; a.si[321] = 0; a.si[576] = 1;
    const o = 192; for (let i = 0; i < 16; i++) a.sf[o + i] = 0;
    a.sf[o] = 1; a.sf[o + 5] = 1; a.sf[o + 10] = 1; a.sf[o + 15] = 1;
    // Extrude an L-shaped polygon (concave) along +Z by 0.6.
    const pts = [[-0.7,-0.7],[0.7,-0.7],[0.7,-0.1],[0.1,-0.1],[0.1,0.7],[-0.7,0.7]];
    for (let i = 0; i < pts.length; i++) {
      a.sf[11020 + i * 2] = pts[i][0];
      a.sf[11021 + i * 2] = pts[i][1];
    }
    a.si[8280] = 1; a.si[8281] = pts.length; a.si[8283] = 0;
    new Float32Array(a.si.buffer, a.si.byteOffset)[8282] = 0.6;
    window.bridge.frame(0); window.bridge.frame(0);
    const b = window.arrays();
    return { verts: b.si[96], indices: b.si[160], kind: b.si[192],
      uploaded: b.si[32], draws: b.si[15], req: b.si[8280], err: gl.getError() };
  })()`);
  if (setup.req !== 0 || setup.verts !== 36 || setup.indices !== 60 || setup.uploaded !== 1 || setup.err !== 0)
    fail(`extrusion did not build a custom geometry: ${JSON.stringify(setup)}`);
  console.log('ok: extruded concave L-shape staged as custom geometry', JSON.stringify(setup));

  const pixels = await evalJS(`(() => {
    const c = document.getElementById('c'), gl = window.gl;
    const b = new Uint8Array(c.width * c.height * 4);
    gl.readPixels(0, 0, c.width, c.height, gl.RGBA, gl.UNSIGNED_BYTE, b);
    let fg = 0, bright = 0, mid = 0, rSum = 0;
    for (let i = 0; i < b.length; i += 4) {
      const lum = b[i] + b[i+1] + b[i+2];
      if (lum > 110) {
        fg++; rSum += b[i];
        if (b[i] > 170) bright++;
        else if (b[i] > 60 && b[i] < 150) mid++;
      }
    }
    return { fg, bright, mid, avgR: fg ? Math.round(rSum / fg) : 0, err: gl.getError() };
  })()`);
  if (pixels.fg < 5000 || pixels.bright < 1000 || pixels.mid < 500 || pixels.err !== 0)
    fail(`extruded solid not visible with front/side shading: ${JSON.stringify(pixels)}`);
  console.log('ok: extruded front cap and side walls visible', JSON.stringify(pixels));

  if (errors.length) fail(`console/page errors: ${errors.slice(0, 8).join(' | ')}`);
  console.log('ALL EXTRUSION CHECKS PASSED');
  cleanup();
} catch (e) { fail(String(e.stack || e)); }
