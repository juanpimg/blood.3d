// Heavy real-time comparison of web_runtime against three.js r188: 1280x720,
// full-screen PBR geometry, 60-tick batches, 5 loads, one 1-pixel readPixels sync per
// batch in both engines, identical active lights and shadows.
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
const PROFILE = `/home/jp/.cache/c3d-wt/tmp/chrome-lights-bench2-${process.pid}`;
const W = 1600, H = 900, TICKS = 60, LOADS = 5;
const loadavg = () => fs.readFileSync('/proc/loadavg', 'utf8').trim().split(/\s+/).slice(0, 3).join(' ');
fs.mkdirSync(FX, { recursive: true });

// ---- deterministic heavy PBR GLB (full-screen plane + 40 spheres) ----
const crcTable = (() => { const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t; })();
const crc32 = b => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const o = Buffer.alloc(12 + data.length);
  o.writeUInt32BE(data.length, 0); o.write(type, 4, 'ascii'); data.copy(o, 8);
  o.writeUInt32BE(crc32(o.subarray(4, 8 + data.length)), 8 + data.length); return o; };
function sphere(cx, cy, cz, r, seg, ring) {
  const p = [], n = [], uv = [], idx = [];
  for (let y = 0; y <= ring; y++) {
    const v = y / ring, phi = v * Math.PI;
    for (let x = 0; x <= seg; x++) {
      const u = x / seg, th = u * Math.PI * 2;
      const nx = Math.sin(phi) * Math.cos(th), ny = Math.cos(phi), nz = Math.sin(phi) * Math.sin(th);
      p.push(cx + nx * r, cy + ny * r, cz + nz * r); n.push(nx, ny, nz); uv.push(u, v);
    }
  }
  for (let y = 0; y < ring; y++) for (let x = 0; x < seg; x++) {
    const a = y * (seg + 1) + x, b = a + seg + 1;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  return { p, n, uv, idx };
}
function makeHeavyGlb(file) {
  const geoms = [];
  // Full-screen back wall (XY, normal +Z) at z=-0.6, plus a floor and ceiling.
  geoms.push({ p: [-10,-6,-0.6, 10,-6,-0.6, 10,6,-0.6, -10,6,-0.6],
    n: [0,0,1, 0,0,1, 0,0,1, 0,0,1], uv: [0,0,1,0,1,1,0,1], idx: [0,1,2,0,2,3] });
  for (let gy = 0; gy < 5; gy++) for (let gx = 0; gx < 8; gx++) {
    geoms.push(sphere(-5.6 + gx * 1.6, -2.4 + gy * 1.2, 0.2, 0.52, 12, 8));
  }
  const parts = [], views = [], accessors = [], primitives = [];
  let off = 0;
  for (const g of geoms) {
    const bp = Buffer.from(new Float32Array(g.p).buffer), bn = Buffer.from(new Float32Array(g.n).buffer)
    const bu = Buffer.from(new Float32Array(g.uv).buffer), bi = Buffer.from(new Uint16Array(g.idx).buffer)
    parts.push(bp, bn, bu, bi)
    const view = buf => { views.push({ buffer: 0, byteOffset: off, byteLength: buf.length,
      target: buf === bi ? 34963 : 34962 }); off += buf.length; return views.length - 1; }
    const acc = (v, type, count, comp, min, max) => { accessors.push({ bufferView: v,
      componentType: comp, count, type, ...(min ? { min, max } : {}) }); return accessors.length - 1; }
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < g.p.length; i += 3) for (let k = 0; k < 3; k++) {
      mn[k] = Math.min(mn[k], g.p[i + k]); mx[k] = Math.max(mx[k], g.p[i + k]);
    }
    primitives.push({ attributes: {
      POSITION: acc(view(bp), 'VEC3', g.p.length / 3, 5126, mn, mx),
      NORMAL: acc(view(bn), 'VEC3', g.n.length / 3, 5126),
      TEXCOORD_0: acc(view(bu), 'VEC2', g.uv.length / 2, 5126) },
      indices: acc(view(bi), 'SCALAR', g.idx.length, 5123), material: 0 });
  }
  const bin = Buffer.concat(parts);
  const root = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives }],
    materials: [{ pbrMetallicRoughness: {
      baseColorFactor: [0.85, 0.85, 0.85, 1], metallicFactor: 0, roughnessFactor: 0.9 } }],
    buffers: [{ byteLength: bin.length }], bufferViews: views, accessors };
  const json = Buffer.from(JSON.stringify(root), 'utf8');
  const pad = (n, b) => Buffer.alloc((4 - (n % 4)) % 4, b);
  const jpad = pad(json.length, 0x20), bpad = pad(bin.length, 0);
  const total = 12 + 8 + json.length + jpad.length + 8 + bin.length + bpad.length;
  const out = Buffer.alloc(total);
  out.write('glTF', 0, 'ascii'); out.writeUInt32LE(2, 4); out.writeUInt32LE(total, 8);
  out.writeUInt32LE(json.length + jpad.length, 12); out.write('JSON', 16, 'ascii');
  json.copy(out, 20); jpad.copy(out, 20 + json.length);
  const bo = 20 + json.length + jpad.length;
  out.writeUInt32LE(bin.length + bpad.length, bo); out.write('BIN\0', bo + 4, 'ascii');
  bin.copy(out, bo + 8); bpad.copy(out, bo + 8 + bin.length);
  fs.writeFileSync(file, out);
}
makeHeavyGlb(path.join(FX, 'heavy.glb'));

const PAGE = `<!doctype html><html><head><meta charset="utf-8">
<style>canvas{width:${W}px;height:${H}px;display:block}</style>
<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script>
</head><body><canvas id="cc" width="${W}" height="${H}"></canvas>
<canvas id="tc" width="${W}" height="${H}"></canvas>
<script type="module">
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mount } from '/repo/js/web/index.js';
const W=${W}, H=${H}, DF_LIGHT_STATE=70000, LIGHT_STRIDE=16, I_LIGHT_COUNT=8250;
window.grid = (n) => {
  const out = [], side = Math.round(Math.sqrt(n));
  for (let i = 0; i < n; i++) {
    const gx = i % side, gy = (i / side) | 0;
    out.push({ pos: [-3.0 + gx * 6 / Math.max(1,side-1), -1.7 + gy * 3.4 / Math.max(1,side-1), 0.6],
      color: [0.16, 0.14 + 0.03 * (gx / side), 0.12 + 0.03 * (gy / side)], distance: 2.8, decay: 2 });
  }
  return out;
};
window.initCherry = async (lights, shadow = 0, cascades = 0) => {
  if (window.cb) window.cb.dispose();
  const c = document.getElementById('cc');
  window.cb = await mount(c, '/repo/js/web/dist/cherry3d-web.wasm', '/fx/heavy.glb');
  window.cb.pause();
  const m = window.cb.exports.memory.buffer, s = window.cb.state;
  const sf = new Float32Array(m, s.sf, 12288), si = new Uint32Array(m, s.si, 16384)
  const df = new Float32Array(m, s.df, 131072);
  sf[0]=0; sf[1]=1/60; sf[3]=0; sf[4]=0; sf[5]=3; sf[6]=0; sf[7]=0; sf[8]=0;
  sf[9]=0.9; sf[10]=0.1; sf[11]=100; sf[12]=W/H;
  sf[13]=0; sf[14]=0; sf[15]=0; sf[16]=0.25; sf[17]=0.55; sf[18]=0.8;
  sf[19]=1; sf[20]=1; sf[21]=1; sf[22]=0; sf[23]=0; sf[24]=0;
  si[I_LIGHT_COUNT]=lights.length; si[8256]=cascades;
  for (let i=0;i<lights.length;i++) {
    const L=lights[i], o=DF_LIGHT_STATE+i*LIGHT_STRIDE;
    df[o]=L.pos[0]; df[o+1]=L.pos[1]; df[o+2]=L.pos[2]; df[o+3]=L.distance;
    df[o+4]=L.color[0]; df[o+5]=L.color[1]; df[o+6]=L.color[2]; df[o+7]=0;
    df[o+8]=0; df[o+9]=0; df[o+10]=1; df[o+11]=L.decay;
    df[o+12]=0; df[o+13]=0; df[o+14]=shadow; df[o+15]=1;
  }
  const gl = c.getContext('webgl2');window.syncCherry=()=>{const b=new Uint8Array(4);gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,b);};
  for (let i=0;i<3;i++) window.cb.frame(i/60);
  window.syncCherry();
  return gl.getError();
};
window.runCherry = (n) => {
  const gl = document.getElementById('cc').getContext('webgl2');
  const t0 = performance.now();
  for (let i=0;i<n;i++) window.cb.frame(i/60);
  window.syncCherry();
  return (performance.now()-t0)/n;
};
window.initThree = async (lights, batched, shadow = 0, cascades = 0) => {
  if (window.tr) { window.tr.dispose(); window.tr = null; }
  const c = document.getElementById('tc');
  const renderer = new THREE.WebGLRenderer({ canvas:c, antialias:false, alpha:false, preserveDrawingBuffer:true });
  renderer.setPixelRatio(1); renderer.setSize(W,H,false);
  renderer.outputColorSpace = batched ? THREE.LinearSRGBColorSpace : THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping; renderer.setClearColor(0x000000,1);
  if (shadow || cascades) { renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; }
  const cam = new THREE.PerspectiveCamera(0.9*180/Math.PI, W/H, 0.1, 100);
  cam.position.set(0,0,3); cam.lookAt(0,0,0); cam.updateMatrixWorld();
  const g = await new GLTFLoader().loadAsync('/fx/heavy.glb');
  g.scene.traverse(o=>{ if (o.isMesh) {
    o.material.roughness = 0.9; o.material.metalness = 0;
    if (shadow || cascades) { o.castShadow = true; o.receiveShadow = true; }
    if (batched) { o.material.blending = THREE.AdditiveBlending; o.material.depthWrite = false; o.material.depthTest = false; }
  }});
  const rt = batched ? new THREE.WebGLRenderTarget(W,H,{type:THREE.HalfFloatType,format:THREE.RGBAFormat}) : null;
  let quad = null, qcam = null;
  if (batched) {
    qcam = new THREE.OrthographicCamera(-1,1,1,-1,0,1);
    quad = new THREE.Scene();
    quad.add(new THREE.Mesh(new THREE.PlaneGeometry(2,2), new THREE.ShaderMaterial({
      uniforms:{ t:{ value:rt.texture } },
      vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader:'precision highp float;uniform sampler2D t;vec3 srgb(vec3 c){return mix(1.055*pow(max(c,vec3(0.)),vec3(0.4166666667))-0.055,c*12.92,vec3(lessThanEqual(c,vec3(0.0031308))));}void main(){gl_FragColor=vec4(srgb(clamp(texture(t,gl_FragCoord.xy/vec2('+W+'.0,'+H+'.0)).rgb,0.,1.)),1.);}'
    })));
  }
  const addLights = (dst, list) => {
    for (const L of list) {
      const p = new THREE.PointLight(
        new THREE.Color().setRGB(L.color[0],L.color[1],L.color[2],THREE.LinearSRGBColorSpace),
        1, L.distance, L.decay);
      p.position.set(...L.pos);
      if (shadow) { p.castShadow = true; p.shadow.mapSize.set(512,512); p.shadow.bias = -0.0015; }
      dst.add(p);
    }
    if (cascades) {
      const d = new THREE.DirectionalLight(0xffffff,1);
      d.position.set(0.25,0.55,0.8); d.target.position.set(0,0,0);
      d.castShadow = true; d.shadow.mapSize.set(512,512); d.shadow.bias = -0.0015;
      dst.add(d,d.target);
    }
  };
  let scene = null;
  if (batched) {
    const batchScenes = [];
    for (let k=0;k<lights.length;k+=64) {
      const sc = g.scene.clone(); addLights(sc, lights.slice(k,k+64)); batchScenes.push(sc);
    }
    window.threeRender = () => {
      renderer.setRenderTarget(rt); renderer.autoClear = false; renderer.clear(true,true,true);
      for (const sc of batchScenes) renderer.render(sc, cam);
      renderer.setRenderTarget(null); renderer.autoClear = true;
      renderer.render(quad, qcam);
    };
  } else {
    scene = g.scene; addLights(scene, lights);
    window.threeRender = () => renderer.render(scene, cam);
  }
  for (let i=0;i<3;i++) window.threeRender();
  const gl = c.getContext('webgl2');window.syncThree=()=>{const b=new Uint8Array(4);gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,b);};
  for (let i=0;i<3;i++) window.threeRender();
  window.syncThree();
  window.tr = renderer;
  return gl.getError();
};
window.runThree = (n) => {
  const gl = document.getElementById('tc').getContext('webgl2');
  const t0 = performance.now();
  for (let i=0;i<n;i++) window.threeRender();
  window.syncThree();
  return (performance.now()-t0)/n;
};
</script></body></html>`;

const mime = { '.html':'text/html','.js':'text/javascript','.wasm':'application/wasm','.glb':'model/gltf-binary' };
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  let p, root = REPO;
  if (url === '/' || url === '/bench.html') { res.writeHead(200, {'Content-Type':'text/html'}); res.end(PAGE); return; }
  if (url.startsWith('/three/')) { root = THREE; p = path.join(THREE, url.slice(7)); }
  else if (url.startsWith('/fx/')) { root = FX; p = path.join(FX, url.slice(4)); }
  else if (url.startsWith('/repo/')) { p = path.join(REPO, url.slice(6)); }
  else { p = path.join(REPO, url); }
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) {
    res.writeHead(404); res.end('not found'); return;
  }
  res.writeHead(200, {'Content-Type': mime[path.extname(p)] || 'application/octet-stream'});
  fs.createReadStream(p).pipe(res);
});
const freePort = () => new Promise(r => {
  const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); });
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const hp = await freePort(), cp = await freePort();
await new Promise(r => server.listen(hp, '127.0.0.1', r));
const chrome = spawn('google-chrome-stable', ['--headless=new','--use-angle=gl','--no-sandbox',
  '--disable-dev-shm-usage', `--remote-debugging-port=${cp}`, `--user-data-dir=${PROFILE}`,
  '--window-size=1400,900', 'about:blank'], { stdio:['ignore','ignore','pipe'] });
const errors = [];
const cleanup = () => { try { ws?.close(); } catch {}
  chrome.kill('SIGTERM'); server.close();
  setTimeout(()=>{try{fs.rmSync(PROFILE,{recursive:true,force:true})}catch{}},200); };
process.on('exit', cleanup);
const fail = msg => { console.error('FAIL:', msg); if (errors.length) console.error('PAGE ERRORS:', errors.slice(0,5).join(' | ')); cleanup(); process.exit(1); };
let ws;
try {
  let target = null;
  for (let i=0;i<60&&!target;i++) {
    try { const l = await (await fetch(`http://127.0.0.1:${cp}/json/list`)).json(); target = l.find(t=>t.type==='page'); } catch {}
    if (!target) await sleep(100);
  }
  if (!target) fail('Chrome CDP did not start');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r,j)=>{ws.onopen=r; ws.onerror=j;});
  let seq=0; const pending = new Map();
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const {r,j}=pending.get(m.id); pending.delete(m.id); m.error?j(new Error(JSON.stringify(m.error))):r(m.result); }
    else if (m.method==='Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.text+' '+(m.params.exceptionDetails.exception?.description||''));
    else if (m.method==='Runtime.consoleAPICalled' && m.params.type==='error') errors.push(m.params.args.map(a=>a.value||a.description).join(' '));
  };
  const cdp=(method,params={})=>new Promise((r,j)=>{const id=++seq;pending.set(id,{r,j});ws.send(JSON.stringify({id,method,params}));});
  const evalJS=async expr=>{const r=await cdp('Runtime.evaluate',{expression:expr,awaitPromise:true,returnByValue:true});
    if(r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text); return r.result.value;};
  await cdp('Page.enable'); await cdp('Runtime.enable');
  const med = xs => { const s = xs.slice().sort((a,b)=>a-b); return s[s.length>>1]; };
  const loadavgStart = loadavg();
  const cases = [
    { name:'1', n:1 }, { name:'16', n:16 }, { name:'64', n:64 }, { name:'256', n:256 },
    { name:'spot-shadow', n:1, shadow:1 }, { name:'point-shadow', n:1, shadow:2 },
    { name:'cascades', n:0, cascades:2 },
  ];
  const results = [];
  for (const c of cases) {
    const n=c.n, shadow=c.shadow||0, cascades=c.cascades||0;
    const cherry=[], three=[], threeSingle=[];
    for (let load=0; load<LOADS; load++) {
      await cdp('Page.navigate',{url:`http://127.0.0.1:${hp}/bench.html`});
      for (let i=0;i<60;i++){ if (await evalJS(`typeof window.runCherry==='function'`)) break; await sleep(100); }
      const lights = await evalJS(`window.grid(${n})`);
      const ce = await evalJS(`window.initCherry(${JSON.stringify(lights)}, ${shadow}, ${cascades})`);
      if (ce) fail(`cherry init error ${ce}`);
      // 256 lights: three.js single-pass can exceed MAX_FRAGMENT_UNIFORM_VECTORS;
      // use its best working alternative (4 additive linear passes of 64 lights).
      const batched = n > 64;
      const te = await evalJS(`window.initThree(${JSON.stringify(lights)}, ${batched}, ${shadow}, ${cascades})`);
      if (te) fail(`three init error ${te}`);
      const cb=[], tb=[];
      for (let b=0;b<4;b++) {
        cb.push(await evalJS(`window.runCherry(${TICKS})`));
        tb.push(await evalJS(`window.runThree(${TICKS})`));
      }
      cherry.push(med(cb)); three.push(med(tb));
      if (batched) {
        // also try three.js single-pass 256 for reference when it compiles
        const se = await evalJS(`window.initThree(${JSON.stringify(lights)}, false, ${shadow}, ${cascades})`);
        if (!se) threeSingle.push(med(await Promise.all([0,1,2].map(()=>evalJS(`window.runThree(${TICKS})`)))));
      }
    }
    const row = { case:c.name, lights:n, cherryMs:+med(cherry).toFixed(3), cherryAll:cherry.map(x=>+x.toFixed(3)),
      threeMs:+med(three).toFixed(3), threeAll:three.map(x=>+x.toFixed(3)),
      threeSingleMs:threeSingle.length?+med(threeSingle).toFixed(3):null,
      threePath: n>64?'4x64 additive linear passes':'single pass' };
    results.push(row);
    if (!JSON_OUT) console.log(`${c.name.padEnd(13)} cherry=${row.cherryMs.toFixed(3)} ms  three=${row.threeMs.toFixed(3)} ms  threeSingle=${row.threeSingleMs??'-'}  (${row.threePath})`);
  }
  const loadavgEnd = loadavg();
  const limits = await evalJS(`(() => {const gl=document.getElementById('tc').getContext('webgl2');
    return {maxFragUniformVectors:gl.getParameter(0x8DFD),renderer:gl.getParameter(gl.RENDERER)};})()`);
  const out = { width:W, height:H, ticks:TICKS, loads:LOADS, ...limits, loadavgStart, loadavgEnd, cases:results, errors:errors.slice(0,5) };
  if (JSON_OUT) console.log(JSON.stringify(out));
  if (!JSON_OUT) console.log(`loadavg: ${loadavgStart} -> ${loadavgEnd}`);
  cleanup();
} catch(e) { fail(String(e.stack || e)); }
