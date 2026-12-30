// Headless pixel verification of punctual lights, glTF KHR_lights_punctual,
// tiled many-light lists and shadows in the cherry3d web runtime against
// three.js r188. Uses Node built-ins + CDP on google-chrome-stable --use-angle=gl.
//
// Usage: node js/web/test/lights-browser-test.mjs <repo> <three-dir> [step]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';

const REPO = path.resolve(process.argv[2] || '.');
const THREE = path.resolve(process.argv[3] || '/home/jp/.cache/c3d-wt/tmp/node_modules/three');
const ONLY = process.argv[4] || '';
const FX = '/home/jp/.cache/c3d-wt/tmp/lights-fixtures';
const CHROME_PROFILE = `/home/jp/.cache/c3d-wt/tmp/chrome-lights-${process.pid}`;
fs.mkdirSync(FX, { recursive: true });

// ---- minimal deterministic GLB builder (one plane, one white PBR material) ----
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
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
};
function makePlaneGlb(file, lights = null) {
  // 8x8 plane in XY, normal +Z, UV0, CCW winding.
  const nodes = [{ mesh: 0 }]
  if (lights) for (let i = 0; i < lights.length; i++) {
    nodes.push({ translation: lights[i].position || [0, 0, 2],
      extensions: { KHR_lights_punctual: { light: i } } })
  }
  const pos = new Float32Array([-4, -4, 0, 4, -4, 0, 4, 4, 0, -4, 4, 0]);
  const nrm = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
  const uv = new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]);
  const idx = new Uint16Array([0, 1, 2, 0, 2, 3]);
  const parts = [Buffer.from(pos.buffer), Buffer.from(nrm.buffer),
    Buffer.from(uv.buffer), Buffer.from(idx.buffer)];
  const views = [], accessors = [];
  let off = 0;
  const addView = (buf, target) => {
    views.push({ buffer: 0, byteOffset: off, byteLength: buf.length, target });
    off += buf.length;
    return views.length - 1;
  };
  const addAcc = (view, type, count, componentType, min, max) => {
    accessors.push({ bufferView: view, componentType, count, type, ...(min ? { min, max } : {}) });
    return accessors.length - 1;
  };
  const vp = addView(parts[0], 34962), vn = addView(parts[1], 34962);
  const vu = addView(parts[2], 34962), vi = addView(parts[3], 34963);
  const ap = addAcc(vp, 'VEC3', 4, 5126, [-4, -4, 0], [4, 4, 0]);
  const an = addAcc(vn, 'VEC3', 4, 5126);
  const au = addAcc(vu, 'VEC2', 4, 5126);
  const ai = addAcc(vi, 'SCALAR', 6, 5123);
  const bin = Buffer.concat(parts);
  const root = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: nodes.map((_, i) => i) }],
    nodes,
    meshes: [{ primitives: [{ attributes: { POSITION: ap, NORMAL: an, TEXCOORD_0: au }, indices: ai, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 1 } }],
    buffers: [{ byteLength: bin.length }],
    bufferViews: views,
    accessors,
    extensionsUsed: lights ? ['KHR_lights_punctual'] : undefined,
    extensions: lights ? { KHR_lights_punctual: { lights } } : undefined,
  };
  const json = Buffer.from(JSON.stringify(root), 'utf8');
  const pad = n => Buffer.alloc((4 - (n % 4)) % 4, 0x20);
  const jpad = pad(json.length), bpad = pad(bin.length);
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
makePlaneGlb(path.join(FX, 'plane.glb'));
makePlaneGlb(path.join(FX, 'plane_khr_point.glb'), [
  { type: 'point', color: [1, 1, 1], intensity: 2, range: 6, position: [0, 0, 2] },
]);
makePlaneGlb(path.join(FX, 'plane_khr_spot.glb'), [
  { type: 'spot', color: [1, 0.6, 0.3], intensity: 3, range: 8, position: [0, 0, 2],
    spot: { innerConeAngle: 0.42, outerConeAngle: 0.6 } },
]);

const PAGE = `<!doctype html><html><head><meta charset="utf-8">
<style>canvas{width:256px;height:256px;display:block}</style>
<script type="importmap">{"imports":{"three":"/three/build/three.module.js"}}</script>
</head><body><canvas id="cc" width="256" height="256"></canvas>
<canvas id="tc" width="256" height="256"></canvas>
<script type="module">
import * as THREE from 'three';
import { GLTFLoader } from '/three/examples/jsm/loaders/GLTFLoader.js';
import { mount } from '/repo/js/web/index.js';
window.arrays = () => { const m=window.cb.exports.memory.buffer,s=window.cb.state;
  return {sf:new Float32Array(m,s.sf,12288),si:new Uint32Array(m,s.si,16384),
    out:new Uint32Array(m,s.out,16384),df:new Float32Array(m,s.df,131072)}; };
const I_MESH_COUNT=6, I_LIGHT_COUNT=8250, DF_LIGHT_STATE=70000, LIGHT_STRIDE=16;
const I_GLTF_LOADED=8199;
window.setupCherry = async (glbUrl) => {
  const c=document.getElementById('cc');
  if(window.cb) window.cb.dispose();
  window.cb=await mount(c,'/repo/js/web/dist/cherry3d-web.wasm',glbUrl?'/fx/'+glbUrl:null);
  window.cb.pause();
  const s=window.cb.state, m=window.cb.exports.memory.buffer;
  const sf=new Float32Array(m,s.sf,12288),si=new Uint32Array(m,s.si,16384),df=new Float32Array(m,s.df,131072);
  sf[0]=0; sf[1]=1/60; sf[3]=0; sf[4]=0; sf[5]=3; sf[6]=0; sf[7]=0; sf[8]=0;
  sf[9]=0.9; sf[10]=0.1; sf[11]=100; sf[12]=1;
  sf[13]=0; sf[14]=0; sf[15]=0; sf[16]=0; sf[17]=1; sf[18]=0;
  sf[19]=0; sf[20]=0; sf[21]=0; sf[22]=0; sf[23]=0; sf[24]=0;
  if(!glbUrl) si[I_LIGHT_COUNT]=0;
  if(!glbUrl){
    si[I_MESH_COUNT]=1;
    si[320]=2; si[321]=0; si[576]=1;
    const o=192; for(let i=0;i<16;i++) sf[o+i]=0;
    sf[o]=1; sf[o+5]=1; sf[o+10]=1; sf[o+15]=1;
    sf[64]=1; sf[65]=1; sf[66]=1; sf[67]=1;
    si[I_APP_BASE+32]=127;
  }
  return true;
};
const I_APP_BASE=768;
window.setLights = (lights) => {
  const s=window.cb.state,m=window.cb.exports.memory.buffer;
  const sf=new Float32Array(m,s.sf,12288),si=new Uint32Array(m,s.si,16384),df=new Float32Array(m,s.df,131072);
  si[I_LIGHT_COUNT]=lights.length;
  for(let i=0;i<lights.length;i++){
    const L=lights[i], o=DF_LIGHT_STATE+i*LIGHT_STRIDE;
    df[o]=L.pos[0]; df[o+1]=L.pos[1]; df[o+2]=L.pos[2]; df[o+3]=L.distance||0;
    df[o+4]=L.color[0]; df[o+5]=L.color[1]; df[o+6]=L.color[2]; df[o+7]=L.kind==='spot'?1:0;
    df[o+8]=L.dir?L.dir[0]:0; df[o+9]=L.dir?L.dir[1]:0; df[o+10]=L.dir?L.dir[2]:1; df[o+11]=L.decay===undefined?2:L.decay;
    const cc=L.coneCos!==undefined?L.coneCos:(L.angle!==undefined?Math.cos(L.angle):0);
    const pc=L.penumbraCos!==undefined?L.penumbraCos:(L.angle!==undefined?Math.cos(L.angle*(1-(L.penumbra||0))):0);
    df[o+12]=cc; df[o+13]=pc;
    df[o+14]=-1; df[o+15]=1;
  }
};
window.cherryShot = () => {
  window.cb.frame(0);
  const c=document.getElementById('cc'),gl=c.getContext('webgl2'),p=new Uint8Array(256*256*4);
  gl.readPixels(0,0,256,256,gl.RGBA,gl.UNSIGNED_BYTE,p);
  const at=(x,y)=>{const i=((y*256)+x)*4;return [p[i],p[i+1],p[i+2]];};
  return {p:Array.from(p), center:at(128,128), edge:at(196,128), outside:at(236,128),
    top:at(128,196), left:at(60,128)};
};
window.threeShot = async (opts) => {
  const c=document.getElementById('tc');
  if(window.tr){window.tr.dispose();window.tr=null;}
  const renderer=new THREE.WebGLRenderer({canvas:c,antialias:false,alpha:false,preserveDrawingBuffer:true});
  renderer.setPixelRatio(1);renderer.setSize(256,256,false);
  renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.NoToneMapping;
  renderer.setClearColor(0x000000,1);
  const scene=new THREE.Scene();
  const cam=new THREE.PerspectiveCamera(0.9*180/Math.PI,1,0.1,100);cam.position.set(0,0,3);cam.lookAt(0,0,0);
  for(const L of opts.lights||[]){
    const col=new THREE.Color().setRGB(L.color[0],L.color[1],L.color[2],THREE.LinearSRGBColorSpace);
    if(L.kind==='spot'){
      const s=new THREE.SpotLight(col,L.intensity||1,L.distance||0,L.angle||0.6,L.penumbra||0,L.decay===undefined?2:L.decay);
      s.position.set(...L.pos);
      const d=new THREE.Vector3(L.dir[0],L.dir[1],L.dir[2]);
      s.target.position.set(L.pos[0]-d.x,L.pos[1]-d.y,L.pos[2]-d.z);
      scene.add(s,s.target);
    } else {
      const p=new THREE.PointLight(col,L.intensity||1,L.distance||0,L.decay===undefined?2:L.decay);
      p.position.set(...L.pos);scene.add(p);
    }
  }
  if(opts.glb){
    const g=await new GLTFLoader().loadAsync('/fx/'+opts.glb);
    scene.add(g.scene);
  } else {
    const geo=new THREE.PlaneGeometry(8,8);
    const mat=new THREE.MeshLambertMaterial({color:new THREE.Color().setRGB(Math.PI,Math.PI,Math.PI,THREE.LinearSRGBColorSpace)});
    scene.add(new THREE.Mesh(geo,mat));
  }
  renderer.render(scene,cam);window.tr=renderer;
  const gl=c.getContext('webgl2'),p=new Uint8Array(256*256*4);
  gl.readPixels(0,0,256,256,gl.RGBA,gl.UNSIGNED_BYTE,p);
  const at=(x,y)=>{const i=((y*256)+x)*4;return [p[i],p[i+1],p[i+2]];};
  return {p:Array.from(p), center:at(128,128), edge:at(196,128), outside:at(236,128),
    top:at(128,196), left:at(60,128)};
};
// Three.js r188 cannot compile a single shader with 256 point lights
// (MAX_FRAGMENT_UNIFORM_VECTORS=1024). This reference accumulates the same 256
// lights in four additive linear passes of 64 lights each and encodes sRGB once.
window.threeBatchedShot = async (opts) => {
  const c = document.getElementById('tc')
  if (window.tr) { window.tr.dispose(); window.tr = null }
  const renderer = new THREE.WebGLRenderer({ canvas: c, antialias: false, alpha: false, preserveDrawingBuffer: true })
  renderer.setPixelRatio(1); renderer.setSize(256, 256, false)
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace
  renderer.setClearColor(0x000000, 1)
  const rt = new THREE.WebGLRenderTarget(256, 256, { type: THREE.HalfFloatType, format: THREE.RGBAFormat })
  const cam = new THREE.PerspectiveCamera(0.9 * 180 / Math.PI, 1, 0.1, 100)
  cam.position.set(0, 0, 3); cam.lookAt(0, 0, 0)
  const geo = opts.glb ? null : new THREE.PlaneGeometry(8, 8)
  const mat = opts.glb ? null : new THREE.MeshLambertMaterial({
    color: new THREE.Color().setRGB(Math.PI, Math.PI, Math.PI, THREE.LinearSRGBColorSpace),
    blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false })
  let baseScene = null
  if (opts.glb) {
    const g = await new GLTFLoader().loadAsync('/fx/' + opts.glb)
    g.scene.traverse(o => { if (o.isMesh) {
      o.material.blending = THREE.AdditiveBlending; o.material.depthWrite = false
      o.material.depthTest = false; o.material.needsUpdate = true
    }})
    baseScene = g.scene
  }
  renderer.setRenderTarget(rt); renderer.autoClear = false
  renderer.clear(true, true, true)
  for (let start = 0; start < opts.lights.length; start += 64) {
    const scene = opts.glb ? baseScene.clone() : new THREE.Scene()
    if (!opts.glb) scene.add(new THREE.Mesh(geo, mat))
    for (const L of opts.lights.slice(start, start + 64)) {
      const col = new THREE.Color().setRGB(L.color[0], L.color[1], L.color[2], THREE.LinearSRGBColorSpace)
      const p = new THREE.PointLight(col, L.intensity || 1, L.distance || 0, L.decay === undefined ? 2 : L.decay)
      p.position.set(...L.pos); scene.add(p)
    }
    renderer.render(scene, cam)
  }
  const quad = new THREE.Scene()
  const qcam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const qmat = new THREE.ShaderMaterial({ uniforms: { t: { value: rt.texture } },
    vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: 'precision highp float;uniform sampler2D t;vec3 srgb(vec3 c){return mix(1.055*pow(max(c,vec3(0.)),vec3(0.4166666667))-0.055,c*12.92,vec3(lessThanEqual(c,vec3(0.0031308))));}void main(){gl_FragColor=vec4(srgb(clamp(texture(t,gl_FragCoord.xy/256.).rgb,0.,1.)),1.);}' })
  quad.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), qmat))
  renderer.setRenderTarget(null); renderer.autoClear = true
  renderer.render(quad, qcam)
  const gl = c.getContext('webgl2'), p = new Uint8Array(256 * 256 * 4)
  gl.readPixels(0, 0, 256, 256, gl.RGBA, gl.UNSIGNED_BYTE, p)
  const at = (x, y) => { const i = (y * 256 + x) * 4; return [p[i], p[i + 1], p[i + 2]] }
  window.tr = renderer
  return { p: Array.from(p), center: at(128,128), edge: at(196,128), outside: at(236,128) }
}

window.compare = async (opts) => {
  const a=window.cherryShot(), b=opts.batched?await window.threeBatchedShot(opts):await window.threeShot(opts);
  let max=0,sum=0,fg=0,fgSum=0;
  for(let i=0;i<a.p.length;i+=4){
    const da=Math.abs(a.p[i])+Math.abs(a.p[i+1])+Math.abs(a.p[i+2]);
    const db=Math.abs(b.p[i])+Math.abs(b.p[i+1])+Math.abs(b.p[i+2]);
    const isfg=da>12||db>12;
    for(let k=0;k<3;k++){const d=Math.abs(a.p[i+k]-b.p[i+k]);sum+=d;if(isfg){fgSum+=d;if(d>max)max=d;}}
    if(isfg)fg++;
  }
  return {mae:sum/(256*256*3), fgMae:fg?fgSum/(fg*3):0, fgMax:max, fgPx:fg,
    cherry:{center:a.center,edge:a.edge,outside:a.outside}, three:{center:b.center,edge:b.edge,outside:b.outside}};
};
</script></body></html>`;

const mime = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  let p, root = REPO;
  if (url === '/' || url === '/lights.html') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(PAGE); return; }
  if (url.startsWith('/three/')) { root = THREE; p = path.join(THREE, url.slice(7)); }
  else if (url.startsWith('/fx/')) { root = FX; p = path.join(FX, url.slice(4)); }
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
  `--remote-debugging-port=${cp}`, `--user-data-dir=${CHROME_PROFILE}`,
  '--window-size=800,600', 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });
const errors = [];
const cleanup = () => {
  try { ws?.close(); } catch {}
  chrome.kill('SIGTERM'); server.close();
  setTimeout(() => { try { fs.rmSync(CHROME_PROFILE, { recursive: true, force: true }); } catch {} }, 200);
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
  await cdp('Page.navigate', { url: `http://127.0.0.1:${hp}/lights.html` });
  for (let i = 0; i < 60; i++) { if (await evalJS(`typeof window.compare==='function'`)) break; await sleep(100); }

  const reports = [];
  const run = async (name, glb, lights, opts = {}) => {
    await evalJS(`window.setupCherry(${JSON.stringify(glb)})`);
    if (!glb || !glb.startsWith('plane_khr')) await evalJS(`window.setLights(${JSON.stringify(lights)})`);
    const r = await evalJS(`window.compare(${JSON.stringify({ lights, glb, ...opts })})`);
    reports.push({ name, ...r });
    console.log(`${name}: fgMax=${r.fgMax} fgMae=${r.fgMae.toFixed(2)} ` +
      `cherry=${JSON.stringify(r.cherry)} three=${JSON.stringify(r.three)}`);
    if (r.fgMax > 5) fail(`${name}: foreground max error ${r.fgMax}/255 > 5`);
    if (r.fgPx < 100) fail(`${name}: no visible foreground`);
    return r;
  };
  if (!ONLY || ONLY === '1') {
    const cone = 0.6, penumbra = 0.3;
    const coneCos = Math.cos(cone), penumbraCos = Math.cos(cone * (1 - penumbra));
    await run('simple-point', null,
      [{ kind: 'point', pos: [0, 0, 2], color: [1, 1, 1], intensity: 1, distance: 6, decay: 2 }]);
    await run('simple-spot', null,
      [{ kind: 'spot', pos: [0, 0, 2], dir: [0, 0, 1], color: [1, 1, 1], intensity: 1,
        distance: 0, decay: 2, angle: cone, penumbra }]);
    const pbrSpot = await run('pbr-spot', 'plane.glb',
      [{ kind: 'spot', pos: [0, 0, 2], dir: [0, 0, 1], color: [1, 1, 1], intensity: 1,
        distance: 0, decay: 2, angle: cone, penumbra }]);
    if (!(pbrSpot.cherry.center[0] > pbrSpot.cherry.edge[0]
      && pbrSpot.cherry.edge[0] > pbrSpot.cherry.outside[0] + 5))
      fail(`pbr-spot centre > edge > outside failed: ${JSON.stringify(pbrSpot.cherry)}`);
    await run('pbr-point', 'plane.glb',
      [{ kind: 'point', pos: [0, 0, 2], color: [1, 0.6, 0.3], intensity: 1, distance: 3, decay: 2 }]);
  }
  if (!ONLY || ONLY === '2') {
    await run('khr-point', 'plane_khr_point.glb', []);
    await run('khr-spot', 'plane_khr_spot.glb', []);
  }
  if (!ONLY || ONLY === '3') {
    const grid = (n) => {
      const out = []
      const side = Math.round(Math.sqrt(n))
      for (let i = 0; i < n; i++) {
        const gx = i % side, gy = (i / side) | 0
        out.push({ kind: 'point', pos: [-3.5 + gx * 7 / (side - 1), -3.5 + gy * 7 / (side - 1), 0.25],
          color: [0.025, 0.020 + 0.01 * (gx / side), 0.018 + 0.015 * (gy / side)],
          intensity: 1, distance: 0.35, decay: 2 })
      }
      return out
    }
    await run('simple-64', null, grid(64))
    await run('pbr-64', 'plane.glb', grid(64))
    await run('simple-256', null, grid(256), { batched: true })
    await run('pbr-256', 'plane.glb', grid(256), { batched: true })
  }
  if (errors.length) fail(`console/page errors: ${errors.slice(0, 8).join(' | ')}`);
  console.log('ALL LIGHT CHECKS PASSED');
  cleanup();
} catch (e) { fail(String(e.stack || e)); }
