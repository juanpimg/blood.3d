// Deterministic GLB fixture for the WebGL2 ↔ WebGPU light parity tests:
// a full-screen back wall plus 40 spheres, optionally textured with a checker.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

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
  const o = Buffer.alloc(12 + data.length);
  o.writeUInt32BE(data.length, 0);
  o.write(type, 4, 'ascii');
  data.copy(o, 8);
  o.writeUInt32BE(crc32(o.subarray(4, 8 + data.length)), 8 + data.length);
  return o;
};
function sphere(cx, cy, cz, r, seg, ring) {
  const p = [], n = [], uv = [], idx = [];
  for (let y = 0; y <= ring; y++) {
    const v = y / ring, phi = v * Math.PI;
    for (let x = 0; x <= seg; x++) {
      const u = x / seg, th = u * Math.PI * 2;
      const nx = Math.sin(phi) * Math.cos(th), ny = Math.cos(phi), nz = Math.sin(phi) * Math.sin(th);
      p.push(cx + nx * r, cy + ny * r, cz + nz * r);
      n.push(nx, ny, nz);
      uv.push(u, v);
    }
  }
  for (let y = 0; y < ring; y++) for (let x = 0; x < seg; x++) {
    const a = y * (seg + 1) + x, b = a + seg + 1;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  return { p, n, uv, idx };
}
function checkerPng() {
  const n = 8, raw = Buffer.alloc(n * (1 + n * 4));
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const o = y * (1 + n * 4) + 1 + x * 4, v = (x + y) & 1 ? 230 : 60;
    raw.set([v, 150, 255 - v, 255], o);
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(n, 0);
  head.writeUInt32BE(n, 4);
  head.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

export function makeHeavyGlb(file, textured = false) {
  const geoms = [];
  geoms.push({ p: [-10, -6, -0.6, 10, -6, -0.6, 10, 6, -0.6, -10, 6, -0.6],
    n: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], uv: [0, 0, 1, 0, 1, 1, 0, 1], idx: [0, 1, 2, 0, 2, 3] });
  for (let gy = 0; gy < 5; gy++) for (let gx = 0; gx < 8; gx++) {
    geoms.push(sphere(-5.6 + gx * 1.6, -2.4 + gy * 1.2, 0.2, 0.52, 12, 8));
  }
  const parts = [], views = [], accessors = [], primitives = [];
  let off = 0;
  for (const g of geoms) {
    const bp = Buffer.from(new Float32Array(g.p).buffer), bn = Buffer.from(new Float32Array(g.n).buffer);
    const bu = Buffer.from(new Float32Array(g.uv).buffer), bi = Buffer.from(new Uint16Array(g.idx).buffer);
    parts.push(bp, bn, bu, bi);
    const view = buf => {
      views.push({ buffer: 0, byteOffset: off, byteLength: buf.length,
        target: buf === bi ? 34963 : 34962 });
      off += buf.length;
      return views.length - 1;
    };
    const acc = (v, type, count, comp, min, max) => {
      accessors.push({ bufferView: v, componentType: comp, count, type, ...(min ? { min, max } : {}) });
      return accessors.length - 1;
    };
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < g.p.length; i += 3) for (let k = 0; k < 3; k++) {
      mn[k] = Math.min(mn[k], g.p[i + k]);
      mx[k] = Math.max(mx[k], g.p[i + k]);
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
  out.write('glTF', 0, 'ascii');
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(total, 8);
  out.writeUInt32LE(json.length + jpad.length, 12);
  out.write('JSON', 16, 'ascii');
  json.copy(out, 20);
  jpad.copy(out, 20 + json.length);
  const bo = 20 + json.length + jpad.length;
  out.writeUInt32LE(bin.length + bpad.length, bo);
  out.write('BIN\0', bo + 4, 'ascii');
  bin.copy(out, bo + 8);
  bpad.copy(out, bo + 8 + bin.length);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, out);
}
