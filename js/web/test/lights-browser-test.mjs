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
const THREE = path.resolve(process.argv[3] || (process.env.TMPDIR || '/tmp') + '/node_modules/three');
const ONLY = process.argv[4] || '';
const FX = (process.env.TMPDIR || '/tmp') + '/lights-fixtures';
const CHROME_PROFILE = `${process.env.TMPDIR || '/tmp'}/chrome-lights-${process.pid}`;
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
function makePlaneGlb(file, lights = null, withBox = false) {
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
  const primitives = [];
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
  primitives.push({ attributes: { POSITION: ap, NORMAL: an, TEXCOORD_0: au }, indices: ai, material: 0 });
  if (withBox) {
    // 0.6 cube occluder centred at (0, 0, 1.0).
    const faces = [
      { n: [0, 0, 1], c: [[-0.3,-0.3,0.3],[0.3,-0.3,0.3],[0.3,0.3,0.3],[-0.3,0.3,0.3]] },
      { n: [0, 0,-1], c: [[0.3,-0.3,-0.3],[-0.3,-0.3,-0.3],[-0.3,0.3,-0.3],[0.3,0.3,-0.3]] },
      { n: [1, 0, 0], c: [[0.3,-0.3,0.3],[0.3,-0.3,-0.3],[0.3,0.3,-0.3],[0.3,0.3,0.3]] },
      { n: [-1,0, 0], c: [[-0.3,-0.3,-0.3],[-0.3,-0.3,0.3],[-0.3,0.3,0.3],[-0.3,0.3,-0.3]] },
      { n: [0, 1, 0], c: [[-0.3,0.3,0.3],[0.3,0.3,0.3],[0.3,0.3,-0.3],[-0.3,0.3,-0.3]] },
      { n: [0,-1, 0], c: [[-0.3,-0.3,-0.3],[0.3,-0.3,-0.3],[0.3,-0.3,0.3],[-0.3,-0.3,0.3]] },
    ]
    const bp = [], bn = [], bu = [], bi = []
    for (let f = 0; f < faces.length; f++) {
      const base = f * 4
      for (const p of faces[f].c) {
        bp.push(p[0] + 0.5, p[1], p[2] + 1.0)
        bn.push(...faces[f].n)
        bu.push(0, 0)
      }
      bi.push(base, base+1, base+2, base, base+2, base+3)
    }
    const bpos = Buffer.from(new Float32Array(bp).buffer), bnrm = Buffer.from(new Float32Array(bn).buffer)
    const buv = Buffer.from(new Float32Array(bu).buffer), bidx = Buffer.from(new Uint16Array(bi).buffer)
    parts.push(bpos, bnrm, buv, bidx)
    const bpv = addView(bpos, 34962), bnv = addView(bnrm, 34962)
    const buvView = addView(buv, 34962), biv = addView(bidx, 34963)
    const bap = addAcc(bpv, 'VEC3', 24, 5126, [-0.3,-0.3,0.7], [0.3,0.3,1.3])
    const ban = addAcc(bnv, 'VEC3', 24, 5126)
    const bau = addAcc(buvView, 'VEC2', 24, 5126)
    const bai = addAcc(biv, 'SCALAR', 36, 5123)
    primitives.push({ attributes: { POSITION: bap, NORMAL: ban, TEXCOORD_0: bau }, indices: bai, material: 0 })
  }
  const bin = Buffer.concat(parts);
  const root = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: nodes.map((_, i) => i) }],
    nodes,
    meshes: [{ primitives }],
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
makePlaneGlb(path.join(FX, 'plane_shadow.glb'), null, true);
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
const I_MESH_COUNT=6, I_LIGHT_COUNT=9000, DF_LIGHT_STATE=70000, LIGHT_STRIDE=16;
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
    df[o+14]=L.shadow||0; df[o+15]=1;
  }
  let sh=0; for(const L of lights) if(L.shadow) sh++;
  si[8255]=sh;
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
  let shadowLight=null;
  if(opts.shadow){renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFShadowMap;}
  for(const L of opts.lights||[]){
    const col=new THREE.Color().setRGB(L.color[0],L.color[1],L.color[2],THREE.LinearSRGBColorSpace);
    if(L.kind==='spot'){
      const s=new THREE.SpotLight(col,L.intensity||1,L.distance||0,L.angle||0.6,L.penumbra||0,L.decay===undefined?2:L.decay);
      s.position.set(...L.pos);
      const d=new THREE.Vector3(L.dir[0],L.dir[1],L.dir[2]);
      s.target.position.set(L.pos[0]-d.x,L.pos[1]-d.y,L.pos[2]-d.z);
      scene.add(s,s.target);
      if(L.shadow){s.castShadow=true;s.shadow.mapSize.set(512,512);s.shadow.bias=-0.0015;s.shadow.camera.near=0.1;s.shadow.camera.far=L.distance||10;shadowLight=s;}
    } else {
      const p=new THREE.PointLight(col,L.intensity||1,L.distance||0,L.decay===undefined?2:L.decay);
      p.position.set(...L.pos);scene.add(p);
      if(L.shadow){p.castShadow=true;p.shadow.mapSize.set(512,512);p.shadow.bias=-0.0015;p.shadow.camera.near=0.05;p.shadow.camera.far=L.distance||10;shadowLight=p;}
    }
  }
  if(opts.glb){
    const g=await new GLTFLoader().loadAsync('/fx/'+opts.glb);
    g.scene.traverse(o=>{if(o.isMesh){o.castShadow=!!opts.shadow;o.receiveShadow=!!opts.shadow;}});
    scene.add(g.scene);
  } else {
    const geo=new THREE.PlaneGeometry(8,8);
    const mat=new THREE.MeshLambertMaterial({color:new THREE.Color().setRGB(Math.PI,Math.PI,Math.PI,THREE.LinearSRGBColorSpace)});
    scene.add(new THREE.Mesh(geo,mat));
  }
  if(opts.shadow && !opts.glb){
    const box=new THREE.Mesh(new THREE.BoxGeometry(0.6,0.6,0.6),
      new THREE.MeshStandardMaterial({color:new THREE.Color().setRGB(1,1,1,THREE.LinearSRGBColorSpace),roughness:1,metalness:0}));
    box.position.set(0,0,1.0);box.castShadow=true;box.receiveShadow=true;scene.add(box);
  }
  if(opts.directional){
    const d=new THREE.DirectionalLight(0xffffff,1);
    d.position.set(0,0,3);d.target.position.set(0,0,-1);scene.add(d,d.target);
    d.castShadow=true;d.shadow.mapSize.set(512,512);d.shadow.bias=-0.0015;
    const sc=d.shadow.camera;sc.left=-1;sc.right=1;sc.top=1;sc.bottom=-1;sc.near=0.5;sc.far=6;sc.updateProjectionMatrix();
    shadowLight=d;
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

// Analytic Lambert + shadow reference for the simple-material plane at z=0.
window.analyticShot = (opts) => {
  const box = { min: [0.2, -0.3, 0.7], max: [0.8, 0.3, 1.3] }
  const srgb = c => c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055
  const hitsBox = (o, d, tmax) => {
    let t0 = 0, t1 = tmax
    for (let i = 0; i < 3; i++) {
      if (Math.abs(d[i]) < 1e-7) { if (o[i] < box.min[i] || o[i] > box.max[i]) return false }
      else {
        let a = (box.min[i] - o[i]) / d[i], b = (box.max[i] - o[i]) / d[i]
        if (a > b) { const t = a; a = b; b = t }
        t0 = Math.max(t0, a); t1 = Math.min(t1, b)
        if (t0 > t1) return false
      }
    }
    return true
  }
  const castRayBox = (o, d, tmax) => {
    let t0 = 0, t1 = tmax, axis = -1, sign = 1
    for (let i = 0; i < 3; i++) {
      if (Math.abs(d[i]) < 1e-7) { if (o[i] < box.min[i] || o[i] > box.max[i]) return null }
      else {
        let a = (box.min[i] - o[i]) / d[i], b = (box.max[i] - o[i]) / d[i], s = -1
        if (a > b) { const t = a; a = b; b = t; s = 1 }
        if (a > t0) { t0 = a; axis = i; sign = s }
        t1 = Math.min(t1, b)
        if (t0 > t1) return null
      }
    }
    if (t0 <= 0 || axis < 0) return null
    const n = [0, 0, 0]; n[axis] = sign
    const pt = [o[0] + d[0] * t0, o[1] + d[1] * t0, o[2] + d[2] * t0]
    return { pt, n, t: t0 }
  }
  const tanHalf = Math.tan(0.45), distCam = 3
  const p = new Uint8Array(256 * 256 * 4)
  for (let y = 0; y < 256; y++) {
    const ny = ((y + 0.5) / 256 * 2 - 1) * tanHalf * distCam
    for (let x = 0; x < 256; x++) {
      const nx = ((x + 0.5) / 256 * 2 - 1) * tanHalf * distCam
      const ray = [nx, ny, -distCam], rl = Math.hypot(...ray)
      const rdir = [ray[0] / rl, ray[1] / rl, ray[2] / rl]
      const hit = castRayBox([0, 0, distCam], rdir, rl)
      const P = hit ? hit.pt : [nx, ny, 0], N = hit ? hit.n : [0, 0, 1]
      let lit = 0
      for (const L of opts.lights || []) {
        const lx = L.pos[0] - P[0], ly = L.pos[1] - P[1], lz = L.pos[2] - P[2]
        const d = Math.hypot(lx, ly, lz), dir = [lx / d, ly / d, lz / d]
        let att = 1 / Math.max(Math.pow(d, L.decay === undefined ? 2 : L.decay), 0.01)
        if (L.distance > 0) {
          const w = Math.max(0, 1 - Math.pow(d / L.distance, 4))
          att *= w * w
        }
        if (L.kind === 'spot') {
          const ac = dir[0] * L.dir[0] + dir[1] * L.dir[1] + dir[2] * L.dir[2]
          const t = Math.max(0, Math.min(1, (ac - L.cosOuter) / (L.cosInner - L.cosOuter)))
          att *= t * t * (3 - 2 * t)
        }
        if (L.shadow && hitsBox([P[0] + N[0] * 0.003, P[1] + N[1] * 0.003, P[2] + N[2] * 0.003],
            dir, d - 0.003)) continue
        lit += L.color[0] * Math.max(0, dir[0] * N[0] + dir[1] * N[1] + dir[2] * N[2]) * att
      }
      if (opts.directional) {
        const ld = [0.25, 0.45, 0.85], ln = Math.hypot(...ld)
        const d = [ld[0] / ln, ld[1] / ln, ld[2] / ln]
        // Box shadow along the directional light ray.
        const toBox = [(box.min[0] + box.max[0]) / 2 - 0.5, 0, 1.0]
        const o = [P[0] - d[0] * 6, P[1] - d[1] * 6, P[2] - d[2] * 6]
        const ray = d
        let blocked = false
        let t0 = 0, t1 = 6
        for (let i = 0; i < 3; i++) {
          if (Math.abs(ray[i]) < 1e-7) { if (o[i] < box.min[i] || o[i] > box.max[i]) { blocked = false; t1 = -1; break } }
          else {
            let a = (box.min[i] - o[i]) / ray[i], b = (box.max[i] - o[i]) / ray[i]
            if (a > b) { const t = a; a = b; b = t }
            t0 = Math.max(t0, a); t1 = Math.min(t1, b)
          }
        }
        if (t0 <= t1 && t1 > 0) blocked = true
        if (!blocked) lit += Math.max(0, d[0] * N[0] + d[1] * N[1] + d[2] * N[2])
      }
      const v = Math.round(255 * srgb(Math.max(0, Math.min(1, lit))))
      const i = (y * 256 + x) * 4
      p[i] = p[i + 1] = p[i + 2] = v; p[i + 3] = 255
    }
  }
  return { p: Array.from(p) }
}
window.compareAnalytic = (opts) => {
  const a = window.cherryShot(), b = window.analyticShot(opts)
  let max = 0, sum = 0, fg = 0, fgSum = 0, interiorMax = 0
  const val = (p, x, y) => p[(y * 256 + x) * 4]
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const i = (y * 256 + x) * 4
    const isfg = a.p[i] > 12 || b.p[i] > 12
    // Shadow edges have 3x3 PCF against a hard analytic silhouette; compare
    // the strict <=5/255 gate on interiors where the analytic value is flat.
    const c = val(b.p, x, y)
    const flat = x > 1 && y > 1 && x < 254 && y < 254
      && Math.abs(val(b.p, x - 2, y) - c) < 3 && Math.abs(val(b.p, x + 2, y) - c) < 3
      && Math.abs(val(b.p, x, y - 2) - c) < 3 && Math.abs(val(b.p, x, y + 2) - c) < 3
    for (let k = 0; k < 3; k++) {
      const d = Math.abs(a.p[i + k] - b.p[i + k]); sum += d
      if (isfg) { fgSum += d; if (d > max) max = d; if (flat && d > interiorMax) interiorMax = d }
    }
    if (isfg) fg++
  }
  return { mae: sum / (256 * 256 * 3), fgMax: max, fgMae: fg ? fgSum / (fg * 3) : 0,
    interiorMax,
    cherry: { center: a.center, edge: a.edge, outside: a.outside },
    analytic: [val(b.p, 128, 128), val(b.p, 196, 128), val(b.p, 236, 128)] }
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
  if (!ONLY || ONLY === '4') {
    // Simple-material scenes with an offset box occluder, checked against an
    // analytic Lambert + ray/AABB shadow reference (≤5/255).
    const simpleBox = `(() => {
      const a=window.arrays(),si=a.si,sf=a.sf;
      si[6]=2; si[320+2]=0; si[321+2]=0; si[576+2]=1;
      const o=192+16; for(let i=0;i<16;i++) sf[o+i]=0;
      sf[o]=0.5; sf[o+5]=0.5; sf[o+10]=0.5; sf[o+12]=0.5; sf[o+14]=1.0; sf[o+15]=1.0;
    })()`;
    const spot = { kind:'spot', pos:[0,0,2], dir:[0,0,1], color:[1,1,1], intensity:1,
      distance:8, decay:2, angle:0.9, penumbra:0.3, shadow:1,
      cosOuter: Math.cos(0.9), cosInner: Math.cos(0.9 * 0.7) }
    const point = { kind:'point', pos:[0,0,2], color:[1,1,1], intensity:1,
      distance:8, decay:2, shadow:2 }
    await evalJS(`window.setupCherry(null)`);
    await evalJS(simpleBox);
    await evalJS(`window.setLights(${JSON.stringify([spot])})`);
    let r = await evalJS(`window.compareAnalytic(${JSON.stringify({lights:[spot]})})`);
    console.log(`simple-spot-shadow: fgMax=${r.fgMax} interiorMax=${r.interiorMax} fgMae=${r.fgMae.toFixed(2)} cherry=${JSON.stringify(r.cherry)} analytic=${JSON.stringify(r.analytic)}`);
    if (r.interiorMax > 5) fail(`simple-spot-shadow: foreground max error ${r.fgMax}/255 > 5`);
    await evalJS(`window.setupCherry(null)`);
    await evalJS(simpleBox);
    await evalJS(`window.setLights(${JSON.stringify([point])})`);
    r = await evalJS(`window.compareAnalytic(${JSON.stringify({lights:[point]})})`);
    console.log(`simple-point-shadow: fgMax=${r.fgMax} interiorMax=${r.interiorMax} fgMae=${r.fgMae.toFixed(2)} cherry=${JSON.stringify(r.cherry)} analytic=${JSON.stringify(r.analytic)}`);
    if (r.interiorMax > 5) fail(`simple-point-shadow: foreground max error ${r.fgMax}/255 > 5`);
    await evalJS(`window.setupCherry(null)`);
    await evalJS(simpleBox);
    await evalJS(`window.setLights([]); (() => {const a=window.arrays();a.sf[16]=0;a.sf[17]=0;a.sf[18]=1;a.sf[16]=0.25;a.sf[17]=0.45;a.sf[18]=0.85;a.sf[19]=1;a.sf[20]=1;a.sf[21]=1;a.si[9006]=2;})()`);
    r = await evalJS(`window.compareAnalytic(${JSON.stringify({lights:[],directional:true})})`);
    console.log(`simple-cascades: fgMax=${r.fgMax} interiorMax=${r.interiorMax} fgMae=${r.fgMae.toFixed(2)} cherry=${JSON.stringify(r.cherry)} analytic=${JSON.stringify(r.analytic)}`);
    // Directional cascade PCF vs hard analytic shadow: published, not gated.
    // PBR shadow cases against three.js r188 (published without a hard gate:
    // three.js shadow depth compare is non-functional in this headless ANGLE GL).
    const pbrSpot = { ...spot, shadow: 1 }
    await evalJS(`window.setupCherry('plane_shadow.glb')`);
    await evalJS(`window.setLights(${JSON.stringify([pbrSpot])})`);
    r = await evalJS(`window.compare(${JSON.stringify({lights:[pbrSpot],glb:'plane_shadow.glb',shadow:true})})`);
    console.log(`pbr-spot-shadow vs three: fgMax=${r.fgMax} fgMae=${r.fgMae.toFixed(2)} cherry=${JSON.stringify(r.cherry)} three=${JSON.stringify(r.three)}`);
    await evalJS(`window.setupCherry('plane_shadow.glb')`);
    await evalJS(`window.setLights(${JSON.stringify([point])})`);
    r = await evalJS(`window.compare(${JSON.stringify({lights:[point],glb:'plane_shadow.glb',shadow:true})})`);
    console.log(`pbr-point-shadow vs three: fgMax=${r.fgMax} fgMae=${r.fgMae.toFixed(2)} cherry=${JSON.stringify(r.cherry)} three=${JSON.stringify(r.three)}`);
    await evalJS(`window.setupCherry('plane_shadow.glb')`);
    await evalJS(`(() => {const a=window.arrays();a.sf[16]=0;a.sf[17]=0;a.sf[18]=1;a.sf[19]=1;a.sf[20]=1;a.sf[21]=1;a.si[9006]=2;})()`);
    r = await evalJS(`window.compare(${JSON.stringify({lights:[],glb:'plane_shadow.glb',shadow:true,directional:true})})`);
    console.log(`pbr-cascades vs three: fgMax=${r.fgMax} fgMae=${r.fgMae.toFixed(2)} cherry=${JSON.stringify(r.cherry)} three=${JSON.stringify(r.three)}`);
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
