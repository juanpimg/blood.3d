// Headless pixel checks of the mesh store: the instanced path must rasterize
// exactly the same image as one draw per mesh (opaque, transparent, moving,
// with the SSAO normal pass), keep working next to primitives, survive a lost
// context and stop drawing what leaves the frustum.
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
const profile = `${process.env.TMPDIR || '/tmp'}/chrome-crowdtest-${process.pid}`;
await new Promise(r => server.listen(hp, '127.0.0.1', r));
const chrome = spawn('google-chrome-stable', [
  '--headless=new', '--use-angle=gl', '--no-sandbox', '--disable-dev-shm-usage',
  `--remote-debugging-port=${cp}`, `--user-data-dir=${profile}`,
  '--window-size=800,600', 'about:blank',
], { stdio: ['ignore', 'ignore', 'ignore'] });
const errors = [];
let ws, closed = false;
const cleanup = async () => {
  if (closed) return;
  closed = true;
  try { ws?.close(); } catch {}
  server.close();
  const gone = new Promise(r => chrome.once('exit', r));
  chrome.kill('SIGTERM');
  await Promise.race([gone, sleep(3000)]);
  await sleep(300);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
};
process.on('exit', () => chrome.kill('SIGTERM'));
const fail = async msg => {
  console.error('FAIL:', msg);
  if (errors.length) console.error('PAGE ERRORS:', errors.slice(0, 8).join(' | '));
  await cleanup(); process.exit(1);
};
try {
  let target = null;
  for (let i = 0; i < 100 && !target; i++) {
    try {
      const l = await (await fetch(`http://127.0.0.1:${cp}/json/list`)).json();
      target = l.find(t => t.type === 'page');
    } catch {}
    if (!target) await sleep(100);
  }
  if (!target) await fail('Chrome CDP did not start');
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
  await cdp('Page.navigate', { url: `http://127.0.0.1:${hp}/js/web/test/harness.html` });
  for (let i = 0; i < 100; i++) { if (await evalJS(`typeof window.mount === 'function'`)) break; await sleep(100); }

  await evalJS(`(() => {
    const MOVE = 1, SCENE = 2, GLASS = 4;
    window.F = { MOVE, SCENE, GLASS };
    window.open = async ({ n, flags, post = 0, lines = 0, dist = 9 }) => {
      if (window.bridge) window.bridge.dispose();
      const old = document.getElementById('c'), c = old.cloneNode();
      old.replaceWith(c);
      window.bridge = await window.mount(c, '../dist/cherry3d-web.wasm');
      window.bridge.pause();
      window.gl = c.getContext('webgl2');
      const a = window.arrays();
      a.sf[3] = 0.6; a.sf[4] = 0.55; a.sf[5] = dist; a.sf[6] = 0; a.sf[7] = 0; a.sf[8] = 0;
      a.si[6] = 0; a.si[800] = 0xFFFFFFFF;
      a.si[8230] = post;
      a.si[8293] = n; a.si[8294] = flags;
      if (lines) {
        const f = new Float32Array(a.db.buffer, a.db.byteOffset + 10485760, lines * 16);
        for (let i = 0; i < lines; i++) {
          const x = (i - lines / 2) * 0.3;
          f.set([x, 0.9, -2, 3, x + 0.2, 1.4, 2, 0, 1, 1, 0.2, 1, 0, 0, 1, 0], i * 16);
        }
        a.si[8250] = lines;
      }
    };
    window.shot = times => {
      for (const t of times) window.bridge.frame(t);
      const gl = window.gl, c = gl.canvas;
      const b = new Uint8Array(c.width * c.height * 4);
      gl.readPixels(0, 0, c.width, c.height, gl.RGBA, gl.UNSIGNED_BYTE, b);
      const a = window.arrays();
      return { b, draws: a.si[15], visible: a.si[8295], err: gl.getError() };
    };
    window.diff = (x, y) => {
      let count = 0, fg = 0;
      for (let i = 0; i < x.length; i += 4) {
        if (x[i] !== y[i] || x[i + 1] !== y[i + 1] || x[i + 2] !== y[i + 2] || x[i + 3] !== y[i + 3]) count++;
        if (x[i] + x[i + 1] + x[i + 2] > 110) fg++;
      }
      return { count, fg };
    };
    window.both = async (opts, times) => {
      await window.open({ ...opts, flags: opts.flags | SCENE });
      const classic = window.shot(times);
      await window.open(opts);
      const store = window.shot(times);
      return { ...window.diff(classic.b, store.b), classicDraws: classic.draws, storeDraws: store.draws,
        visible: store.visible, err: classic.err || store.err };
    };
    return true;
  })()`);

  const same = async (name, opts, times, batched = true) => {
    const r = await evalJS(`window.both(${JSON.stringify(opts)}, ${JSON.stringify(times)})`);
    if (r.err !== 0 || r.count !== 0 || r.fg < 1500 || (batched ? !(r.storeDraws < r.classicDraws) : r.storeDraws > r.classicDraws))
      await fail(`${name}: instanced image differs from per-mesh draws: ${JSON.stringify(r)}`);
    console.log(`ok: ${name} bit exact`, JSON.stringify(r));
    return r;
  };
  await same('opaque grid', { n: 100, flags: 0 }, [0, 0]);
  // Overlapping boxes share their top plane: ties keep the order meshes were added.
  await same('coplanar overlaps', { n: 100, flags: 16 }, [0, 0], false);
  await same('coplanar overlaps moving', { n: 64, flags: 16 | 1 }, [0, 0.7, 0.7], false);
  await same('transparent grid', { n: 100, flags: 4 }, [0, 0]);
  await same('moving grid', { n: 100, flags: 1 | 4 }, [0, 1.25]);
  await same('hidden meshes', { n: 100, flags: 4 | 8 }, [0, 0]);
  await same('SSAO normal pass', { n: 36, flags: 4, post: 4, dist: 6 }, [0, 0, 0]);
  await same('meshes with primitive lines', { n: 100, flags: 0, lines: 20 }, [0, 0, 0]);

  const lines = await evalJS(`(async () => {
    await window.open({ n: 100, flags: 2, lines: 20 });
    const first = window.shot([0]), third = window.shot([0, 0]);
    return { ...window.diff(first.b, third.b), err: first.err || third.err };
  })()`);
  if (lines.err !== 0 || lines.count !== 0)
    await fail(`meshes must survive primitive batches across frames: ${JSON.stringify(lines)}`);
  console.log('ok: per-mesh draws stay bound next to primitive batches', JSON.stringify(lines));

  const culled = await evalJS(`(async () => {
    await window.open({ n: 4096, flags: 0, dist: 12 });
    return (({ b, ...r }) => r)(window.shot([0, 0]));
  })()`);
  if (culled.err !== 0 || culled.draws !== 2 || culled.visible >= 3000 || culled.visible < 100)
    await fail(`store culling: ${JSON.stringify(culled)}`);
  console.log('ok: off-frustum instances culled, one draw per geometry', JSON.stringify(culled));

  for (const [name, flags, n] of [['store', 4, 4096], ['per-mesh', 4 | 2, 100]]) {
  const cached = await evalJS(`(async () => {
    const opts = { n: ${n}, flags: ${flags}, dist: 12 };
    const turn = () => { const a = window.arrays(); a.sf[3] = 1.4; a.sf[6] = 6; };
    await window.open(opts);
    window.shot([0, 0]); window.shot([0]); turn();
    const moved = window.shot([0, 0, 0]);
    await window.open(opts); turn();
    const fresh = window.shot([0]);
    return { ...window.diff(moved.b, fresh.b), visible: [moved.visible, fresh.visible],
      err: moved.err || fresh.err };
  })()`);
  if (cached.err !== 0 || cached.count !== 0 || cached.visible[0] !== cached.visible[1])
    await fail(`${name}: stale frame after a camera move: ${JSON.stringify(cached)}`);
  console.log(`ok: ${name} frames follow the camera with transparents`, JSON.stringify(cached));
  }

  // Past 128 meshes the scene API moves on to the store by itself: same image
  // as filling the store directly, nothing lost.
  for (const [name, opts] of [['grown scene', { n: 400, flags: 0 }],
    ['grown scene with transparents', { n: 200, flags: 4 }],
    ['grown scene moving', { n: 300, flags: 1 }]]) {
    const r = await evalJS(`window.both(${JSON.stringify({ ...opts, dist: 16 })}, [0, 0.7])`);
    if (r.err !== 0 || r.count !== 0 || r.fg < 1500 || r.classicDraws <= r.storeDraws || r.visible <= 128)
      await fail(`${name}: ${JSON.stringify(r)}`);
    console.log(`ok: ${name} bit exact`, JSON.stringify(r));
  }

  const full = await evalJS(`(async () => {
    const seen = [], warn = console.warn;
    console.warn = (...m) => seen.push(m.join(' '));
    // The camera is pointed at a near slice so the CPU path does not stage
    // 1 M visible records through the 64 MiB db; the store still fills up.
    await window.open({ n: 1048728, flags: 0, dist: 1 });
    window.arrays().sf[11] = 10;
    window.shot([0]); window.shot([0]);
    console.warn = warn;
    return { seen, visible: window.arrays().si[8295] };
  })()`);
  if (full.seen.length !== 1 || !full.seen[0].includes('C3D-0083')
      || full.visible > 64)
    await fail(`full scene: ${JSON.stringify(full)}`);
  console.log('ok: a full scene reports C3D-0083 once and keeps what fits', JSON.stringify(full));

  // A click must find the same mesh in the store as among per-mesh draws, whose
  // ids are 128 lower.
  await evalJS(`window.picks = async (opts, times) => {
    const found = [];
    for (const flags of [opts.flags | 2, opts.flags]) {
      await window.open({ ...opts, flags });
      window.shot(times);
      const c = window.gl.canvas, r = c.getBoundingClientRect(), ids = [];
      for (let y = 0.2; y < 0.9; y += 0.1) for (let x = 0.15; x < 0.9; x += 0.075) {
        const at = { clientX: r.left + x * r.width, clientY: r.top + y * r.height, pointerId: 1, button: 0 };
        c.dispatchEvent(new PointerEvent('pointerdown', at));
        c.dispatchEvent(new PointerEvent('pointerup', at));
        window.bridge.frame(times[times.length - 1]);
        ids.push(window.arrays().si[16]);
      }
      found.push(ids);
    }
    return found;
  }, true`);
  for (const [name, flags, times] of [['still', 0, [0, 0]], ['moving', 1, [0, 0.9]]]) {
    const [classic, store] = await evalJS(`window.picks(${JSON.stringify({ n: 100, flags, dist: 9 })}, ${JSON.stringify(times)})`);
    const hits = classic.filter(id => id !== 0xFFFFFFFF).length;
    const same = classic.every((id, i) => store[i] === (id === 0xFFFFFFFF ? id : id + 128));
    if (hits < 25 || !same) await fail(`picking ${name}: ${JSON.stringify({ hits, classic, store })}`);
    console.log(`ok: picking in the store matches per-mesh picking (${name}, ${hits} hits)`);
  }
  const big = await evalJS(`(async () => {
    await window.open({ n: 50000, flags: 1, dist: 60 });
    window.arrays().sf[11] = 1000;
    window.shot([0, 0.1]);
    const c = window.gl.canvas, r = c.getBoundingClientRect(), ids = [], plain = [], clicked = [];
    const at = { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, pointerId: 1, button: 0 };
    for (let i = 0; i < 40; i++) {
      let start = performance.now(); window.bridge.frame(0.2 + i * 0.01); plain.push(performance.now() - start);
      c.dispatchEvent(new PointerEvent('pointerdown', at));
      c.dispatchEvent(new PointerEvent('pointerup', at));
      start = performance.now(); window.bridge.frame(0.205 + i * 0.01); clicked.push(performance.now() - start);
      ids.push(window.arrays().si[16]);
    }
    const median = a => a.sort((x, y) => x - y)[a.length >> 1];
    return { hits: ids.filter(id => id !== 0xFFFFFFFF).length, max: Math.max(...ids),
      frameMs: +median(plain).toFixed(3), clickMs: +median(clicked).toFixed(3) };
  })()`);
  if (big.hits < 30 || big.clickMs > big.frameMs + 2)
    await fail(`picking among 50000 moving meshes: ${JSON.stringify(big)}`);
  console.log('ok: picking among 50000 moving meshes', JSON.stringify(big));

  const lost = await evalJS(`(async () => {
    await window.open({ n: 400, flags: 4, dist: 10 });
    const before = window.shot([0, 0]);
    const ext = window.gl.getExtension('WEBGL_lose_context');
    ext.loseContext(); await new Promise(r => setTimeout(r, 100));
    ext.restoreContext(); await new Promise(r => setTimeout(r, 200));
    const after = window.shot([0, 0]);
    return { ...window.diff(before.b, after.b), err: after.err };
  })()`);
  if (lost.err !== 0 || lost.count !== 0)
    await fail(`store after context restore: ${JSON.stringify(lost)}`);
  console.log('ok: store rebuilt after context loss', JSON.stringify(lost));

  if (errors.length) await fail(`console/page errors: ${errors.slice(0, 8).join(' | ')}`);
  console.log('ALL CROWD CHECKS PASSED');
  await cleanup();
} catch (e) { await fail(String(e.stack || e)); }
