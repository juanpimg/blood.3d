// Headless pixel checks of GLB loading, PBR maps/alpha modes, animation,
// skinning, morph targets and invalid-asset diagnostics in the web runtime.
// Fixtures are generated on the fly in /tmp/opencode (not committed).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import zlib from 'node:zlib';
import { spawn } from 'node:child_process';

const ROOT = path.resolve(process.argv[2] || '.');
const FX = '/tmp/opencode/c3d-gltf-fixtures';
fs.mkdirSync(FX, { recursive: true });
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg' };
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  const p = url.startsWith('/fx/') ? path.join(FX, url.slice(4)) : path.join(ROOT, url);
  const root = url.startsWith('/fx/') ? FX : ROOT;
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

// ---- minimal GLB + PNG builders for deterministic fixtures ----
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
function png(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    for (let x = 0; x < w * 4; x++) raw[y * (w * 4 + 1) + 1 + x] = rgba[y * w * 4 + x];
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const f32 = a => Buffer.from(new Float32Array(a).buffer);
const u16 = a => Buffer.from(new Uint16Array(a).buffer);
const u32 = a => Buffer.from(new Uint32Array(a).buffer);
const pad4 = b => Buffer.concat([b, Buffer.alloc((4 - b.length % 4) % 4)]);
function buildGlb(doc, blob) {
  const json = pad4(Buffer.from(JSON.stringify(doc), 'utf8'));
  const bin = pad4(blob);
  const total = 12 + 8 + json.length + 8 + bin.length;
  const out = Buffer.alloc(total);
  out.write('glTF', 0, 'ascii'); out.writeUInt32LE(2, 4); out.writeUInt32LE(total, 8);
  out.writeUInt32LE(json.length, 12); out.write('JSON', 16, 'ascii'); json.copy(out, 20);
  const bo = 20 + json.length;
  out.writeUInt32LE(bin.length, bo); out.write('BIN\0', bo + 4, 'ascii'); bin.copy(out, bo + 8);
  return out;
}
function quadFixture(opts = {}) {
  const pos = [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0];
  const nrm = [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1];
  const uv = [0, 0, 1, 0, 1, 1, 0, 1];
  const idx = [0, 1, 2, 0, 2, 3];
  return fixture({ pos, nrm, uv, idx, ...opts });
}
function fixture({ pos, nrm, uv, idx, joints, weights, morph, material = {}, image,
  animations, skins, nodes, sceneNodes, meshWeights }) {
  const parts = [];
  const views = [], accessors = [];
  let off = 0;
  const add = (data, target, compType, count, type, extra = {}) => {
    const padded = pad4(data);
    views.push({ buffer: 0, byteOffset: off, byteLength: data.length, ...(target ? { target } : {}) });
    off += padded.length;
    parts.push(padded);
    accessors.push({ bufferView: views.length - 1, componentType: compType, count, type, ...extra });
    return accessors.length - 1;
  };
  const vcount = pos.length / 3;
  const attrs = {
    POSITION: add(f32(pos), 34962, 5126, vcount, 'VEC3',
      { min: [Math.min(...pos.filter((_, i) => i % 3 === 0)), Math.min(...pos.filter((_, i) => i % 3 === 1)), Math.min(...pos.filter((_, i) => i % 3 === 2))],
        max: [Math.max(...pos.filter((_, i) => i % 3 === 0)), Math.max(...pos.filter((_, i) => i % 3 === 1)), Math.max(...pos.filter((_, i) => i % 3 === 2))] }),
    NORMAL: add(f32(nrm), 34962, 5126, vcount, 'VEC3'),
    TEXCOORD_0: add(f32(uv), 34962, 5126, vcount, 'VEC2'),
  };
  if (joints) attrs.JOINTS_0 = add(u16(joints), 34962, 5123, vcount, 'VEC4');
  if (weights) attrs.WEIGHTS_0 = add(f32(weights), 34962, 5126, vcount, 'VEC4');
  const iacc = add(u16(idx), 34963, 5123, idx.length, 'SCALAR');
  const primitive = { attributes: attrs, indices: iacc, material: 0, mode: 4 };
  const doc = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: sceneNodes || [0] }],
    nodes: nodes || [{ mesh: 0 }],
    meshes: [{ primitives: [primitive], ...(meshWeights ? { weights: meshWeights } : {}) }],
    materials: [material],
    buffers: [{ byteLength: 0 }], bufferViews: views, accessors,
  };
  if (image) {
    const data = pad4(image.bytes);
    views.push({ buffer: 0, byteOffset: off, byteLength: image.bytes.length });
    off += data.length; parts.push(data);
    doc.images = [{ bufferView: views.length - 1, mimeType: image.mime }];
    doc.textures = [{ source: 0 }];
    doc.samplers = [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }];
  }
  if (morph) {
    primitive.targets = morph.map(m => ({ POSITION: add(f32(m), 34962, 5126, vcount, 'VEC3') }));
  }
  if (skins) {
    doc.skins = skins.map(s => {
      const o = { joints: s.joints };
      if (s.inverseBind) {
        const vals = s.inverseBind.flat();
        o.inverseBindMatrices = add(f32(vals), undefined, 5126, s.joints.length, 'MAT4');
      }
      return o;
    });
  }
  if (animations) {
    doc.animations = animations.map(a => {
      const samplers = a.channels.map(c => ({
        input: add(f32(c.times), undefined, 5126, c.times.length, 'SCALAR', { min: [Math.min(...c.times)], max: [Math.max(...c.times)] }),
        output: add(f32(c.values), undefined, 5126, c.values.length / (c.comps || 1), c.type || 'SCALAR'),
        interpolation: c.interp || 'LINEAR',
      }));
      return { name: a.name || 'clip', samplers,
        channels: a.channels.map((c, i) => ({ sampler: i, target: { node: c.node, path: c.path } })) };
    });
  }
  const blob = Buffer.concat(parts);
  doc.buffers[0].byteLength = blob.length;
  return buildGlb(doc, blob);
}

// 1. Texture quad (PNG): left red, right green.
const texPng = png(2, 1, [255, 0, 0, 255, 0, 255, 0, 255]);
fs.writeFileSync(`${FX}/texture.glb`, quadFixture({
  material: { pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 1 } },
  image: { bytes: texPng, mime: 'image/png' },
}));
// 2. MASK quad: left opaque, right transparent.
const maskPng = png(2, 1, [255, 255, 255, 255, 255, 0, 0, 0]);
fs.writeFileSync(`${FX}/mask.glb`, quadFixture({
  material: { alphaMode: 'MASK', alphaCutoff: 0.5,
    pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 1 } },
  image: { bytes: maskPng, mime: 'image/png' },
}));
// 3. BLEND quad: half-transparent red.
fs.writeFileSync(`${FX}/blend.glb`, quadFixture({
  material: { alphaMode: 'BLEND',
    pbrMetallicRoughness: { baseColorFactor: [1, 0, 0, 0.5], metallicFactor: 0, roughnessFactor: 1 } },
}));
// 3b. Back-face culling vs double-sided quad.
fs.writeFileSync(`${FX}/cull.glb`, quadFixture({
  material: { doubleSided: false,
    pbrMetallicRoughness: { baseColorFactor: [1, 0.5, 0, 1], metallicFactor: 0, roughnessFactor: 1 } },
}));
fs.writeFileSync(`${FX}/double.glb`, quadFixture({
  material: { doubleSided: true,
    pbrMetallicRoughness: { baseColorFactor: [1, 0.5, 0, 1], metallicFactor: 0, roughnessFactor: 1 } },
}));
// 4. Skinned triangle: one bone translates right from 0 to 2.
fs.writeFileSync(`${FX}/skin.glb`, fixture({
  pos: [-0.5, -0.5, 0, 0.5, -0.5, 0, 0, 0.5, 0],
  nrm: [0, 0, 1, 0, 0, 1, 0, 0, 1],
  uv: [0, 0, 1, 0, 0.5, 1],
  idx: [0, 1, 2],
  joints: [0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0],
  weights: [0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0],
  material: { pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 1 } },
  nodes: [{ children: [1] }, {}, { mesh: 0, skin: 0 }],
  sceneNodes: [0, 2],
  skins: [{ joints: [0, 1], inverseBind: [
    [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]] }],
  animations: [{ channels: [{ node: 1, path: 'translation', times: [0, 1], values: [0, 0, 0, 2, 0, 0], comps: 3, type: 'VEC3' }] }],
}));
// 5. Morph quad: top vertices move up by 0.75 with animated weights.
fs.writeFileSync(`${FX}/morph.glb`, quadFixture({
  morph: [[0, 0, 0, 0, 0, 0, 0, 0.75, 0, 0, 0.75, 0]],
  meshWeights: [0],
  material: { pbrMetallicRoughness: { baseColorFactor: [0.2, 0.8, 0.3, 1], metallicFactor: 0, roughnessFactor: 1 } },
  animations: [{ channels: [{ node: 0, path: 'weights', times: [0, 1], values: [0, 1] }] }],
}));
// 6. Invalid GLB.
fs.writeFileSync(`${FX}/bad.glb`, Buffer.from('not a glb file'));

const httpPort = await freePort(), cdpPort = await freePort();
const profile = `/tmp/opencode/chrome-gltf-test-${process.pid}`;
await new Promise(r => server.listen(httpPort, '127.0.0.1', r));
const chrome = spawn('google-chrome-stable', [
  '--headless=new', '--use-angle=gl', '--no-sandbox', '--disable-dev-shm-usage',
  `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${profile}`,
  '--window-size=700,700', 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });
const errors = [];
const cleanup = () => { try { ws?.close(); } catch {} chrome.kill('SIGTERM'); server.close(); setTimeout(() => { try { fs.rmSync(profile, { recursive: true, force: true }); } catch {} }, 200); };
process.on('exit', cleanup);
const fail = msg => { console.error('FAIL:', msg); if (errors.length) console.error('PAGE ERRORS:', errors.slice(0, 10).join(' | ')); cleanup(); process.exit(1); };
let ws;
try {
  let target = null;
  for (let i = 0; i < 60 && !target; i++) {
    try { const list = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json(); target = list.find(t => t.type === 'page'); } catch {}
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
  const cdp = (method, params = {}) => new Promise((r, j) => { const id = ++seq; pending.set(id, { r, j }); ws.send(JSON.stringify({ id, method, params })); });
  const evalJS = async expr => {
    const r = await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  await cdp('Page.enable'); await cdp('Runtime.enable');
  const base = `http://127.0.0.1:${httpPort}`;
  await cdp('Page.navigate', { url: `${base}/js/web/test/gltf-harness.html` });
  for (let i = 0; i < 40; i++) {
    if (await evalJS(`typeof window.mountGltf === 'function'`)) break;
    await sleep(100);
  }

  const load = async (url) => evalJS(`(async()=>{ await window.mountGltf(${JSON.stringify(url)}); return true; })()`);
  const setCam = (t = 0, extra = '') => evalJS(`(()=>{ const a=window.arrays(); const sf=a.sf;
    sf[0]=${t}; sf[1]=0; sf[3]=0; sf[4]=0; sf[5]=2.8; sf[6]=0; sf[7]=0; sf[8]=0; sf[12]=1;
    ${extra}
    window.bridge.frame(${t}); return true; })()`);
  const sample = () => evalJS(`(()=>{ const c=document.getElementById('c'), b=window.pixels(); let non=0,minx=c.width,miny=c.height,maxx=-1,maxy=-1,sum=[0,0,0],hash=0;
    for(let y=0;y<c.height;y++) for(let x=0;x<c.width;x++){ const i=(y*c.width+x)*4;
      const d=Math.abs(b[i]-20)+Math.abs(b[i+1]-23)+Math.abs(b[i+2]-31);
      if(d>18){non++; if(x<minx)minx=x; if(x>maxx)maxx=x; if(y<miny)miny=y; if(y>maxy)maxy=y; sum[0]+=b[i];sum[1]+=b[i+1];sum[2]+=b[i+2]; hash=(hash*31+b[i]+b[i+1]*3+b[i+2]*7)>>>0;} }
    const px=(x,y)=>{const i=(y*c.width+x)*4; return [b[i],b[i+1],b[i+2]];};
    return {non, bbox:[minx,miny,maxx,maxy], avg:non?sum.map(v=>Math.round(v/non)):[0,0,0], hash, px, w:c.width, h:c.height}; })()`);
  const diffHash = async (url, t0, t1) => evalJS(`(async()=>{ await window.mountGltf(${JSON.stringify(url)});
    const a=window.arrays(); const sf=a.sf; const set=(t)=>{ sf[0]=t; sf[1]=0; sf[3]=0; sf[4]=0; sf[5]=2.8; sf[6]=0; sf[7]=0; sf[8]=0; sf[12]=1; window.bridge.frame(t); return window.pixels(); };
    const p0=set(${t0}), p1=set(${t1}); let diff=0, maxd=0;
    for(let i=0;i<p0.length;i+=4){ const d=Math.abs(p0[i]-p1[i])+Math.abs(p0[i+1]-p1[i+1])+Math.abs(p0[i+2]-p1[i+2]); if(d>16)diff++; if(d>maxd)maxd=d; }
    return {diff, maxd}; })()`);

  // Texture visible (PNG) and color regions.
  await load(`${base}/fx/texture.glb`);
  await setCam(0);
  const tex = await evalJS(`(()=>{ const c=document.getElementById('c'), b=window.pixels(); let red=0,green=0;
    for(let i=0;i<b.length;i+=4){ if(b[i]>80 && b[i]>b[i+1]+40) red++; if(b[i+1]>80 && b[i+1]>b[i]+40) green++; }
    return {red, green, err:window.gl.getError()}; })()`);
  if (tex.red < 200 || tex.green < 200 || tex.err) fail(`texture not visible: ${JSON.stringify(tex)}`);
  console.log('ok: PNG texture visible in two regions', JSON.stringify(tex));

  // MASK: left opaque, right discarded.
  await load(`${base}/fx/mask.glb`);
  await setCam(0);
  const mask = await sample();
  const maskPx = await evalJS(`(()=>{ const c=document.getElementById('c'), b=window.pixels(); const at=(x,y)=>{const i=(y*c.width+x)*4; return [b[i],b[i+1],b[i+2]];}; return {left:at(150,256), right:at(360,256)}; })()`);
  const isBg = p => Math.abs(p[0]-20) + Math.abs(p[1]-23) + Math.abs(p[2]-31) < 12;
  if (isBg(maskPx.left) || !isBg(maskPx.right)) fail(`MASK alpha cutoff wrong: ${JSON.stringify(maskPx)}`);
  console.log('ok: MASK discards transparent texels', JSON.stringify(maskPx));

  // BLEND: red 0.5 over background.
  await load(`${base}/fx/blend.glb`);
  await setCam(0);
  const blendPx = await evalJS(`(()=>{ const c=document.getElementById('c'), b=window.pixels(); const i=(256*c.width+256)*4; return [b[i],b[i+1],b[i+2]]; })()`);
  if (!(blendPx[0] > 70 && blendPx[0] > blendPx[2] + 30)) fail(`BLEND composition wrong: ${JSON.stringify(blendPx)}`);
  console.log('ok: BLEND alpha composes over background', JSON.stringify(blendPx));

  // Double-sided: back view culled when single-sided, visible when doubleSided.
  await load(`${base}/fx/cull.glb`);
  const cull = await evalJS(`(()=>{ const a=window.arrays(); const sf=a.sf;
    sf[0]=0; sf[1]=0; sf[3]=Math.PI; sf[4]=0; sf[5]=2.8; sf[6]=0; sf[7]=0; sf[8]=0; sf[12]=1;
    window.bridge.frame(0); const c=document.getElementById('c'), b=window.pixels(); let non=0;
    for(let i=0;i<b.length;i+=4){ if(Math.abs(b[i]-20)+Math.abs(b[i+1]-23)+Math.abs(b[i+2]-31)>18) non++; }
    return non; })()`);
  await load(`${base}/fx/double.glb`);
  const dbl = await evalJS(`(()=>{ const a=window.arrays(); const sf=a.sf;
    sf[0]=0; sf[1]=0; sf[3]=Math.PI; sf[4]=0; sf[5]=2.8; sf[6]=0; sf[7]=0; sf[8]=0; sf[12]=1;
    window.bridge.frame(0); const c=document.getElementById('c'), b=window.pixels(); let non=0;
    for(let i=0;i<b.length;i+=4){ if(Math.abs(b[i]-20)+Math.abs(b[i+1]-23)+Math.abs(b[i+2]-31)>18) non++; }
    return non; })()`);
  if (cull > 100 || dbl < 10000) fail(`doubleSided/cull wrong: cull=${cull} double=${dbl}`);
  console.log('ok: cull face and doubleSided', JSON.stringify({ cull, dbl }));

  // Animated Fox: texture + two distinct poses.
  const foxDiff = await diffHash(`${base}/films/showcase/assets/Fox.glb`, 0, 0.5);
  if (foxDiff.diff < 200) fail(`Fox pose did not change: ${JSON.stringify(foxDiff)}`);
  const fox = await sample();
  if (fox.avg[0] < 60 || fox.avg[0] < fox.avg[2]) fail(`Fox texture missing: ${JSON.stringify(fox)}`);
  console.log('ok: Fox texture + distinct poses', JSON.stringify({ fox: fox.avg, foxDiff }));

  // Skinning: bone translation shifts the triangle.
  const skinDiff = await diffHash(`${base}/fx/skin.glb`, 0, 0.5);
  if (skinDiff.diff < 200) fail(`skinning did not deform mesh: ${JSON.stringify(skinDiff)}`);
  console.log('ok: GPU skinning deforms with bone animation', JSON.stringify(skinDiff));

  // Morph: weight animation raises the top edge.
  const morphDiff = await diffHash(`${base}/fx/morph.glb`, 0, 0.5);
  if (morphDiff.diff < 100) fail(`morph did not deform mesh: ${JSON.stringify(morphDiff)}`);
  console.log('ok: morph target deforms with animated weights', JSON.stringify(morphDiff));

  // DamagedHelmet: JPEG decode + 5 PBR maps visible.
  await load(`${base}/films/showcase/assets/DamagedHelmet.glb`);
  await setCam(0);
  const helmet = await evalJS(`(()=>{ const a=window.arrays(); const b=window.pixels(); let non=0, colors=new Set();
    for(let i=0;i<b.length;i+=4){ const d=Math.abs(b[i]-20)+Math.abs(b[i+1]-23)+Math.abs(b[i+2]-31); if(d>18){non++; colors.add((b[i]>>5)*64+(b[i+1]>>5)*8+(b[i+2]>>5));} }
    return {imgs:a.si[8198], non, colors:colors.size, err:window.gl.getError()}; })()`);
  if (helmet.imgs !== 5 || helmet.non < 10000 || helmet.colors < 20 || helmet.err) fail(`Helmet PBR/JPEG failed: ${JSON.stringify(helmet)}`);
  console.log('ok: DamagedHelmet 5 JPEG PBR maps', JSON.stringify(helmet));

  // Invalid GLB: clear C3D error, no trap.
  const bad = await evalJS(`(async()=>{ try { await window.mountGltf(${JSON.stringify(base + '/fx/bad.glb')}); return 'no error'; } catch(e) { return String(e.message || e); } })()`);
  if (!/C3D-0040/.test(bad)) fail(`invalid GLB error not clear: ${bad}`);
  console.log('ok: invalid GLB returns clear C3D-0040 error', bad);

  // Zero-JS example page: one canvas tag with data-gltf loads and animates.
  await cdp('Page.navigate', { url: `${base}/js/web/examples/gltf.html` });
  await sleep(900);
  const page = await evalJS(`(async()=>{ const c=document.querySelector('canvas'), gl=c.getContext('webgl2');
    const grab=()=>{ const b=new Uint8Array(c.width*c.height*4); gl.readPixels(0,0,c.width,c.height,gl.RGBA,gl.UNSIGNED_BYTE,b); return b; };
    const a=grab(); let non=0; for(let i=0;i<a.length;i+=4){ if(Math.abs(a[i]-20)+Math.abs(a[i+1]-23)+Math.abs(a[i+2]-31)>18) non++; }
    await new Promise(r=>setTimeout(r,400)); const b=grab(); let diff=0;
    for(let i=0;i<a.length;i+=4){ if(Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2])>16) diff++; }
    return {non, diff, err:gl.getError()}; })()`);
  if (page.non < 500 || page.diff < 50 || page.err) fail(`zero-JS gltf example failed: ${JSON.stringify(page)}`);
  console.log('ok: zero-JS GLB example animates', JSON.stringify(page));

  if (errors.length) fail(`page errors: ${errors.slice(0, 5).join(' | ')}`);
  console.log('ALL GLTF BROWSER CHECKS PASSED');
  cleanup();
} catch (e) { fail(String(e.stack || e)); }
