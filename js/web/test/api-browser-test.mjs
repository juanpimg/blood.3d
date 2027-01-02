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
  '--headless=new', '--use-angle=gl', '--enable-unsafe-webgpu',
  '--enable-features=Vulkan', '--ignore-gpu-blocklist', '--no-sandbox', '--disable-dev-shm-usage',
  `--remote-debugging-port=${cp}`, `--user-data-dir=${profile}`,
  '--window-size=800,600', 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, DRI_PRIME: '1',
  __NV_PRIME_RENDER_OFFLOAD: '1' } });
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

  // ---- Regression cases for the typed API on WebGL2 and WebGPU ----
  await evalJS(`(() => {
    const R = window.__reg = {
      api: null,
      async load() {
        if (!this.api) this.api = await import(new URL('../api.js', location.href).href);
        return this.api;
      },
      async scene(backend, opts = {}) {
        const { createScene } = await this.load();
        const c = document.createElement('canvas');
        c.width = 320; c.height = 180;
        c.style.cssText = 'width:320px;height:180px;display:block';
        document.body.append(c);
        const app = await createScene(c, { ...opts,
          ...(backend === 'webgpu' ? { backend: 'webgpu' } : {}), autoStart: false });
        app.pause();
        return { app, c };
      },
      async pixels(app, c) {
        if (app.bridge.readPixels) return await app.bridge.readPixels();
        const gl = c.getContext('webgl2'), w = c.width, h = c.height;
        const b = new Uint8Array(w * h * 4);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b);
        const out = new Uint8ClampedArray(b.length), row = w * 4;
        for (let y = 0; y < h; y++) out.set(b.subarray((h - 1 - y) * row, (h - y) * row), y * row);
        return out;
      },
      async shot(app, c, times = [0, 0]) {
        for (const t of times) app.frame(t);
        return await this.pixels(app, c);
      },
      diff(a, b) {
        let sum = 0, max = 0, far = 0;
        const n = a.length / 4;
        for (let i = 0; i < a.length; i += 4) {
          let d = 0;
          for (let k = 0; k < 3; k++) {
            const x = Math.abs(a[i + k] - b[i + k]);
            sum += x; if (x > d) d = x;
          }
          if (d > max) max = d;
          if (d > 2) far++;
        }
        return { mae: +(sum / (n * 3)).toFixed(4), max, farPct: +(100 * far / n).toFixed(3) };
      },
      changed(a, b) {
        let n = 0;
        for (let i = 0; i < a.length; i += 4)
          if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 30) n++;
        return n;
      },
      maxDiff(a, b) {
        let m = 0;
        for (let i = 0; i < a.length; i += 4)
          m = Math.max(m, Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));
        return m;
      },
      close({ app, c }) { try { app.dispose(); } catch {} c.remove(); },
    };
    return true;
  })()`);

  // A1: shadows from the API work on WebGPU and match WebGL2 by pixels.
  const a1 = await evalJS(`(async () => {
    const R = window.__reg, out = {}, imgs = {};
    for (const backend of ['webgl2', 'webgpu']) {
      out[backend] = {};
      for (const kind of ['spot', 'cascade']) {
        let s = null, err = null, res = null, on = null;
        try {
          s = await R.scene(backend, {
            light: { ambient: [0.08, 0.08, 0.1], direction: [0.3, 0.8, 0.5],
              color: [1.2, 1.15, 1.05], cascades: kind === 'cascade' ? 2 : 0 },
            camera: { position: [0, 3.2, 5], target: [0, 0.4, 0], fov: 0.9 },
          });
          const { app, c } = s;
          app.mesh({ geometry: { plane: [8, 8] }, color: [0.62, 0.62, 0.65, 1],
            rotation: [-Math.PI / 2, 0, 0] });
          app.mesh({ size: [1.2, 1.2, 1.2], color: [0.9, 0.38, 0.12, 1], position: [0, 0.9, 0] });
          let lightId = -1;
          if (kind === 'spot') lightId = app.pointLight({ position: [1.8, 3.2, 1.8],
            color: [8, 7.6, 7.2], range: 20, spot: true, shadow: true,
            direction: [-0.5, -1, -0.5] });
          on = await R.shot(app, c);
          const onFlags = app.si()[9014], onShadows = app.si()[9005], onSpots = app.si()[9007],
            onKind = kind === 'spot' ? app.df()[70000 + lightId * 16 + 14] : null;
          if (kind === 'spot') app.df()[70000 + lightId * 16 + 14] = -1;
          else app.si()[9006] = 0;
          const off = await R.shot(app, c);
          imgs[backend + kind] = on;
          res = { shadowPx: R.changed(on, off), maxDiff: R.maxDiff(on, off),
            backend: app.bridge.backend || 'webgl2', flags: app.si()[9014],
            shadows: app.si()[9005], spots: app.si()[9007], draws: app.si()[15],
            onFlags, onShadows, onSpots, onKind };
        } catch (e) { err = e.name + ': ' + e.message; }
        if (s) R.close(s);
        out[backend][kind] = { ...(res || {}), err };
      }
    }
    for (const kind of ['spot', 'cascade']) {
      if (imgs['webgl2' + kind] && imgs['webgpu' + kind])
        out.webgl2[kind].cmp = R.diff(imgs['webgl2' + kind], imgs['webgpu' + kind]);
    }
    return out;
  })()`);
  for (const backend of ['webgl2', 'webgpu']) {
    for (const kind of ['spot', 'cascade']) {
      const r = a1[backend][kind];
      check(!r.err, `A1 ${backend} ${kind} threw: ${r.err}`);
      check(r.backend === backend, `A1 ${backend} ${kind} backend: ${r.backend}`);
      check(r.shadowPx > 200, `A1 ${backend} ${kind} no shadow: ${JSON.stringify(r)}`);
    }
  }
  for (const kind of ['spot', 'cascade']) {
    const cmp = a1.webgl2[kind].cmp;
    check(cmp && cmp.mae <= 1.0 && cmp.farPct <= 3,
      `A1 ${kind} WebGPU != WebGL2: ${JSON.stringify(a1)}`);
  }
  console.log('ok: A1 shadows (spot+cascade) on both backends', JSON.stringify(a1));

  // A8: four spot shadows get separate slots; a fifth spot or second point throws.
  const a8 = await evalJS(`(async () => {
    const R = window.__reg, out = {}, imgs = {};
    for (const backend of ['webgl2', 'webgpu']) {
      let s = null, err = null, res = null;
      try {
        s = await R.scene(backend, {
          light: { ambient: [0.06, 0.06, 0.08], direction: [0, 0, 1],
            color: [0, 0, 0], cascades: 0 },
          camera: { position: [0, 5.5, 7], target: [0, 0, 0], fov: 0.9 },
        });
        const { app, c } = s;
        app.mesh({ geometry: { plane: [12, 12] }, color: [0.62, 0.62, 0.65, 1],
          rotation: [-Math.PI / 2, 0, 0] });
        const pos = [[-2.5, -1], [2.5, -1], [-2.5, 1], [2.5, 1]];
        for (const [x, z] of pos)
          app.mesh({ size: [1, 1, 1], color: [0.9, 0.38, 0.12, 1], position: [x, 0.6, z] });
        const ids = [];
        for (const [x, z] of pos)
          ids.push(app.pointLight({ position: [x, 3.2, z], color: [4, 3.8, 3.6],
            range: 12, spot: true, shadow: true, direction: [0, -1, 0] }));
        const on = await R.shot(app, c);
        const slots = { shadows: app.si()[9005], spots: app.si()[9007] };
        imgs[backend] = on;
        const perLight = [];
        for (let k = 0; k < ids.length; k++) {
          const o = 70000 + ids[k] * 16 + 14;
          const old = app.df()[o];
          app.df()[o] = -1;
          const off = await R.shot(app, c);
          app.df()[o] = old;
          perLight.push(R.changed(on, off));
        }
        let fifth = null, point2 = null;
        try { app.pointLight({ position: [0, 3, 0], spot: true, shadow: true }); }
        catch (e) { fifth = e.message; }
        app.pointLight({ position: [0, 3, 0], spot: false, shadow: true });
        try { app.pointLight({ position: [0, 3, 0], spot: false, shadow: true }); }
        catch (e) { point2 = e.message; }
        res = { perLight, fifth, point2, ...slots,
          backend: app.bridge.backend || 'webgl2' };
      } catch (e) { err = e.name + ': ' + e.message; }
      if (s) R.close(s);
      out[backend] = { ...(res || {}), err };
    }
    if (imgs.webgl2 && imgs.webgpu) out.cmp = R.diff(imgs.webgl2, imgs.webgpu);
    return out;
  })()`);
  for (const backend of ['webgl2', 'webgpu']) {
    const r = a8[backend];
    check(!r.err, `A8 ${backend} threw: ${r.err}`);
    check(r.backend === backend, `A8 ${backend} backend: ${r.backend}`);
    check(r.shadows === 4 && r.spots === 4, `A8 ${backend} slots: ${JSON.stringify(r)}`);
    check(r.perLight.length === 4 && r.perLight.every(n => n > 100),
      `A8 ${backend} each spot shadow must be visible: ${JSON.stringify(r.perLight)}`);
    check(/C3D-0085/.test(r.fifth || '') && /4/.test(r.fifth || ''),
      `A8 ${backend} fifth spot error: ${r.fifth}`);
    check(/C3D-0085/.test(r.point2 || '') && /1/.test(r.point2 || ''),
      `A8 ${backend} second point error: ${r.point2}`);
  }
  check(a8.cmp && a8.cmp.mae <= 1.5 && a8.cmp.farPct <= 4,
    `A8 WebGPU != WebGL2: ${JSON.stringify(a8.cmp)}`);
  console.log('ok: A8 four spot shadows and limits', JSON.stringify(a8));

  // A2: out-of-range and negative ids throw clear errors, never a wasm trap.
  const a2 = await evalJS(`(async () => {
    const R = window.__reg, out = {};
    for (const backend of ['webgl2', 'webgpu']) {
      const s = await R.scene(backend, { light: {} });
      const { app } = s;
      const cases = {};
      const run = (name, fn) => {
        try { fn(); cases[name] = 'ok'; }
        catch (e) { cases[name] = e.name + ': ' + e.message; }
      };
      run('geom9999', () => app.mesh({ geometry: 9999 }));
      run('geomNeg', () => app.mesh({ geometry: -1 }));
      run('mat9999', () => app.mesh({ material: 9999 }));
      run('mat40', () => app.mesh({ material: 40 }));
      run('mat0', () => app.mesh({ material: 0 }));
      run('geom0', () => app.mesh({ geometry: 0 }));
      run('geometry9999', () => app.geometry(9999));
      // Defense in depth: a raw bad mesh reference reports C3D-0084 without trapping.
      const i = app.si();
      i[320] = 9999; i[321] = 0; i[576] = 1; i[6] = 1;
      let frameErr = null;
      try { app.frame(0); } catch (e) { frameErr = e.name + ': ' + e.message; }
      cases.frame = frameErr;
      R.close(s);
      // A fresh scene checks that invalid ids did not leave any state behind.
      const s2 = await R.scene(backend, { light: {} });
      const h = s2.app.mesh({ size: [1, 1, 1], color: [1, 0, 0, 1] });
      cases.after = { id: h.id, geoms: s2.app.si()[8], mats: s2.app.si()[7] };
      R.close(s2);
      out[backend] = cases;
    }
    return out;
  })()`);
  for (const backend of ['webgl2', 'webgpu']) {
    for (const k of ['geom9999', 'geomNeg', 'mat9999', 'mat40', 'mat0', 'geom0', 'geometry9999'])
      check(/^Error: cherry3d:/.test(a2[backend][k]) && /(C3D-0084|out of range)/.test(a2[backend][k]),
        `A2 ${backend} ${k}: ${a2[backend][k]}`);
    check(a2[backend].frame === null, `A2 ${backend} raw frame trapped: ${a2[backend].frame}`);
    check(a2[backend].after.id === 0 && a2[backend].after.geoms === 1,
      `A2 ${backend} state after errors: ${JSON.stringify(a2[backend].after)}`);
  }
  console.log('ok: A2 invalid ids', JSON.stringify(a2));

  // A5: dispose is idempotent and use-after-dispose throws a clear error.
  const a5 = await evalJS(`(async () => {
    const R = window.__reg, out = {};
    for (const backend of ['webgl2', 'webgpu']) {
      const s = await R.scene(backend, { light: {} });
      const { app } = s;
      app.mesh({ size: [1, 1, 1], color: [1, 0, 0, 1] });
      app.frame(0);
      app.dispose();
      const res = {};
      const run = (name, fn) => {
        try { res[name] = 'ok'; return fn(); }
        catch (e) { res[name] = e.name + ': ' + e.message; }
      };
      run('doubleDispose', () => app.dispose());
      run('frameAfter', () => app.frame(0.016));
      run('resumeAfter', () => app.resume());
      try { app.bridge.dispose(); res.bridgeDispose = 'ok'; } catch (e) { res.bridgeDispose = 'ERR ' + e.message; }
      try { app.bridge.frame(0); res.bridgeFrame = 'ok'; } catch (e) { res.bridgeFrame = 'ERR ' + e.message; }
      s.c.remove();
      out[backend] = res;
    }
    return out;
  })()`);
  for (const backend of ['webgl2', 'webgpu']) {
    check(a5[backend].doubleDispose === 'ok', `A5 ${backend} double dispose: ${a5[backend].doubleDispose}`);
    check(/disposed/.test(a5[backend].frameAfter), `A5 ${backend} frame after dispose: ${a5[backend].frameAfter}`);
    check(/disposed/.test(a5[backend].resumeAfter), `A5 ${backend} resume after dispose: ${a5[backend].resumeAfter}`);
    check(a5[backend].bridgeDispose === 'ok', `A5 ${backend} bridge dispose: ${a5[backend].bridgeDispose}`);
    check(a5[backend].bridgeFrame === 'ok' || !/unreachable/.test(a5[backend].bridgeFrame),
      `A5 ${backend} bridge frame after dispose: ${a5[backend].bridgeFrame}`);
  }
  console.log('ok: A5 dispose', JSON.stringify(a5));

  // A7: crowd changes do not duplicate resources, crowd(0) draws nothing.
  const a7 = await evalJS(`(async () => {
    const R = window.__reg, out = {};
    for (const backend of ['webgl2', 'webgpu']) {
      const s = await R.scene(backend, { light: {} });
      const { app, c } = s;
      const res = {};
      const run = (name, fn) => { try { res[name] = fn(); } catch (e) { res[name] = e.name + ': ' + e.message; } };
      app.crowd(100, 0); app.frame(0); app.frame(0);
      res.c100 = { built: app.si()[8297], geoms: app.si()[8], mats: app.si()[7], draws: app.si()[15] };
      app.crowd(200, 0); app.frame(0.016); app.frame(0.016);
      res.c200 = { built: app.si()[8297], geoms: app.si()[8], mats: app.si()[7], draws: app.si()[15] };
      app.crowd(0, 0); app.frame(0.032); app.frame(0.032);
      res.c0 = { built: app.si()[8297], geoms: app.si()[8], mats: app.si()[7],
        draws: app.si()[15], visible: app.si()[8295] };
      run('neg', () => app.crowd(-1));
      run('frac', () => app.crowd(1.5));
      run('big', () => app.crowd(70000));
      R.close(s);
      out[backend] = res;
    }
    return out;
  })()`);
  for (const backend of ['webgl2', 'webgpu']) {
    const r = a7[backend];
    check(r.c100.built === 100 && r.c200.built === 200 && r.c200.geoms === r.c100.geoms
      && r.c200.mats === r.c100.mats, `A7 ${backend} resources duplicated: ${JSON.stringify(r)}`);
    check(r.c0.built === 0 && r.c0.draws === 0 && r.c0.visible === 0,
      `A7 ${backend} crowd(0) still draws: ${JSON.stringify(r.c0)}`);
    check(/^Error: cherry3d:/.test(r.neg || ''), `A7 ${backend} crowd(-1): ${r.neg}`);
    check(/^Error: cherry3d:/.test(r.frac || ''), `A7 ${backend} crowd(1.5): ${r.frac}`);
    check(/^Error: cherry3d:/.test(r.big || ''), `A7 ${backend} crowd(70000): ${r.big}`);
  }
  console.log('ok: A7 crowd', JSON.stringify(a7));

  // A4: the core variant refuses full-only features with a clear option hint.
  const a4 = await evalJS(`(async () => {
    const R = window.__reg;
    const s = await R.scene('webgl2', {});
    const { app, c } = s;
    const res = { backend: app.bridge.backend || 'webgl2' };
    const run = (name, fn) => { try { fn(); res[name] = 'ok'; } catch (e) { res[name] = e.name + ': ' + e.message; } };
    app.mesh({ size: [1, 1, 1], color: [1, 0, 0, 1] });
    app.frame(0);
    res.meshOk = app.frames > 0;
    run('pointLight', () => app.pointLight({ position: [0, 2, 0] }));
    run('post', () => { app.post = { bloom: true }; });
    run('crowd', () => app.crowd(10));
    run('cascades', () => app.light({ cascades: 2 }));
    run('onPick', () => { app.onPick = () => {}; });
    run('instances', () => app.instances({ geometry: { box: [1, 1, 1] }, count: 2 }));
    res.state = { flags: app.si()[8230], lights: app.si()[9000], crowd: app.si()[8293] };
    R.close(s);
    const s2 = await R.scene('webgl2', { post: { bloom: true } });
    try { s2.app.frame(0); res.full = { ok: true, flags: s2.app.si()[8230] }; }
    catch (e) { res.full = 'ERR ' + e.message; }
    R.close(s2);
    return res;
  })()`);
  check(a4.meshOk, `A4 core mesh failed: ${JSON.stringify(a4)}`);
  check(/full runtime/.test(a4.pointLight) && /createScene/.test(a4.pointLight),
    `A4 core pointLight: ${a4.pointLight}`);
  check(/full runtime/.test(a4.post) && /\{ post: true \}/.test(a4.post), `A4 core post: ${a4.post}`);
  check(/full runtime/.test(a4.crowd) && /\{ crowd: true \}/.test(a4.crowd), `A4 core crowd: ${a4.crowd}`);
  check(/full runtime/.test(a4.cascades), `A4 core cascades: ${a4.cascades}`);
  check(/full runtime/.test(a4.onPick), `A4 core onPick: ${a4.onPick}`);
  check(/full runtime/.test(a4.instances) && /createScene/.test(a4.instances),
    `A4 core instances: ${a4.instances}`);
  check(a4.state.flags === 0 && a4.state.lights === 0 && a4.state.crowd === 0,
    `A4 core silently wrote state: ${JSON.stringify(a4.state)}`);
  check(a4.full && a4.full.ok && a4.full.flags === 2, `A4 full variant: ${JSON.stringify(a4.full)}`);
  console.log('ok: A4 core errors', JSON.stringify(a4));

  // A3: mesh({size}) shares geometry, dispose frees slots and old handles stay dead.
  const a3 = await evalJS(`(async () => {
    const R = window.__reg, out = {};
    for (const backend of ['webgl2', 'webgpu']) {
      const s = await R.scene(backend, { light: {} });
      const { app } = s;
      const res = {};
      const hs = [];
      for (let i = 0; i < 40; i++) hs.push(app.mesh({ size: [1, 1, 1], color: [1, 0, 0, 1], position: [i, 0, 0] }));
      res.shared = { meshes: app.si()[6], geoms: app.si()[8], mats: app.si()[7] };
      for (const h of hs) h.dispose();
      const h1 = app.mesh({ size: [1, 1, 1], color: [1, 0, 0, 1], position: [1, 0, 0] });
      h1.dispose();
      const h2 = app.mesh({ size: [1, 1, 1], color: [0, 1, 0, 1], position: [2, 0, 0] });
      let oldPos = null, oldVis = null;
      try { h1.position = [9, 9, 9]; } catch (e) { oldPos = e.message; }
      try { h1.visible = true; } catch (e) { oldVis = e.message; }
      res.reuse = { sameId: h1.id === h2.id, oldPos, oldVis, oldVisible: h1.visible,
        matrix: h2.matrix.slice(12, 15), newVisible: h2.visible, meshes: app.si()[6] };
      h2.dispose();
      app.frame(0);
      const before = app.bridge.exports.memory.buffer.byteLength;
      let fail = null;
      try {
        for (let i = 0; i < 10000; i++) {
          const h = app.mesh({ size: [1, 1, 1], color: [1, 0, 0, 1], position: [i % 5, 0, 0] });
          h.dispose();
        }
        app.frame(0.016);
      } catch (e) { fail = e.name + ': ' + e.message; }
      res.loop = { fail, before, after: app.bridge.exports.memory.buffer.byteLength,
        meshes: app.si()[6], geoms: app.si()[8], mats: app.si()[7], frames: app.frames };
      R.close(s);
      out[backend] = res;
    }
    return out;
  })()`);
  for (const backend of ['webgl2', 'webgpu']) {
    const r = a3[backend];
    check(r.shared.meshes === 40 && r.shared.geoms === 1,
      `A3 ${backend} shorthand geometry not shared: ${JSON.stringify(r.shared)}`);
    check(r.reuse.sameId && /disposed/.test(r.reuse.oldPos || '') && /disposed/.test(r.reuse.oldVis || '')
      && r.reuse.oldVisible === false && r.reuse.newVisible === true
      && r.reuse.matrix[0] === 2 && r.reuse.matrix[1] === 0 && r.reuse.matrix[2] === 0,
      `A3 ${backend} slot reuse/handle isolation: ${JSON.stringify(r.reuse)}`);
    check(r.loop.fail === null && r.loop.meshes <= 128 && r.loop.geoms <= 32
      && r.loop.after === r.loop.before,
      `A3 ${backend} 10000 loop: ${JSON.stringify(r.loop)}`);
  }
  console.log('ok: A3 mesh reuse/free', JSON.stringify(a3));

  // A6/A9/A10/A12: colours, proxies, matrix getter, validation and clip.
  const a6 = await evalJS(`(async () => {
    const R = window.__reg, out = {};
    for (const backend of ['webgl2', 'webgpu']) {
      const s = await R.scene(backend, {
        light: { ambient: [1, 1, 1], direction: [0, 0, 1], color: [0, 0, 0],
          clear: [0, 0, 0], cascades: 2 },
        camera: { position: [0, 0, 3], target: [0, 0, 0], fov: 0.9 },
      });
      const { app, c } = s;
      const res = {};
      const run = (name, fn) => { try { res[name] = fn(); } catch (e) { res[name] = e.name + ': ' + e.message; } };
      const hHex = app.mesh({ size: [1, 1, 1], color: 0xff8800 });
      const mHex = app.si()[320 + hHex.id * 2 + 1];
      const sf = app.sf();
      res.hex = Array.from(sf.slice(64 + mHex * 4, 64 + mHex * 4 + 4));
      hHex.dispose();
      const hStr = app.mesh({ size: [1, 1, 1], color: '#ff8800' });
      const mStr = app.si()[320 + hStr.id * 2 + 1];
      res.str = Array.from(app.sf().slice(64 + mStr * 4, 64 + mStr * 4 + 4));
      const px = await R.shot(app, c);
      res.pixel = Array.from(px.slice(((90 * 320 + 160) * 4), ((90 * 320 + 160) * 4) + 3));
      hStr.dispose();
      const h = app.mesh({ size: [1, 1, 1], color: [1, 0, 0, 1], position: [1, 2, 3] });
      h.position[1] = 9; h.position.x = 4;
      res.proxy = { matrix: h.matrix.slice(12, 15), pos: [h.position.x, h.position[1], h.position.z] };
      h.position = [5, 6, 7];
      res.posSet = h.matrix.slice(12, 15);
      h.matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 8, 9, 10, 1];
      res.matGet = h.matrix.slice(12, 15);
      res.matSetOk = Array.isArray(h.matrix) && h.matrix.length === 16;
      h.dispose();
      run('nanPos', () => app.mesh({ size: [1, 1, 1], position: [NaN, 0, 0] }));
      run('badColor', () => app.material('#xyz'));
      run('fovDeg', () => { app.camera.fov = 45; });
      run('fovNaN', () => { app.camera.fov = NaN; });
      run('posNaN', () => { app.camera.position = [NaN, 1, 3]; });
      run('resize0', () => app.resize(0, 0));
      run('resizeNeg', () => app.resize(-10, 50));
      run('resizeNaN', () => app.resize(NaN, 100));
      run('resizeOk', () => { app.resize(200, 100); app.frame(0); return { cw: c.clientWidth, ch: c.clientHeight }; });
      run('customIdx', () => app.geometry({ custom: { positions: [0,0,0, 1,0,0, 0,1,0],
        normals: [0,0,1, 0,0,1, 0,0,1], indices: [0,1,9999] } }));
      run('customNaN', () => app.geometry({ custom: { positions: [0,0,NaN, 1,0,0, 0,1,0],
        normals: [0,0,1, 0,0,1, 0,0,1], indices: [0,1,2] } }));
      run('customEmpty', () => app.geometry({ custom: { positions: [0,0,0, 1,0,0, 0,1,0],
        normals: [0,0,1, 0,0,1, 0,0,1], indices: [] } }));
      run('customBig', () => {
        const n = 1400, pos = new Array(n * 3).fill(0), nrm = new Array(n * 3).fill(0);
        app.geometry({ custom: { positions: pos, normals: nrm, indices: [0, 1, 2] } });
      });
      run('customOk', () => { app.geometry({ custom: { positions: [0,0,0, 1,0,0, 0,1,0],
        normals: [0,0,1, 0,0,1, 0,0,1], indices: [0,1,2] } }); app.frame(0); return 'ok'; });
      R.close(s);
      // A12 clip validation on the glTF variant (full not needed).
      const g = await R.scene(backend, { gltf: new URL('../assets/animated-cube.glb', location.href).href });
      const clip = { count: g.app.clipCount };
      run('clipBad', () => { g.app.clip = 999; });
      res.clip = clip;
      res.clipBad = res.clipBad;
      res.clipNeg = null;
      try { g.app.clip = -1; } catch (e) { res.clipNeg = e.message; }
      try { g.app.clip = 0; res.clipOk = g.app.clip; } catch (e) { res.clipOk = 'ERR ' + e.message; }
      try { g.app.clip = 1.5; res.clipFrac = 'ok'; } catch (e) { res.clipFrac = e.message; }
      R.close(g);
      out[backend] = res;
    }
    return out;
  })()`);
  for (const backend of ['webgl2', 'webgpu']) {
    const r = a6[backend];
    const near = (a, b) => Math.abs(a - b) < 1e-4;
    check(r.hex.length === 4 && r.hex.every(Number.isFinite) && near(r.hex[0], 1)
      && near(r.hex[1], 0.2462) && near(r.hex[2], 0) && near(r.hex[3], 1),
      `A6 ${backend} hex colour: ${JSON.stringify(r.hex)}`);
    check(r.str.every((v, i) => near(v, r.hex[i])), `A6 ${backend} string colour: ${JSON.stringify(r.str)}`);
    check(Math.abs(r.pixel[0] - 255) <= 3 && Math.abs(r.pixel[1] - 136) <= 3 && Math.abs(r.pixel[2]) <= 3,
      `A6 ${backend} hex pixels: ${JSON.stringify(r.pixel)}`);
    check(r.proxy.matrix[0] === 4 && r.proxy.matrix[1] === 9 && r.proxy.matrix[2] === 3
      && r.proxy.pos[0] === 4 && r.proxy.pos[1] === 9 && r.proxy.pos[2] === 3,
      `A6 ${backend} position proxy: ${JSON.stringify(r.proxy)}`);
    check(r.posSet[0] === 5 && r.posSet[1] === 6 && r.posSet[2] === 7,
      `A6 ${backend} position set: ${JSON.stringify(r.posSet)}`);
    check(r.matGet[0] === 8 && r.matGet[1] === 9 && r.matGet[2] === 10 && r.matSetOk,
      `A6 ${backend} matrix getter: ${JSON.stringify(r.matGet)}`);
    check(/finite/.test(r.nanPos || ''), `A6 ${backend} NaN position: ${r.nanPos}`);
    check(/invalid color|must be/.test(r.badColor || ''), `A6 ${backend} bad colour: ${r.badColor}`);
    check(/radians/.test(r.fovDeg || '') && /radians/.test(r.fovNaN || ''), `A6 ${backend} fov: ${r.fovDeg} / ${r.fovNaN}`);
    check(/finite/.test(r.posNaN || ''), `A6 ${backend} camera NaN: ${r.posNaN}`);
    check(/resize/.test(r.resize0 || '') && /resize/.test(r.resizeNeg || '') && /resize/.test(r.resizeNaN || ''),
      `A6 ${backend} resize bad: ${r.resize0} / ${r.resizeNeg} / ${r.resizeNaN}`);
    check(r.resizeOk && r.resizeOk.cw === 200 && r.resizeOk.ch === 100,
      `A6 ${backend} resize ok: ${JSON.stringify(r.resizeOk)}`);
    check(/C3D-0025/.test(r.customIdx || ''), `A6 ${backend} custom index: ${r.customIdx}`);
    check(/finite/.test(r.customNaN || ''), `A6 ${backend} custom NaN: ${r.customNaN}`);
    check(/indices/.test(r.customEmpty || ''), `A6 ${backend} custom empty: ${r.customEmpty}`);
    check(/max/.test(r.customBig || ''), `A6 ${backend} custom big: ${r.customBig}`);
    check(r.customOk === 'ok', `A6 ${backend} custom ok: ${r.customOk}`);
    check(r.clip.count >= 1 && /clip index/.test(r.clipBad || '') && /clip index/.test(r.clipNeg || '')
      && r.clipOk === 0 && /clip index/.test(r.clipFrac || ''),
      `A6 ${backend} clip: ${JSON.stringify({ clip: r.clip, bad: r.clipBad, neg: r.clipNeg, ok: r.clipOk, frac: r.clipFrac })}`);
  }
  console.log('ok: A6/A9/A10/A12', JSON.stringify(a6));

  // A7 point 7: user instances backed by MeshStore with per-instance matrix/colour.
  const inst = await evalJS(`(async () => {
    const R = window.__reg, out = {}, imgs = {};
    for (const backend of ['webgl2', 'webgpu']) {
      let s = null, err = null, res = null;
      try {
        s = await R.scene(backend, {
          instances: true,
          light: { ambient: [1, 1, 1], direction: [0, 0, 1], color: [0, 0, 0], clear: [0, 0, 0] },
          camera: { position: [0, 0, 6], target: [0, 0, 0], fov: 0.9 },
        });
        const { app, c } = s;
        const mesh = app.instances({ geometry: { box: [0.4, 0.4, 0.4] }, count: 100,
          color: [1, 0, 0, 1] });
        const trans = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
        for (let i = 0; i < 100; i++) {
          const x = (i % 10 - 4.5) * 0.5, y = (((i / 10) | 0) - 4.5) * 0.5;
          mesh.setMatrix(i, trans(x, y, 0));
          if (i % 3 === 0) mesh.setColor(i, '#0000ff');
          if (i % 3 === 1) mesh.setColor(i, 0x00ff00);
        }
        let badIndex = null, badMatrix = null;
        try { mesh.setMatrix(100, trans(0, 0, 0)); } catch (e) { badIndex = e.message; }
        try { mesh.setMatrix(0, [NaN, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); } catch (e) { badMatrix = e.message; }
        const px = await R.shot(app, c);
        imgs[backend] = px;
        const count = (r, g, b, tol = 10) => {
          let n = 0;
          for (let i = 0; i < px.length; i += 4)
            if (Math.abs(px[i] - r) <= tol && Math.abs(px[i + 1] - g) <= tol
                && Math.abs(px[i + 2] - b) <= tol) n++;
          return n;
        };
        res = { count: mesh.count, red: count(255, 0, 0), blue: count(0, 0, 255),
          green: count(0, 255, 0), draws: app.si()[15], badIndex, badMatrix,
          backend: app.bridge.backend || 'webgl2' };
      } catch (e) { err = e.name + ': ' + e.message; }
      if (s) R.close(s);
      out[backend] = { ...(res || {}), err };
    }
    if (imgs.webgl2 && imgs.webgpu) out.cmp = R.diff(imgs.webgl2, imgs.webgpu);
    return out;
  })()`);
  for (const backend of ['webgl2', 'webgpu']) {
    const r = inst[backend];
    check(!r.err, `instances ${backend} threw: ${r.err}`);
    check(r.backend === backend && r.count === 100 && r.draws <= 2,
      `instances ${backend} state: ${JSON.stringify(r)}`);
    check(r.red > 1000 && r.blue > 1000 && r.green > 1000,
      `instances ${backend} colours: ${JSON.stringify(r)}`);
    check(/out of range/.test(r.badIndex || '') && /finite/.test(r.badMatrix || ''),
      `instances ${backend} validation: ${r.badIndex} / ${r.badMatrix}`);
  }
  check(inst.cmp && inst.cmp.mae <= 1.5 && inst.cmp.farPct <= 4,
    `instances WebGPU != WebGL2: ${JSON.stringify(inst.cmp)}`);
  console.log('ok: instances', JSON.stringify(inst));

  // R1: one spot shadow keeps the full 512x512 slot; 2-4 spots share 256 quadrants.
  const r1 = await evalJS(`(async () => {
    const R = window.__reg, out = {};
    for (const backend of ['webgl2', 'webgpu']) {
      const s = await R.scene(backend, {
        light: { ambient: [0.08, 0.08, 0.1], direction: [0.3, 0.8, 0.5],
          color: [1.2, 1.15, 1.05], cascades: 0 },
        camera: { position: [0, 3.2, 5], target: [0, 0.4, 0], fov: 0.9 },
      });
      const { app, c } = s;
      app.mesh({ geometry: { plane: [8, 8] }, color: [0.62, 0.62, 0.65, 1],
        rotation: [-Math.PI / 2, 0, 0] });
      app.mesh({ size: [1.2, 1.2, 1.2], color: [0.9, 0.38, 0.12, 1], position: [0, 0.9, 0] });
      app.pointLight({ position: [1.8, 3.2, 1.8], color: [8, 7.6, 7.2], range: 20,
        spot: true, shadow: true, direction: [-0.5, -1, -0.5] });
      const one = await R.shot(app, c);
      const oneState = { spots: app.si()[9007], scale: app.df()[74709] };
      app.pointLight({ position: [-1.8, 3.2, 1.8], color: [8, 7.6, 7.2], range: 20,
        spot: true, shadow: true, direction: [0.5, -1, -0.5] });
      const two = await R.shot(app, c);
      const twoState = { spots: app.si()[9007], scale: app.df()[74709] };
      let neg = null;
      try { app.pointLight({ position: [0, 3, 0], color: [1, 1, 1], range: 10, spot: true, direction: [0, -1, 0] }); }
      catch (e) { neg = e.message; }
      out[backend] = { oneState, twoState, neg, backend: app.bridge.backend || 'webgl2', drawn: one.length > 0 && two.length > 0 };
      R.close(s);
    }
    return out;
  })()`);
  // Keep images out of the JSON; verify the key state and that both frames rendered.
  for (const backend of ['webgl2', 'webgpu']) {
    const r = r1[backend];
    check(r.backend === backend && r.oneState.spots === 1 && Math.abs(r.oneState.scale - 0.5) < 1e-6,
      `R1 ${backend} single spot scale: ${JSON.stringify(r.oneState)}`);
    check(r.twoState.spots === 2 && Math.abs(r.twoState.scale - 0.25) < 1e-6,
      `R1 ${backend} two spot scale: ${JSON.stringify(r.twoState)}`);
    check(r.drawn, `R1 ${backend} frames missing`);
  }
  console.log('ok: R1 spot shadow resolution', JSON.stringify(Object.fromEntries(
    Object.entries(r1).map(([k, v]) => [k, { one: v.oneState, two: v.twoState }]))));

  // R3: explicit geometry/material stay pinned until disposeGeometry/disposeMaterial.
  const r3 = await evalJS(`(async () => {
    const R = window.__reg, out = {};
    for (const backend of ['webgl2', 'webgpu']) {
      const s = await R.scene(backend, { light: {} });
      const { app } = s;
      const res = {};
      const g = app.geometry({ box: [1, 1, 1] });
      const m = app.material([1, 0, 0, 1]);
      const h = app.mesh({ geometry: g, material: m, position: [0, 0, 0] });
      h.dispose();
      res.kept = { geom: app.sf()[2240 + g * 12] === 1, matCount: app.si()[7] };
      const h2 = app.mesh({ geometry: g, material: m, position: [2, 0, 0] });
      res.reused = { matrix: h2.matrix.slice(12, 15), sameId: h2.id === h.id };
      let geoInUse = null, matInUse = null;
      try { app.disposeGeometry(g); } catch (e) { geoInUse = e.message; }
      try { app.disposeMaterial(m); } catch (e) { matInUse = e.message; }
      h2.dispose();
      app.disposeGeometry(g);
      app.disposeMaterial(m);
      let geoGone = null, matGone = null;
      try { app.mesh({ geometry: g }); } catch (e) { geoGone = e.message; }
      try { app.mesh({ material: m }); } catch (e) { matGone = e.message; }
      // Cache pinning: implicit mesh shape then explicit request pins the same id.
      const hi = app.mesh({ size: [3, 3, 3], color: [0, 1, 0, 1] });
      const gi = app.si()[320 + hi.id * 2];
      const ge = app.geometry({ box: [3, 3, 3] });
      hi.dispose();
      const hge = app.mesh({ geometry: ge, position: [0, 0, 0] });
      res.pin = { same: gi === ge, meshWorks: hge.id >= 0 };
      hge.dispose();
      app.disposeGeometry(ge);
      res.negative = { geoInUse, matInUse, geoGone, matGone };
      R.close(s);
      out[backend] = res;
    }
    return out;
  })()`);
  for (const backend of ['webgl2', 'webgpu']) {
    const r = r3[backend];
    check(r.kept.geom && r.reused.matrix[0] === 2, `R3 ${backend} explicit geometry kept: ${JSON.stringify(r)}`);
    check(/in use/.test(r.negative.geoInUse || '') && /in use/.test(r.negative.matInUse || ''),
      `R3 ${backend} in-use errors: ${JSON.stringify(r.negative)}`);
    check(/freed/.test(r.negative.geoGone || '') && /freed|out of range/.test(r.negative.matGone || ''),
      `R3 ${backend} disposed errors: ${JSON.stringify(r.negative)}`);
    check(r.pin.same && r.pin.meshWorks, `R3 ${backend} cache pin: ${JSON.stringify(r.pin)}`);
  }
  console.log('ok: R3 explicit geometry/material', JSON.stringify(r3));

  // R4: instances.dispose reuses store ranges and shifts handles; crowd shifts too.
  const r4 = await evalJS(`(async () => {
    const R = window.__reg, out = {};
    const storeLen = app => app.bridge.exports.cherry3d_sdk_store_len(app.bridge.state.si, 16384) >>> 0;
    for (const backend of ['webgl2', 'webgpu']) {
      const s = await R.scene(backend, {
        instances: true,
        light: { ambient: [1, 1, 1], direction: [0, 0, 1], color: [0, 0, 0], clear: [0, 0, 0] },
        camera: { position: [0, 0, 6], target: [0, 0, 0], fov: 0.9 },
      });
      const { app, c } = s;
      const res = {};
      const trans = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
      const A = app.instances({ geometry: { box: [0.4, 0.4, 0.4] }, count: 20, color: [1, 0, 0, 1] });
      for (let i = 0; i < 20; i++) A.setMatrix(i, trans((i % 5 - 2) * 0.5, 0, 0));
      const B = app.instances({ geometry: { box: [0.4, 0.4, 0.4] }, count: 10, color: [0, 0, 1, 1] });
      for (let i = 0; i < 10; i++) B.setMatrix(i, trans((i % 5 - 2) * 0.5, 0.5, 0));
      app.frame(0);
      res.lenAB = storeLen(app);
      A.dispose();
      let disposedErr = null;
      try { A.setMatrix(0, trans(0, 0, 0)); } catch (e) { disposedErr = e.message; }
      res.afterA = { len: storeLen(app), disposedErr };
      B.setMatrix(0, trans(0, 1, 0));
      B.setColor(0, '#00ff00');
      app.frame(0);
      const px = await R.pixels(app, c);
      let green = 0;
      for (let i = 0; i < px.length; i += 4)
        if (px[i] < 40 && px[i + 1] > 200 && px[i + 2] < 40) green++;
      res.shift = { green, len: storeLen(app) };
      A.dispose();
      B.dispose();
      res.afterB = storeLen(app);
      // Create and delete instances repeatedly without memory growth.
      const warm = app.instances({ geometry: { box: [0.2, 0.2, 0.2] }, count: 50, color: [1, 0, 0, 1] });
      warm.dispose();
      app.frame(0);
      const before = app.bridge.exports.memory.buffer.byteLength;
      let loopErr = null;
      try {
        for (let k = 0; k < 300; k++) {
          const h = app.instances({ geometry: { box: [0.2, 0.2, 0.2] }, count: 50, color: [1, 0, 0, 1] });
          h.setMatrix(0, trans(0, 0, 0));
          h.dispose();
        }
      } catch (e) { loopErr = e.name + ': ' + e.message; }
      res.loop = { loopErr, before, after: app.bridge.exports.memory.buffer.byteLength,
        len: storeLen(app), geoms: app.si()[8], mats: app.si()[7] };
      // crowd with own instances above: no hidden holes.
      const sc = await R.scene(backend, {
        light: { ambient: [0.1, 0.1, 0.1], direction: [0, 1, 0], color: [1, 1, 1] },
        camera: { position: [0, 6, 10], target: [0, 0, 0], fov: 0.9 },
      });
      sc.app.crowd(100, 0); sc.app.frame(0); sc.app.frame(0);
      const I = sc.app.instances({ geometry: { box: [0.5, 0.5, 0.5] }, count: 20, color: [0, 1, 0, 1] });
      sc.app.frame(0); sc.app.frame(0);
      const l0 = storeLen(sc.app);
      sc.app.crowd(200, 0); sc.app.frame(0.016); sc.app.frame(0.016);
      const l1 = storeLen(sc.app);
      sc.app.crowd(50, 0); sc.app.frame(0.032); sc.app.frame(0.032);
      const l2 = storeLen(sc.app);
      sc.app.crowd(0, 0); sc.app.frame(0.048); sc.app.frame(0.048);
      const l3 = storeLen(sc.app);
      let instOk = true;
      try { I.setMatrix(0, trans(0, 0, 0)); I.setColor(0, '#ff0000'); } catch { instOk = false; }
      I.dispose();
      const l4 = storeLen(sc.app);
      res.crowd = { l0, l1, l2, l3, l4, instOk };
      R.close(sc);
      R.close(s);
      out[backend] = res;
    }
    return out;
  })()`);
  for (const backend of ['webgl2', 'webgpu']) {
    const r = r4[backend];
    check(r.lenAB === 30 && r.afterA.len === 10 && /disposed/.test(r.afterA.disposedErr || ''),
      `R4 ${backend} dispose: ${JSON.stringify(r.afterA)}`);
    check(r.shift.green > 100 && r.shift.len === 10, `R4 ${backend} shift: ${JSON.stringify(r.shift)}`);
    check(r.afterB === 0, `R4 ${backend} after B dispose: ${r.afterB}`);
    check(r.loop.loopErr === null && r.loop.before === r.loop.after && r.loop.len === 0,
      `R4 ${backend} loop: ${JSON.stringify(r.loop)}`);
    check(r.crowd.l0 === 120 && r.crowd.l1 === 220 && r.crowd.l2 === 70
      && r.crowd.l3 === 20 && r.crowd.l4 === 0 && r.crowd.instOk,
      `R4 ${backend} crowd with instances: ${JSON.stringify(r.crowd)}`);
  }
  console.log('ok: R4 instances dispose/crowd', JSON.stringify(r4));

  // R5: custom geometries get separate storage ranges, reuse on dispose, clear overflow.
  const r5 = await evalJS(`(async () => {
    const R = window.__reg, out = {};
    for (const backend of ['webgl2', 'webgpu']) {
      const s = await R.scene(backend, {
        light: { ambient: [1, 1, 1], direction: [0, 0, 1], color: [0, 0, 0],
          clear: [0, 0, 0], cascades: 2 },
        camera: { position: [0, 0, 5], target: [0, 0, 0], fov: 0.9 },
      });
      const { app, c } = s;
      const res = {};
      const tri = x => ({ custom: {
        positions: [x - 0.5, -0.5, 0, x + 0.5, -0.5, 0, x, 0.5, 0],
        normals: [0, 0, 1, 0, 0, 1, 0, 0, 1],
        indices: [0, 1, 2] } });
      const gA = app.geometry(tri(-1)), gB = app.geometry(tri(1));
      const mA = app.mesh({ geometry: gA, color: 0xff0000, material: undefined });
      const mB = app.mesh({ geometry: gB, color: 0x0000ff });
      const px = await R.shot(app, c);
      let leftRed = 0, rightBlue = 0;
      for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
        const i = (y * c.width + x) * 4;
        if (x < c.width / 2 && px[i] > 200 && px[i + 1] < 60 && px[i + 2] < 60) leftRed++;
        if (x > c.width / 2 && px[i + 2] > 200 && px[i] < 60 && px[i + 1] < 60) rightBlue++;
      }
      // Picking the left triangle must return mA, the right one mB.
      const rect = c.getBoundingClientRect();
      const click = (x, y) => {
        const at = { clientX: rect.left + x, clientY: rect.top + y, pointerId: 1, button: 0 };
        c.dispatchEvent(new PointerEvent('pointerdown', at));
        c.dispatchEvent(new PointerEvent('pointerup', at));
        app.frame(0);
        return app.si()[16];
      };
      const pickA = click(c.width * 0.38, c.height * 0.5);
      const pickB = click(c.width * 0.62, c.height * 0.5);
      mA.dispose(); mB.dispose();
      app.disposeGeometry(gA); app.disposeGeometry(gB);
      // Shared scratch: 600 vertices = 3600 floats each; 3rd exceeds 8192.
      const big = () => {
        const n = 600, pos = new Array(n * 3).fill(0), nrm = new Array(n * 3).fill(0);
        for (let i = 0; i < n; i++) { pos[i * 3] = i * 0.01; nrm[i * 3 + 2] = 1; }
        return { custom: { positions: pos, normals: nrm, indices: [0, 1, 2] } };
      };
      const b1 = app.geometry(big()), b2 = app.geometry(big());
      let fullErr = null;
      try { app.geometry(big()); } catch (e) { fullErr = e.message; }
      app.disposeGeometry(b1);
      let reuseErr = null;
      try { app.geometry(big()); } catch (e) { reuseErr = e.message; }
      app.disposeGeometry(b2);
      // Implicit custom geometry frees its range when its mesh is disposed.
      const hm = app.mesh(big());
      hm.dispose();
      let implicitOk = null;
      try { const g = app.geometry(big()); app.disposeGeometry(g); } catch (e) { implicitOk = e.message; }
      res.pixels = { leftRed, rightBlue, pickA, pickB, ids: [mA.id, mB.id] };
      res.storage = { fullErr, reuseErr, implicitOk };
      R.close(s);
      out[backend] = res;
    }
    return out;
  })()`);
  for (const backend of ['webgl2', 'webgpu']) {
    const r = r5[backend];
    check(r.pixels.leftRed > 100 && r.pixels.rightBlue > 100,
      `R5 ${backend} custom pixels overwritten: ${JSON.stringify(r.pixels)}`);
    check(r.pixels.pickA === r.pixels.ids[0] && r.pixels.pickB === r.pixels.ids[1],
      `R5 ${backend} custom picking: ${JSON.stringify(r.pixels)}`);
    check(/storage exhausted/.test(r.storage.fullErr || '') && r.storage.reuseErr === null
      && r.storage.implicitOk === null, `R5 ${backend} storage: ${JSON.stringify(r.storage)}`);
  }
  console.log('ok: R5 custom geometry storage', JSON.stringify(r5));

  // R6: pointLight.direction is the direction the spot shines (down lights floor).
  const r6 = await evalJS(`(async () => {
    const R = window.__reg, out = {};
    for (const backend of ['webgl2', 'webgpu']) {
      const res = {};
      for (const [name, dir] of [['down', [0, -1, 0]], ['up', [0, 1, 0]]]) {
        const s = await R.scene(backend, {
          light: { ambient: [0.02, 0.02, 0.02], direction: [0, 0, 1], color: [0, 0, 0], cascades: 0 },
          camera: { position: [0, 2.8, 4], target: [0, 0, 0], fov: 0.9 },
        });
        const { app, c } = s;
        app.mesh({ geometry: { plane: [8, 8] }, color: [0.7, 0.7, 0.7, 1],
          rotation: [-Math.PI / 2, 0, 0] });
        const id = app.pointLight({ position: [0, 2.5, 0], color: [5, 5, 5], range: 10,
          spot: true, direction: dir });
        const stored = app.df()[70000 + id * 16 + 9];
        const px = await R.shot(app, c);
        let lit = 0;
        for (let i = 0; i < px.length; i += 4)
          if (px[i] + px[i + 1] + px[i + 2] > 120) lit++;
        res[name] = { stored, lit };
        R.close(s);
      }
      out[backend] = res;
    }
    return out;
  })()`);
  for (const backend of ['webgl2', 'webgpu']) {
    const r = r6[backend];
    check(r.down.stored > 0.5 && r.up.stored < -0.5,
      `R6 ${backend} stored direction sign: ${JSON.stringify(r)}`);
    check(r.down.lit > 1000 && r.down.lit > r.up.lit * 2,
      `R6 ${backend} spot direction: ${JSON.stringify(r)}`);
  }
  console.log('ok: R6 pointLight direction', JSON.stringify(r6));

  // R7: light({color}) and pointLight({color}) accept the same formats as mesh.
  const r7 = await evalJS(`(async () => {
    const R = window.__reg, out = {};
    for (const backend of ['webgl2', 'webgpu']) {
      const s = await R.scene(backend, { light: {} });
      const { app } = s;
      const res = {};
      const h = app.mesh({ size: [1, 1, 1], color: 0xff8800 });
      const mi = app.si()[320 + h.id * 2 + 1];
      res.mesh = Array.from(app.sf().slice(64 + mi * 4, 64 + mi * 4 + 4));
      h.dispose();
      const readDir = () => Array.from(app.sf().slice(19, 22));
      app.light({ color: 0xff8800 }); res.dirHex = readDir();
      app.light({ color: '#ff8800' }); res.dirStr = readDir();
      app.light({ color: [1, 0.2462013214826584, 0] }); res.dirArr = readDir();
      const id1 = app.pointLight({ color: 0xff8800, position: [0, 2, 0] });
      res.ptHex = Array.from(app.df().slice(70000 + id1 * 16 + 4, 70000 + id1 * 16 + 7));
      const id2 = app.pointLight({ color: '#ff8800', position: [1, 2, 0] });
      res.ptStr = Array.from(app.df().slice(70000 + id2 * 16 + 4, 70000 + id2 * 16 + 7));
      let bad = null;
      try { app.light({ color: '#zzz' }); } catch (e) { bad = e.message; }
      res.bad = bad;
      R.close(s);
      out[backend] = res;
    }
    return out;
  })()`);
  for (const backend of ['webgl2', 'webgpu']) {
    const r = r7[backend];
    const near = (a, b) => Math.abs(a - b) < 1e-4;
    const same = (arr) => arr.every((v, i) => near(v, r.mesh[i]));
    check(same(r.dirHex) && same(r.dirStr) && same(r.dirArr),
      `R7 ${backend} light colour: ${JSON.stringify(r)}`);
    check(r.ptHex.every((v, i) => near(v, r.mesh[i])) && r.ptStr.every((v, i) => near(v, r.mesh[i])),
      `R7 ${backend} pointLight colour: ${JSON.stringify(r)}`);
    check(/must be/.test(r.bad || ''), `R7 ${backend} bad colour: ${r.bad}`);
  }
  console.log('ok: R7 light colour formats', JSON.stringify(r7));

  // R8: recycled geometry ids refresh I_GEOM_U16 and draw with the new index size.
  const r8 = await evalJS(`(async () => {
    const R = window.__reg, out = {};
    for (const backend of ['webgl2', 'webgpu']) {
      const s = await R.scene(backend, {
        light: { ambient: [1, 1, 1], direction: [0, 0, 1], color: [0, 0, 0],
          clear: [0, 0, 0], cascades: 0 },
        camera: { position: [0, 0, 5], target: [0, 0, 0], fov: 0.9 },
      });
      const { app, c } = s;
      const small = app.geometry({ custom: {
        positions: [-0.5, -0.5, 0, 0.5, -0.5, 0, 0, 0.5, 0],
        normals: [0, 0, 1, 0, 0, 1, 0, 0, 1], indices: [0, 1, 2] } });
      const m1 = app.mesh({ geometry: small, color: 0xff0000 });
      await R.shot(app, c);
      const before = app.si()[288 + small];
      m1.dispose(); app.disposeGeometry(small);
      const n = 600, pos = new Array(n * 3).fill(0), nrm = new Array(n * 3).fill(0);
      for (let i = 0; i < 3; i++) { pos[i * 3] = [-0.5, 0.5, 0][i]; pos[i * 3 + 1] = [-0.5, -0.5, 0.5][i]; nrm[i * 3 + 2] = 1; }
      for (let i = 3; i < n; i++) nrm[i * 3 + 2] = 1;
      const big = app.geometry({ custom: { positions: pos, normals: nrm, indices: [0, 1, 2] } });
      const recycled = app.si()[288 + big];
      app.mesh({ geometry: big, color: 0x00ff00 });
      const px = await R.shot(app, c);
      let green = 0;
      for (let i = 0; i < px.length; i += 4)
        if (px[i] < 80 && px[i + 1] > 180 && px[i + 2] < 80) green++;
      out[backend] = { id: small, reused: big === small, before, recycled,
        after: app.si()[288 + big], uploaded: app.si()[32 + big], green };
      R.close(s);
    }
    return out;
  })()`);
  for (const backend of ['webgl2', 'webgpu']) {
    const r = r8[backend];
    check(r.reused && r.before === 1 && r.recycled === 0 && r.after === 1
      && r.uploaded === 1 && r.green > 100,
      `R8 ${backend} recycled geometry u16: ${JSON.stringify(r)}`);
  }
  console.log('ok: R8 recycled geometry index type', JSON.stringify(r8));

  check(!errors.length, `console/page errors: ${errors.slice(0, 5).join(' | ')}`);
  console.log('ALL API BROWSER CHECKS PASSED');
  await cleanup();
} catch (e) { await fail(String(e.stack || e)); }
