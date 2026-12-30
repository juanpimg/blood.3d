// Headless Chrome pixel checks of the optional typed API and the 6 package
// examples, loading the installed @cherry3d/web package with plain
// <script type="module"> (no bundler). Node built-ins only.
//   node js/web/test/api-browser-test.mjs --root /path/to/consumer \
//     --prefix /node_modules/@cherry3d/web/examples
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';

const arg = (k, d) => {
  const i = process.argv.indexOf(k);
  return i < 0 ? d : process.argv[i + 1];
};
const ROOT = path.resolve(arg('--root', '.'));
const PREFIX = arg('--prefix', '/js/web/examples');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm',
  '.json': 'application/json', '.css': 'text/css', '.glb': 'model/gltf-binary',
  '.bin': 'application/octet-stream', '.wgsl': 'text/plain' };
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
const profile = `${process.env.TMPDIR || '/tmp'}/chrome-api-${process.pid}`;
await new Promise(r => server.listen(hp, '127.0.0.1', r));
const chrome = spawn('google-chrome-stable', [
  '--headless=new', '--use-angle=gl', '--no-sandbox', '--disable-dev-shm-usage',
  `--remote-debugging-port=${cp}`, `--user-data-dir=${profile}`,
  '--window-size=800,600', 'about:blank',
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
  // Helpers injected into every example page.
  const HELPERS = `
    window.shot = (t) => {
      const app = window.app; app.pause();
      if (typeof t === 'number') { app.frame(t); app.frame(t); }
      const c = document.querySelector('canvas'), gl = c.getContext('webgl2');
      const b = new Uint8Array(c.width * c.height * 4);
      gl.readPixels(0, 0, c.width, c.height, gl.RGBA, gl.UNSIGNED_BYTE, b);
      const at = (x, y) => { const i = ((c.height - 1 - y) * c.width + x) * 4;
        return [b[i], b[i + 1], b[i + 2]]; };
      const count = (r, g, bl, tol = 6) => { let n = 0;
        for (let i = 0; i < b.length; i += 4)
          if (Math.abs(b[i]-r) <= tol && Math.abs(b[i+1]-g) <= tol && Math.abs(b[i+2]-bl) <= tol) n++;
        return n; };
      return { b, w: c.width, h: c.height, at, count, center: at(c.width >> 1, c.height >> 1),
        corner: at(4, 4), err: gl.getError(), si: app.si(), sf: app.sf() };
    };
    window.diff = (a, b) => { let n = 0, max = 0;
      for (let i = 0; i < a.length; i += 4) {
        const d = Math.abs(a[i]-b[i]) + Math.abs(a[i+1]-b[i+1]) + Math.abs(a[i+2]-b[i+2]);
        if (d > 12) n++;
        if (d > max) max = d;
      }
      return { n, max }; };
  `;
  const nav = async name => {
    errors.length = 0;
    await cdp('Page.navigate', { url: `${base}${PREFIX}/${name}.html` });
    for (let i = 0; i < 80 && !(await evalJS(`window.app && window.app.frames > 2`)); i++) await sleep(100);
    await evalJS(HELPERS);
    check(!errors.length, `${name}: page errors ${errors.slice(0, 3).join(' | ')}`);
  };

  // 1. Cube: orange pixels, deterministic rotation over time.
  await nav('api-cube');
  const cube = await evalJS(`(() => {
    const a = window.shot(0), b = window.shot(1.0);
    return { bg: a.corner, center: a.center, orange: a.count(235, 100, 33, 12),
      diff: window.diff(a.b, b.b), err: a.err, frames: window.app.frames };
  })()`);
  check(cube.bg[0] === 13 && cube.err === 0, `cube background/gl: ${JSON.stringify(cube)}`);
  check(cube.orange > 10000 && cube.diff.n > 1000, `cube pixels/motion: ${JSON.stringify(cube)}`);
  console.log('ok: api-cube', JSON.stringify(cube));

  // 2. glTF with a looping rotation clip.
  await nav('api-gltf');
  const gltf = await evalJS(`(() => {
    const a = window.shot(0), b = window.shot(1.0);
    return { clips: window.app.clipCount, bg: a.corner, model: a.count(182, 126, 78, 14),
      diff: window.diff(a.b, b.b), err: a.err };
  })()`);
  check(gltf.clips >= 1 && gltf.model > 5000 && gltf.diff.n > 500 && gltf.err === 0,
    `gltf pixels/animation: ${JSON.stringify(gltf)}`);
  console.log('ok: api-gltf', JSON.stringify(gltf));

  // 3. Lights and shadows: cascaded directional + shadow-casting spot light.
  await nav('api-lights');
  const lights = await evalJS(`(() => {
    const a = window.shot(0);
    return { floor: a.count(190, 189, 190, 6), cube: a.count(210, 141, 80, 12),
      cascades: a.si[9006], punctual: a.si[9000], lightFlags: a.si[9014], err: a.err };
  })()`);
  check(lights.floor > 100000 && lights.cube > 5000 && lights.cascades === 2
    && lights.punctual === 1 && lights.lightFlags !== 0 && lights.err === 0,
    `lights/shadows: ${JSON.stringify(lights)}`);
  console.log('ok: api-lights', JSON.stringify(lights));

  // 4. Thousands of objects through the instanced mesh store.
  await nav('api-crowd');
  const crowd = await evalJS(`(() => {
    const a = window.shot(0), b = window.shot(1.2);
    return { n: a.si[8293], visible: a.si[8295], draws: a.si[15],
      blue: a.count(30, 115, 153, 10), green: a.count(53, 123, 48, 10),
      diff: window.diff(a.b, b.b), err: a.err };
  })()`);
  check(crowd.n === 2000 && crowd.visible > 1000 && crowd.draws <= 4
    && crowd.blue > 1000 && crowd.green > 1000 && crowd.diff.n > 5000 && crowd.err === 0,
    `crowd pixels/motion: ${JSON.stringify(crowd)}`);
  console.log('ok: api-crowd', JSON.stringify(crowd));

  // 5. Post-processing: HDR + bloom + FXAA + ACES tone mapping.
  await nav('api-post');
  const post = await evalJS(`(() => {
    const a = window.shot(0);
    return { flags: a.si[8230], tonemap: a.si[8231], bg: a.corner, center: a.center,
      bright: a.count(244, 223, 166, 20), err: a.err };
  })()`);
  check(post.flags === 11 && post.tonemap === 1 && post.bg[0] > 50
    && post.bright > 10000 && post.err === 0, `post pixels: ${JSON.stringify(post)}`);
  console.log('ok: api-post', JSON.stringify(post));

  // 6. Picking: click the left cube and the right sphere; HUD + colour respond.
  await nav('api-picking');
  const mouse = (x, y, type) => cdp('Input.dispatchMouseEvent',
    { type, x, y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 });
  const click = async (x, y) => {
    await mouse(x, y, 'mousePressed'); await mouse(x, y, 'mouseReleased');
    return evalJS(`(() => { window.app.frame(0); window.app.frame(0);
      return { pick: window.app.si()[16], hud: document.getElementById('hud').textContent,
        cubePx: window.shot(0).count(228, 97, 32, 12) }; })()`);
  };
  const hitCube = await click(220, 228);
  const hitSphere = await click(580, 228);
  check(hitCube.pick === 0 && hitCube.hud === 'Malla 0',
    `pick cube: ${JSON.stringify(hitCube)}`);
  check(hitSphere.pick === 1 && hitSphere.hud === 'Malla 1',
    `pick sphere: ${JSON.stringify(hitSphere)}`);
  const picked = await evalJS(`window.shot(0).count(51, 242, 115, 14)`);
  check(picked > 1000, `picked colour not applied: ${picked}`);
  console.log('ok: api-picking', JSON.stringify({ hitCube, hitSphere, picked }));

  check(!errors.length, `console/page errors: ${errors.slice(0, 5).join(' | ')}`);
  console.log('ALL API BROWSER CHECKS PASSED');
  await cleanup();
} catch (e) { await fail(String(e.stack || e)); }
