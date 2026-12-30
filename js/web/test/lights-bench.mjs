// Headless comparison of the cherry3d web runtime against three.js r188 for
// punctual lights (1, 16, 64, 256) and shadow configurations. Five page loads
// per run, alternating cherry/three batches, one gl.finish() sync per batch
// in both engines, all numbers published.
//
// Usage: node js/web/test/lights-bench.mjs <repo> <three-dir> [--json]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';

const REPO = path.resolve(process.argv[2] || '.');
const THREE = path.resolve(process.argv[3] || '/home/jp/.cache/c3d-wt/tmp/node_modules/three');
const JSON_OUT = process.argv.includes('--json');
const FX = '/home/jp/.cache/c3d-wt/tmp/lights-fixtures';
const PROFILE = `/home/jp/.cache/c3d-wt/tmp/chrome-lights-bench-${process.pid}`;
const loadavg = () => fs.readFileSync('/proc/loadavg', 'utf8').trim().split(/\s+/).slice(0, 3).join(' ');

const PAGE = `<!doctype html><html><head><meta charset="utf-8">
<style>canvas{width:256px;height:256px;display:block}</style>
<script type="importmap">{"imports":{"three":"/three/build/three.module.js"}}</script>
</head><body><canvas id="cc" width="256" height="256"></canvas>
<canvas id="tc" width="256" height="256"></canvas>
<script type="module">
import * as THREE from 'three';
import { mount } from '/repo/js/web/index.js';
const DF_LIGHT_STATE=70000, LIGHT_STRIDE=16, I_LIGHT_COUNT=8250;
window.grid = (n) => {
  const out = [], side = Math.round(Math.sqrt(n))
  for (let i = 0; i < n; i++) {
    const gx = i % side, gy = (i / side) | 0
    out.push({ pos: [-3.5 + gx * 7 / (side - 1), -3.5 + gy * 7 / (side - 1), 0.25],
      color: [0.025, 0.020 + 0.01 * (gx / side), 0.018 + 0.015 * (gy / side)],
      distance: 0.35 })
  }
  return out
};
window.initCherry = async (lights, shadow = 0, cascades = 0) => {
  if (window.cb) window.cb.dispose()
  const c = document.getElementById('cc')
  window.cb = await mount(c, '/repo/js/web/dist/cherry3d-web.wasm')
  window.cb.pause()
  const m = window.cb.exports.memory.buffer, s = window.cb.state
  const sf = new Float32Array(m, s.sf, 12288), si = new Uint32Array(m, s.si, 16384)
  const df = new Float32Array(m, s.df, 131072)
  sf[0]=0; sf[1]=1/60; sf[3]=0; sf[4]=0; sf[5]=3; sf[6]=0; sf[7]=0; sf[8]=0
  sf[9]=0.9; sf[10]=0.1; sf[11]=100; sf[12]=1
  sf[13]=0; sf[14]=0; sf[15]=0; sf[16]=0; sf[17]=1; sf[18]=0
  sf[19]=0; sf[20]=0; sf[21]=0; sf[22]=0; sf[23]=0; sf[24]=0
  si[6]=1; si[320]=2; si[321]=0; si[576]=1; si[768+32]=127
  for (let i=0;i<16;i++) sf[192+i]=0
  sf[192]=1; sf[197]=1; sf[202]=1; sf[207]=1
  sf[64]=1; sf[65]=1; sf[66]=1; sf[67]=1
  si[I_LIGHT_COUNT]=lights.length
  si[8256]=cascades
  for (let i=0;i<lights.length;i++) {
    const L=lights[i], o=DF_LIGHT_STATE+i*LIGHT_STRIDE
    df[o]=L.pos[0]; df[o+1]=L.pos[1]; df[o+2]=L.pos[2]; df[o+3]=L.distance
    df[o+4]=L.color[0]; df[o+5]=L.color[1]; df[o+6]=L.color[2]; df[o+7]=0
    df[o+8]=0; df[o+9]=0; df[o+10]=1; df[o+11]=2
    df[o+12]=0; df[o+13]=0; df[o+14]=shadow; df[o+15]=1
  }
  if (shadow || cascades) {
    si[6]=2; si[320+2]=0; si[321+2]=0; si[576+2]=1;
    const o=192+16; for(let k=0;k<16;k++) sf[o+k]=0;
    sf[o]=0.5; sf[o+5]=0.5; sf[o+10]=0.5; sf[o+12]=0.5; sf[o+14]=1.0; sf[o+15]=1.0;
  }
  const gl = c.getContext('webgl2')
  for (let i=0;i<3;i++) window.cb.frame(0)
  gl.finish()
  return '+cherry3d-web.wasm'
};
window.runCherry = (n) => {
  const gl = document.getElementById('cc').getContext('webgl2')
  const t0 = performance.now()
  for (let i=0;i<n;i++) window.cb.frame(i/60)
  gl.finish()
  return (performance.now()-t0)/n
};
window.initThree = (lights, batched, shadow = 0, cascades = 0) => {
  if (window.tr) { window.tr.dispose(); window.tr=null }
  const c = document.getElementById('tc')
  const renderer = new THREE.WebGLRenderer({ canvas:c, antialias:false, alpha:false, preserveDrawingBuffer:true })
  renderer.setPixelRatio(1); renderer.setSize(256,256,false)
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.NoToneMapping
  renderer.setClearColor(0x000000,1)
  const cam = new THREE.PerspectiveCamera(0.9*180/Math.PI,1,0.1,100)
  cam.position.set(0,0,3); cam.lookAt(0,0,0)
  const geo = new THREE.PlaneGeometry(8,8)
  const mat = new THREE.MeshLambertMaterial({
    color: new THREE.Color().setRGB(Math.PI,Math.PI,Math.PI,THREE.LinearSRGBColorSpace),
    blending: batched ? THREE.AdditiveBlending : THREE.NormalBlending,
    depthWrite: !batched, depthTest: !batched })
  const scene = new THREE.Scene()
  const plane = new THREE.Mesh(geo, mat)
  if (shadow || cascades) { renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap
    plane.receiveShadow = true }
  scene.add(plane)
  if (shadow || cascades) {
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.6,0.6,0.6), mat)
    box.position.set(0.5,0,1.0); box.castShadow = true; scene.add(box)
  }
  const addLights = (dst, list) => {
    for (const L of list) {
      const p = new THREE.PointLight(
        new THREE.Color().setRGB(L.color[0],L.color[1],L.color[2],THREE.LinearSRGBColorSpace),
        1, L.distance, 2)
      p.position.set(...L.pos)
      if (shadow) { p.castShadow = true; p.shadow.mapSize.set(512,512); p.shadow.bias = -0.0015 }
      dst.add(p)
    }
    if (cascades) {
      const d = new THREE.DirectionalLight(0xffffff,1)
      d.position.set(0,0,3); d.target.position.set(0,0,-1); d.castShadow = true
      d.shadow.mapSize.set(512,512); d.shadow.bias = -0.0015
      dst.add(d,d.target)
    }
  }
  let rt = null, quad = null, qcam = null
  if (batched) {
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace
    rt = new THREE.WebGLRenderTarget(256,256,{type:THREE.HalfFloatType,format:THREE.RGBAFormat})
    qcam = new THREE.OrthographicCamera(-1,1,1,-1,0,1)
    quad = new THREE.Scene()
    quad.add(new THREE.Mesh(new THREE.PlaneGeometry(2,2), new THREE.ShaderMaterial({
      uniforms:{t:{value:rt.texture}},
      vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader:'precision highp float;uniform sampler2D t;vec3 srgb(vec3 c){return mix(1.055*pow(max(c,vec3(0.)),vec3(0.4166666667))-0.055,c*12.92,vec3(lessThanEqual(c,vec3(0.0031308))));}void main(){gl_FragColor=vec4(srgb(clamp(texture(t,gl_FragCoord.xy/256.).rgb,0.,1.)),1.);}'
    })))
  }
  window.threeScene = scene
  window.threeBatched = !!batched
  window.threeState = { renderer, cam, scene, rt, quad, qcam, lights }
  try {
    const gl = c.getContext('webgl2')
    window.threeRender = () => {
      if (batched) {
        renderer.setRenderTarget(rt); renderer.autoClear=false; renderer.clear(true,true,true)
        for (let s=0;s<lights.length;s+=64) {
          const batch=new THREE.Scene(); batch.add(new THREE.Mesh(geo,mat))
          addLights(batch, lights.slice(s,s+64))
          renderer.render(batch, cam)
        }
        renderer.setRenderTarget(null); renderer.autoClear=true
        renderer.render(quad, qcam)
      } else {
        renderer.render(scene, cam)
      }
    }
    for (let i=0;i<3;i++) window.threeRender()
    gl.finish()
    return 'ok'
  } catch (e) { return String(e) }
};
window.runThree = (n) => {
  const gl = document.getElementById('tc').getContext('webgl2')
  const t0 = performance.now()
  for (let i=0;i<n;i++) window.threeRender()
  gl.finish()
  return (performance.now()-t0)/n
};
</script></body></html>`;

const mime = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary' };
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  let p, root = REPO;
  if (url === '/' || url === '/bench.html') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(PAGE); return; }
  if (url.startsWith('/three/')) { root = THREE; p = path.join(THREE, url.slice(7)); }
  else if (url.startsWith('/repo/')) { p = path.join(REPO, url.slice(6)); }
  else { p = path.join(REPO, url); }
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) {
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
await new Promise(r => server.listen(hp, '127.0.0.1', r));
const chrome = spawn('google-chrome-stable', [
  '--headless=new', '--use-angle=gl', '--no-sandbox', '--disable-dev-shm-usage',
  `--remote-debugging-port=${cp}`, `--user-data-dir=${PROFILE}`,
  '--window-size=800,600', 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });
const errors = [];
const cleanup = () => {
  try { ws?.close(); } catch {}
  chrome.kill('SIGTERM'); server.close();
  setTimeout(() => { try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch {} }, 200);
};
process.on('exit', cleanup);
const fail = msg => { console.error('FAIL:', msg); cleanup(); process.exit(1); };
let ws;
try {
  let target = null;
  for (let i = 0; i < 60 && !target; i++) {
    try { const l = await (await fetch(`http://127.0.0.1:${cp}/json/list`)).json(); target = l.find(t => t.type === 'page'); } catch {}
    if (!target) await sleep(100);
  }
  if (!target) fail('Chrome CDP did not start');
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
    } else if (m.method === 'Runtime.consoleAPICalled'
        && (m.params.type === 'error' || m.params.type === 'warning')) {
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
  const loadavgStart = loadavg();
  const med = xs => { const s = xs.slice().sort((a, b) => a - b); return s[s.length >> 1]; };
  const cases = [
    { name: '1', n: 1 }, { name: '16', n: 16 }, { name: '64', n: 64 }, { name: '256', n: 256 },
    { name: 'spot-shadow', n: 1, shadow: 1 }, { name: 'point-shadow', n: 1, shadow: 2 },
    { name: 'cascades', n: 0, cascades: 2 },
  ];
  const results = [];
  for (const c of cases) {
    const n = c.n, shadow = c.shadow || 0, cascades = c.cascades || 0;
    const cherry = [], three = [], single = [];
    let threeNote = '';
    for (let load = 0; load < 5; load++) {
      await cdp('Page.navigate', { url: `http://127.0.0.1:${hp}/bench.html` });
      for (let i = 0; i < 60; i++) { if (await evalJS(`typeof window.runCherry==='function'`)) break; await sleep(100); }
      const lights = await evalJS(`window.grid(${n})`);
      await evalJS(`window.initCherry(${JSON.stringify(lights)}, ${shadow}, ${cascades})`);
      let singleOk = false
      if (n === 256) {
        errors.length = 0
        const sinit = await evalJS(`window.initThree(${JSON.stringify(lights)}, false, ${shadow}, ${cascades})`)
        await sleep(50)
        const shaderErr = errors.find(e => /MAX_FRAGMENT_UNIFORM_VECTORS/.test(e))
        singleOk = sinit === 'ok' && !shaderErr
        if (!singleOk && load === 0) {
          threeNote = shaderErr ? 'single-pass three.js: ' + shaderErr.replace(/\s+/g, ' ').slice(0, 140)
            : 'single-pass: ' + String(sinit).slice(0, 140)
        }
      }
      const init = await evalJS(`window.initThree(${JSON.stringify(lights)}, ${n > 64}, ${shadow}, ${cascades})`);
      if (init !== 'ok' && !threeNote) { threeNote = init.slice(0, 160); }
      // Alternating batches: cherry, three, (single-pass three), ... with one sync per batch.
      const cb = [], tb = [];
      for (let b = 0; b < 4; b++) {
        cb.push(await evalJS(`window.runCherry(20)`));
        tb.push(await evalJS(`window.runThree(20)`));
      }
      cherry.push(med(cb)); three.push(med(tb));
      if (singleOk) {
        await evalJS(`window.initThree(${JSON.stringify(lights)}, false, ${shadow}, ${cascades})`)
        single.push(med(await Promise.all([0, 1, 2, 3].map(() => evalJS(`window.runThree(20)`)))))
      }
    }
    const row = { case: c.name, lights: n, cherryMs: +med(cherry).toFixed(4),
      cherryAll: cherry.map(x => +x.toFixed(3)),
      threeMs: threeNote ? null : +med(three).toFixed(4),
      threeAll: three.map(x => +x.toFixed(3)),
      threeSingleMs: single.length ? +med(single).toFixed(4) : null,
      threeNote };
    results.push(row);
    if (!JSON_OUT) console.log(`${c.name.padEnd(13)}: cherry=${row.cherryMs} ms  three(batched)=${row.threeMs ?? 'N/A'} ms  three(single)=${row.threeSingleMs ?? 'N/A'}  ${threeNote}`);
  }
  const loadavgEnd = loadavg();
  const limits = await evalJS(`(() => {const gl=document.getElementById('tc').getContext('webgl2');
    return {maxFragUniformVectors:gl.getParameter(0x8DFD),maxCombinedTextureUnits:gl.getParameter(0x8B4D)};})()`);
  const out = { ...limits, loadavgStart, loadavgEnd, cases: results, errors: errors.slice(0, 5) };
  if (JSON_OUT) console.log(JSON.stringify(out));
  if (!JSON_OUT) console.log(`loadavg: ${loadavgStart} -> ${loadavgEnd}`);
  cleanup();
} catch (e) { fail(String(e.stack || e)); }
