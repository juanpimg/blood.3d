// Generates the deterministic test scenes used by bench-post-quality.mjs.
// `normalizeGLB` rescales/centers an existing GLB so all scenes share the same
// AO radius (0.25 world units) and camera distance; `cornerGLB` emits a room
// corner with boxes and a sphere (strong contact/crevice AO, no textures).
import fs from 'node:fs';

export function normalizeGLB(src, dst, scale, offset = [0, 0, 0]) {
  const b = fs.readFileSync(src);
  const jlen = b.readUInt32LE(12);
  const j = JSON.parse(b.subarray(20, 20 + jlen).toString('utf8'));
  let boff = 20 + jlen, binStart = -1, binLen = 0;
  while (boff + 8 <= b.length) {
    const len = b.readUInt32LE(boff), type = b.readUInt32LE(boff + 4);
    if (type === 0x004e4942) { binStart = boff + 8; binLen = len; break; }
    boff += 8 + len;
  }
  if (binStart < 0) throw new Error('GLB has no BIN chunk');
  const out = Buffer.from(b.subarray(binStart, binStart + binLen));
  const seen = new Set();
  for (const prim of (j.meshes || []).flatMap(m => m.primitives)) {
    const a = j.accessors[prim.attributes.POSITION];
    if (a.componentType !== 5126 || seen.has(a.bufferView)) continue;
    seen.add(a.bufferView);
    const v = j.bufferViews[a.bufferView];
    const stride = v.byteStride || 12;
    const base = (v.byteOffset || 0) + (a.byteOffset || 0);
    // Update accessor bounds too.
    for (let k = 0; k < 3; k++) {
      if (a.min) a.min[k] = a.min[k] * scale + offset[k];
      if (a.max) a.max[k] = a.max[k] * scale + offset[k];
    }
    for (let i = 0; i < a.count; i++) {
      const o = base + i * stride;
      out.writeFloatLE(out.readFloatLE(o) * scale + offset[0], o);
      out.writeFloatLE(out.readFloatLE(o + 4) * scale + offset[1], o + 4);
      out.writeFloatLE(out.readFloatLE(o + 8) * scale + offset[2], o + 8);
    }
  }
  j.meshes = j.meshes || [];
  const jb = Buffer.from(JSON.stringify(j), 'utf8');
  const pad = (4 - (jb.length % 4)) % 4;
  const json = Buffer.concat([jb, Buffer.alloc(pad, 0x20)]);
  const head = Buffer.alloc(12);
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4);
  head.writeUInt32LE(12 + 8 + json.length + 8 + out.length, 8);
  const jh = Buffer.alloc(8); jh.writeUInt32LE(json.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
  const bh = Buffer.alloc(8); bh.writeUInt32LE(out.length, 0); bh.writeUInt32LE(0x004e4942, 4);
  fs.writeFileSync(dst, Buffer.concat([head, jh, json, bh, out]));
}

function makeBox(x, y, z, w, h, d) {
  const p = [], n = [], idx = [];
  const faces = [
    [[0, 0, 1], [[-w, -h, d], [w, -h, d], [w, h, d], [-w, h, d]]],
    [[0, 0, -1], [[w, -h, -d], [-w, -h, -d], [-w, h, -d], [w, h, -d]]],
    [[1, 0, 0], [[w, -h, d], [w, -h, -d], [w, h, -d], [w, h, d]]],
    [[-1, 0, 0], [[-w, -h, -d], [-w, -h, d], [-w, h, d], [-w, h, -d]]],
    [[0, 1, 0], [[-w, h, d], [w, h, d], [w, h, -d], [-w, h, -d]]],
    [[0, -1, 0], [[-w, -h, -d], [w, -h, -d], [w, -h, d], [-w, -h, d]]],
  ];
  for (const [nn, quad] of faces) {
    const base = p.length / 3;
    for (const v of quad) { p.push(v[0] + x, v[1] + y, v[2] + z); n.push(...nn); }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return { p, n, idx };
}
function makeSphere(x, y, z, r, seg = 16, rings = 10) {
  const p = [], n = [], idx = [];
  for (let j = 0; j <= rings; j++) {
    const th = j * Math.PI / rings;
    for (let i = 0; i <= seg; i++) {
      const ph = i * 2 * Math.PI / seg;
      const nx = Math.sin(th) * Math.cos(ph), ny = Math.cos(th), nz = Math.sin(th) * Math.sin(ph);
      n.push(nx, ny, nz); p.push(x + r * nx, y + r * ny, z + r * nz);
    }
  }
  for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) {
    const a = j * (seg + 1) + i, b = a + seg + 1;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  return { p, n, idx };
}

export function cornerGLB(dst, kind = 'corner') {
  // Half-extents for boxes; all parts sit within ~2 units of the origin.
  const parts = kind === 'arch' ? [
    { g: makeBox(0, -0.98, 0, 2.6, 0.06, 2.6), c: [0.70, 0.68, 0.64, 1] },
    { g: makeBox(-1.1, 0.1, -0.9, 0.22, 1.05, 0.22), c: [0.80, 0.55, 0.40, 1] },
    { g: makeBox(-0.35, 0.1, -0.9, 0.22, 1.05, 0.22), c: [0.80, 0.55, 0.40, 1] },
    { g: makeBox(0.45, 0.1, -0.9, 0.22, 1.05, 0.22), c: [0.80, 0.55, 0.40, 1] },
    { g: makeBox(1.2, 0.1, -0.9, 0.22, 1.05, 0.22), c: [0.80, 0.55, 0.40, 1] },
    { g: makeBox(-0.75, 1.22, -0.9, 1.4, 0.12, 0.28), c: [0.62, 0.64, 0.70, 1] },
    { g: makeBox(0.82, 1.22, -0.9, 1.4, 0.12, 0.28), c: [0.62, 0.64, 0.70, 1] },
    { g: makeBox(0.05, -0.72, 0.55, 0.45, 0.25, 0.45), c: [0.35, 0.62, 0.80, 1] },
    { g: makeBox(-0.55, -0.82, 0.15, 0.15, 0.15, 0.15), c: [0.85, 0.75, 0.30, 1] },
    { g: makeSphere(0.75, -0.55, 0.15, 0.38), c: [0.58, 0.48, 0.76, 1] },
  ] : [
    { g: makeBox(0, -1.08, 0, 3.0, 0.08, 3.0), c: [0.72, 0.68, 0.62, 1] },
    { g: makeBox(0, 0.5, -1.6, 3.0, 1.6, 0.08), c: [0.76, 0.70, 0.64, 1] },
    { g: makeBox(-1.6, 0.5, 0, 0.08, 1.6, 3.0), c: [0.70, 0.72, 0.76, 1] },
    { g: makeBox(-1.05, -0.55, -1.05, 0.5, 0.5, 0.5), c: [0.85, 0.45, 0.35, 1] },
    { g: makeBox(-0.18, -0.75, -1.25, 0.22, 0.3, 0.22), c: [0.35, 0.60, 0.82, 1] },
    { g: makeBox(-1.25, -0.72, -0.15, 0.22, 0.33, 0.22), c: [0.40, 0.75, 0.45, 1] },
    { g: makeBox(0.35, -0.65, 0.35, 0.35, 0.4, 0.35), c: [0.82, 0.72, 0.32, 1] },
    { g: makeSphere(0.75, -0.55, -0.65, 0.45), c: [0.62, 0.52, 0.78, 1] },
  ];
  const chunks = [], views = [], accessors = [], meshes = [], nodes = [], materials = [];
  let off = 0;
  const addView = buf => {
    const pad = (4 - (buf.length % 4)) % 4;
    const b = Buffer.concat([buf, Buffer.alloc(pad)]);
    views.push({ buffer: 0, byteOffset: off, byteLength: buf.length });
    chunks.push(b); off += b.length;
    return views.length - 1;
  };
  for (const part of parts) {
    const { p, n, idx } = part.g;
    const pf = Buffer.alloc(p.length * 4), nf = Buffer.alloc(n.length * 4);
    for (let i = 0; i < p.length; i++) pf.writeFloatLE(p[i], i * 4);
    for (let i = 0; i < n.length; i++) nf.writeFloatLE(n[i], i * 4);
    const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
    for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) {
      mn[k] = Math.min(mn[k], p[i + k]); mx[k] = Math.max(mx[k], p[i + k]);
    }
    const pv = addView(pf), nv = addView(nf);
    const iv = addView(Buffer.from(new Uint16Array(idx).buffer));
    const pa = accessors.length;
    accessors.push({ bufferView: pv, componentType: 5126, count: p.length / 3, type: 'VEC3', min: mn, max: mx });
    const na = accessors.length;
    accessors.push({ bufferView: nv, componentType: 5126, count: n.length / 3, type: 'VEC3' });
    const ia = accessors.length;
    accessors.push({ bufferView: iv, componentType: 5123, count: idx.length, type: 'SCALAR' });
    materials.push({ pbrMetallicRoughness: { baseColorFactor: part.c, metallicFactor: 0, roughnessFactor: 0.9 } });
    meshes.push({ primitives: [{ attributes: { POSITION: pa, NORMAL: na }, indices: ia, material: materials.length - 1 }] });
    nodes.push({ mesh: meshes.length - 1 });
  }
  const bin = Buffer.concat(chunks);
  const j = { asset: { version: '2.0', generator: 'cherry3d-post-quality' },
    scene: 0, scenes: [{ nodes: nodes.map((_, i) => i) }], nodes, meshes, materials,
    buffers: [{ byteLength: bin.length }], bufferViews: views, accessors };
  const jb = Buffer.from(JSON.stringify(j), 'utf8');
  const jpad = (4 - (jb.length % 4)) % 4;
  const json = Buffer.concat([jb, Buffer.alloc(jpad, 0x20)]);
  const head = Buffer.alloc(12);
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4);
  head.writeUInt32LE(12 + 8 + json.length + 8 + bin.length, 8);
  const jh = Buffer.alloc(8); jh.writeUInt32LE(json.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
  const bh = Buffer.alloc(8); bh.writeUInt32LE(bin.length, 0); bh.writeUInt32LE(0x004e4942, 4);
  fs.writeFileSync(dst, Buffer.concat([head, jh, json, bh, bin]));
}

if (process.argv[1] && process.argv[1].endsWith('post-quality-scene.mjs')) {
  const [mode, src, dst, scaleS, ox, oy, oz] = process.argv.slice(2);
  if (mode === 'corner' || mode === 'arch') cornerGLB(src, mode);
  else normalizeGLB(src, dst, +scaleS, [+ox || 0, +oy || 0, +oz || 0]);
  console.log('wrote', mode === 'corner' ? src : dst);
}
