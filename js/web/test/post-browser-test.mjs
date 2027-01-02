// Headless pixel checks of the Blood-driven web post-processing pipeline:
// HDR target, tone mapping, MSAA, effect passes, fallback, resize and context
// recovery. Uses only Node built-ins + headless Chrome (CDP).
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
const hp = await freePort(), cp = await freePort(), profile = `${process.env.TMPDIR || '/tmp'}/chrome-post-${process.pid}`;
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
  const nav = async url => { await cdp('Page.navigate', { url }); await sleep(450); };

  // Shared helpers injected into the test page.
  const HELPERS = `
    window.__P = { flags: 8230, tonemap: 8231, exp: 56, bloomT: 57, bloomS: 58,
      ssaoB: 59, ssaoI: 60, taaB: 61, dofF: 62, dofA: 63, dofR: 8240 };
    window.px = (gl, c) => { const b = new Uint8Array(c.width * c.height * 4);
      gl.readPixels(0, 0, c.width, c.height, gl.RGBA, gl.UNSIGNED_BYTE, b); return b; };
    window.pxAt = (b, c, x, y) => { const i = ((c.height - 1 - y) * c.width + x) * 4; return [b[i], b[i + 1], b[i + 2], b[i + 3]]; };
    window.setupFlat = (bridge, c, linear, flags, tm) => {
      const m = bridge.exports.memory.buffer, s = bridge.state;
      const sf = new Float32Array(m, s.sf, 12288), si = new Uint32Array(m, s.si, 16384);
      sf[0] = 0; sf[1] = 0; sf[3] = 0; sf[4] = 0; sf[5] = 3.5; sf[6] = 0; sf[7] = 0; sf[8] = 0;
      sf[9] = 0.9; sf[10] = 0.1; sf[11] = 100; sf[12] = c.width / c.height;
      sf[13] = 0.25; sf[14] = 0.25; sf[15] = 0.25;
      sf[16] = 0; sf[17] = 0; sf[18] = 1;
      sf[19] = 0; sf[20] = 0; sf[21] = 0;
      si[6] = 1; si[320] = 2; si[321] = 0; si[576] = 1; si[800] = 999;
      const o = 192; for (let i = 0; i < 16; i++) sf[o + i] = (i % 5 === 0) ? 1 : 0;
      sf[64] = linear * 4; sf[65] = linear * 4; sf[66] = linear * 4; sf[67] = 1;
      si[8230] = flags; si[8231] = tm || 0; sf[56] = 1;
      si[8240] = 4; sf[57] = 1; sf[58] = 0.8; sf[59] = 0.01; sf[60] = 0.75;
      sf[61] = 0.1; sf[62] = 0.4; sf[63] = 12;
    };
    window.toneFns = () => {
      const aces = x => Math.max(0, Math.min(1, (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14)));
      const srgb = c => c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 0.4166666667) - 0.055;
      const contrast = x => { x = Math.max(0, Math.min(1, x)); const x2 = x * x, x4 = x2 * x2;
        return Math.max(0, Math.min(1, 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232)); };
      const agx = c => { const e = [0.842479062253094 * c + 0.0784335999999992 * c + 0.0792237451477643 * c,
          0.0423282422610123 * c + 0.878468636469772 * c + 0.0791661274605434 * c,
          0.0423756549057051 * c + 0.0784336 * c + 0.879142973793104 * c].map(v =>
          contrast((Math.max(-12.47393, Math.min(4.026069, Math.log2(Math.max(v, 1e-10)))) + 12.47393) / 16.5));
        const o = [1.19687900512017 * e[0] - 0.0980208811401368 * e[1] - 0.0990297440797205 * e[2],
          -0.0528968517574562 * e[0] + 1.15190312990417 * e[1] - 0.0989611768448433 * e[2],
          -0.0529716355144438 * e[0] - 0.0980434501171241 * e[1] + 1.15107367264116 * e[2]];
        return Math.pow(Math.max(0, Math.min(1, o[0])), 2.2); };
      const enc = (kind, x) => { const v = kind === 1 ? aces(x) : kind === 2 ? agx(x) : Math.max(0, Math.min(1, x));
        return Math.round(srgb(v) * 255); };
      return { enc };
    };
  `;

  // ---- 1. flags=0 is bit-exact with the legacy direct path ----
  await nav(`${base}/js/web/test/harness.html`);
  await evalJS(HELPERS);
  const legacySimple = await evalJS(`(async () => {
    const c = document.getElementById('c');
    window.bridge = await window.mount(c, '../dist/cherry3d-web.wasm'); window.bridge.pause();
    const gl = c.getContext('webgl2');
    const { sf, si } = window.arrays();
    sf[0] = 0; sf[1] = 0; sf[3] = 0; sf[4] = 0; sf[5] = 3.5; sf[6] = 0; sf[7] = 0.6; sf[8] = 0; sf[12] = 640 / 360;
    for (let i = 0; i < 3; i++) window.bridge.frame(0);
    const b = window.px(gl, c);
    const h = await crypto.subtle.digest('SHA-256', b);
    return { hash: [...new Uint8Array(h)].map(x => x.toString(16).padStart(2, '0')).join(''), err: gl.getError() };
  })()`);
  const SIMPLE_OFF_HASH = '639312052dcf98a8ccdbd55cb188eb89c8c7a07ff1cfff53990a9791d7277979';
  if (legacySimple.hash !== SIMPLE_OFF_HASH || legacySimple.err !== 0)
    fail(`simple legacy hash changed: ${JSON.stringify(legacySimple)}`);
  console.log('ok: flags=0 simple image bit-exact', legacySimple.hash.slice(0, 12));

  // ---- 2. HDR destination + neutral/ACES/AgX tone mapping ----
  const tone = await evalJS(`(async () => {
    const c = document.getElementById('c'), gl = c.getContext('webgl2');
    const { enc } = window.toneFns();
    const out = {};
    for (const linear of [0.5, 1.0, 4.0]) {
      for (const [name, tm] of [['neutral', 0], ['aces', 1], ['agx', 2]]) {
        window.setupFlat(window.bridge, c, linear, 1, tm);
        window.bridge.frame(0); window.bridge.frame(0);
        const b = window.px(gl, c);
        out[linear + ':' + name] = { px: window.pxAt(b, c, c.width >> 1, c.height >> 1)[0], exp: enc(tm, linear), err: gl.getError() };
      }
    }
    return out;
  })()`);
  for (const [k, v] of Object.entries(tone)) {
    if (Math.abs(v.px - v.exp) > 1 || v.err !== 0) fail(`tonemap ${k}: got ${v.px}, expected ${v.exp}, err ${v.err}`);
  }
  if (!(tone['4:aces'].px > tone['1:aces'].px + 15 && tone['4:agx'].px > tone['1:agx'].px + 10))
    fail(`HDR target did not preserve >1 radiance: ${JSON.stringify(tone)}`);
  console.log('ok: HDR target + neutral/ACES/AgX tone mapping', JSON.stringify({
    n05: tone['0.5:neutral'].px, a05: tone['0.5:aces'].px, g05: tone['0.5:agx'].px,
    a1: tone['1:aces'].px, a4: tone['4:aces'].px, g4: tone['4:agx'].px }));

  // ---- 3. MSAA smooths silhouettes and resolves depth ----
  const msaa = await evalJS(`(async () => {
    const c = document.getElementById('c'), gl = c.getContext('webgl2');
    const render = flags => {
      const m = window.bridge.exports.memory.buffer, s = window.bridge.state;
      const sf = new Float32Array(m, s.sf, 12288), si = new Uint32Array(m, s.si, 16384);
      sf[0] = 0; sf[1] = 0; sf[3] = 0.6; sf[4] = 0.35; sf[5] = 3.2; sf[6] = 0; sf[7] = 0.4; sf[8] = 0;
      sf[9] = 0.9; sf[10] = 0.1; sf[11] = 100; sf[12] = c.width / c.height;
      sf[13] = 0.2; sf[14] = 0.2; sf[15] = 0.2; sf[16] = 0.3; sf[17] = 0.5; sf[18] = 0.8;
      sf[19] = 1; sf[20] = 1; sf[21] = 1; sf[22] = 0.05; sf[23] = 0.06; sf[24] = 0.09;
      si[6] = 1; si[320] = 0; si[321] = 0; si[576] = 1; si[800] = 999;
      const o = 192; for (let i = 0; i < 16; i++) sf[o + i] = 0;
      sf[o] = 1.3; sf[o + 5] = 1.3; sf[o + 10] = 1.3; sf[o + 15] = 1;
      const a = 0.7; sf[o] = Math.cos(a) * 1.3; sf[o + 2] = -Math.sin(a) * 1.3;
      sf[o + 8] = Math.sin(a) * 1.3; sf[o + 10] = Math.cos(a) * 1.3;
      sf[64] = 0.8; sf[65] = 0.3; sf[66] = 0.1; sf[67] = 1;
      si[8230] = flags; si[8231] = 0; sf[56] = 1;
      window.bridge.frame(0); window.bridge.frame(0);
      return window.px(gl, c);
    };
    const a = render(1), b = render(65);
    let diff = 0, edgeA = 0, edgeB = 0, maxD = 0;
    const bg = [13, 15, 23];
    for (let i = 0; i < a.length; i += 4) {
      const d = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
      if (d > 0) { diff++; if (d > maxD) maxD = d; }
      const isBgA = Math.abs(a[i] - bg[0]) + Math.abs(a[i + 1] - bg[1]) + Math.abs(a[i + 2] - bg[2]) < 12;
      const isBgB = Math.abs(b[i] - bg[0]) + Math.abs(b[i + 1] - bg[1]) + Math.abs(b[i + 2] - bg[2]) < 12;
      if (isBgA !== isBgB) { edgeA++; }
      if (!isBgB && !isBgA) edgeB++;
    }
    return { diff, maxD, err: gl.getError() };
  })()`);
  if (msaa.diff < 100 || msaa.err !== 0) fail(`MSAA did not alter edges: ${JSON.stringify(msaa)}`);
  console.log('ok: MSAA 4x changes silhouette pixels', JSON.stringify(msaa));

  // ---- 3b. Bloom spreads HDR energy, preserves dim/zero-strength images ----
  const bloom = await evalJS(`(async () => {
    const c = document.getElementById('c'), gl = c.getContext('webgl2');
    const scene = (linear, bright) => {
      const m = window.bridge.exports.memory.buffer, s = window.bridge.state;
      const sf = new Float32Array(m, s.sf, 12288), si = new Uint32Array(m, s.si, 16384);
      sf[0] = 0; sf[1] = 0; sf[3] = 0; sf[4] = 0; sf[5] = 3.5; sf[6] = 0; sf[7] = 0; sf[8] = 0;
      sf[9] = 0.9; sf[10] = 0.1; sf[11] = 100; sf[12] = c.width / c.height;
      sf[13] = 0.25; sf[14] = 0.25; sf[15] = 0.25; sf[16] = 0; sf[17] = 0; sf[18] = 1;
      sf[19] = 0; sf[20] = 0; sf[21] = 0;
      sf[22] = 0.05; sf[23] = 0.05; sf[24] = 0.05;
      if (bright) {
        si[6] = 1; si[320] = 2; si[321] = 0; si[576] = 1; si[800] = 999;
        const o = 192; for (let i = 0; i < 16; i++) sf[o + i] = 0;
        const sc = 0.18; sf[o] = sc; sf[o + 5] = sc; sf[o + 10] = sc; sf[o + 15] = 1;
        sf[64] = linear * 4; sf[65] = linear * 4; sf[66] = linear * 4; sf[67] = 1;
      } else {
        si[6] = 1; si[320] = 2; si[321] = 0; si[576] = 1; si[800] = 999;
        const o = 192; for (let i = 0; i < 16; i++) sf[o + i] = 0;
        sf[o] = 1; sf[o + 5] = 1; sf[o + 10] = 1; sf[o + 15] = 1;
        sf[64] = linear * 4; sf[65] = linear * 4; sf[66] = linear * 4; sf[67] = 1;
      }
      si[8230] = 1; si[8231] = 1; sf[56] = 1; si[8240] = 4; sf[57] = 1; sf[58] = 0.8; sf[59] = 0.01; sf[60] = 0.75;
      sf[61] = 0.1; sf[62] = 0.4; sf[63] = 12;
    };
    const render = (linear, bright, flags, strength) => {
      scene(linear, bright);
      const m = window.bridge.exports.memory.buffer, s = window.bridge.state;
      const si = new Uint32Array(m, s.si, 16384), sf = new Float32Array(m, s.sf, 12288);
      si[8230] = flags; sf[58] = strength;
      window.bridge.frame(0); window.bridge.frame(0);
      return window.px(gl, c);
    };
    const noBloom = render(1.6, true, 1, 0.8);
    const withBloom = render(1.6, true, 3, 0.8);
    const zeroStrength = render(1.6, true, 3, 0.0);
    const dimNo = render(0.5, false, 1, 0.8);
    const dimBloom = render(0.5, false, 3, 0.8);
    const w = c.width, h = c.height;
    const bg = [Math.round(255 * (0.05 <= 0.0031308 ? 12.92 * 0.05 : 1.055 * Math.pow(0.05, 0.4166666667) - 0.055)), 0, 0];
    let obj = 0, halo = 0, haloSum = 0, haloPx = 0, farChanged = 0, farPx = 0, zeroDiff = 0, dimDiff = 0;
    const lum = (b, x, y) => { const i = ((h - 1 - y) * w + x) * 4; return b[i] + b[i + 1] + b[i + 2]; };
    const isObj = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = ((h - 1 - y) * w + x) * 4;
      if (noBloom[i] > 80 || noBloom[i + 1] > 80) { isObj[y * w + x] = 1; obj++; }
    }
    for (let y = 3; y < h - 3; y++) for (let x = 3; x < w - 3; x++) {
      const i = ((h - 1 - y) * w + x) * 4;
      zeroDiff += Math.abs(noBloom[i] - zeroStrength[i]) + Math.abs(noBloom[i + 1] - zeroStrength[i + 1]) + Math.abs(noBloom[i + 2] - zeroStrength[i + 2]);
      dimDiff += Math.abs(dimNo[i] - dimBloom[i]) + Math.abs(dimNo[i + 1] - dimBloom[i + 1]) + Math.abs(dimNo[i + 2] - dimBloom[i + 2]);
      if (isObj[y * w + x]) continue;
      let near = false;
      for (let dy = -6; dy <= 6 && !near; dy++) for (let dx = -6; dx <= 6; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < w && ny < h && isObj[ny * w + nx]) { near = true; break; }
      }
      if (near) {
        const d = (withBloom[i] - noBloom[i]) + (withBloom[i + 1] - noBloom[i + 1]) + (withBloom[i + 2] - noBloom[i + 2]);
        if (d > 6) halo++;
        haloSum += d; haloPx++;
      } else {
        let far = true;
        for (let dy = -96; dy <= 96 && far; dy++) for (let dx = -96; dx <= 96; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < w && ny < h && isObj[ny * w + nx]) { far = false; break; }
        }
        if (far) { farChanged += Math.abs(withBloom[i] - noBloom[i]) + Math.abs(withBloom[i + 1] - noBloom[i + 1]) + Math.abs(withBloom[i + 2] - noBloom[i + 2]); farPx++; }
      }
    }
    return { obj, halo, haloSum, haloAvg: haloPx ? +(haloSum / haloPx / 3).toFixed(3) : 0, farChanged, farPx, farAvg: farPx ? +(farChanged / farPx / 3).toFixed(3) : 0, zeroDiff, dimDiff, err: gl.getError() };
  })()`);
  if (bloom.obj < 1000 || bloom.halo < 150 || bloom.farAvg > bloom.haloAvg * 0.45 || bloom.farAvg > 45 || bloom.zeroDiff !== 0 || bloom.dimDiff !== 0 || bloom.err !== 0)
    fail(`bloom behavior wrong: ${JSON.stringify(bloom)}`);
  console.log('ok: bloom halo spreads broadly, far field dimmer, dim/strength=0 bit-exact', JSON.stringify(bloom));

  // ---- 3c. SSAO darkens occluded background edges, leaves flats intact ----
  const ssao = await evalJS(`(async () => {
    const c = document.getElementById('c'), gl = c.getContext('webgl2');
    const setup = (flags, intensity) => {
      const m = window.bridge.exports.memory.buffer, s = window.bridge.state;
      const sf = new Float32Array(m, s.sf, 12288), si = new Uint32Array(m, s.si, 16384);
      sf[0] = 0; sf[1] = 0; sf[3] = 0; sf[4] = 0; sf[5] = 3.5; sf[6] = 0; sf[7] = 0; sf[8] = 0;
      sf[9] = 0.9; sf[10] = 1; sf[11] = 10; sf[12] = c.width / c.height;
      sf[13] = 0.25; sf[14] = 0.25; sf[15] = 0.25; sf[16] = 0; sf[17] = 0; sf[18] = 1;
      sf[19] = 0; sf[20] = 0; sf[21] = 0; sf[22] = 0.05; sf[23] = 0.05; sf[24] = 0.05;
      si[7] = 2; si[6] = 2; si[800] = 999;
      si[320] = 2; si[321] = 0; si[576] = 1;
      si[322] = 2; si[323] = 1; si[577] = 1;
      const o0 = 192, o1 = 208;
      for (let i = 0; i < 32; i++) sf[192 + i] = 0;
      sf[o0] = 1; sf[o0 + 5] = 1; sf[o0 + 10] = 1; sf[o0 + 15] = 1; sf[o0 + 14] = -1;
      const sc = 0.14; sf[o1] = sc; sf[o1 + 5] = sc; sf[o1 + 10] = sc; sf[o1 + 15] = 1; sf[o1 + 14] = 0.5;
      sf[64] = 2; sf[65] = 2; sf[66] = 2; sf[67] = 1;
      sf[68] = 2.8; sf[69] = 2.8; sf[70] = 2.8; sf[71] = 1;
      si[8230] = flags; si[8231] = 0; sf[56] = 1; si[8240] = 3; sf[57] = 1; sf[58] = 0.8; sf[59] = 0.01; sf[60] = intensity;
      sf[61] = 0.1; sf[62] = 0.4; sf[63] = 12;
    };
    const render = (flags, intensity) => {
      setup(flags, intensity);
      window.bridge.frame(0); window.bridge.frame(0);
      return window.px(gl, c);
    };
    const base = render(1, 0.75);
    const ao = render(5, 0.75);
    const zero = render(5, 0.0);
    const msaa = render(69, 0.75);
    const w = c.width, h = c.height;
    const fg = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = ((h - 1 - y) * w + x) * 4;
      if (base[i] > 205) fg[y * w + x] = 1;
    }
    let edgeDark = 0, fgChanged = 0, fgEdgeChanged = 0, farChanged = 0, zeroDiff = 0, msaaDark = 0;
    const nearFg = (x, y, r) => {
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < w && ny < h && fg[ny * w + nx]) return true;
      }
      return false;
    };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = ((h - 1 - y) * w + x) * 4;
      zeroDiff += Math.abs(base[i] - zero[i]) + Math.abs(base[i + 1] - zero[i + 1]) + Math.abs(base[i + 2] - zero[i + 2]);
      if (fg[y * w + x]) {
        let nearBg = false;
        for (let dy = -3; dy <= 3 && !nearBg; dy++) for (let dx = -3; dx <= 3; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h || !fg[ny * w + nx]) { nearBg = true; break; }
        }
        const changedPx = Math.abs(base[i] - ao[i]) + Math.abs(base[i + 1] - ao[i + 1]) > 2;
        if (changedPx) { if (nearBg) fgEdgeChanged++; else fgChanged++; }
      } else if (nearFg(x, y, 2)) {
        if (base[i] - ao[i] > 8) edgeDark++;
        if (base[i] - msaa[i] > 8) msaaDark++;
      } else if (!nearFg(x, y, 28)) {
        farChanged += Math.abs(base[i] - ao[i]) + Math.abs(base[i + 1] - ao[i + 1]) + Math.abs(base[i + 2] - ao[i + 2]);
      }
    }
    return { edgeDark, fgChanged, fgEdgeChanged, farChanged, zeroDiff, msaaDark, err: gl.getError() };
  })()`);
  if (ssao.edgeDark < 100 || ssao.fgChanged !== 0 || ssao.farChanged !== 0 || ssao.zeroDiff > 2000 || ssao.msaaDark < 100 || ssao.err !== 0)
    fail(`SSAO behavior wrong: ${JSON.stringify(ssao)}`);
  console.log('ok: SSAO darkens occluded edges, flats/far field unchanged, MSAA depth resolves', JSON.stringify(ssao));

  // ---- 3d. FXAA 3.11 smooths edges, leaves flats intact and skips far pixels ----
  const fxaa = await evalJS(`(async () => {
    const c = document.getElementById('c'), gl = c.getContext('webgl2');
    const setup = flags => {
      const m = window.bridge.exports.memory.buffer, s = window.bridge.state;
      const sf = new Float32Array(m, s.sf, 12288), si = new Uint32Array(m, s.si, 16384);
      sf[0] = 0; sf[1] = 0; sf[3] = 0; sf[4] = 0; sf[5] = 3.5; sf[6] = 0; sf[7] = 0; sf[8] = 0;
      sf[9] = 0.9; sf[10] = 0.1; sf[11] = 100; sf[12] = c.width / c.height;
      sf[13] = 0.25; sf[14] = 0.25; sf[15] = 0.25; sf[16] = 0; sf[17] = 0; sf[18] = 1;
      sf[19] = 0; sf[20] = 0; sf[21] = 0; sf[22] = 0.05; sf[23] = 0.05; sf[24] = 0.05;
      si[7] = 2; si[6] = 2; si[800] = 999;
      si[320] = 2; si[321] = 0; si[576] = 1;
      si[322] = 2; si[323] = 1; si[577] = 1;
      for (let i = 0; i < 32; i++) sf[192 + i] = 0;
      sf[192] = 1; sf[197] = 1; sf[202] = 1; sf[207] = 1; sf[204] = -4;
      sf[208] = 1; sf[213] = 1; sf[218] = 1; sf[223] = 1; sf[220] = 4;
      sf[64] = 3.2; sf[65] = 3.2; sf[66] = 3.2; sf[67] = 1;
      sf[68] = 0.2; sf[69] = 0.2; sf[70] = 0.2; sf[71] = 1;
      si[8230] = flags; si[8231] = 0; sf[56] = 1; si[8240] = 4; sf[57] = 1; sf[58] = 0.8; sf[59] = 0.01; sf[60] = 0.75;
      sf[61] = 0.1; sf[62] = 0.4; sf[63] = 12;
    };
    const render = flags => { setup(flags); window.bridge.frame(0); window.bridge.frame(0); return window.px(gl, c); };
    const base = render(1), aa = render(9);
    const w = c.width, h = c.height;
    let changed = 0, farChanged = 0, midBase = 0, midAa = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = ((h - 1 - y) * w + x) * 4;
      const d = Math.abs(base[i] - aa[i]) + Math.abs(base[i + 1] - aa[i + 1]) + Math.abs(base[i + 2] - aa[i + 2]);
      if (d > 0) { changed++; if (Math.abs(x - 320) > 16) farChanged++; }
      if (x > 300 && x < 340) {
        if (base[i] > 70 && base[i] < 220) midBase++;
        if (aa[i] > 70 && aa[i] < 220) midAa++;
      }
    }
    const maxGrad = img => { let m = 0;
      for (let y = 0; y < h; y++) for (let x = 300; x < 340; x++) {
        const i = ((h - 1 - y) * w + x) * 4, j = i + 4;
        const g = Math.abs(img[i] - img[j]);
        if (g > m) m = g;
      } return m; };
    const gBase = maxGrad(base), gAa = maxGrad(aa);
    window.setupFlat(window.bridge, c, 0.5, 1, 0); window.bridge.frame(0); window.bridge.frame(0); const flatBase = window.px(gl, c);
    window.setupFlat(window.bridge, c, 0.5, 9, 0); window.bridge.frame(0); window.bridge.frame(0); const flatAa = window.px(gl, c);
    let flatDiff = 0; for (let i = 0; i < flatBase.length; i += 4) flatDiff += Math.abs(flatBase[i] - flatAa[i]);
    return { changed, farChanged, midBase, midAa, gBase, gAa, flatDiff, err: gl.getError() };
  })()`);
  if (fxaa.changed < 50 || fxaa.farChanged !== 0 || fxaa.midAa <= fxaa.midBase ||
      fxaa.gAa >= fxaa.gBase || fxaa.flatDiff !== 0 || fxaa.err !== 0)
    fail(`FXAA behavior wrong: ${JSON.stringify(fxaa)}`);
  console.log('ok: FXAA 3.11 smooths edges, flats/far pixels unchanged', JSON.stringify(fxaa));

  // ---- 3e. TAA jitter, temporal convergence and reprojection ----
  const taa = await evalJS(`(async () => {
    const c = document.getElementById('c'), gl = c.getContext('webgl2');
    const setup = (flags, opts) => {
      const m = window.bridge.exports.memory.buffer, s = window.bridge.state;
      const sf = new Float32Array(m, s.sf, 12288), si = new Uint32Array(m, s.si, 16384);
      sf[0] = 0; sf[1] = 0; sf[3] = 0; sf[4] = 0; sf[5] = 3.5; sf[6] = 0; sf[7] = 0; sf[8] = 0;
      sf[9] = 0.9; sf[10] = 0.1; sf[11] = 100; sf[12] = c.width / c.height;
      sf[13] = 0.25; sf[14] = 0.25; sf[15] = 0.25; sf[16] = 0; sf[17] = 0; sf[18] = 1;
      sf[19] = 0; sf[20] = 0; sf[21] = 0; sf[22] = 0.05; sf[23] = 0.05; sf[24] = 0.05;
      si[6] = 1; si[320] = 2; si[321] = 0; si[576] = 1; si[800] = 999;
      const o = 192; for (let i = 0; i < 16; i++) sf[o + i] = 0;
      const sc = opts.scale || 0.05, rot = opts.rot || 0;
      const cr = Math.cos(rot) * sc, sr = Math.sin(rot) * sc;
      sf[o] = cr; sf[o + 1] = sr; sf[o + 4] = -sr; sf[o + 5] = cr; sf[o + 10] = sc; sf[o + 15] = 1;
      sf[64] = 3.2; sf[65] = 3.2; sf[66] = 3.2; sf[67] = 1;
      si[8230] = flags; si[8231] = 0; sf[56] = 1; si[8240] = 4; sf[57] = 1; sf[58] = 0.8; sf[59] = 0.01; sf[60] = 0.75;
      sf[61] = opts.blend === undefined ? 0.1 : opts.blend; sf[62] = 0.4; sf[63] = 12;
      if (opts.tx !== undefined) sf[6] = opts.tx;
    };
    const render = (flags, opts) => { setup(flags, opts); window.bridge.frame(0); return window.px(gl, c); };
    const w = c.width, h = c.height;
    const diff = (a, b) => { let n = 0, sum = 0; for (let i = 0; i < a.length; i += 4) {
      const d = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
      if (d > 0) { n++; sum += d; } } return { n, sum }; };
    const mid = b => { let n = 0; for (let i = 0; i < b.length; i += 4) if (b[i] > 70 && b[i] < 220) n++; return n; };
    const centroid = b => { let sx = 0, sy = 0, n = 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = ((h - 1 - y) * w + x) * 4;
        if (b[i] > 120) { sx += x; sy += y; n++; }
      } return n ? [Math.round(sx / n), Math.round(sy / n)] : [0, 0]; };
    const patch = (b, cx, cy) => { let s = 0, n = 0;
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
        const x = Math.max(0, Math.min(w - 1, cx + dx)), y = Math.max(0, Math.min(h - 1, cy + dy));
        s += b[((h - 1 - y) * w + x) * 4]; n++;
      } return s / n; };

    // A) Jitter: two consecutive raw frames (blend=1) differ only at edges.
    setup(17, { scale: 0.3, rot: 0.5, blend: 1 });
    window.bridge.frame(0); const j0 = window.px(gl, c);
    window.bridge.frame(0); const j1 = window.px(gl, c);
    const jit = diff(j0, j1);

    // B) Static convergence: TAA smooths diagonal edges over time.
    const noTaa = render(1, { scale: 0.3, rot: 0.5 });
    setup(17, { scale: 0.3, rot: 0.5, blend: 0.35 });
    window.bridge.frame(0);
    for (let i = 0; i < 14; i++) window.bridge.frame(0);
    const taaA = window.px(gl, c);
    window.bridge.frame(0);
    const taaB = window.px(gl, c);
    const conv = { noMid: mid(noTaa), taaMid: mid(taaA), stepDiff: diff(taaA, taaB) };

    // C) Reprojection: camera target pans so the object shifts; history follows it.
    const cur0 = render(1, { scale: 0.05, tx: 0.0 });
    const cur1 = render(1, { scale: 0.05, tx: 0.6 });
    const c0 = centroid(cur0), c1 = centroid(cur1);
    setup(17, { scale: 0.05, tx: 0.0, blend: 0.5 });
    window.bridge.frame(0); // seed history
    setup(17, { scale: 0.05, tx: 0.6, blend: 0.5 });
    window.bridge.frame(0);
    const ta = window.px(gl, c);
    const newCur = patch(cur1, c1[0], c1[1]), newTaa = patch(ta, c1[0], c1[1]);
    const oldCur = patch(cur1, c0[0], c0[1]), oldTaa = patch(ta, c0[0], c0[1]);
    const newNaive = 0.5 * patch(cur1, c1[0], c1[1]) + 0.5 * patch(cur0, c1[0], c1[1]);
    const oldNaive = 0.5 * patch(cur1, c0[0], c0[1]) + 0.5 * patch(cur0, c0[0], c0[1]);
    return { jit, conv, c0, c1, newCur, newTaa, newNaive, oldCur, oldTaa, oldNaive, err: gl.getError() };
  })()`);
  if (taa.jit.n < 50 || taa.jit.n > 120000 || taa.conv.taaMid <= taa.conv.noMid * 1.3 ||
      Math.abs(taa.newTaa - taa.newCur) > 14 || Math.abs(taa.oldTaa - taa.oldCur) > 14 ||
      Math.abs(taa.newTaa - taa.newNaive) < 15 || taa.err !== 0)
    fail(`TAA behavior wrong: ${JSON.stringify(taa)}`);
  console.log('ok: TAA jitter, convergence and reprojection', JSON.stringify(taa));

  // ---- 3f. DOF blurs out-of-focus depths, keeps focus sharp, aperture 0 exact ----
  const dof = await evalJS(`(async () => {
    const c = document.getElementById('c'), gl = c.getContext('webgl2');
    const setup = (flags, focus, aperture, radius = 4) => {
      const m = window.bridge.exports.memory.buffer, s = window.bridge.state;
      const sf = new Float32Array(m, s.sf, 12288), si = new Uint32Array(m, s.si, 16384);
      sf[0] = 0; sf[1] = 0; sf[3] = 0; sf[4] = 0; sf[5] = 3.5; sf[6] = 0; sf[7] = 0; sf[8] = 0;
      sf[9] = 0.9; sf[10] = 1; sf[11] = 10; sf[12] = c.width / c.height;
      sf[13] = 0.25; sf[14] = 0.25; sf[15] = 0.25; sf[16] = 0; sf[17] = 0; sf[18] = 1;
      sf[19] = 0; sf[20] = 0; sf[21] = 0; sf[22] = 0.05; sf[23] = 0.05; sf[24] = 0.05;
      const nStripe = 6, meshN = nStripe * 2;
      si[7] = 1; si[6] = meshN; si[800] = 999;
      for (let i = 0; i < meshN; i++) {
        si[320 + i * 2] = 2; si[320 + i * 2 + 1] = 0; si[576 + i] = 1;
        const o = 192 + i * 16;
        for (let k = 0; k < 16; k++) sf[o + k] = 0;
        const scx = 0.004, scy = 0.30;
        sf[o] = scx; sf[o + 5] = scy; sf[o + 10] = 1; sf[o + 15] = 1;
        const left = i < nStripe, k = left ? i : i - nStripe;
        sf[o + 12] = left ? (-1.9 + k * 0.22) : (2.1 + k * 0.22);
        sf[o + 14] = left ? 1.0 : -2.0;
      }
      sf[64] = 3.2; sf[65] = 3.2; sf[66] = 3.2; sf[67] = 1;
      si[8230] = flags; si[8231] = 0; sf[56] = 1; si[8240] = radius;
      sf[57] = 1; sf[58] = 0.8; sf[59] = 0.01; sf[60] = 0.75;
      sf[61] = 0.1; sf[62] = focus; sf[63] = aperture;
    };
    const render = (flags, focus, aperture, radius = 4) => {
      setup(flags, focus, aperture, radius); window.bridge.frame(0); return window.px(gl, c);
    };
    const nearD = (2.5 - 1) / 9, farD = (5.5 - 1) / 9;
    const base = render(1, nearD, 12);
    const dofNear = render(33, nearD, 12);
    const dofFar = render(33, farD, 12);
    const dofR3 = render(33, farD, 12, 3);
    const dofR8 = render(33, farD, 12, 8);
    const zeroAp = render(33, nearD, 0);
    const w = c.width, h = c.height;
    const stats = (img, x0, x1) => {
      let bright = 0, sumBright = 0, gap = 0, gapSum = 0, exact = 0, brightPx = 0, zeroDiff = 0;
      for (let y = 0; y < h; y++) for (let x = x0; x < x1; x++) {
        const i = ((h - 1 - y) * w + x) * 4;
        zeroDiff += Math.abs(base[i] - zeroAp[i]);
        if (base[i] > 140) {
          brightPx++; sumBright += img[i];
          if (img[i] === base[i]) exact++;
          if (img[i] > 140) bright++;
        } else if (base[i] < 90) {
          gap++; gapSum += img[i];
        }
      }
      return { brightPx, bright, meanBright: brightPx ? sumBright / brightPx : 0,
        meanGap: gap ? gapSum / gap : 0, exact, zeroDiff };
    };
    const baseLeft = stats(base, 0, w >> 1), baseRight = stats(base, w >> 1, w);
    const leftNear = stats(dofNear, 0, w >> 1), leftFar = stats(dofFar, 0, w >> 1);
    const rightNear = stats(dofNear, w >> 1, w), rightFar = stats(dofFar, w >> 1, w);
    const spread = img => {
      let n = 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < (w >> 1); x++) {
        const i = ((h - 1 - y) * w + x) * 4;
        if (base[i] < 90 && img[i] > 140) n++;
      }
      return n;
    };
    const radiusSpread = [spread(dofR3), spread(dofFar), spread(dofR8)];
    let zeroAll = 0;
    for (let i = 0; i < base.length; i += 4) zeroAll += Math.abs(base[i] - zeroAp[i]);
    return { nearD, farD, baseLeft, baseRight, leftNear, leftFar, rightNear, rightFar,
      radiusSpread, zeroAll, err: gl.getError() };
  })()`);
  if (dof.leftNear.brightPx < 100 || dof.rightFar.brightPx < 50 ||
      dof.leftNear.exact !== dof.leftNear.brightPx || dof.rightFar.exact !== dof.rightFar.brightPx ||
      !(dof.leftFar.meanBright < dof.leftNear.meanBright - 8) ||
      !(dof.leftFar.meanBright > 120) ||
      !(dof.rightNear.meanBright < dof.rightFar.meanBright - 8) ||
      !(dof.rightNear.meanBright > 100) ||
      !(dof.radiusSpread[0] < dof.radiusSpread[1] && dof.radiusSpread[1] < dof.radiusSpread[2]) ||
      dof.zeroAll !== 0 || dof.err !== 0)
    fail(`DOF behavior wrong: ${JSON.stringify(dof)}`);
  console.log('ok: DOF focus sharp / out-of-focus blur grows with radius / aperture 0 exact', JSON.stringify(dof));

  // ---- 4. RGBA8 fallback when EXT_color_buffer_float is missing ----
  const fallback = await evalJS(`(async () => {
    const c = document.getElementById('c');
    window.bridge.dispose();
    const orig = WebGL2RenderingContext.prototype.getExtension;
    WebGL2RenderingContext.prototype.getExtension = function (n) {
      if (n === 'EXT_color_buffer_float') return null;
      return orig.call(this, n);
    };
    window.bridge = await window.mount(c, '../dist/cherry3d-web.wasm'); window.bridge.pause();
    const gl = c.getContext('webgl2');
    window.setupFlat(window.bridge, c, 4.0, 1, 1);
    window.bridge.frame(0); window.bridge.frame(0);
    const b = window.px(gl, c);
    const { enc } = window.toneFns();
    WebGL2RenderingContext.prototype.getExtension = orig;
    return { px: window.pxAt(b, c, c.width >> 1, c.height >> 1)[0], expClamped: enc(1, 1.0), err: gl.getError() };
  })()`);
  if (Math.abs(fallback.px - fallback.expClamped) > 1 || fallback.err !== 0)
    fail(`RGBA8 fallback wrong: ${JSON.stringify(fallback)}`);
  console.log('ok: RGBA8 fallback without EXT_color_buffer_float', JSON.stringify(fallback));

  // ---- 5. Resize and context loss recreate targets without leaks ----
  const lifecycle = await evalJS(`(async () => {
    const c = document.getElementById('c');
    window.bridge.dispose();
    const live = window.__live = { tex: 0, fb: 0, rb: 0 };
    const P = WebGL2RenderingContext.prototype;
    for (const [mk, ck, del] of [['createTexture', 'tex', 'deleteTexture'],
      ['createFramebuffer', 'fb', 'deleteFramebuffer'], ['createRenderbuffer', 'rb', 'deleteRenderbuffer']]) {
      const origC = P[mk], origD = P[del];
      P[mk] = function () { live[ck]++; return origC.call(this); };
      P[del] = function (o) { if (o) live[ck]--; return origD.call(this, o); };
    }
    window.bridge = await window.mount(c, '../dist/cherry3d-web.wasm'); window.bridge.pause();
    const gl = c.getContext('webgl2');
    window.setupFlat(window.bridge, c, 0.5, 65, 1);
    window.bridge.frame(0); window.bridge.frame(0);
    const start = { ...live };
    const sizes = [[500, 300], [400, 240], [500, 300], [400, 240]];
    for (const [w, h] of sizes) {
      c.style.width = w + 'px'; c.style.height = h + 'px';
      window.bridge.frame(0); window.bridge.frame(0);
    }
    const afterResize = { ...live };
    let nonBg = 0; const b = window.px(gl, c);
    for (let i = 0; i < b.length; i += 4) if (b[i] > 25 || b[i + 1] > 25 || b[i + 2] > 25) nonBg++;
    window.bridge.dispose();
    const afterDispose = { ...live };
    // Context loss/restore in a fresh mount: targets and programs must be recreated.
    window.bridge = await window.mount(c, '../dist/cherry3d-web.wasm'); window.bridge.pause();
    const gl2 = c.getContext('webgl2');
    window.setupFlat(window.bridge, c, 0.5, 65, 1);
    window.bridge.frame(0); window.bridge.frame(0);
    const ext = gl2.getExtension('WEBGL_lose_context');
    ext.loseContext(); await new Promise(r => setTimeout(r, 150));
    ext.restoreContext(); await new Promise(r => setTimeout(r, 400));
    window.bridge.frame(0); window.bridge.frame(0);
    const restored = !gl2.isContextLost();
    const b2 = window.px(gl2, c);
    let nonBg2 = 0; for (let i = 0; i < b2.length; i += 4) if (b2[i] > 25 || b2[i + 1] > 25 || b2[i + 2] > 25) nonBg2++;
    const err = gl2.getError();
    window.bridge.dispose();
    return { start, afterResize, nonBg, restored, nonBg2, err, afterDispose };
  })()`);
  if (lifecycle.afterResize.tex > lifecycle.start.tex + 2 || lifecycle.afterResize.fb > lifecycle.start.fb + 2 ||
      lifecycle.afterResize.rb > lifecycle.start.rb + 2)
    fail(`resize leaked targets: ${JSON.stringify(lifecycle)}`);
  if (!lifecycle.restored || lifecycle.nonBg < 100 || lifecycle.nonBg2 < 100 || lifecycle.err !== 0)
    fail(`context recovery with post failed: ${JSON.stringify(lifecycle)}`);
  if (lifecycle.afterDispose.tex > 0 || lifecycle.afterDispose.fb > 0 || lifecycle.afterDispose.rb > 0)
    fail(`dispose leaked GL objects: ${JSON.stringify(lifecycle)}`);
  console.log('ok: resize/context-loss recreate targets, dispose frees all', JSON.stringify(lifecycle));

  // ---- 6. GLB legacy hash is bit-exact with flags=0 ----
  await nav(`${base}/js/web/test/gltf-harness.html`);
  const legacyGltf = await evalJS(`(async () => {
    const base = '${base}';
    await window.mountGltf(base + '/films/showcase/assets/DamagedHelmet.glb',
      base + '/films/showcase/assets/studio_small_09_1k.hdr');
    const { sf } = window.arrays(); sf[0] = 0; sf[1] = 0;
    for (let i = 0; i < 3; i++) window.bridge.frame(0);
    const b = window.pixels();
    const h = await crypto.subtle.digest('SHA-256', b);
    return { hash: [...new Uint8Array(h)].map(x => x.toString(16).padStart(2, '0')).join(''), err: window.gl.getError() };
  })()`);
  // Blood 0.0.27 upgraded first-party `math`: `Mat4.look_to_rh` now
  // re-orthogonalizes the right vector (`s0 - f * dot(s0, f)`), shifting 6 f32
  // words of the 3 view-projection matrix uploads by <= 2.46e-7 (<= 2 ULP).
  // UV transforms, model/normal matrices, lights, textures and HDR/BRDF LUT
  // are bit-identical; sf/df/du states are unchanged. Measured vs 0.0.26:
  // 38/262144 px differ, max 3/255, mean 1.33/255 over changed channels
  // (7.25e-5/255 over the whole image), deterministic across two runs
  // (sha256 of the 512x512 RGBA frame = 53ef6d06...).
  // 2027-01-01 (acta `bench/comparison-threejs.md`, feat/taa): the coarsest IBL
  // mip now integrates the exact cosine-weighted hemisphere instead of a biased
  // folded three-face GGX approximation (0.797 -> 0.831 for +Y of the studio
  // HDR neutral reference; -X 0.592 -> 0.828). Measured on this 512x512 frame:
  // 25230/262144 px change, max 6/255, mean 1.47/255 over changed channels.
  // 2027-01-01 (migración de toolchain a Blood 0.0.30, que actualiza los
  // paquetes first-party `math`, `shader` y `color` del lock): medido contra
  // el wasm compilado con 0.0.28 sobre el mismo código, 40/262144 px cambian
  // (37 con dif <= 2/255 por redondeo; 3 píxeles aislados de borde/cambio de
  // rama con max 159/255), media 11.96/255 sobre canales cambiados
  // (0.0031/255 sobre toda la imagen), determinista entre ejecuciones
  // (sha256 = d28de2395d31...).
  // 2027-01-02 (G1b): el filtro PCF por defecto del GLB pasa de 9 lecturas
  // manuales a 5 muestras Vogel con comparación hardware, igual que three.js
  // r188; cambia la penumbra (no el resto de la imagen). Medido contra el
  // wasm anterior en la misma escena: 8782/262144 px cambian, max 13/255,
  // media 1.34/255 sobre canales cambiados (0.030/255 sobre toda la imagen);
  // MAE frente a three.js r188 en pbr_accuracy baja de 0.4333 a 0.4263 (GL2)
  // y de 0.4321 a 0.4251 (WebGPU), determinista entre ejecuciones
  // (sha256 = 7bad5e0bac3d...).
  const GLTF_OFF_HASH = '7bad5e0bac3d9551b7044c1ea7473a0d04e716e0e19c91a9beadaa7378627737';
  if (legacyGltf.hash !== GLTF_OFF_HASH || legacyGltf.err !== 0)
    fail(`gltf legacy hash changed: ${JSON.stringify(legacyGltf)}`);
  console.log('ok: flags=0 GLB image bit-exact', legacyGltf.hash.slice(0, 12));

  const gltfPost = await evalJS(`(() => {
    const c = document.getElementById('c'), gl = window.gl;
    const base = window.pixels();
    const m = window.bridge.exports.memory.buffer, s = window.bridge.state;
    const sf = new Float32Array(m, s.sf, 12288), si = new Uint32Array(m, s.si, 16384);
    si[8230] = 1 | 2 | 4 | 8 | 16 | 32 | 64; si[8231] = 1; sf[56] = 1; sf[62] = 0.4; sf[63] = 12; sf[57] = 1; sf[58] = 0.8;
    window.bridge.frame(0); window.bridge.frame(0);
    const img = window.pixels();
    let diff = 0, nonBg = 0;
    for (let i = 0; i < img.length; i += 4) {
      if (img[i] + img[i + 1] + img[i + 2] > 60) nonBg++;
      if (Math.abs(img[i] - base[i]) + Math.abs(img[i + 1] - base[i + 1]) + Math.abs(img[i + 2] - base[i + 2]) > 8) diff++;
    }
    return { diff, nonBg, err: gl.getError(), words: window.bridge.frame(0) };
  })()`);
  if (gltfPost.diff < 5000 || gltfPost.nonBg < 5000 || gltfPost.err !== 0)
    fail(`GLB combined post failed: ${JSON.stringify(gltfPost)}`);
  console.log('ok: GLB combined post (HDR+MSAA+SSAO+DOF+TAA+bloom+FXAA+ACES)', JSON.stringify(gltfPost));

  if (errors.length) fail(`console/page errors: ${errors.slice(0, 8).join(' | ')}`);
  console.log('ALL POST CHECKS PASSED');
  cleanup();
} catch (e) { fail(String(e.stack || e)); }
