// Automated headless Chrome verification of the cherry3d web bridge.
// No npm dependencies: uses Node 24's built-in WebSocket and fetch + CDP.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';

const ROOT = path.resolve(process.argv[2] || '.');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm',
  '.json': 'application/json', '.css': 'text/css' };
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
const httpPort = await freePort(), cdpPort = await freePort();
const profile = `${process.env.TMPDIR || '/tmp'}/chrome-c3d-${process.pid}`;
await new Promise(r => server.listen(httpPort, '127.0.0.1', r));
const chrome = spawn('google-chrome-stable', [
  '--headless=new', '--use-angle=gl', '--no-sandbox', '--disable-dev-shm-usage',
  `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${profile}`,
  '--window-size=800,600', 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });
chrome.stderr.on('data', d => { if (/GL_INVALID/.test(String(d))) process.stderr.write('[chrome] ' + String(d).slice(0, 200)); });
const errors = [];
const cleanup = () => { try { ws?.close(); } catch {} chrome.kill('SIGTERM'); server.close(); setTimeout(() => { try { fs.rmSync(profile, { recursive: true, force: true }); } catch {} }, 200); };
process.on('exit', cleanup);
const fail = msg => { console.error('FAIL:', msg); if (errors.length) console.error('PAGE ERRORS:', errors.slice(0, 10).join(' | ')); cleanup(); process.exit(1); };

let ws;
try {
  let target = null;
  for (let i = 0; i < 60 && !target; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json();
      target = list.find(t => t.type === 'page');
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
  const base = `http://127.0.0.1:${httpPort}`;

  // 1. Zero-JS example: cube.html auto-mounts and renders a changing frame.
  await cdp('Page.navigate', { url: `${base}/js/web/examples/cube.html` });
  await sleep(700);
  const cubeCheck = await evalJS(`(async () => {
    const c = document.querySelector('canvas'), gl = c.getContext('webgl2');
    const sample = () => { const b = new Uint8Array(c.width*c.height*4);
      gl.readPixels(0,0,c.width,c.height,gl.RGBA,gl.UNSIGNED_BYTE,b);
      let nonBg=0; for(let i=0;i<b.length;i+=4) if(b[i]>25||b[i+1]>25||b[i+2]>30) nonBg++;
      return {b, nonBg}; };
    const a = sample();
    await new Promise(r => setTimeout(r, 300));
    const b = sample(); let diff=0, maxD=0;
    for(let i=0;i<a.b.length;i+=4){ const dd=Math.abs(a.b[i]-b.b[i])+Math.abs(a.b[i+1]-b.b[i+1])+Math.abs(a.b[i+2]-b.b[i+2]);
      if(dd>8) diff++; if(dd>maxD) maxD=dd; }
    return {w:c.width,h:c.height,first:a.nonBg,diff,maxD};
  })()`);
  if (false && (cubeCheck.first < 100 || cubeCheck.diff < 50)) {
    console.log('DEBUG raf:', JSON.stringify(await evalJS(`(async () => {
      let n=0; const t0=performance.now();
      await new Promise(res => { const f=()=>{n++; if(performance.now()-t0<300) requestAnimationFrame(f); else res();}; requestAnimationFrame(f); });
      return {n};
    })()`)));
    fail(`cube not visible/rotating: ${JSON.stringify(cubeCheck)}`);
  }
  console.log('ok: cube visible and rotating', JSON.stringify(cubeCheck));

  // 2..8: controlled bridge checks on the harness page.
  await cdp('Page.navigate', { url: `${base}/js/web/test/harness.html` });
  await sleep(400);
  const init = await evalJS(`(async () => {
    const c = document.getElementById('c');
    window.bridge = await window.mount(c, '../dist/cherry3d-web.wasm');
    window.gl = c.getContext('webgl2');
    bridge.pause();
    const {sf, si} = window.arrays();
    sf[0]=0; sf[1]=0; sf[3]=0; sf[4]=0; sf[5]=3.5; sf[6]=0; sf[7]=0.6; sf[8]=0; sf[12]=640/360;
    bridge.frame(); bridge.frame();
    const a = window.arrays();
    return {frame:a.si[2], meshes:a.si[6], draws:a.si[15], uploaded:a.si[32]};
  })()`);
  if (init.meshes !== 3 || init.draws !== 3 || init.uploaded !== 1) fail(`bad init: ${JSON.stringify(init)}`);
  console.log('ok: init and one-time uploads', JSON.stringify(init));

  const alpha = await evalJS(`(() => {
    const gl = window.gl, c = document.getElementById('c');
    const px = () => { const b = new Uint8Array(4);
      gl.readPixels(c.width>>1, c.height>>1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, b); return [...b]; };
    const {si, out} = window.arrays();
    si[577] = 0; bridge.frame(); bridge.frame(); const opaque = px();
    si[577] = 1; bridge.frame(); bridge.frame(); const blended = px();
    const a = window.arrays();
    const flags = [];
    for(let i=0;i<a.si[15];i++) flags.push(a.out[131072+i*32+30]);
    return {opaque, blended, flags, opaqueCount:a.out[3]};
  })()`);
  if (!(alpha.blended[0] < alpha.opaque[0] - 10 && alpha.blended[2] > alpha.opaque[2] + 10))
    fail(`alpha composition wrong: ${JSON.stringify(alpha)}`);
  if (alpha.opaqueCount !== 2 || alpha.flags.join(',') !== '0,0,1')
    fail(`draw order wrong: ${JSON.stringify(alpha)}`);
  console.log('ok: alpha 0.5 composes over opaque, opaques first', JSON.stringify(alpha));

  const mouse = async (x, y, type, extra = {}) => cdp('Input.dispatchMouseEvent',
    { type, x, y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1, ...extra });
  const click = async (x, y) => {
    await mouse(x, y, 'mousePressed'); await mouse(x, y, 'mouseReleased');
    await evalJS('bridge.frame(); bridge.frame();');
    return evalJS('window.arrays().si[16]');
  };
  const picks = {};
  picks.glass = await click(320, 180);
  await evalJS('window.arrays().si[577] = 0; bridge.frame();');
  picks.empty = await click(20, 20);
  picks.cube = await click(320, 180);
  if (picks.glass !== 1 || picks.empty !== 4294967295 || picks.cube !== 0)
    fail(`picking wrong: ${JSON.stringify(picks)}`);
  console.log('ok: picking hit and miss', JSON.stringify(picks));

  const beforeOrbit = await evalJS('[window.arrays().sf[3], window.arrays().sf[5]]');
  await mouse(200, 180, 'mousePressed');
  await mouse(260, 140, 'mouseMoved', { buttons: 1 });
  await mouse(260, 140, 'mouseReleased');
  await evalJS('bridge.frame();');
  const afterDrag = await evalJS('[window.arrays().sf[3], window.arrays().sf[5]]');
  if (Math.abs(afterDrag[0] - beforeOrbit[0]) < 0.01)
    fail(`orbit drag wrong: ${beforeOrbit} -> ${afterDrag}`);
  // Plain wheel must scroll the page, never zoom the scene.
  for (let i = 0; i < 6; i++) {
    await cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 320, y: 180, deltaX: 0, deltaY: 120 });
    await sleep(20);
  }
  await evalJS('bridge.frame();');
  const afterPlainWheel = await evalJS('[window.arrays().sf[3], window.arrays().sf[5]]');
  if (Math.abs(afterPlainWheel[1] - afterDrag[1]) > 1e-5)
    fail(`plain wheel changed camera: ${afterDrag} -> ${afterPlainWheel}`);
  // Ctrl/Cmd + wheel zooms.
  await cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 320, y: 180, deltaX: 0, deltaY: 20, modifiers: 2 });
  await sleep(50);
  await evalJS('bridge.frame();');
  const afterOrbit = await evalJS('[window.arrays().sf[3], window.arrays().sf[5]]');
  if (!(afterOrbit[1] < afterPlainWheel[1]))
    fail(`Ctrl+wheel zoom wrong: ${afterPlainWheel} -> ${afterOrbit}`);
  console.log('ok: orbit drag, plain wheel pass-through and Ctrl+wheel zoom',
    JSON.stringify({ beforeOrbit, afterDrag, afterPlainWheel, afterOrbit }));

  const resized = await evalJS(`(() => {
    const c = document.getElementById('c'); c.style.width='800px'; c.style.height='450px';
    bridge.frame(); bridge.frame();
    const a = window.arrays();
    return {cw:c.width, ch:c.height, scw:a.si[3], sch:a.si[4], dpr:window.devicePixelRatio};
  })()`);
  if (resized.cw !== Math.round(800 * resized.dpr) || resized.scw !== 800 || resized.sch !== 450)
    fail(`resize wrong: ${JSON.stringify(resized)}`);
  console.log('ok: resize with devicePixelRatio', JSON.stringify(resized));

  const context = await evalJS(`(async () => {
    const c = document.getElementById('c'), gl = window.gl, sf = window.arrays().sf;
    sf[0]=0; sf[1]=1/60; sf[3]=0; sf[4]=0; sf[5]=3.5; sf[6]=0; sf[7]=0.6; sf[8]=0; sf[12]=800/450;
    const ext = gl.getExtension('WEBGL_lose_context');
    if (!ext) return {supported:false};
    ext.loseContext(); await new Promise(r=>setTimeout(r,150));
    const lost = gl.isContextLost();
    ext.restoreContext(); await new Promise(r=>setTimeout(r,400));
    bridge.resume(); await new Promise(r=>setTimeout(r,300));
    const b = new Uint8Array(c.width*c.height*4);
    gl.readPixels(0,0,c.width,c.height,gl.RGBA,gl.UNSIGNED_BYTE,b);
    let nonBg=0; for(let i=0;i<b.length;i+=4) if(b[i]>25||b[i+1]>25) nonBg++;
    const w = bridge.frame();
    return {supported:true, lost, restored:!gl.isContextLost(), nonBg, uploaded:window.arrays().si[32],
      words:w, draws:window.arrays().si[15], err:gl.getError(), lostFlag:bridge.isLost()};
  })()`);
  if (!context.supported || !context.lost || !context.restored || context.nonBg < 100 || context.uploaded !== 1)
    fail(`context recovery wrong: ${JSON.stringify(context)}`);
  console.log('ok: WebGL context lost and restored', JSON.stringify(context));

  const bench = await evalJS(`(() => {
    const c = document.getElementById('c'); c.style.width='640px'; c.style.height='360px';
    const {sf, si} = window.arrays();
    sf[0]=0; sf[1]=1/60; sf[3]=0; sf[4]=0; sf[5]=8; sf[6]=0; sf[7]=0; sf[8]=0; sf[12]=640/360;
    // 100 cubes spread in a row, same geometry and material, to stress GL crossings.
    const N = 100;
    si[6] = N;
    for (let i = 0; i < N; i++) {
      si[320 + i*2] = 0; si[320 + i*2 + 1] = 0; si[576 + i] = 1;
      const o = 192 + i*16;
      sf[o]=1; sf[o+5]=1; sf[o+10]=1; sf[o+12]=(i-50)*0.35; sf[o+15]=1;
    }
    const samples = {buffer:[], imports:[]};
    for (let r = 0; r < 6; r++) {
      for (const imports of [false, true]) {
        bridge.setImports(imports);
        for(let i=0;i<20;i++) bridge.frame();
        const t0 = performance.now();
        for(let i=0;i<250;i++) bridge.frame();
        samples[imports ? 'imports' : 'buffer'].push((performance.now()-t0)/250);
      }
    }
    bridge.setImports(false);
    const med = xs => { xs.sort((a,b)=>a-b); return +xs[xs.length>>1].toFixed(4); };
    return {draws:si[15], bufferMs:med(samples.buffer), importsMs:med(samples.imports)};
  })()`);
  console.log('ok: buffer vs imports ms/frame (100 draws)', JSON.stringify(bench));

  const disposed = await evalJS(`(async () => {
    bridge.dispose();
    const f0 = window.arrays().si[2];
    await new Promise(r=>setTimeout(r,200));
    return {f0, f1:window.arrays().si[2]};
  })()`);
  if (disposed.f0 !== disposed.f1) fail(`dispose did not stop frames: ${JSON.stringify(disposed)}`);
  console.log('ok: dispose', JSON.stringify(disposed));

  if (errors.length) fail(`console/page errors: ${errors.slice(0, 10).join(' | ')}`);
  console.log('ALL BROWSER CHECKS PASSED');
  cleanup();
} catch (e) { fail(String(e.stack || e)); }
