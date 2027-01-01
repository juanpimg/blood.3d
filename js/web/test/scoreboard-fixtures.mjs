// Deterministic GLB fixtures shared by scoreboard.mjs and device/bench.mjs.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

// ---- deterministic GLB / PNG fixtures (same CRC/chunk pattern as lights-bench.mjs) ----
const crcT = (() => { const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t; })();
const crc32 = b => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => {
  const o = Buffer.alloc(12 + data.length);
  o.writeUInt32BE(data.length, 0); o.write(type, 4, 'ascii'); data.copy(o, 8);
  o.writeUInt32BE(crc32(o.subarray(4, 8 + data.length)), 8 + data.length); return o;
};
function pngChecker(size) {
  const raw = Buffer.alloc(size * (1 + size * 4));
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const o = y * (1 + size * 4) + 1 + x * 4, c = ((x >> 5) + (y >> 5)) & 1;
    raw[o] = c ? 210 : 45; raw[o + 1] = c ? 120 : 175; raw[o + 2] = c ? 60 : 235; raw[o + 3] = 255;
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0); head.writeUInt32BE(size, 4); head.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
function makeGlb(json, bin) {
  const pad = (n, b) => Buffer.alloc((4 - (n % 4)) % 4, b);
  const j = Buffer.from(JSON.stringify(json)), jp = pad(j.length, 0x20), bp = pad(bin.length, 0);
  const total = 12 + 8 + j.length + jp.length + 8 + bin.length + bp.length;
  const out = Buffer.alloc(total);
  out.write('glTF', 0, 'ascii'); out.writeUInt32LE(2, 4); out.writeUInt32LE(total, 8);
  out.writeUInt32LE(j.length + jp.length, 12); out.write('JSON', 16, 'ascii');
  j.copy(out, 20); jp.copy(out, 20 + j.length);
  const bo = 20 + j.length + jp.length;
  out.writeUInt32LE(bin.length + bp.length, bo); out.write('BIN\0', bo + 4, 'ascii');
  bin.copy(out, bo + 8);
  return out;
}
function makeHeavyGlb() {
  const p = [], n = [], uv = [], idx = [];
  const base = p.length / 3;
  p.push(-3, -1.7, -0.6, 3, -1.7, -0.6, 3, 1.7, -0.6, -3, 1.7, -0.6);
  for (let k = 0; k < 4; k++) n.push(0, 0, 1);
  uv.push(0, 0, 1, 0, 1, 1, 0, 1);
  idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  const seg = 10, ring = 7;
  for (let sy = 0; sy < 5; sy++) for (let sx = 0; sx < 8; sx++) {
    const cx = -2.2 + sx * 0.63, cy = -1.2 + sy * 0.6, cz = 0.15, r = 0.24;
    const off = p.length / 3;
    for (let y = 0; y <= ring; y++) {
      const phi = y / ring * Math.PI;
      for (let x = 0; x <= seg; x++) {
        const th = x / seg * Math.PI * 2;
        const nx = Math.sin(phi) * Math.cos(th), ny = Math.cos(phi), nz = Math.sin(phi) * Math.sin(th);
        p.push(cx + nx * r, cy + ny * r, cz + nz * r); n.push(nx, ny, nz);
        uv.push(x / seg, y / ring);
      }
    }
    for (let y = 0; y < ring; y++) for (let x = 0; x < seg; x++) {
      const a = off + y * (seg + 1) + x, b = a + seg + 1;
      idx.push(a, a + 1, b, a + 1, b + 1, b); // counter-clockwise seen from outside
    }
  }
  const bp = Buffer.from(new Float32Array(p).buffer), bn = Buffer.from(new Float32Array(n).buffer);
  const bu = Buffer.from(new Float32Array(uv).buffer), bi = Buffer.from(new Uint32Array(idx).buffer);
  let off = 0;
  const view = buf => { const v = { buffer: 0, byteOffset: off, byteLength: buf.length,
    target: buf === bi ? 34963 : 34962 }; off += buf.length; return v; };
  const parts = [bp, bn, bu, bi], views = [view(bp), view(bn), view(bu), view(bi)];
  const acc = (v, type, count, comp, mn, mx) => ({ bufferView: v, componentType: comp, count, type,
    ...(mn ? { min: mn, max: mx } : {}) });
  const accessors = [
    acc(0, 'VEC3', p.length / 3, 5126, [-3, -1.7, -1], [3, 1.7, 1]),
    acc(1, 'VEC3', n.length / 3, 5126), acc(2, 'VEC2', uv.length / 2, 5126),
    acc(3, 'SCALAR', idx.length, 5125),
  ];
  const json = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 },
      indices: 3, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.85, 0.85, 0.85, 1],
      metallicFactor: 0, roughnessFactor: 0.9 } }],
    buffers: [{ byteLength: off }], bufferViews: views, accessors };
  return makeGlb(json, Buffer.concat(parts));
}
function makeBoxPrimitive(parts, views, accessors, extras = {}) {
  const p = new Float32Array([-0.5,-0.5, 0.5, 0.5,-0.5,0.5, 0.5,0.5,0.5, -0.5,0.5,0.5,
    -0.5,-0.5,-0.5, 0.5,-0.5,-0.5, 0.5,0.5,-0.5, -0.5,0.5,-0.5]);
  const n = new Float32Array([0,0,1, 0,0,1, 0,0,1, 0,0,1, 0,0,-1, 0,0,-1, 0,0,-1, 0,0,-1]);
  const uv = new Float32Array([0,0, 1,0, 1,1, 0,1, 0,0, 1,0, 1,1, 0,1]);
  const idx = new Uint16Array([0,1,2, 0,2,3, 4,6,5, 4,7,6, 0,4,5, 0,5,1,
    1,5,6, 1,6,2, 2,6,7, 2,7,3, 3,7,4, 3,4,0]);
  const add = b => { views.push({ buffer: 0, byteOffset: parts.reduce((s, x) => s + x.length, 0),
    byteLength: b.length, target: b === idx ? 34963 : 34962 }); parts.push(b); return views.length - 1; };
  const acc = (v, type, count, comp, extra = {}) => {
    accessors.push({ bufferView: v, componentType: comp, count, type, ...extra }); return accessors.length - 1; };
  const vp = add(Buffer.from(p.buffer)), vn = add(Buffer.from(n.buffer));
  const vu = add(Buffer.from(uv.buffer)), vi = add(Buffer.from(idx.buffer));
  const attributes = { POSITION: acc(vp, 'VEC3', 8, 5126, { min: [-0.5,-0.5,-0.5], max: [0.5,0.5,0.5] }),
    NORMAL: acc(vn, 'VEC3', 8, 5126), TEXCOORD_0: acc(vu, 'VEC2', 8, 5126) };
  Object.assign(attributes, extras.attributes || {});
  return { attributes, indices: acc(vi, 'SCALAR', idx.length, 5123) };
}
function makeSkinGlb() {
  const parts = [], views = [], accessors = [];
  const joints = new Uint8Array(8 * 4), weights = new Float32Array(8 * 4);
  for (let i = 0; i < 8; i++) weights[i * 4] = 1;
  const addRaw = b => { views.push({ buffer: 0, byteOffset: parts.reduce((s, x) => s + x.length, 0),
    byteLength: b.length }); parts.push(b); return views.length - 1; };
  const vj = addRaw(Buffer.from(joints)), vw = addRaw(Buffer.from(weights.buffer));
  accessors.push({ bufferView: vj, componentType: 5121, count: 8, type: 'VEC4' });
  accessors.push({ bufferView: vw, componentType: 5126, count: 8, type: 'VEC4' });
  const prim = makeBoxPrimitive(parts, views, accessors, {
    attributes: { JOINTS_0: accessors.length - 2, WEIGHTS_0: accessors.length - 1 },
  });
  prim.material = 0;
  const vibm = addRaw(Buffer.from(new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]).buffer));
  accessors.push({ bufferView: vibm, componentType: 5126, count: 1, type: 'MAT4' });
  const vrot = addRaw(Buffer.from(new Float32Array([0,0,0,1, 0,0,0.7071068,0.7071068]).buffer));
  accessors.push({ bufferView: vrot, componentType: 5126, count: 2, type: 'VEC4' });
  const vtime = addRaw(Buffer.from(new Float32Array([0, 1]).buffer));
  accessors.push({ bufferView: vtime, componentType: 5126, count: 2, type: 'SCALAR', min: [0], max: [1] });
  const json = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, skin: 0, children: [1] }, { translation: [0, 0, 0], rotation: [0, 0, 0, 1] }],
    meshes: [{ primitives: [prim] }],
    skins: [{ inverseBindMatrices: vibm, joints: [1] }],
    animations: [{ samplers: [{ input: accessors.length - 1, output: accessors.length - 2, interpolation: 'LINEAR' }],
      channels: [{ sampler: 0, target: { node: 1, path: 'rotation' } },
        { sampler: 0, target: { node: 0, path: 'rotation' } }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.9, 0.38, 0.12, 1], metallicFactor: 0, roughnessFactor: 0.8 } }],
    buffers: [{ byteLength: parts.reduce((s, x) => s + x.length, 0) }], bufferViews: views, accessors };
  return makeGlb(json, Buffer.concat(parts));
}
function makeMorphGlb() {
  const parts = [], views = [], accessors = [];
  const prim = makeBoxPrimitive(parts, views, accessors);
  prim.material = 0;
  const d1 = new Float32Array(8 * 3), d2 = new Float32Array(8 * 3);
  for (let i = 0; i < 8; i++) {
    d1[i * 3 + 1] = 0.35 * (i & 2 ? 1 : -1); d2[i * 3 + 0] = 0.35 * (i & 1 ? 1 : -1);
  }
  const add = (b, count, type) => {
    views.push({ buffer: 0, byteOffset: parts.reduce((s, x) => s + x.length, 0), byteLength: b.length });
    parts.push(b);
    return accessors.push({ bufferView: views.length - 1, componentType: 5126, count, type }) - 1;
  };
  prim.targets = [{ POSITION: add(Buffer.from(d1.buffer), 8, 'VEC3') },
    { POSITION: add(Buffer.from(d2.buffer), 8, 'VEC3') }];
  const vw = add(Buffer.from(new Float32Array([0, 0, 1, 0.5]).buffer), 4, 'SCALAR');
  const vt = add(Buffer.from(new Float32Array([0, 1]).buffer), 2, 'SCALAR');
  const json = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [prim], weights: [0, 0] }],
    animations: [{ samplers: [{ input: vt, output: vw, interpolation: 'LINEAR' }],
      channels: [{ sampler: 0, target: { node: 0, path: 'weights' } }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.9, 0.38, 0.12, 1], metallicFactor: 0, roughnessFactor: 0.8 } }],
    buffers: [{ byteLength: parts.reduce((s, x) => s + x.length, 0) }], bufferViews: views, accessors };
  return makeGlb(json, Buffer.concat(parts));
}
function makeBigTexGlb(size = 2048) {
  const parts = [], views = [], accessors = [];
  const prim = makeBoxPrimitive(parts, views, accessors);
  prim.material = 0;
  const png = pngChecker(size), off = parts.reduce((s, x) => s + x.length, 0);
  parts.push(png); views.push({ buffer: 0, byteOffset: off, byteLength: png.length });
  const json = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [prim] }],
    materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 0.8 } }],
    textures: [{ source: 0 }], images: [{ bufferView: views.length - 1, mimeType: 'image/png' }],
    buffers: [{ byteLength: parts.reduce((s, x) => s + x.length, 0) }], bufferViews: views, accessors };
  return makeGlb(json, Buffer.concat(parts));
}
/** Writes the GLB fixtures the scoreboard and the device bench share. */
export function writeFixtures(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const files = { heavy: makeHeavyGlb(), skin: makeSkinGlb(), morph: makeMorphGlb(), bigtex: makeBigTexGlb() };
  for (const [k, v] of Object.entries(files)) {
    const p = path.join(dir, k + '.glb');
    if (!fs.existsSync(p) || !fs.readFileSync(p).equals(v)) fs.writeFileSync(p, v);
  }
}
