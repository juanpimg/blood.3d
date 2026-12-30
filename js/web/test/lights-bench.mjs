// Heavy real-time comparison of web_runtime against three.js r188: 1600x900,
// full-screen PBR geometry, alternating 60-tick batches, 5 loads, one 1-pixel
// readPixels sync per batch in both engines, one scene description for both,
// with the adapter of each context and the pixel difference reported per case.
//
// Usage: node js/web/test/lights-bench.mjs <repo> <three-dir> [--json]
//   [--only=1,16,..] [--loads=N] [--batches=N] [--ticks=N]
//   [--shots=<dir>] [--ref=<dir>]  (--ref saves or compares cherry3d pixels)
//   [--check]  (pixel parity only, exit 1 past the thresholds; no timings)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import zlib from 'node:zlib';

const REPO = path.resolve(process.argv[2] || '.');
const THREE = path.resolve(process.argv[3] || (process.env.TMPDIR || '/tmp') + '/node_modules/three');
const JSON_OUT = process.argv.includes('--json');
const FX = (process.env.TMPDIR || '/tmp') + '/lights-fixtures';
const PROFILE = `${process.env.TMPDIR || '/tmp'}/chrome-lights-bench2-${process.pid}`;
const opt = name => { const a = process.argv.find(x => x.startsWith(`--${name}=`)); return a ? a.slice(name.length + 3) : null; };
const ONLY = opt('only')?.split(','), SHOTS = opt('shots'), KEEP = opt('ref');
const CHECK = process.argv.includes('--check');
const W = 1600, H = 900, TICKS = +(opt('ticks') || 60);
const LOADS = CHECK ? 1 : +(opt('loads') || 5), BATCHES = CHECK ? 0 : +(opt('batches') || 4);
// Pixel parity gates against three.js, in 8-bit levels. Shadow edges differ by
// filter (cherry3d takes nine nearest taps, three.js hardware PCF), so shadow
// cases bound the mean error of the whole image instead of the maximum.
const GATES = { '1': { max: 1 }, '16': { max: 1 }, '64': { max: 1 }, '256': { max: 1 },
  textured: { max: 2 }, 'spot-shadow': { mae: 0.2 }, 'point-shadow': { mae: 0.7 }, cascades: { mae: 3.2 } };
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
// 8x8 sRGB checker, so a lit variant that loses its maps is unmistakable.
function checkerPng() {
  const n = 8, raw = Buffer.alloc(n * (1 + n * 4));
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const o = y * (1 + n * 4) + 1 + x * 4, v = (x + y) & 1 ? 230 : 60;
    raw.set([v, 150, 255 - v, 255], o);
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(n, 0); head.writeUInt32BE(n, 4); head.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
function makeHeavyGlb(file, textured = false) {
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
  let images = {};
  if (textured) {
    const png = checkerPng();
    views.push({ buffer: 0, byteOffset: off, byteLength: png.length });
    parts.push(png);
    images = { images: [{ bufferView: views.length - 1, mimeType: 'image/png' }],
      samplers: [{ magFilter: 9728, minFilter: 9728 }], textures: [{ source: 0, sampler: 0 }] };
  }
  const bin = Buffer.concat(parts);
  const root = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives }],
    materials: [{ pbrMetallicRoughness: {
      baseColorFactor: [0.85, 0.85, 0.85, 1], metallicFactor: 0, roughnessFactor: 0.9,
      ...(textured ? { baseColorTexture: { index: 0 } } : {}) } }], ...images,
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
makeHeavyGlb(path.join(FX, 'textured.glb'), true);

const PAGE = `<!doctype html><html><head><meta charset="utf-8">
<style>canvas{width:${W}px;height:${H}px;display:block}</style>
<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script>
</head><body><canvas id="cc" width="${W}" height="${H}"></canvas>
<canvas id="tc" width="${W}" height="${H}"></canvas>
<script type="module">
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CSM } from 'three/addons/csm/CSM.js';
import { mount } from '/repo/js/web/index.js';
const W=${W}, H=${H}, DF_LIGHT_STATE=70000, LIGHT_STRIDE=16, I_LIGHT_COUNT=9000, I_CASCADES=9006;
const DIR=[0.25,0.55,0.8];
const unit=v=>{const l=Math.hypot(...v);return v.map(x=>x/l);};
// One scene description drives both engines.
window.sceneFor = (kind, n) => {
  const s = { lights: [], cascades: 0, far: 100, glb: '/fx/heavy.glb' };
  if (kind === 'textured') { s.glb = '/fx/textured.glb'; kind = 'grid'; }
  if (kind === 'grid') {
    const side = Math.round(Math.sqrt(n));
    for (let i = 0; i < n; i++) {
      const gx = i % side, gy = (i / side) | 0;
      s.lights.push({ pos: [-3.0 + gx * 6 / Math.max(1,side-1), -1.7 + gy * 3.4 / Math.max(1,side-1), 0.6],
        color: [0.16, 0.14 + 0.03 * (gx / side), 0.12 + 0.03 * (gy / side)], distance: 2.8, decay: 2 });
    }
  } else if (kind === 'spot') {
    s.lights.push({ pos: [1.4, 1.1, 2.4], color: [6, 5.6, 5], distance: 8, decay: 2,
      spot: { dir: unit([1.4, 1.1, 2.4]), angle: 0.75, penumbra: 0.3 }, shadow: 1 });
  } else if (kind === 'point') {
    s.lights.push({ pos: [0.3, 0.2, 1.6], color: [3, 2.8, 2.5], distance: 8, decay: 2, shadow: 2 });
  } else { s.cascades = 2; s.far = 40; }
  return s;
};
const adapter = gl => { const e = gl.getExtension('WEBGL_debug_renderer_info');
  return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); };
const info = gl => { const a = gl.getContextAttributes();
  return { adapter: adapter(gl), size: [gl.drawingBufferWidth, gl.drawingBufferHeight],
    antialias: a.antialias, samples: gl.getParameter(gl.SAMPLES), depth: a.depth, alpha: a.alpha,
    highp: gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT).precision }; };
const sync = gl => { const b=new Uint8Array(4); gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,b); };
const pixels = gl => { const p=new Uint8Array(W*H*4); gl.readPixels(0,0,W,H,gl.RGBA,gl.UNSIGNED_BYTE,p); return p; };
window.initCherry = async (sc) => {
  if (window.cb) window.cb.dispose();
  const c = document.getElementById('cc');
  window.cb = await mount(c, '/repo/js/web/dist/cherry3d-web.wasm', sc.glb);
  window.cb.pause();
  const m = window.cb.exports.memory.buffer, s = window.cb.state;
  const sf = new Float32Array(m, s.sf, 12288), si = new Uint32Array(m, s.si, 16384);
  const df = new Float32Array(m, s.df, 131072);
  sf[0]=0; sf[1]=1/60; sf[3]=0; sf[4]=0; sf[5]=3; sf[6]=0; sf[7]=0; sf[8]=0;
  sf[9]=0.9; sf[10]=0.1; sf[11]=sc.far; sf[12]=W/H;
  sf[13]=0; sf[14]=0; sf[15]=0; sf[16]=DIR[0]; sf[17]=DIR[1]; sf[18]=DIR[2];
  // The directional light exists only where three.js also has one.
  const d = sc.cascades ? 1 : 0;
  sf[19]=d; sf[20]=d; sf[21]=d; sf[22]=0; sf[23]=0; sf[24]=0;
  si[I_LIGHT_COUNT]=sc.lights.length; si[I_CASCADES]=sc.cascades;
  sc.lights.forEach((L, i) => {
    const o=DF_LIGHT_STATE+i*LIGHT_STRIDE, sp=L.spot;
    df.set([L.pos[0], L.pos[1], L.pos[2], L.distance, L.color[0], L.color[1], L.color[2], sp?1:0,
      ...(sp?sp.dir:[0,0,1]), L.decay, sp?Math.cos(sp.angle):0,
      sp?Math.cos(sp.angle*(1-sp.penumbra)):0, L.shadow||0, 1], o);
  });
  const gl = c.getContext('webgl2');
  for (let i=0;i<3;i++) window.cb.frame(i/60);
  sync(gl);
  return { ...info(gl), error: gl.getError() };
};
window.runCherry = (n) => {
  const gl = document.getElementById('cc').getContext('webgl2');
  const t0 = performance.now();
  for (let i=0;i<n;i++) window.cb.frame(i/60);
  sync(gl);
  return (performance.now()-t0)/n;
};
const addPoint = (dst, L) => {
  const color = new THREE.Color().setRGB(...L.color, THREE.LinearSRGBColorSpace);
  let p;
  if (L.spot) {
    p = new THREE.SpotLight(color, 1, L.distance, L.spot.angle, L.spot.penumbra, L.decay);
    p.target.position.set(...L.pos.map((v, k) => v - L.spot.dir[k]));
    dst.add(p.target);
  } else p = new THREE.PointLight(color, 1, L.distance, L.decay);
  p.position.set(...L.pos);
  if (L.shadow) {
    // Same texel budget as cherry3d: 512 spot slot, 170 per cube face.
    const size = L.spot ? 512 : 170;
    p.castShadow = true; p.shadow.mapSize.set(size, size); p.shadow.bias = -0.0015;
    p.shadow.camera.near = L.spot ? 0.1 : 0.05; p.shadow.camera.far = L.distance;
  }
  dst.add(p);
};
window.initThree = async (sc, batch) => {
  const c = document.getElementById('tc');
  if (window.tr) window.tr.dispose();
  const renderer = new THREE.WebGLRenderer({ canvas:c, antialias:false, alpha:false, preserveDrawingBuffer:true });
  let shaderError = false;
  renderer.debug.onShaderError = () => { shaderError = true; };
  renderer.setPixelRatio(1); renderer.setSize(W,H,false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping; renderer.setClearColor(0x000000,1);
  const batched = batch > 0 && sc.lights.length > batch;
  const shadows = sc.cascades > 0 || sc.lights.some(L => L.shadow);
  if (shadows) { renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; }
  const cam = new THREE.PerspectiveCamera(0.9*180/Math.PI, W/H, 0.1, sc.far);
  cam.position.set(0,0,3); cam.lookAt(0,0,0); cam.updateMatrixWorld();
  const g = await new GLTFLoader().loadAsync(sc.glb);
  g.scene.traverse(o=>{ if (o.isMesh) {
    if (shadows) { o.castShadow = true; o.receiveShadow = true; }
    if (batched) { o.material.blending = THREE.AdditiveBlending; o.material.transparent = false;
      o.material.depthWrite = false; }
  }});
  if (batched) {
    // Additive accumulation needs a depth pre-pass, or hidden surfaces add light.
    const rt = new THREE.WebGLRenderTarget(W,H,{type:THREE.HalfFloatType,format:THREE.RGBAFormat});
    const qcam = new THREE.OrthographicCamera(-1,1,1,-1,0,1);
    const quad = new THREE.Scene();
    quad.add(new THREE.Mesh(new THREE.PlaneGeometry(2,2), new THREE.ShaderMaterial({
      uniforms:{ t:{ value:rt.texture } },
      vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader:'precision highp float;uniform sampler2D t;vec3 srgb(vec3 c){return mix(1.055*pow(max(c,vec3(0.)),vec3(0.4166666667))-0.055,c*12.92,vec3(lessThanEqual(c,vec3(0.0031308))));}void main(){gl_FragColor=vec4(srgb(clamp(texture(t,gl_FragCoord.xy/vec2('+W+'.0,'+H+'.0)).rgb,0.,1.)),1.);}'
    })));
    const pre = g.scene.clone();
    const depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false });
    pre.traverse(o => { if (o.isMesh) o.material = depthOnly; });
    const passes = [];
    for (let k=0;k<sc.lights.length;k+=batch) {
      const part = g.scene.clone(); sc.lights.slice(k,k+batch).forEach(L => addPoint(part, L)); passes.push(part);
    }
    window.threeRender = () => {
      renderer.setRenderTarget(rt); renderer.autoClear = false; renderer.clear(true,true,true);
      renderer.render(pre, cam);
      for (const part of passes) renderer.render(part, cam);
      renderer.setRenderTarget(null); renderer.autoClear = true;
      renderer.render(quad, qcam);
    };
  } else {
    const scene = g.scene;
    sc.lights.forEach(L => addPoint(scene, L));
    let csm = null;
    if (sc.cascades) {
      const root = new THREE.Scene(); root.add(scene);
      csm = new CSM({ camera: cam, maxFar: sc.far, cascades: sc.cascades, mode: 'practical', parent: root,
        shadowMapSize: 512, lightDirection: new THREE.Vector3(...unit(DIR)).negate(),
        lightIntensity: 1, lightNear: 0.1, lightFar: 60, lightMargin: 10, fade: true });
      scene.traverse(o=>{if(o.isMesh) csm.setupMaterial(o.material);});
      window.threeRender = () => { csm.update(); renderer.render(root, cam); };
    } else window.threeRender = () => renderer.render(scene, cam);
  }
  window.tr = renderer;
  for (let i=0;i<3;i++) window.threeRender();
  const gl = c.getContext('webgl2');
  sync(gl);
  return { ...info(gl), error: gl.getError(), shaderError };
};
window.runThree = (n) => {
  const gl = document.getElementById('tc').getContext('webgl2');
  const t0 = performance.now();
  for (let i=0;i<n;i++) window.threeRender();
  sync(gl);
  return (performance.now()-t0)/n;
};
window.comparePixels = () => {
  window.cb.frame(0); window.threeRender();
  const a = pixels(document.getElementById('cc').getContext('webgl2'));
  const b = pixels(document.getElementById('tc').getContext('webgl2'));
  window.lastCherry = a;
  let max=0, sum=0, over1=0, over5=0, lit=0, lum=0;
  for (let i=0;i<a.length;i+=4) {
    let m=0;
    for (let k=0;k<3;k++) { const d=Math.abs(a[i+k]-b[i+k]); sum+=d; if (d>m) m=d; }
    if (m>max) max=m; if (m>1) over1++; if (m>5) over5++;
    if (b[i]+b[i+1]+b[i+2]>0) { lit++; lum+=b[i]+b[i+1]+b[i+2]; }
  }
  return { max, mae: +(sum/(W*H*3)).toFixed(4), over1, over5, lit, meanThree: +(lum/Math.max(1,lit)/3).toFixed(1) };
};
window.png = (id) => { window.cb.frame(0); window.threeRender(); return document.getElementById(id).toDataURL(); };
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
  const med = xs => { const s = xs.slice().sort((a,b)=>a-b); return (s[(s.length-1)>>1] + s[s.length>>1]) / 2; };
  const loadavgStart = loadavg();
  const cases = [
    { name:'1', kind:'grid', n:1 }, { name:'16', kind:'grid', n:16 }, { name:'64', kind:'grid', n:64 },
    { name:'256', kind:'grid', n:256 }, { name:'spot-shadow', kind:'spot', n:1 },
    { name:'point-shadow', kind:'point', n:1 }, { name:'cascades', kind:'cascades', n:0 },
    ...(CHECK ? [{ name:'textured', kind:'textured', n:16 }] : []),
  ].filter(c => !ONLY || ONLY.includes(c.name));
  const broken = [];
  const results = [];
  const open = async () => {
    await cdp('Page.navigate',{url:`http://127.0.0.1:${hp}/bench.html`});
    for (let i=0;i<100;i++){ if (await evalJS(`typeof window.runCherry==='function'`).catch(()=>false)) return; await sleep(100); }
    fail('page did not load');
  };
  for (const c of cases) {
    const cherry=[], three=[];
    let adapters=null, parity=null, batch=0;
    const loadBefore = loadavg();
    for (let load=0; load<LOADS; load++) {
      await open();
      await evalJS(`window.S=window.sceneFor('${c.kind}', ${c.n}), 0`);
      const ce = await evalJS(`window.initCherry(window.S)`);
      if (ce.error) fail(`cherry init error ${ce.error}`);
      // Largest light batch three.js can compile on this GPU (0 = single pass).
      let te = null;
      for (const size of (c.n > 64 ? [0, 192, 128, 96, 64] : [0])) {
        const before = errors.length;
        te = await evalJS(`window.initThree(window.S, ${size})`);
        batch = size;
        if (!te.error && !te.shaderError) break;
        errors.length = before;
      }
      if (te.error || te.shaderError) fail(`three init error ${te.error}`);
      adapters = { cherry: ce, three: te };
      parity = await evalJS(`window.comparePixels()`);
      if (SHOTS && load === 0) for (const [tag, id] of [['cherry','cc'],['three','tc']]) {
        const url = await evalJS(`window.png('${id}')`);
        fs.writeFileSync(path.join(SHOTS, `${c.name}-${tag}.png`), Buffer.from(url.split(',')[1], 'base64'));
      }
      if (KEEP && load === 0) {
        const hash = await evalJS(`crypto.subtle.digest('SHA-256', window.lastCherry).then(h=>[...new Uint8Array(h)].map(x=>x.toString(16).padStart(2,'0')).join(''))`);
        const b64 = await evalJS(`(()=>{let s='';const a=window.lastCherry;for(let i=0;i<a.length;i+=32768)s+=String.fromCharCode.apply(null,a.subarray(i,i+32768));return btoa(s);})()`);
        const file = path.join(KEEP, `${c.name}.rgba`);
        if (fs.existsSync(file)) {
          const ref = fs.readFileSync(file), now = Buffer.from(b64, 'base64');
          let max = 0, diff = 0;
          for (let i=0;i<ref.length;i++) { const d = Math.abs(ref[i]-now[i]); if (d) diff++; if (d>max) max=d; }
          parity.vsRef = { max, channels: diff, hash: hash.slice(0,12) };
        } else { fs.writeFileSync(file, Buffer.from(b64, 'base64')); parity.vsRef = { saved: hash.slice(0,12) }; }
      }
      const cb=[], tb=[];
      for (let b=0;b<BATCHES;b++) {
        cb.push(await evalJS(`window.runCherry(${TICKS})`));
        tb.push(await evalJS(`window.runThree(${TICKS})`));
      }
      cherry.push(cb.map(x=>+x.toFixed(3))); three.push(tb.map(x=>+x.toFixed(3)));
    }
    const row = { case:c.name, lights:c.n,
      cherryMs:+med(cherry.map(med)).toFixed(3), threeMs:+med(three.map(med)).toFixed(3),
      cherryBatches:cherry, threeBatches:three, threeBatch:batch,
      threePath: batch ? `depth pre-pass + additive passes of ${batch} lights` : 'single pass',
      loadavg:[loadBefore, loadavg()], parity, adapters };
    results.push(row);
    for (const [key, limit] of Object.entries(GATES[c.name]))
      if (parity[key] > limit) broken.push(`${c.name}: ${key}=${parity[key]} > ${limit}`);
    if (CHECK) console.log(`${c.name}: ${JSON.stringify(parity)}`);
    else if (!JSON_OUT) console.log(`${c.name.padEnd(13)} cherry=${row.cherryMs.toFixed(3)} ms  three=${row.threeMs.toFixed(3)} ms  (${row.threePath})  parity=${JSON.stringify(parity)}`);
  }
  const loadavgEnd = loadavg();
  const out = { width:W, height:H, ticks:TICKS, loads:LOADS, batches:BATCHES, loadavgStart, loadavgEnd, cases:results, errors:errors.slice(0,5) };
  if (CHECK) {
    if (errors.length) fail(`page errors: ${errors.slice(0,4).join(' | ')}`);
    if (broken.length) fail(broken.join('; '));
    console.log('ALL LIGHT PARITY CHECKS PASSED');
  }
  if (JSON_OUT) console.log(JSON.stringify(out));
  if (!JSON_OUT && !CHECK) {
    const a = results[0].adapters;
    console.log(`cherry: ${JSON.stringify(a.cherry)}`);
    console.log(`three:  ${JSON.stringify(a.three)}`);
    console.log(`loadavg: ${loadavgStart} -> ${loadavgEnd}`);
  }
  cleanup();
} catch(e) { fail(String(e.stack || e)); }
