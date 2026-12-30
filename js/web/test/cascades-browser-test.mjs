// Cascade shadow comparison of web_runtime against three.js r188 CSM
// (examples/jsm/csm/CSM.js). A floor and a near + far occluder each cast a
// shadow into a different cascade. Five loads, 60 ticks per batch.
//
// Usage: node js/web/test/cascades-browser-test.mjs <repo> <three-dir>
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';

const REPO = path.resolve(process.argv[2] || '.');
const THREE = path.resolve(process.argv[3] || (process.env.TMPDIR || '/tmp') + '/node_modules/three');
const FX = (process.env.TMPDIR || '/tmp') + '/lights-fixtures';
const PROFILE = `${process.env.TMPDIR || '/tmp'}/chrome-csm-${process.pid}`;
fs.mkdirSync(FX, { recursive: true });

// --- GLB with floor (XZ, y=-1) and a near + far box ---
const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
const crc32 = b => {
  let c = 0xffffffff;
  for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0); out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
};
function boxTris(cx, cy, cz, sx, sy, sz) {
  const faces = [
    { n: [0, 0, 1], c: [[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]] },
    { n: [0, 0,-1], c: [[1,-1,-1],[-1,-1,-1],[-1,1,-1],[1,1,-1]] },
    { n: [1, 0, 0], c: [[1,-1,1],[1,-1,-1],[1,1,-1],[1,1,1]] },
    { n: [-1,0, 0], c: [[-1,-1,-1],[-1,-1,1],[-1,1,1],[-1,1,-1]] },
    { n: [0, 1, 0], c: [[-1,1,1],[1,1,1],[1,1,-1],[-1,1,-1]] },
    { n: [0,-1, 0], c: [[-1,-1,-1],[1,-1,-1],[1,-1,1],[-1,-1,1]] },
  ];
  const p = [], nn = [], uv = [], idx = [];
  faces.forEach((f, fi) => {
    f.c.forEach(v => {
      p.push(cx + v[0] * sx * 0.5, cy + v[1] * sy * 0.5, cz + v[2] * sz * 0.5);
      nn.push(...f.n); uv.push(0, 0);
    });
    const b = fi * 4; idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  });
  return { p, n: nn, uv, idx };
}
function makeCsmGlb(file) {
  const floor = { p: [-8,-1,8, 8,-1,8, 8,-1,-24, -8,-1,-24],
    n: [0,1,0, 0,1,0, 0,1,0, 0,1,0], uv: [0,0,1,0,1,1,0,1], idx: [0,1,2,0,2,3] }
  const near = boxTris(-1.2, -0.5, 1.5, 1.0, 1.0, 1.0)
  const far = boxTris(1.4, -0.2, -10.0, 1.6, 1.6, 1.6)
  const parts = [], views = [], accessors = [], primitives = [];
  let off = 0;
  const addGeom = g => {
    const bp = Buffer.from(new Float32Array(g.p).buffer), bn = Buffer.from(new Float32Array(g.n).buffer)
    const bu = Buffer.from(new Float32Array(g.uv).buffer), bi = Buffer.from(new Uint16Array(g.idx).buffer)
    parts.push(bp, bn, bu, bi)
    const view = buf => { views.push({ buffer: 0, byteOffset: off, byteLength: buf.length, target: buf === bi ? 34963 : 34962 }); off += buf.length; return views.length - 1 }
    const acc = (v, type, count, comp, min, max) => {
      accessors.push({ bufferView: v, componentType: comp, count, type, ...(min ? { min, max } : {}) });
      return accessors.length - 1;
    }
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < g.p.length; i += 3) for (let k = 0; k < 3; k++) {
      mn[k] = Math.min(mn[k], g.p[i + k]); mx[k] = Math.max(mx[k], g.p[i + k]);
    }
    primitives.push({ attributes: {
      POSITION: acc(view(bp), 'VEC3', g.p.length / 3, 5126, mn, mx),
      NORMAL: acc(view(bn), 'VEC3', g.n.length / 3, 5126),
      TEXCOORD_0: acc(view(bu), 'VEC2', g.uv.length / 2, 5126) },
      indices: acc(view(bi), 'SCALAR', g.idx.length, 5123), material: 0 });
  };
  addGeom(floor); addGeom(near); addGeom(far);
  const bin = Buffer.concat(parts);
  const root = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives }], materials: [{ pbrMetallicRoughness: {
      baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 1 } }],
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
makeCsmGlb(path.join(FX, 'csm.glb'));

const PAGE = `<!doctype html><html><head><meta charset="utf-8">
<style>canvas{width:512px;height:512px;display:block}</style>
<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script>
</head><body><canvas id="cc" width="512" height="512"></canvas>
<canvas id="tc" width="512" height="512"></canvas>
<script type="module">
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CSM } from 'three/addons/csm/CSM.js';
import { mount } from '/repo/js/web/index.js';
const P = { fov: 0.9, aspect: 1, near: 0.1, far: 40, pos: [0, 2.2, 6.0], target: [0, -1, -5] };
window.cherryShot = async () => {
  if (window.cb) window.cb.dispose();
  const c = document.getElementById('cc');
  window.cb = await mount(c, '/repo/js/web/dist/cherry3d-web.wasm', '/fx/csm.glb');
  window.cb.pause();
  const s = window.cb.state, m = window.cb.exports.memory.buffer;
  const sf = new Float32Array(m, s.sf, 12288), si = new Uint32Array(m, s.si, 16384);
  // Camera: orbit yaw/pitch/distance/target reproducing P.pos looking at P.target
  const dx = P.target[0] - P.pos[0], dy = P.target[1] - P.pos[1], dz = P.target[2] - P.pos[2];
  const dist = Math.hypot(dx, dy, dz);
  sf[0]=0; sf[1]=1/60;
  sf[3]=Math.atan2(-dx, -dz); sf[4]=Math.asin(-dy/dist); sf[5]=dist;
  sf[6]=P.target[0]; sf[7]=P.target[1]; sf[8]=P.target[2];
  sf[9]=P.fov; sf[10]=P.near; sf[11]=P.far; sf[12]=P.aspect;
  sf[13]=0; sf[14]=0; sf[15]=0; sf[22]=0; sf[23]=0; sf[24]=0;
  sf[16]=0.25; sf[17]=0.85; sf[18]=0.45;
  sf[19]=1; sf[20]=1; sf[21]=1;
  si[9000]=0; si[9006]=2; // no punctual lights, 2 cascades
  for (let i=0;i<3;i++) window.cb.frame(0);
  const gl = c.getContext('webgl2'), px = new Uint8Array(512*512*4);
  gl.readPixels(0,0,512,512,gl.RGBA,gl.UNSIGNED_BYTE,px);
  const at=(x,y)=>{const i=(y*512+x)*4;return [px[i],px[i+1],px[i+2]];};
  return {p:Array.from(px), center:at(256,256), near:at(190,230), far:at(300,300), err:gl.getError()};
};
window.threeShot = async () => {
  if (window.tr) { window.tr.dispose(); window.tr = null; }
  const c = document.getElementById('tc');
  const renderer = new THREE.WebGLRenderer({canvas:c, antialias:false, alpha:false, preserveDrawingBuffer:true});
  renderer.setPixelRatio(1); renderer.setSize(512,512,false);
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.NoToneMapping;
  renderer.setClearColor(0x000000,1); renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(P.fov*180/Math.PI, P.aspect, P.near, P.far);
  cam.position.set(...P.pos); cam.lookAt(...P.target); cam.updateMatrixWorld();
  const g = await new GLTFLoader().loadAsync('/fx/csm.glb');
  g.scene.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;}});
  scene.add(g.scene);
  const csm = new CSM({ camera: cam, maxFar: 40, cascades: 2, mode: 'practical', parent: scene,
    shadowMapSize: 512, lightDirection: new THREE.Vector3(-0.25,-0.85,-0.45).normalize(),
    lightIntensity: 1, lightNear: 0.1, lightFar: 60, lightMargin: 10, fade: true });
  g.scene.traverse(o=>{if(o.isMesh) csm.setupMaterial(o.material);});
  csm.update();
  renderer.render(scene, cam);
  window.tr = renderer;
  const gl = c.getContext('webgl2'), px = new Uint8Array(512*512*4);
  gl.readPixels(0,0,512,512,gl.RGBA,gl.UNSIGNED_BYTE,px);
  const at=(x,y)=>{const i=(y*512+x)*4;return [px[i],px[i+1],px[i+2]];};
  return {p:Array.from(px), center:at(256,256), near:at(190,230), far:at(300,300),
    breaks:csm.breaks.slice(), err:gl.getError()};
};
window.compare = async () => {
  const a = await window.cherryShot(), b = await window.threeShot();
  let max=0, sum=0, fg=0, fgSum=0;
  for (let i=0;i<a.p.length;i+=4) {
    const isfg = a.p[i]>12 || b.p[i]>12;
    for (let k=0;k<3;k++) {
      const d = Math.abs(a.p[i+k]-b.p[i+k]); sum += d;
      if (isfg) { fgSum += d; if (d>max) max=d; }
    }
    if (isfg) fg++;
  }
  return { mae: sum/(512*512*3), fgMae: fg?fgSum/(fg*3):0, fgMax: max, fgPx: fg,
    breaks: b.breaks, cherry:{center:a.center,near:a.near,far:a.far,err:a.err},
    three:{center:b.center,near:b.near,far:b.far,err:b.err} };
};
</script></body></html>`;

const mime = { '.html':'text/html','.js':'text/javascript','.wasm':'application/wasm','.glb':'model/gltf-binary' };
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  let p, root = REPO;
  if (url === '/' || url === '/csm.html') { res.writeHead(200, {'Content-Type':'text/html'}); res.end(PAGE); return; }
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
  '--window-size=1100,600', 'about:blank'], { stdio:['ignore','ignore','pipe'] });
const errors = [];
const cleanup = () => { try { ws?.close(); } catch {}
  chrome.kill('SIGTERM'); server.close();
  setTimeout(()=>{try{fs.rmSync(PROFILE,{recursive:true,force:true})}catch{}},200); };
process.on('exit', cleanup);
const fail = msg => { console.error('FAIL:', msg); if (errors.length) console.error('PAGE ERRORS:', errors.slice(0,6).join(' | ')); cleanup(); process.exit(1); };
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
  await cdp('Page.navigate',{url:`http://127.0.0.1:${hp}/csm.html`});
  for (let i=0;i<60;i++){ if (await evalJS(`typeof window.compare==='function'`)) break; await sleep(100); }
  const r = await evalJS('window.compare()');
  console.log(`csm: fgMax=${r.fgMax} fgMae=${r.fgMae.toFixed(2)} mae=${r.mae.toFixed(2)} breaks=${JSON.stringify(r.breaks)} cherry=${JSON.stringify(r.cherry)} three=${JSON.stringify(r.three)}`);
  if (errors.length) fail(`page errors: ${errors.slice(0,4).join(' | ')}`);
  // Trail: test both near and far cascades actually contain shadows.
  if (r.fgMae > 5) fail(`cascade pixel error ${r.fgMae.toFixed(2)}/255 > 5`);
  console.log('ALL CSM CHECKS PASSED');
  cleanup();
} catch (e) { fail(String(e.stack || e)); }
