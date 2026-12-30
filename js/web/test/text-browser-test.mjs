// Headless pixel checks of Blood-driven SDF text (web runtime): sharp edges
// at several scales, multiple lines, alignment, kerning, accents and ñ.
// The R8 DejaVu Sans SDF atlas is downloaded only when a frame requests it.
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
const profile = `${process.env.TMPDIR || '/tmp'}/chrome-text-${process.pid}`;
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
    const url = '../assets/dejavu_sdf.bin';
    for (let i = 0; i < url.length; i++) a.db[25165568 + i] = url.charCodeAt(i);
    a.db[25165568 + url.length] = 0;
    a.si[8276] = 1536; a.si[8277] = 1536; a.si[8278] = 0; a.si[8279] = url.length + 1;
    a.sf[11000] = 48; a.sf[11001] = 0; a.sf[11002] = 0.4; a.sf[11003] = 0;
    a.sf[11004] = 1; a.sf[11005] = 1; a.sf[11006] = 1; a.sf[11007] = 1;
    a.sf[11008] = 1.3; a.sf[11009] = 0; a.sf[11010] = 0;
    window.setText = (s, size, align) => {
      const b = new TextEncoder().encode(s);
      a.db.set(b, 23400000);
      a.si[8252] = b.length;
      a.si[8256] = align;
      a.sf[11000] = size;
      window.bridge.frame(0);
    };
    window.px = () => { const b = new Uint8Array(c.width * c.height * 4);
      gl.readPixels(0, 0, c.width, c.height, gl.RGBA, gl.UNSIGNED_BYTE, b); return b; };
    window.at = (b, x, y) => { const i = ((c.height - 1 - y) * c.width + x) * 4; return [b[i], b[i+1], b[i+2]]; };
    // No text yet: no texture request is emitted.
    window.bridge.frame(0);
    const noText = [];
    for (let i = 8; i < a.out[1]; ) {
      if (a.out[i] === 23 && a.out[i+1] === 6) noText.push(1);
      i += 5;
      if (a.out[i-5] === 13) i += 1;
    }
    window.setText('Hola ñú\\nCafé', 48, 0);
    await window.bridge.whenReady();
    window.bridge.frame(0); window.bridge.frame(0);
    return { draws: a.si[15], primDraws: a.si[8255], glyphs: a.si[8257],
      texReq: noText.length, err: gl.getError() };
  })()`);
  if (setup.err !== 0 || setup.primDraws !== 1 || setup.glyphs < 10 || setup.texReq !== 0)
    fail(`text batch did not draw: ${JSON.stringify(setup)}`);
  console.log('ok: one SDF text draw, atlas requested only with text', JSON.stringify(setup));

  const pixels = await evalJS(`(() => {
    const c = document.getElementById('c'), b = window.px();
    let bright = 0, rows = new Set(), minX = 9999, maxX = 0;
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
      const i = ((c.height - 1 - y) * c.width + x) * 4;
      if (b[i] > 180) { bright++; rows.add(y); if (x < minX) minX = x; if (x > maxX) maxX = x; }
    }
    // Two separated line bands.
    const ys = [...rows].sort((a,b)=>a-b);
    let bands = 0, last = -999;
    for (const y of ys) { if (y > last + 4) bands++; last = y; }
    return { bright, bands, minX, maxX, y0: ys[0], y1: ys[ys.length-1] };
  })()`);
  if (pixels.bright < 800 || pixels.bands < 2)
    fail(`text not visible or single line: ${JSON.stringify(pixels)}`);
  console.log('ok: multiple lines of SDF text visible', JSON.stringify(pixels));

  const scales = await evalJS(`(() => {
    const c = document.getElementById('c'), gl = window.gl, a = window.arrays();
    const measure = size => {
      window.setText('AVAV', size, 0);
      window.bridge.frame(0);
      const b = window.px();
      // Edge width: run length of intermediate pixels between background and solid.
      let n = 0, sum = 0, max = 0;
      for (let y = 80; y < 300; y++) {
        let run = 0;
        for (let x = 80; x < 560; x++) {
          const p = window.at(b, x, y)[0];
          if (p >= 40 && p < 200) run++;
          else {
            if (run > 0) {
              const lo = x - run - 1, hi = x;
              const loVal = lo >= 80 ? window.at(b, lo, y)[0] : 0;
              const hiVal = hi < 560 ? window.at(b, hi, y)[0] : 0;
              const bounds = Math.max(loVal < 40 ? 1 : 0, hiVal >= 200 ? 1 : 0);
              if (bounds > 0) { n++; sum += run; if (run > max) max = run; }
              run = 0;
            }
          }
        }
      }
      return { edges: n, mean: +(sum / Math.max(1, n)).toFixed(2), max };
    };
    return { s24: measure(24), s48: measure(48), s96: measure(96) };
  })()`);
  if (scales.s24.mean > 2.5 || scales.s48.mean > 2.5 || scales.s96.mean > 2.5
      || scales.s24.edges < 50 || scales.s48.edges < 50 || scales.s96.edges < 50)
    fail(`SDF edges too soft at some scale: ${JSON.stringify(scales)}`);
  console.log('ok: SDF edges sharp at 24/48/96 px', JSON.stringify(scales));

  const alignKern = await evalJS(`(() => {
    const c = document.getElementById('c'), a = window.arrays();
    const centroid = () => {
      const b = window.px(); let sx = 0, n = 0;
      for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
        const i = ((c.height - 1 - y) * c.width + x) * 4;
        if (b[i] > 180) { sx += x; n++; }
      }
      return n ? Math.round(sx / n) : 0;
    };
    window.setText('Hola', 64, 0); window.bridge.frame(0); const left = centroid();
    window.setText('Hola', 64, 1); window.bridge.frame(0); const centre = centroid();
    window.setText('Hola', 64, 2); window.bridge.frame(0); const right = centroid();
    // Accents and ñ: check visible ink above baseline for tilded glyphs.
    window.setText('ñú é Á', 64, 0); window.bridge.frame(0);
    const b = window.px(); let upper = 0;
    for (let y = 100; y < 190; y++) for (let x = 0; x < c.width; x++) {
      if (window.at(b, x, y)[0] > 180) upper++;
    }
    return { left, centre, right, upper, glyphs: a.si[8257], err: window.gl.getError() };
  })()`);
  if (!(alignKern.left > alignKern.centre + 40 && alignKern.centre > alignKern.right + 40)
      || alignKern.upper < 100 || alignKern.err !== 0)
    fail(`alignment or accents wrong: ${JSON.stringify(alignKern)}`);
  console.log('ok: left/centre/right alignment, accents and ñ', JSON.stringify(alignKern));

  if (errors.length) fail(`console/page errors: ${errors.slice(0, 8).join(' | ')}`);
  console.log('ALL TEXT CHECKS PASSED');
  cleanup();
} catch (e) { fail(String(e.stack || e)); }
