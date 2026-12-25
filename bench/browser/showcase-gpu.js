// Deterministic GPU harness for films/showcase ("El taller del faro").
// Renders the same showcase scene declared in films/showcase/scene.blood using
// the production PBR shaders of the real hosts:
//   WebGL2: bench/browser/gl-host-bench.js (L8a GLSL_PBR_VS/FS, PBR_LAYOUT)
//   WebGPU: pkg/blood3d/host.web.wgpu/pbr.blood (L8b WGSL_PBR_VS/FS)
// No external JS dependencies; every value is a pure function of (frame, seed).
// Differences vs. the CPU rasterizer are documented in docs/mcp.md.

import { createGlHost } from './gl-host.js';
import { installPbr, attachGpuTimer, PBR_LAYOUT, GLSL_PBR_VS, GLSL_PBR_FS }
  from './gl-host-bench.js';
import { createWgpuHost } from './wgpu-host.js';

const QS = new URLSearchParams(location.search);
const BACKEND = QS.get('backend') === 'webgpu' ? 'webgpu' : 'webgl2';
const TOKEN = QS.get('token') || 'showcase';
const POST_EXPOSURE = Number(QS.get('exposure') || 4.0);
const WGPU_EXPOSURE = Number(QS.get('wgpu_exposure') || 2.0);
const canvas = document.getElementById('c');
let contextLost = null;
let currentJob = null;

const abortFetch = (url, opts = {}, ms = 20000) => {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(new Error('harness fetch timeout ' + ms + 'ms')), ms);
  return fetch(url, { ...opts, signal: ctl.signal }).finally(() => clearTimeout(timer));
};
const signalFatal = (msg) => {
  document.title = 'HARNESS_ERROR ' + String(msg);
  abortFetch('/bye?token=' + TOKEN + '&error=' + encodeURIComponent(String(msg)), {}, 5000).catch(() => {});
};
window.addEventListener('error', (ev) => signalFatal(ev.error || ev.message || 'window error'));
window.addEventListener('unhandledrejection', (ev) => signalFatal(ev.reason || 'unhandled rejection'));
canvas.addEventListener('webglcontextlost', (ev) => {
  ev.preventDefault();
  contextLost = 'WebGL2 context lost';
  signalFatal(contextLost);
});
canvas.addEventListener('webglcontextrestored', () => { contextLost = null; });

function assertFinite(label, values) {
  if (!values || typeof values.length !== 'number') return values;
  for (let i = 0; i < values.length; i++) {
    if (!Number.isFinite(values[i])) throw new Error('non-finite ' + label + ' at ' + i);
  }
  return values;
}

// ---------------------------------------------------------------------------
// BLAKE3 (32-byte root digest, unkeyed) over the RGBA8 readback.
// Port of the reference portable implementation; validated in Chrome against
// the official test vectors (empty, "abc", 1..65537 bytes of 'a').
// ---------------------------------------------------------------------------
const B3_IV = new Uint32Array([0x6A09E667, 0xBB67AE85, 0x3C6EF372, 0xA54FF53A,
                               0x510E527F, 0x9B05688C, 0x1F83D9AB, 0x5BE0CD19]);
const B3_CS = 1, B3_CE = 2, B3_PA = 4, B3_RO = 8;
const b3G = (s, a, b, c, d, x, y) => {
  s[a] = (s[a] + s[b] + x) >>> 0; s[d] = ((s[d] ^ s[a]) >>> 16 | (s[d] ^ s[a]) << 16) >>> 0;
  s[c] = (s[c] + s[d]) >>> 0; s[b] = ((s[b] ^ s[c]) >>> 12 | (s[b] ^ s[c]) << 20) >>> 0;
  s[a] = (s[a] + s[b] + y) >>> 0; s[d] = ((s[d] ^ s[a]) >>> 8 | (s[d] ^ s[a]) << 24) >>> 0;
  s[c] = (s[c] + s[d]) >>> 0; s[b] = ((s[b] ^ s[c]) >>> 7 | (s[b] ^ s[c]) << 25) >>> 0;
};
const b3Compress = (cv, w, counter, blen, flags) => {
  const s = new Uint32Array(16);
  s.set(cv, 0); s.set(B3_IV.subarray(0, 4), 8);
  s[12] = counter >>> 0; s[13] = Math.floor(counter / 4294967296) >>> 0;
  s[14] = blen; s[15] = flags;
  let m = w;
  for (let r = 0; r < 7; r++) {
    b3G(s,0,4,8,12,m[0],m[1]); b3G(s,1,5,9,13,m[2],m[3]);
    b3G(s,2,6,10,14,m[4],m[5]); b3G(s,3,7,11,15,m[6],m[7]);
    b3G(s,0,5,10,15,m[8],m[9]); b3G(s,1,6,11,12,m[10],m[11]);
    b3G(s,2,7,8,13,m[12],m[13]); b3G(s,3,4,9,14,m[14],m[15]);
    if (r < 6) {
      const sc = [2,6,3,10,7,0,4,13,1,11,12,5,9,14,15,8], next = new Uint32Array(16);
      for (let i = 0; i < 16; i++) next[i] = m[sc[i]];
      m = next;
    }
  }
  const o = new Uint32Array(8);
  for (let i = 0; i < 8; i++) o[i] = (s[i] ^ s[i + 8]) >>> 0;
  return o;
};
const b3BlockWords = (bytes, off, len) => {
  const w = new Uint32Array(16);
  for (let i = 0; i < 16; i++) {
    const p = off + i * 4;
    w[i] = ((bytes[p] || 0) | ((bytes[p + 1] || 0) << 8)
          | ((bytes[p + 2] || 0) << 16) | ((bytes[p + 3] || 0) << 24)) >>> 0;
  }
  return w;
};
const b3ParentOut = (left, right) => {
  const block = new Uint32Array(16);
  block.set(left, 0); block.set(right, 8);
  return { cv: B3_IV, block, blen: 64, counter: 0, flags: B3_PA };
};
const b3OutCv = (o) => b3Compress(o.cv, o.block, o.counter, o.blen, o.flags);
function blake3Hex(data) {
  const n = Math.max(1, Math.ceil(data.length / 1024));
  const stack = [];
  let chunkOut = null;
  for (let ci = 0; ci < n; ci++) {
    const start = ci * 1024, end = Math.min(data.length, start + 1024);
    let cv = B3_IV, p = start;
    for (;;) {
      const blen = Math.min(64, end - p), last = p + blen >= end;
      const flags = (p === start ? B3_CS : 0) | (last ? B3_CE : 0);
      const words = b3BlockWords(data, p, blen);
      const out = { cv, block: words, blen, counter: ci, flags };
      if (last) { chunkOut = out; break; }
      cv = b3Compress(cv, words, ci, blen, flags);
      p += 64;
    }
    const newCv = b3OutCv(chunkOut);
    let pop = 0;
    for (let x = ci; x; x >>>= 1) pop += x & 1;
    while (stack.length > pop) {
      const r = stack.pop(), l = stack.pop();
      stack.push(b3OutCv(b3ParentOut(l, r)));
    }
    if (ci < n - 1) stack.push(newCv);
  }
  let out;
  if (chunkOut.blen > 0 || n === 1) out = chunkOut;
  else if (stack.length >= 2) { out = b3ParentOut(stack[stack.length - 2], stack[stack.length - 1]); stack.length -= 2; }
  else out = b3ParentOut(new Uint32Array(8), new Uint32Array(8));
  while (stack.length > 0) out = b3ParentOut(stack.pop(), b3OutCv(out));
  const root = b3Compress(out.cv, out.block, out.counter, out.blen, out.flags | B3_RO);
  const hex = [];
  for (let i = 0; i < 8; i++) {
    const v = root[i] >>> 0;
    hex.push((v & 255).toString(16).padStart(2, '0'),
             ((v >>> 8) & 255).toString(16).padStart(2, '0'),
             ((v >>> 16) & 255).toString(16).padStart(2, '0'),
             ((v >>> 24) & 255).toString(16).padStart(2, '0'));
  }
  return hex.join('');
}

// ---------------------------------------------------------------------------
// Pure math (column-major mat4, matching Blood's math.Mat4)
// ---------------------------------------------------------------------------
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smoothstep = (x) => { const c = clamp(x, 0, 1); return c * c * (3 - 2 * c); };
const ramp = (a, b, x) => smoothstep((x - a) / (b - a));
const lerp = (a, b, u) => a + (b - a) * u;
const v3 = (x, y, z) => [x, y, z];
const add3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale3 = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm3 = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

function m4id() {
  return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
}
function mMul(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1]
                 + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  }
  return o;
}
function mPerspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
}
function mLookAt(eye, target, up = [0, 1, 0]) {
  const z = norm3(sub3(eye, target)), x = norm3(cross3(up, z)), y = cross3(z, x);
  return new Float32Array([
    x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0,
    -dot3(x, eye), -dot3(y, eye), -dot3(z, eye), 1,
  ]);
}
function mTRS(p, s, rotZ = 0, rotY = 0) {
  const cy = Math.cos(rotY), sy = Math.sin(rotY), cz = Math.cos(rotZ), sz = Math.sin(rotZ);
  // R = Ry(rotY) * Rz(rotZ), column-major, with per-axis scale applied to columns.
  const m = m4id();
  m[0] = cy * cz * s[0]; m[1] = sz * s[0]; m[2] = -sy * cz * s[0];
  m[4] = -cy * sz * s[1]; m[5] = cz * s[1]; m[6] = sy * sz * s[1];
  m[8] = sy * s[2]; m[9] = 0; m[10] = cy * s[2];
  m[12] = p[0]; m[13] = p[1]; m[14] = p[2];
  return m;
}
function quatToMat(q) {
  const [x, y, z, w] = q, xx = x * x, yy = y * y, zz = z * z;
  const xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
  return new Float32Array([
    1 - 2 * (yy + zz), 2 * (xy + wz), 2 * (xz - wy), 0,
    2 * (xy - wz), 1 - 2 * (xx + zz), 2 * (yz + wx), 0,
    2 * (xz + wy), 2 * (yz - wx), 1 - 2 * (xx + yy), 0,
    0, 0, 0, 1,
  ]);
}
function sampleTrack(times, values, comps, t) {
  const n = times.length;
  if (!n) return new Array(comps).fill(0);
  if (t <= times[0]) return Array.from(values.subarray(0, comps));
  if (t >= times[n - 1]) return Array.from(values.subarray((n - 1) * comps, n * comps));
  let i = 0;
  while (i + 1 < n && times[i + 1] < t) i++;
  const u = (t - times[i]) / Math.max(1e-8, times[i + 1] - times[i]);
  const a = i * comps, b = (i + 1) * comps, out = new Array(comps);
  for (let k = 0; k < comps; k++) out[k] = lerp(values[a + k], values[b + k], u);
  return out;
}
function quatSlerp(a, b, u) {
  let d = dot3([a[0], a[1], a[2]], [b[0], b[1], b[2]]) + a[3] * b[3];
  let bb = b;
  if (d < 0) { bb = [-b[0], -b[1], -b[2], -b[3]]; d = -d; }
  if (d > 0.9995) {
    const q = [lerp(a[0], bb[0], u), lerp(a[1], bb[1], u), lerp(a[2], bb[2], u), lerp(a[3], bb[3], u)];
    const l = Math.hypot(...q) || 1;
    return q.map(v => v / l);
  }
  const th = Math.acos(clamp(d, -1, 1)), st = Math.sin(th);
  const s0 = Math.sin((1 - u) * th) / st, s1 = Math.sin(u * th) / st;
  return [a[0] * s0 + bb[0] * s1, a[1] * s0 + bb[1] * s1,
          a[2] * s0 + bb[2] * s1, a[3] * s0 + bb[3] * s1];
}
function sampleQuatTrack(times, values, t) {
  const n = times.length;
  if (!n) return [0, 0, 0, 1];
  if (t <= times[0]) return Array.from(values.subarray(0, 4));
  if (t >= times[n - 1]) return Array.from(values.subarray((n - 1) * 4, n * 4));
  let i = 0;
  while (i + 1 < n && times[i + 1] < t) i++;
  return quatSlerp(Array.from(values.subarray(i * 4, i * 4 + 4)),
                   Array.from(values.subarray((i + 1) * 4, (i + 1) * 4 + 4)),
                   (t - times[i]) / Math.max(1e-8, times[i + 1] - times[i]));
}

// ---------------------------------------------------------------------------
// Minimal GLB 2.0 reader (POSITION/NORMAL/TEXCOORD_0/JOINTS_0/WEIGHTS_0,
// indices, materials, embedded PNG images, skins, animation clips)
// ---------------------------------------------------------------------------
const COMP_SIZE = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const COMP_COUNT = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

function decodePngRgba(bytes) {
  // Browser decoder for the embedded 8-bit RGBA filter-0 PNGs of the showcase GLBs.
  return new Promise((resolve, reject) => {
    const blob = new Blob([bytes], { type: 'image/png' });
    createImageBitmap(blob).then(bmp => {
      const oc = document.createElement('canvas');
      oc.width = bmp.width; oc.height = bmp.height;
      const ctx = oc.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(bmp, 0, 0);
      const img = ctx.getImageData(0, 0, bmp.width, bmp.height);
      bmp.close();
      resolve({ width: bmp.width, height: bmp.height, data: new Uint8Array(img.data.buffer) });
    }).catch(reject);
  });
}

async function readGlb(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = dv.getUint32(0, true), version = dv.getUint32(4, true);
  if (magic !== 0x46546C67 || version !== 2) throw new Error('invalid GLB 2.0 header');
  const jsonLen = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLen)));
  const bin = bytes.subarray(20 + jsonLen + 8);
  const accessor = (idx) => {
    const a = json.accessors[idx], bv = json.bufferViews[a.bufferView];
    const comps = COMP_COUNT[a.type], size = COMP_SIZE[a.componentType];
    const count = a.count, stride = bv.byteStride || comps * size;
    const start = (bv.byteOffset || 0) + (a.byteOffset || 0);
    const out = new Float32Array(count * comps);
    for (let i = 0; i < count; i++) for (let k = 0; k < comps; k++) {
      const o = start + i * stride + k * size;
      if (a.componentType === 5126) out[i * comps + k] = dv.getFloat32(o, true);
      else if (a.componentType === 5123) out[i * comps + k] = dv.getUint16(o, true);
      else if (a.componentType === 5125) out[i * comps + k] = dv.getUint32(o, true);
      else if (a.componentType === 5121) out[i * comps + k] = dv.getUint8(o);
      else if (a.componentType === 5120) out[i * comps + k] = dv.getInt8(o);
      else if (a.componentType === 5122) out[i * comps + k] = dv.getInt16(o, true);
    }
    return { values: out, comps, count, type: a.type };
  };
  const images = [];
  for (const img of json.images || []) {
    const bv = json.bufferViews[img.bufferView];
    const png = bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
    images.push(await decodePngRgba(png));
  }
  const materials = (json.materials || []).map(m => {
    const pbr = m.pbrMetallicRoughness || {};
    return {
      name: m.name || 'material',
      baseFactor: pbr.baseColorFactor || [1, 1, 1, 1],
      baseTex: pbr.baseColorTexture ? json.textures[pbr.baseColorTexture.index].source : -1,
      normalTex: m.normalTexture ? json.textures[m.normalTexture.index].source : -1,
      ormTex: pbr.metallicRoughnessTexture ? json.textures[pbr.metallicRoughnessTexture.index].source : -1,
      emissiveTex: m.emissiveTexture ? json.textures[m.emissiveTexture.index].source : -1,
      metallic: pbr.metallicFactor ?? 1,
      roughness: pbr.roughnessFactor ?? 1,
      emissiveFactor: m.emissiveFactor || [0, 0, 0],
      doubleSided: !!m.doubleSided,
    };
  });
  const meshes = (json.meshes || []).map(mesh => ({
    name: mesh.name || 'mesh',
    primitives: mesh.primitives.map(p => {
      const A = p.attributes;
      const g = {
        position: accessor(A.POSITION).values,
        normal: A.NORMAL !== undefined ? accessor(A.NORMAL).values : null,
        uv: A.TEXCOORD_0 !== undefined ? accessor(A.TEXCOORD_0).values : null,
        joints: A.JOINTS_0 !== undefined ? accessor(A.JOINTS_0).values : null,
        weights: A.WEIGHTS_0 !== undefined ? accessor(A.WEIGHTS_0).values : null,
        indices: p.indices !== undefined ? accessor(p.indices).values : null,
        count: accessor(A.POSITION).count,
        material: p.material ?? -1,
        targets: (p.targets || []).map(t => ({
          position: t.POSITION !== undefined ? accessor(t.POSITION).values : null,
        })),
        weights: mesh.weights || [0],
      };
      return g;
    }),
  }));
  let skin = null;
  if (json.skins && json.skins.length) {
    const s = json.skins[0];
    skin = {
      joints: s.joints,
      inverseBind: accessor(s.inverseBindMatrices).values,
    };
  }
  let clip = null;
  if (json.animations && json.animations.length) {
    const a = json.animations[0];
    const times = accessor(a.samplers[0].input).values;
    const channels = [];
    for (const ch of a.channels) {
      const smp = a.samplers[ch.sampler];
      channels.push({
        node: ch.target.node, path: ch.target.path,
        times: accessor(smp.input).values,
        values: accessor(smp.output).values,
      });
    }
    clip = { name: a.name || 'clip', duration: times[times.length - 1] || 1, channels, times };
  }
  return { json, images, materials, meshes, nodes: json.nodes || [], skin, clip };
}

// ---------------------------------------------------------------------------
// Deterministic procedural maps, IBL room cube and BRDF LUT
// ---------------------------------------------------------------------------
const hash1 = (n) => {
  let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967295;
};
function vnoise(u, v, cells, seed) {
  const x = u * cells, y = v * cells, ix = Math.floor(x), iy = Math.floor(y);
  const fx = smoothstep(x - ix), fy = smoothstep(y - iy);
  const h = (a, b) => hash1(seed * 131 + b * 977 + a * 31);
  return lerp(lerp(h(ix, iy), h(ix + 1, iy), fx),
              lerp(h(ix, iy + 1), h(ix + 1, iy + 1), fx), fy);
}
function makeProceduralMap(kind, size, seed, tint, metallic, roughness) {
  const base = new Uint8Array(size * size * 4).fill(255);
  const norm = new Uint8Array(size * size * 4);
  const orm = new Uint8Array(size * size * 4).fill(255);
  const em = new Uint8Array(size * size * 4);
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size, i = y * size + x;
    const n = vnoise(u, v, 6, seed);
    let pat = n;
    if (kind === 'Brick') pat = ((Math.floor(v * 8) % 2) * 0.5 + u * 4) % 1 < 0.08 ? 0.35 : (v * 8) % 1 < 0.1 ? 0.35 : 0.75 + n * 0.25;
    else if (kind === 'Wood') pat = 0.6 + 0.4 * Math.sin(u * Math.PI * 14 + Math.sin(v * 4) * 1.2 + n * 0.4);
    else if (kind === 'BrushedMetal') pat = 0.65 + 0.3 * Math.sin(v * Math.PI * 64) + n * 0.05;
    else if (kind === 'Rust') pat = 0.45 + 0.55 * n;
    else pat = 0.65 + 0.35 * n;
    const f = clamp(pat, 0, 1);
    h[i] = f;
    base[i * 4] = Math.round(clamp(tint[0] * (0.7 + 0.45 * f), 0, 1) * 255);
    base[i * 4 + 1] = Math.round(clamp(tint[1] * (0.7 + 0.45 * f), 0, 1) * 255);
    base[i * 4 + 2] = Math.round(clamp(tint[2] * (0.7 + 0.45 * f), 0, 1) * 255);
    orm[i * 4] = Math.round(clamp(0.7 + 0.3 * f, 0, 1) * 255);
    orm[i * 4 + 1] = Math.round(clamp(roughness * (0.75 + 0.5 * (1 - f)), 0.045, 1) * 255);
    orm[i * 4 + 2] = Math.round(clamp(metallic * (0.85 + 0.15 * f), 0, 1) * 255);
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (h[y * size + (x + 1) % size] - h[y * size + (x + size - 1) % size]) * 1.4;
    const dy = (h[((y + 1) % size) * size + x] - h[((y + size - 1) % size) * size + x]) * 1.4;
    const l = Math.hypot(-dx, -dy, 1), i = (y * size + x) * 4;
    norm[i] = Math.round((-dx / l * 0.5 + 0.5) * 255);
    norm[i + 1] = Math.round((-dy / l * 0.5 + 0.5) * 255);
    norm[i + 2] = Math.round((1 / l * 0.5 + 0.5) * 255);
  }
  return { base, norm, orm, em, ao: orm, alpha: base };
}
function uniformMap(r, g, b, a = 255) {
  const d = new Uint8Array([r, g, b, a]);
  return { base: d, norm: new Uint8Array([128, 128, 255, 255]), orm: d, em: d, ao: d, alpha: d };
}
// Matches blood3d.render.cpu.CubeTexture.room(16, sky, ground).
function roomCube(size = 16, sky = [0.025, 0.05, 0.11], ground = [0.10, 0.055, 0.025]) {
  const faces = [];
  for (let face = 0; face < 6; face++) {
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      const v = (y + 0.5) / size * 2 - 1;
      const t = face === 2 ? 1 : face === 3 ? 0 : clamp((1 - v) * 0.5, 0, 1);
      for (let x = 0; x < size; x++) {
        const i = (y * size + x) * 4;
        for (let c = 0; c < 3; c++) data[i + c] = Math.round(clamp(ground[c] + (sky[c] - ground[c]) * t, 0, 1) * 255);
        data[i + 3] = 255;
      }
    }
    faces.push(data);
  }
  return faces;
}
function sh9FromCube(faces, size) {
  const sh = new Float32Array(27);
  const dirFor = (face, u, v) => {
    if (face === 0) return [1, -v, -u];
    if (face === 1) return [-1, -v, u];
    if (face === 2) return [u, 1, v];
    if (face === 3) return [u, -1, -v];
    if (face === 4) return [u, -v, 1];
    return [-u, -v, -1];
  };
  const Y = [[0.282095], [0.488603], [0.488603], [0.488603],
             [1.092548], [1.092548], [0.315392], [1.092548], [0.546274]];
  let wsum = 0;
  for (let f = 0; f < 6; f++) for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = (x + 0.5) / size * 2 - 1, v = (y + 0.5) / size * 2 - 1;
    const d = norm3(dirFor(f, u, v));
    const base = Math.hypot(u, v, 1);
    const w = 1 / (base * base * base);
    const i = (y * size + x) * 4;
    const c = [faces[f][i] / 255, faces[f][i + 1] / 255, faces[f][i + 2] / 255];
    const B = [
      Y[0][0],
      Y[1][0] * d[1], Y[2][0] * d[2], Y[3][0] * d[0],
      Y[4][0] * d[0] * d[1], Y[5][0] * d[1] * d[2], Y[6][0] * (3 * d[2] * d[2] - 1),
      Y[7][0] * d[0] * d[2], Y[8][0] * (d[0] * d[0] - d[1] * d[1]),
    ];
    for (let k = 0; k < 9; k++) for (let ch = 0; ch < 3; ch++) sh[k * 3 + ch] += c[ch] * B[k] * w;
    wsum += w;
  }
  for (let k = 0; k < 27; k++) sh[k] *= 4 * Math.PI / wsum;
  return sh;
}
function brdfLutData(n = 16) {
  const d = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const rough = (x + 0.5) / n, ndv = (y + 0.5) / n;
    const a = Math.max(rough * rough, 0.002);
    const i = (y * n + x) * 4;
    // Analytic Smith/GGX split-sum approximation, deterministic.
    d[i] = Math.round(clamp(1 - 1.36 * a / (a + 0.25) + 0.04 / Math.max(a + 0.1, 0.1), 0, 1) * 255);
    d[i + 1] = Math.round(clamp(0.22 * a + 0.04, 0, 1) * 255);
    d[i + 2] = 0; d[i + 3] = 255;
  }
  return d;
}

// ---------------------------------------------------------------------------
// Geometry builders (canonical 36-byte base records: pos3/nrm3/uv2)
// ---------------------------------------------------------------------------
function buildBox() {
  const p = [], n = [], uv = [], idx = [];
  const faces = [
    [[0, 0, 1], [[-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5]]],
    [[0, 0, -1], [[0.5, -0.5, -0.5], [-0.5, -0.5, -0.5], [-0.5, 0.5, -0.5], [0.5, 0.5, -0.5]]],
    [[1, 0, 0], [[0.5, -0.5, 0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [0.5, 0.5, 0.5]]],
    [[-1, 0, 0], [[-0.5, -0.5, -0.5], [-0.5, -0.5, 0.5], [-0.5, 0.5, 0.5], [-0.5, 0.5, -0.5]]],
    [[0, 1, 0], [[-0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, -0.5]]],
    [[0, -1, 0], [[-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, -0.5, 0.5], [-0.5, -0.5, 0.5]]],
  ];
  for (const [nn, corners] of faces) {
    const b = p.length / 3;
    for (let i = 0; i < 4; i++) {
      p.push(...corners[i]); n.push(...nn);
      uv.push(i === 1 || i === 2 ? 1 : 0, i >= 2 ? 1 : 0);
    }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  return { pos: new Float32Array(p), nrm: new Float32Array(n), uv: new Float32Array(uv),
           idx: new Uint32Array(idx), count: p.length / 3 };
}
function buildPlane() {
  return {
    pos: new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]),
    nrm: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
    uv: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
    idx: new Uint32Array([0, 1, 2, 0, 2, 3]), count: 4,
  };
}
function buildSphere(r = 1, segU = 10, segV = 6) {
  const p = [], n = [], uv = [], idx = [];
  for (let iy = 0; iy <= segV; iy++) {
    const v = iy / segV, th = v * Math.PI, sy = Math.sin(th);
    for (let ix = 0; ix <= segU; ix++) {
      const u = ix / segU, ph = u * Math.PI * 2;
      const nx = -Math.cos(ph) * sy, ny = Math.cos(th), nz = Math.sin(ph) * sy;
      p.push(r * nx, r * ny, r * nz); n.push(nx, ny, nz); uv.push(u, 1 - v);
    }
  }
  for (let iy = 0; iy < segV; iy++) for (let ix = 0; ix < segU; ix++) {
    const a = iy * (segU + 1) + ix, b = a + segU + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  return { pos: new Float32Array(p), nrm: new Float32Array(n), uv: new Float32Array(uv),
           idx: new Uint32Array(idx), count: p.length / 3 };
}
function buildCylinder(r = 1, h = 1, seg = 12) {
  const p = [], n = [], uv = [], idx = [];
  for (let i = 0; i <= seg; i++) {
    const u = i / seg, a = u * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
    p.push(r * ca, -h * 0.5, r * sa, r * ca, h * 0.5, r * sa);
    n.push(ca, 0, sa, ca, 0, sa);
    uv.push(u, 0, u, 1);
  }
  for (let i = 0; i < seg; i++) {
    const b = i * 2;
    idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
  }
  return { pos: new Float32Array(p), nrm: new Float32Array(n), uv: new Float32Array(uv),
           idx: new Uint32Array(idx), count: p.length / 3 };
}
function packGL48(g, joints = null, weights = null) {
  const out = new Float32Array(g.count * 12);
  for (let i = 0; i < g.count; i++) {
    const o = i * 12;
    out[o] = g.pos[i * 3]; out[o + 1] = g.pos[i * 3 + 1]; out[o + 2] = g.pos[i * 3 + 2];
    out[o + 3] = g.nrm ? g.nrm[i * 3] : 0; out[o + 4] = g.nrm ? g.nrm[i * 3 + 1] : 1; out[o + 5] = g.nrm ? g.nrm[i * 3 + 2] : 0;
    out[o + 6] = g.uv ? g.uv[i * 2] : 0; out[o + 7] = g.uv ? g.uv[i * 2 + 1] : 0;
    out[o + 8] = 1; out[o + 9] = 0; out[o + 10] = 0; out[o + 11] = 1;
  }
  let skin = null;
  if (joints) {
    skin = new ArrayBuffer(g.count * 24);
    const jv = new Uint8Array(skin), wv = new Float32Array(skin);
    for (let i = 0; i < g.count; i++) for (let k = 0; k < 4; k++) {
      jv[i * 24 + k] = joints[i * 4 + k] | 0;
      wv[i * 6 + 2 + k] = weights[i * 4 + k];
    }
  }
  return { verts: out, idx: g.idx, skin };
}
function packWgpu104(g, joints = null, weights = null) {
  const out = new Float32Array(g.count * 26);
  const jv = new Uint32Array(out.buffer);
  for (let i = 0; i < g.count; i++) {
    const o = i * 26;
    out[o] = g.pos[i * 3]; out[o + 1] = g.pos[i * 3 + 1]; out[o + 2] = g.pos[i * 3 + 2];
    out[o + 3] = g.nrm ? g.nrm[i * 3] : 0; out[o + 4] = g.nrm ? g.nrm[i * 3 + 1] : 1; out[o + 5] = g.nrm ? g.nrm[i * 3 + 2] : 0;
    out[o + 6] = g.uv ? g.uv[i * 2] : 0; out[o + 7] = g.uv ? g.uv[i * 2 + 1] : 0;
    out[o + 8] = 0; out[o + 9] = 0;                    // uv1
    out[o + 10] = 1; out[o + 11] = 0; out[o + 12] = 0; out[o + 13] = 1; // tangent
    jv[o + 14] = joints ? joints[i * 4] : 0;
    jv[o + 15] = joints ? joints[i * 4 + 1] : 0;
    jv[o + 16] = joints ? joints[i * 4 + 2] : 0;
    jv[o + 17] = joints ? joints[i * 4 + 3] : 0;
    out[o + 18] = weights ? weights[i * 4] : 1; out[o + 19] = weights ? weights[i * 4 + 1] : 0;
    out[o + 20] = weights ? weights[i * 4 + 2] : 0; out[o + 21] = weights ? weights[i * 4 + 3] : 0;
    out[o + 22] = 1; out[o + 23] = 1; out[o + 24] = 1; out[o + 25] = 1; // color
  }
  return { verts: out, idx: g.idx };
}

// ---------------------------------------------------------------------------
// Showcase scene (mirrors films/showcase/scene.blood)
// ---------------------------------------------------------------------------
const SHOTS = [
  { kind: 'crane', start_time: 0, duration: 5, start: [2.4, 2.4, 9.4], end: [1.6, 4.6, 7.4],
    target: [0, 2.35, -0.20], arc: 0.9, fov: 1.12, easing: 'quad', trans: 0 },
  { kind: 'dolly', start_time: 5, duration: 6, start: [1.8, 4.0, 6.6], end: [0.95, 3.1, 3.8],
    target: [0, 2.45, 0], fov: 1.16, easing: 'cubic', trans: 0.8 },
  { kind: 'orbit', start_time: 11, duration: 6, target: [-1.15, 1.55, -0.30], radius: 5.2,
    yaw0: -0.08, yaw1: 0.32, pitch0: 0.14, pitch1: 0.06, fov: 1.10, easing: 'smooth', shotEasing: 'quad', trans: 0.9 },
  { kind: 'orbit', start_time: 17, duration: 6, target: [-1.20, 2.10, -0.45], radius: 7.2,
    yaw0: 0.35, yaw1: -0.45, pitch0: 0.10, pitch1: 0.22, fov: 1.14, easing: 'smooth', shotEasing: 'quad', trans: 0.9 },
  { kind: 'follow', start_time: 23, duration: 7, target: [-1.05, 1.45, -0.30], lead: [0, 0.35, 0],
    distance: 5.4, height: 0.95, fov: 1.08, easing: 'smooth', shotEasing: 'smooth', trans: 1.0 },
];
function ease(kind, u) {
  u = clamp(u, 0, 1);
  if (kind === 'quad') return u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
  if (kind === 'cubic') return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
  if (kind === 'outquad') return 1 - (1 - u) * (1 - u);
  return u * u * (3 - 2 * u);
}
function evalRig(shot, u) {
  const e = ease(shot.easing, u);
  if (shot.kind === 'orbit') {
    const yaw = lerp(shot.yaw0, shot.yaw1, e), pitch = lerp(shot.pitch0, shot.pitch1, e);
    const cp = Math.cos(pitch);
    return { eye: add3(shot.target, [cp * Math.sin(yaw) * shot.radius, Math.sin(pitch) * shot.radius,
                                    cp * Math.cos(yaw) * shot.radius]),
             target: shot.target, fov: shot.fov };
  }
  if (shot.kind === 'dolly' || shot.kind === 'crane') {
    const p = [lerp(shot.start[0], shot.end[0], e), lerp(shot.start[1], shot.end[1], e), lerp(shot.start[2], shot.end[2], e)];
    if (shot.kind === 'crane') p[1] += shot.arc * 4 * e * (1 - e);
    return { eye: p, target: shot.target, fov: shot.fov };
  }
  const target = add3(shot.target, shot.lead);
  return { eye: add3(target, [0, shot.height, shot.distance]), target, fov: shot.fov };
}
function cameraAt(t, aspect) {
  let idx = 0, local = t;
  for (let i = 0; i < SHOTS.length; i++) {
    if (t >= SHOTS[i].start_time) { idx = i; local = t - SHOTS[i].start_time; }
  }
  const shot = SHOTS[idx];
  const cur = evalRig(shot, local / shot.duration);
  let eye = cur.eye, target = cur.target, fov = cur.fov;
  if (idx > 0 && shot.trans > 0 && local < shot.trans) {
    const prev = SHOTS[idx - 1];
    const p = evalRig(prev, 1);
    const a = ease(shot.shotEasing || 'smooth', local / shot.trans);
    eye = [lerp(p.eye[0], eye[0], a), lerp(p.eye[1], eye[1], a), lerp(p.eye[2], eye[2], a)];
    target = [lerp(p.target[0], target[0], a), lerp(p.target[1], target[1], a), lerp(p.target[2], target[2], a)];
    fov = lerp(p.fov, fov, a);
  }
  eye = [eye[0] + 0.030 * Math.sin(t * 1.7), eye[1] + 0.02 * Math.sin(t * 2.3), eye[2]];
  const view = mLookAt(eye, target);
  const proj = mPerspective(fov, aspect, 0.1, 60.0);
  return { eye, view, proj, viewProj: mMul(proj, view), fov };
}

function makeMaterials(seed, gltfs) {
  const white = uniformMap(255, 255, 255, 255);
  const stone = makeProceduralMap('Stone', 32, seed + 1, [0.30, 0.31, 0.34], 0.02, 0.88);
  const brick = makeProceduralMap('Brick', 32, seed + 2, [0.34, 0.24, 0.19], 0.0, 0.90);
  const wood = makeProceduralMap('Wood', 32, seed + 3, [0.27, 0.16, 0.09], 0.0, 0.74);
  const brass = makeProceduralMap('BrushedMetal', 32, seed + 4, [0.70, 0.48, 0.18], 0.88, 0.30);
  const iron = makeProceduralMap('Rust', 32, seed + 5, [0.14, 0.15, 0.18], 0.72, 0.58);
  const glow = {
    base: new Uint8Array([255, 168, 66, 255]),
    norm: white.norm, orm: white.orm,
    em: new Uint8Array([255, 168, 66, 255]),
    ao: white.ao, alpha: white.alpha,
    emissive: [5.0, 2.4, 0.65],
  };
  const moon = {
    base: new Uint8Array([46, 89, 166, 255]),
    norm: white.norm, orm: white.orm,
    em: new Uint8Array([31, 71, 178, 255]),
    ao: white.ao, alpha: white.alpha,
    emissive: [0.12, 0.28, 0.70],
  };
  const out = { stone, brick, wood, brass, iron, glow, moon, white };
  const allImages = [];
  for (const g of gltfs) {
    for (const m of g.materials) {
      const idx = m.baseTex >= 0 ? m.baseTex + allImages.length : -1;
      if (idx < 0) continue;
      const rough = clamp(m.roughness, 0.045, 1);
      const metal = clamp(m.metallic, 0, 1);
      const orm = new Uint8Array(4 * 4).fill(255);
      for (let p = 0; p < 4; p++) {
        orm[p * 4 + 1] = Math.round(rough * 255);
        orm[p * 4 + 2] = Math.round(metal * 255);
      }
      const emCol = m.emissiveFactor || [0, 0, 0];
      const em = new Uint8Array([Math.round(emCol[0] * 255), Math.round(emCol[1] * 255),
                                 Math.round(emCol[2] * 255), 255]);
      out['img' + idx] = {
        base: g.images[m.baseTex].data, norm: white.norm, orm,
        em, ao: white.ao, alpha: white.alpha,
        metallic: metal, roughness: rough,
        emissive: emCol.some(v => v > 0) ? emCol : undefined,
      };
    }
    allImages.push(...g.images);
  }
  return out;
}

function evalSkin(gltf, t, morphWeight) {
  const skin = gltf.skin, nodes = gltf.json.nodes, joints = skin.joints;
  const dur = gltf.clip ? gltf.clip.duration : 1;
  const ct = dur > 0 ? t - Math.floor(t / dur) * dur : 0;
  const loc = [];
  for (let j = 0; j < joints.length; j++) {
    const nd = nodes[joints[j]];
    loc.push({ t: nd.translation ? [...nd.translation] : [0, 0, 0],
               q: nd.rotation ? [...nd.rotation] : [0, 0, 0, 1],
               s: nd.scale ? [...nd.scale] : [1, 1, 1] });
  }
  const morph = [morphWeight, 0, 0, 0];
  if (gltf.clip) for (const ch of gltf.clip.channels) {
    const ji = joints.indexOf(ch.node);
    if (ch.path === 'weights') {
      const w = sampleTrack(ch.times, ch.values, 1, ct);
      morph[0] = clamp(w[0], 0, 1);
    } else if (ji >= 0) {
      if (ch.path === 'rotation') loc[ji].q = sampleQuatTrack(ch.times, ch.values, ct);
      else if (ch.path === 'translation') loc[ji].t = sampleTrack(ch.times, ch.values, 3, ct);
      else if (ch.path === 'scale') loc[ji].s = sampleTrack(ch.times, ch.values, 3, ct);
    }
  }
  // Joint global * inverse bind, in GLB node order (parents precede children).
  const global = new Array(nodes.length);
  const parentOf = new Array(nodes.length).fill(-1);
  nodes.forEach((n, i) => (n.children || []).forEach(c => { parentOf[c] = i; }));
  const computeGlobal = (i) => {
    if (global[i]) return global[i];
    const n = nodes[i];
    let m = m4id();
    if (i < joints.length && loc[i]) {
      // Only use animated local TRS for joints; non-joint nodes stay at identity.
      const R = quatToMat(loc[i].q);
      m = new Float32Array(16);
      for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) m[c * 4 + r] = R[c * 4 + r] * loc[i].s[c];
      m[12] = loc[i].t[0]; m[13] = loc[i].t[1]; m[14] = loc[i].t[2];
    }
    const p = parentOf[i];
    global[i] = p >= 0 ? mMul(computeGlobal(p), m) : m;
    return global[i];
  };
  const palette = new Float32Array(64 * 16);
  for (let j = 0; j < joints.length; j++) {
    const g = computeGlobal(joints[j]);
    const ib = skin.inverseBind.subarray(j * 16, j * 16 + 16);
    palette.set(mMul(g, ib), j * 16);
  }
  return { palette, morph, jointCount: joints.length };
}

function buildDrawList(film, lantern, keeper) {
  const draws = [];
  const add = (geo, matName, model, opts = {}) =>
    draws.push({ geo, matName, model, skin: opts.skin || null, skinned: !!opts.skinned,
                 morph: opts.morph || [0, 0, 0, 0], emissiveScale: opts.emissiveScale ?? 1 });
  const box = buildBox(), plane = buildPlane(), sphere = buildSphere(1, 10, 6), cyl = buildCylinder(1, 1, 12);
  const ident = m4id();
  const trs = (p, s, rz = 0, ry = 0) => mTRS(p, s, rz, ry);
  // Architectural shell (identical transforms to scene.blood World.build_base).
  add(box, 'stone', trs([0, -0.12, -0.4], [11.2, 0.24, 9.2]));
  add(box, 'brick', trs([0, 4.8, -4.6], [10.8, 9.6, 0.35]));
  add(box, 'stone', trs([-5.3, 4.8, -0.4], [0.35, 9.6, 8.8]));
  add(box, 'stone', trs([5.3, 4.8, -0.4], [0.35, 9.6, 8.8]));
  add(box, 'wood', trs([0, 9.5, -0.4], [11.0, 0.3, 9.0]));
  for (let b = 0; b < 4; b++) add(box, 'wood', trs([0, 9.05, -3.4 + b * 2.2], [10.6, 0.38, 0.34]));
  add(box, 'iron', trs([0, 1.15, 0], [3.6, 0.22, 2.0]));
  for (const [x, z] of [[-1.55, -0.8], [1.55, -0.8], [-1.55, 0.8], [1.55, 0.8]])
    add(box, 'iron', trs([x, 0.55, z], [0.16, 1.1, 0.16]));
  for (let i = 0; i < 4; i++) add(box, 'stone', trs([-4.15 + i * 2.77, 4.7, -4.32], [0.42, 9.0, 0.36]));
  add(box, 'stone', trs([0, 7.9, -4.20], [10.6, 0.34, 0.55]));
  add(box, 'brass', trs([0, 5.3, -4.14], [2.6, 0.14, 0.16]));
  add(box, 'brass', trs([-1.25, 3.9, -4.14], [0.14, 2.9, 0.16]));
  add(box, 'brass', trs([1.25, 3.9, -4.14], [0.14, 2.9, 0.16]));
  for (const wx of [-2.85, 2.85]) {
    add(plane, 'moon', trs([wx, 5.5, -4.36], [1.8, 4.2, 1.0]));
    add(box, 'stone', trs([wx, 3.36, -4.22], [2.2, 0.24, 0.45]));
    add(box, 'brass', trs([wx, 5.5, -4.22], [0.10, 4.2, 0.12]));
    add(box, 'brass', trs([wx, 5.3, -4.22], [1.95, 0.10, 0.12]));
  }
  for (let s = 0; s < 3; s++) {
    const sy = 2.2 + s * 1.55;
    add(box, 'wood', trs([-4.55, sy, -1.6], [1.2, 0.12, 3.6]));
    add(box, 'wood', trs([4.55, sy, -1.6], [1.2, 0.12, 3.6]));
    add(cyl, 'brass', trs([-4.5, sy + 0.32, -1.1 - s * 0.8], [0.22, 0.55, 0.22]));
    add(sphere, 'iron', trs([4.5, sy + 0.25, -1.2 - s * 0.8], [0.24, 0.24, 0.24]));
  }
  return { draws, primitives: { box, plane, sphere, cyl }, ident, trs };
}

// ---------------------------------------------------------------------------
// Lighting (10 HDR lights from scene.blood showcase_lighting)
// ---------------------------------------------------------------------------
function lightArray(t, fade, lampPos) {
  const pulse = 0.92 + 0.08 * Math.sin(t * 2.2), sweep = 0.45 * Math.sin(t * 0.78);
  return [
    { kind: 1, pos: [0, 2.45, 0], dir: [0, -1, 0], color: [1, 0.68, 0.32], intensity: 19.0 * pulse * fade, range: 12.0, shadow: 0 },
    { kind: 2, pos: [0, 2.6, 0], dir: [Math.sin(sweep), -0.28, Math.cos(sweep)], color: [1, 0.72, 0.36], intensity: 9.0 * fade, range: 18.0, inner: 0.32, outer: 0.72 },
    { kind: 0, pos: [0, 0, 0], dir: [-0.22, -0.48, -0.85], color: [0.38, 0.62, 1.0], intensity: 1.10 * fade },
    { kind: 1, pos: [0, 6.2, -3.6], dir: [0, -1, 0], color: [0.32, 0.62, 1.0], intensity: 4.5 * fade, range: 11.0 },
    { kind: 1, pos: [-2.8, 2.4, 2.0], dir: [0, -1, 0], color: [1, 0.58, 0.28], intensity: 3.5 * fade, range: 8.0 },
    { kind: 1, pos: [0, 4.0, -3.4], dir: [0, -1, 0], color: [1, 0.58, 0.24], intensity: 4.0 * fade, range: 7.5 },
    { kind: 1, pos: lampPos, dir: [0, -1, 0], color: [1, 0.62, 0.22], intensity: 3.2 * fade, range: 5.5 },
    { kind: 1, pos: [1.8, 0.45, 1.6], dir: [0, -1, 0], color: [0.42, 0.52, 0.84], intensity: 1.8 * fade, range: 6.5 },
    { kind: 1, pos: [-3.5, 2.7, 2.2], dir: [0, -1, 0], color: [1, 0.80, 0.58], intensity: 5.0 * fade, range: 9.0 },
    { kind: 1, pos: [-3.6, 3.2, -2.1], dir: [0, -1, 0], color: [0.42, 0.66, 1.0], intensity: 3.0 * fade, range: 8.0 },
  ];
}
function packGlLights(lights, exposure, tonemap, sh9) {
  // std140 LightBlock: 16*4 vec4 + globals vec4 = 1040 bytes.
  const d = new Float32Array(PBR_LAYOUT.ubo_bytes / 4);
  for (let i = 0; i < lights.length; i++) {
    const L = lights[i], o = i * 4;
    const dir = norm3(L.dir);
    if (L.kind === 0) { d[o] = dir[0]; d[o + 1] = dir[1]; d[o + 2] = dir[2]; }
    else { d[o] = L.pos[0]; d[o + 1] = L.pos[1]; d[o + 2] = L.pos[2]; }
    d[o + 3] = L.range || 0;
    d[64 + o] = dir[0]; d[64 + o + 1] = dir[1]; d[64 + o + 2] = dir[2]; d[64 + o + 3] = L.kind;
    const k = L.kind === 2 ? 0.65 : 1.0;
    d[128 + o] = L.color[0] * L.intensity * k; d[128 + o + 1] = L.color[1] * L.intensity * k;
    d[128 + o + 2] = L.color[2] * L.intensity * k; d[128 + o + 3] = Math.cos(L.outer ?? 1.2);
    d[192 + o] = 1.0; d[192 + o + 1] = Math.cos(L.inner ?? 0.4);
    d[192 + o + 2] = L.shadow !== undefined ? L.shadow : -1;
    d[192 + o + 3] = 0;
  }
  d[256] = lights.length; d[257] = exposure; d[258] = tonemap; d[259] = 0;
  return d;
}
function packWgpuLights(lights) {
  const d = new Float32Array(260);
  d[0] = lights.length;
  for (let i = 0; i < lights.length; i++) {
    const L = lights[i], o = 4 + i * 16;
    d[o] = L.pos[0]; d[o + 1] = L.pos[1]; d[o + 2] = L.pos[2]; d[o + 3] = L.intensity;
    const dir = norm3(L.dir);
    d[o + 4] = dir[0]; d[o + 5] = dir[1]; d[o + 6] = dir[2]; d[o + 7] = L.range || 1e4;
    d[o + 8] = L.color[0]; d[o + 9] = L.color[1]; d[o + 10] = L.color[2]; d[o + 11] = L.kind;
    d[o + 12] = Math.cos(L.inner ?? 0.4); d[o + 13] = Math.cos(L.outer ?? 0.8);
    d[o + 14] = L.shadow ?? -1; d[o + 15] = L.shadow !== undefined ? 1 : 0;
  }
  return d;
}
function shadowViewProj() {
  const eye = [0.35 * 10, 0.85 * 10, 0.45 * 10];
  return mMul(mPerspective(Math.PI / 3, 1, 0.2, 20), mLookAt(eye, [0, 2, 0]));
}

// ---------------------------------------------------------------------------
// Frame state assembly
// ---------------------------------------------------------------------------
let film, lantern, keeper, materials, cubeFaces, sh9, brdf, baseDraws, prims, ident, trs;
let finalDraws = [];
let currentFrame = null;

async function initScene() {
  const [filmResp, lanternResp, keeperResp, ...shaderResps] = await Promise.all([
    fetch('/project/film.json'),
    fetch('/project/assets/fresnel_lantern.glb'),
    fetch('/project/assets/keeper.glb'),
    fetch('/shaders/wgsl_pbr_vs'),
    fetch('/shaders/wgsl_pbr_fs'),
    fetch('/shaders/wgsl_shadow_vs'),
    fetch('/shaders/glsl_pbr_vs'),
    fetch('/shaders/glsl_pbr_fs'),
    fetch('/shaders/glsl_post_vs'),
    fetch('/shaders/glsl_post_fs'),
  ]);
  film = await filmResp.json();
  lantern = await readGlb(new Uint8Array(await lanternResp.arrayBuffer()));
  keeper = await readGlb(new Uint8Array(await keeperResp.arrayBuffer()));
  // Use the production shader sources extracted verbatim from pbr.blood.
  glslSources = {
    vs: await shaderResps[3].text(), fs: await shaderResps[4].text(),
    post_vs: await shaderResps[5].text(), post_fs: await shaderResps[6].text(),
  };
  wgslSources = {
    vs: await shaderResps[0].text(), fs: await shaderResps[1].text(), shadow: await shaderResps[2].text(),
  };
  if (glslSources.vs.trim() !== GLSL_PBR_VS.trim() || glslSources.fs.trim() !== GLSL_PBR_FS.trim())
    throw new Error('GLSL_PBR descriptor mismatch vs gl-host-bench.js');
  materials = makeMaterials(film.seed, [lantern, keeper]);
  cubeFaces = roomCube(16, [0.025, 0.05, 0.11], [0.10, 0.055, 0.025]);
  sh9 = sh9FromCube(cubeFaces, 16);
  brdf = brdfLutData(16);
  const built = buildDrawList(film, lantern, keeper);
  finalDraws = built.draws; prims = built.primitives; ident = built.ident; trs = built.trs;
  baseDraws = finalDraws.length;
}
let glslSources = null, wgslSources = null;

function prepareFrame(job) {
  const t = job.time_s, w = job.width, h = job.height;
  const fade = (0.10 + 0.90 * ramp(0.0, 0.85, t)) * (1.0 - 0.92 * ramp(28.6, 30.0, t));
  const camera = cameraAt(t, w / h);
  const lampYaw = 0.48 + 0.14 * Math.sin(t * 1.3);
  const keeperModel = trs([-2.55, 0.04 + 0.02 * Math.abs(Math.sin(t * 2.6)), -0.75],
                          [1.26, 1.26, 1.26], 0, lampYaw);
  let lampPos = [-1.2, 1.7, 0.0];
  // Hand-lamp position derived from the deformed wick vertex (approximate in JS driver).
  const sk = evalSkin(keeper, t, 0.4);
  lampPos = [-2.55 + 0.55 * Math.cos(lampYaw), 1.72 + 0.02 * Math.abs(Math.sin(t * 2.6)) + 0.02 * Math.abs(Math.sin(t * 2.6)),
             -0.75 - 0.55 * Math.sin(lampYaw)];
  const lights = lightArray(t, fade, lampPos);
  for (let i = 0; i < lights.length; i++) {
    assertFinite('light.pos', lights[i].pos);
    assertFinite('light.dir', lights[i].dir);
    assertFinite('light.color', lights[i].color);
    if (!Number.isFinite(lights[i].intensity)) throw new Error('non-finite light intensity');
  }
  assertFinite('camera.eye', camera.eye);
  assertFinite('camera.viewProj', camera.viewProj);
  // Replace the base draw list with animated additions.
  const draws = finalDraws.slice(0, baseDraws);
  const add = (geo, matName, model, opts = {}) =>
    draws.push({ geo, matName, model, skin: opts.skin || null, skinned: !!opts.skinned,
                 morph: opts.morph || [0, 0, 0, 0], emissiveScale: opts.emissiveScale ?? 1 });
  // Fresnel lantern (imported glTF, rotating at 0.42 rad/s).
  const lanternModel = trs([0, 1.27, 0], [0.92, 0.92, 0.92], 0, t * 0.42);
  for (let p = 0; p < lantern.meshes.length; p++) {
    const prim = lantern.meshes[p].primitives[0];
    const mat = lantern.materials[prim.material];
    const imgIdx = mat.baseTex >= 0 ? mat.baseTex : -1;
    const matName = imgIdx >= 0 ? 'img' + imgIdx : 'brass';
    const g = {
      pos: prim.position, nrm: prim.normal, uv: prim.uv,
      idx: new Uint32Array(prim.indices), count: prim.count,
    };
    add(g, matName, lanternModel, { emissiveScale: matName === 'img3' ? 1.5 : 1 });
  }
  // Warm flame core + dust motes.
  add(prims.sphere, 'glow', trs([0, 2.45, 0], [0.22, 0.30, 0.22]));
  for (let d = 0; d < 20; d++) {
    const a = d * 2.3999632, rad = 0.8 + (d % 5) * 0.42, dy = 1.4 + (d % 7) * 0.62;
    const pa = a + t * 0.14;
    add(prims.sphere, 'glow', trs([rad * Math.cos(pa), dy + 0.10 * Math.sin(t * 0.7), rad * Math.sin(pa)],
                                  [0.018, 0.018, 0.018]));
  }
  // Animated gear.
  add(prims.box, 'brass', trs([1.45, 2.25, 0.35], [0.95, 0.18, 0.16], -t * 0.85));
  // Skinned keeper (imported glTF, KeeperWalk).
  const kp = keeper.meshes[0].primitives[0];
  const kMat = keeper.materials[kp.material];
  const kg = {
    pos: kp.position, nrm: kp.normal, uv: kp.uv,
    joints: kp.joints, weights: kp.weights,
    idx: new Uint32Array(kp.indices), count: kp.count,
    targets: kp.targets,
  };
  const morphW = sk.morph[0];
  for (let i = 0; i < kg.pos.length; i++) kg.pos[i] += (kp.targets[0]?.position?.[i] || 0) * morphW;
  assertFinite('skin.palette', sk.palette);
  assertFinite('keeper.model', keeperModel);
  add(kg, 'img' + (kMat.baseTex ?? 0), keeperModel, { skinned: true, skin: sk.palette, morph: sk.morph });
  return { job, t, fade, camera, lights, draws, sk, lampPos };
}

// ---------------------------------------------------------------------------
// WebGL2 renderer (real L8a GLSL PBR host)
// ---------------------------------------------------------------------------
function createGLRenderer(w, h) {
  const host = createGlHost(canvas, () => ({ blood_alloc: () => 0 }));
  if (!host) throw new Error('no WebGL2 context');
  installPbr(host);
  const gl = canvas.getContext('webgl2');
  if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('EXT_color_buffer_float missing');
  const timer = attachGpuTimer(gl);
  host.setMemory({ buffer: new ArrayBuffer(65536) });
  const session = host.gl_create_session(w, h);
  const s = host.bench().S(session);
  const target = host.gl_create_hdr_target(session, 1, w, h);
  const prog = s.progs[host.gl_pbr_program(session) - 1];
  const U = n => gl.getUniformLocation(prog, n);
  const shadowProg = s.progs[host.gl_pbr_shadow_program(session) - 1];
  const postProg = host.bench().cp(glslSources.post_vs, glslSources.post_fs);
  const PU = n => gl.getUniformLocation(postProg, n);
  const postVao = gl.createVertexArray();
  const postVbo = gl.createBuffer();
  gl.bindVertexArray(postVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, postVbo);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
    -1,-1,0, 0,0,  3,-1,0, 2,0,  -1,3,0, 0,2,
  ]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
  gl.enableVertexAttribArray(7); gl.vertexAttribPointer(7, 2, gl.FLOAT, false, 20, 12);
  gl.bindVertexArray(null);
  const hdrTarget = s.hdrTargets[target - 1];
  const bw = Math.max(1, hdrTarget.w >> 1), bh = Math.max(1, hdrTarget.h >> 1);
  const bloomTex = [0, 1].map(() => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, bw, bh, 0, gl.RGBA, gl.HALF_FLOAT, null);
    return t;
  });
  const bloomFbo = bloomTex.map(t => {
    const f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return f;
  });
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const postPass = (fbo, w, h, src, bloom, ex, tm, bs, mode, dx, dy) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(postProg);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, src);
    gl.uniform1i(PU('hdr_tex'), 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, bloom);
    gl.uniform1i(PU('bloom_tex'), 1);
    gl.uniform4f(PU('post_params'), ex, tm, bs, mode);
    gl.uniform2f(PU('post_dir'), dx, dy);
    gl.uniform1f(PU('post_fxaa'), 0);
    gl.bindVertexArray(postVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  // Textures
  const tex2d = (data, nearest = false) => {
    const sz = Math.max(1, Math.round(Math.sqrt(data.length / 4)));
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, nearest ? gl.NEAREST : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, nearest ? gl.NEAREST : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, sz, sz, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    return t;
  };
  const mapTextures = {};
  for (const [name, m] of Object.entries(materials)) {
    mapTextures[name] = {
      base: tex2d(m.base), norm: tex2d(m.norm),
      orm: tex2d(m.orm), em: tex2d(m.em),
      ao: tex2d(m.ao), alpha: tex2d(m.alpha),
    };
  }
  // IBL cube with 6 mip levels (mip 5 = diffuse-convolved room radiance).
  const iblCube = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_CUBE_MAP, iblCube);
  for (let face = 0; face < 6; face++)
    gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + face, 0, gl.RGBA8, 16, 16, 0,
                  gl.RGBA, gl.UNSIGNED_BYTE, cubeFaces[face]);
  gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
  gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
  const brdfTex = tex2d(brdf, false);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  // Shadow depth target (1024^2), 4 cascades share the single key light view.
  const SH = 1024;
  const depthTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, depthTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, SH, SH, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const shadowFbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depthTex, 0);
  gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
    throw new Error('shadow FBO incomplete: ' + gl.checkFramebufferStatus(gl.FRAMEBUFFER));
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  // UBO
  const lightUbo = gl.createBuffer();
  gl.bindBuffer(gl.UNIFORM_BUFFER, lightUbo);
  gl.bufferData(gl.UNIFORM_BUFFER, PBR_LAYOUT.ubo_bytes, gl.DYNAMIC_DRAW);
  const bi = gl.getUniformBlockIndex(prog, 'LightBlock');
  gl.uniformBlockBinding(prog, bi, PBR_LAYOUT.ubo_binding);
  gl.bindBufferBase(gl.UNIFORM_BUFFER, PBR_LAYOUT.ubo_binding, lightUbo);
  // Mesh cache (keyed by geometry object identity)
  const meshCache = new Map();
  const meshIds = new WeakMap();
  let nextMeshId = 1;
  const getMesh = (g, skinned) => {
    if (!meshIds.has(g)) meshIds.set(g, nextMeshId++);
    const key = meshIds.get(g) + ':' + (skinned ? 1 : 0);
    if (meshCache.has(key)) return meshCache.get(key);
    const packed = packGL48(g, skinned ? g.joints : null, skinned ? g.weights : null);
    gl.bindVertexArray(null); // never mutate the previous draw's VAO element binding
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, packed.verts, gl.STATIC_DRAW);
    const ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, packed.idx, gl.STATIC_DRAW);
    let skinVbo = null;
    if (packed.skin) {
      skinVbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, skinVbo);
      gl.bufferData(gl.ARRAY_BUFFER, packed.skin, gl.STATIC_DRAW);
    }
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    const st = 48, A = PBR_LAYOUT.attrib;
    gl.enableVertexAttribArray(A.position); gl.vertexAttribPointer(A.position, 3, gl.FLOAT, false, st, 0);
    gl.enableVertexAttribArray(A.normal); gl.vertexAttribPointer(A.normal, 3, gl.FLOAT, false, st, 12);
    gl.enableVertexAttribArray(A.uv); gl.vertexAttribPointer(A.uv, 2, gl.FLOAT, false, st, 24);
    gl.enableVertexAttribArray(A.tangent); gl.vertexAttribPointer(A.tangent, 4, gl.FLOAT, false, st, 32);
    if (skinVbo) {
      gl.bindBuffer(gl.ARRAY_BUFFER, skinVbo);
      gl.enableVertexAttribArray(A.joints); gl.vertexAttribIPointer(A.joints, 4, gl.UNSIGNED_BYTE, 24, 0);
      gl.enableVertexAttribArray(A.weights); gl.vertexAttribPointer(A.weights, 4, gl.FLOAT, false, 24, 8);
    } else {
      gl.disableVertexAttribArray(A.joints); gl.disableVertexAttribArray(A.weights);
      gl.vertexAttribI4ui(A.joints, 0, 0, 0, 0); gl.vertexAttrib4f(A.weights, 1, 0, 0, 0);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    if (gl.getBufferParameter(gl.ELEMENT_ARRAY_BUFFER, gl.BUFFER_SIZE) !== packed.idx.byteLength)
      throw new Error('ibo size mismatch ' + gl.getBufferParameter(gl.ELEMENT_ARRAY_BUFFER, gl.BUFFER_SIZE) + ' vs ' + packed.idx.byteLength + ' key=' + key);
    gl.bindVertexArray(null);
    const out = { vao, idx: packed.idx.length, skinVbo, vbo, ibo };
    meshCache.set(key, out);
    return out;
  };
  const bindTex = (name, unit, tex, target = gl.TEXTURE_2D) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(target, tex);
    gl.uniform1i(U(name), unit);
  };
  const adapter = (() => {
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    return dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  })();

  return {
    adapter, timer,
    render(state) {
      const { camera, lights, draws, fade, job } = state;
      const exposure = 0.58 * fade;
      const smvp = shadowViewProj();
      // Avoid texture/feedback loop with the shadow depth attachment.
      for (let u = 0; u < 16; u++) {
        gl.activeTexture(gl.TEXTURE0 + u);
        gl.bindTexture(gl.TEXTURE_2D, null);
      }
      gl.bindTexture(gl.TEXTURE_CUBE_MAP, null);
      gl.activeTexture(gl.TEXTURE0);
      const errs = [];
      const checkErr = (stage) => {
        const e = gl.getError();
        if (e !== gl.NO_ERROR && errs.length < 8) errs.push(stage + ':gl=' + e);
      };
      // Shadow depth pass
      gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFbo);
      checkErr('shadow:bindfbo');
      gl.viewport(0, 0, SH, SH);
      gl.colorMask(false, false, false, false);
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
      gl.disable(gl.CULL_FACE);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      checkErr('shadow:clear');
      gl.useProgram(shadowProg);
      checkErr('shadow:useprog');
      gl.uniformMatrix4fv(gl.getUniformLocation(shadowProg, 'view_proj'), false, smvp);
      gl.uniformMatrix4fv(gl.getUniformLocation(shadowProg, 'model'), false, ident);
      gl.uniform1i(gl.getUniformLocation(shadowProg, 'pbr_flags'), 0);
      for (const d of draws) {
        const mesh = getMesh(d.geo, d.skinned);
        gl.bindVertexArray(mesh.vao);
        gl.uniformMatrix4fv(gl.getUniformLocation(shadowProg, 'model'), false, d.model);
        gl.uniform1i(gl.getUniformLocation(shadowProg, 'pbr_flags'), d.skinned ? 2 : 0);
        if (d.skinned) gl.uniformMatrix4fv(gl.getUniformLocation(shadowProg, 'bones[0]'), false, d.skin);
        gl.drawElements(gl.TRIANGLES, mesh.idx, gl.UNSIGNED_INT, 0);
        if (gl.getError() !== gl.NO_ERROR && errs.length === 0) {
          errs.push('shadow:draw ' + d.matName + ' idx=' + mesh.idx
            + ' iboSize=' + gl.getBufferParameter(gl.ELEMENT_ARRAY_BUFFER, gl.BUFFER_SIZE)
            + ' meshIboSize=' + gl.getBufferParameter(gl.ELEMENT_ARRAY_BUFFER, gl.BUFFER_SIZE)
            + ' vaoOk=' + (gl.getParameter(gl.VERTEX_ARRAY_BINDING) === mesh.vao));
        }
      }
      checkErr('shadow');
      gl.colorMask(true, true, true, true);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);

      // HDR PBR pass
      timer.begin();
      host.gl_begin_hdr_frame(session, target, 0.006 * fade, 0.009 * fade, 0.018 * fade, 1);
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
      gl.disable(gl.CULL_FACE);
      gl.useProgram(prog);
      const ubo = packGlLights(lights, exposure, 2, sh9);
      // Use the real host hook so its internal current-program cache stays in
      // sync before gl_end_hdr_frame switches to the post program.
      host.bench().V(0, ubo.byteLength).set(new Uint8Array(ubo.buffer));
      host.gl_bind_lights(session, host.gl_pbr_program(session), 0, ubo.byteLength);
      gl.uniformMatrix4fv(U('view_proj'), false, camera.viewProj);
      gl.uniformMatrix4fv(U('model'), false, ident);
      gl.uniform3fv(U('camera_pos'), camera.eye);
      gl.uniform1f(U('ibl_intensity'), 0.85);
      for (let c = 0; c < 4; c++) {
        gl.uniformMatrix4fv(gl.getUniformLocation(prog, 'light_view_proj[' + c + ']'), false, smvp);
        bindTex('shadow_maps[' + c + ']', PBR_LAYOUT.unit.shadow + c, depthTex);
      }
      gl.uniform3fv(U('sh_coeffs[0]'), sh9);
      bindTex('ibl_cube', PBR_LAYOUT.unit.ibl, iblCube, gl.TEXTURE_CUBE_MAP);
      bindTex('brdf_lut', PBR_LAYOUT.unit.brdf, brdfTex);
      bindTex('transmission_sampler', PBR_LAYOUT.unit.morph + 1, mapTextures.white.base);
      gl.uniform2f(U('transmission_size'), job.width, job.height);
      gl.uniform4f(U('uv_params'), 1, 1, 0, 0);
      gl.uniform4f(U('shadow_params'), 0.006, 0, 1.0, 0);
      gl.uniform3f(U('pbr_attenuation_color'), 1, 1, 1);
      gl.uniform1f(U('pbr_attenuation_distance'), 1e9);
      gl.uniform3f(U('pbr_model_scale'), 1, 1, 1);
      for (const d of draws) {
        const mesh = getMesh(d.geo, d.skinned);
        const m = materials[d.matName] || materials.white, tx = mapTextures[d.matName] || mapTextures.white;
        gl.bindVertexArray(mesh.vao);
        gl.uniformMatrix4fv(U('model'), false, d.model);
        gl.uniform1i(U('pbr_flags'), d.skinned ? 2 : 0);
        if (d.skinned) {
          gl.uniformMatrix4fv(U('bones[0]'), false, d.skin);
          gl.uniform1fv(U('morph_weights[0]'), new Float32Array(d.morph));
        }
        gl.uniform4f(U('pbr_base_factor'), 1, 1, 1, 1);
        gl.uniform4f(U('pbr_emissive'), ...(m.emissive || [0, 0, 0]), d.emissiveScale);
        gl.uniform4f(U('pbr_params'), m.metallic ?? 0, m.roughness ?? 1, 1, 1);
        gl.uniform4f(U('pbr_physical'), 0, 0, 0, 0);
        gl.uniform4f(U('pbr_physical2'), 0, 1.5, 0, 0);
        gl.uniform3f(U('pbr_sheen_color'), 0, 0, 0);
        gl.uniform1i(U('map_mask'), 1 | 2 | 4 | 8 | 16 | 32);
        bindTex('base_map', PBR_LAYOUT.unit.base, tx.base);
        bindTex('normal_map', PBR_LAYOUT.unit.normal, tx.norm);
        bindTex('orm_map', PBR_LAYOUT.unit.orm, tx.orm);
        bindTex('emissive_map', PBR_LAYOUT.unit.emissive, tx.em);
        bindTex('ao_map', PBR_LAYOUT.unit.ao, tx.ao);
        bindTex('alpha_map', PBR_LAYOUT.unit.alpha, tx.alpha);
        gl.drawElements(gl.TRIANGLES, mesh.idx, gl.UNSIGNED_INT, 0);
        checkErr('pbr:draw ' + d.matName + ' ' + mesh.idx + ' verts=' + d.geo.count + ' pos=' + d.geo.pos.length);
      }
      checkErr('pbr');
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
      gl.depthMask(false);
      const dummy = mapTextures.white.base;
      postPass(bloomFbo[0], bw, bh, hdrTarget.col, dummy, 1, 2, 0.28, 0, 0, 0);
      checkErr('post0');
      postPass(bloomFbo[1], bw, bh, bloomTex[0], dummy, 1, 2, 0.28, 1, 1 / bw, 0);
      checkErr('post1');
      postPass(bloomFbo[0], bw, bh, bloomTex[1], dummy, 1, 2, 0.28, 1, 0, 1 / bh);
      checkErr('post2');
      postPass(null, job.width, job.height, hdrTarget.col, bloomTex[0], POST_EXPOSURE, 2, 0.28, 2, 0, 0);
      checkErr('post3');
      timer.end();
      const gpuMs = timer.collect();
      const rawBottom = new Uint8Array(job.width * job.height * 4);
      gl.readPixels(0, 0, job.width, job.height, gl.RGBA, gl.UNSIGNED_BYTE, rawBottom);
      const raw = new Uint8Array(rawBottom.length);
      const stride = job.width * 4;
      for (let y = 0; y < job.height; y++)
        raw.set(rawBottom.subarray((job.height - 1 - y) * stride, (job.height - y) * stride), y * stride);
      return {
        raw, gpu_ms: gpuMs, adapter,
        gpu_error: errs.length ? errs.join(' | ') : null,
      };
    },
    destroy() { host.gl_destroy_session(session); },
  };
}

// ---------------------------------------------------------------------------
// WebGPU renderer (real L8b WGSL PBR host)
// ---------------------------------------------------------------------------
async function createWgpuRenderer(w, h) {
  const host = await createWgpuHost(canvas, { timestamp: false });
  if (!host.ready) throw new Error(host.error || 'WebGPU adapter unavailable');
  const readback = new Uint8Array(w * h * 4);
  host.setMemory({ buffer: readback.buffer });
  const device = host.device;
  const session = host.wgpu_create_session(w, h);
  const s = host.sessions[session - 1];
  const pbrPipe = await host.wgpu_pbr_pipeline(session, 1, wgslSources.vs, wgslSources.fs, 104, 1);
  if (!pbrPipe) throw new Error(host.error || 'wgpu_pbr_pipeline failed');
  if (!host.wgpu_pbr_bind_groups(session, {})) throw new Error('pbr bind groups failed: ' + (host.error || s.lastError || 'unknown'));
  const shadowPipe = await host.wgpu_pbr_shadow_pipeline(session, 1, wgslSources.shadow);
  if (!shadowPipe) throw new Error(host.error || 'wgpu_pbr_shadow_pipeline failed');
  const G = s.pbrGroups;
  // IBL cubemap with 6 mip levels (box-filtered room cube)
  const C = 32;
  const cubeTex = device.createTexture({
    size: [C, C, 6], format: 'rgba16float', mipLevelCount: 6,
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  let faces = roomCube(C, [0.025, 0.05, 0.11], [0.10, 0.055, 0.025]).map(f => {
    const out = new Float32Array(C * C * 4);
    for (let i = 0; i < C * C; i++) for (let c = 0; c < 3; c++) out[i * 4 + c] = f[i * 4 + c] / 255;
    return out;
  });
  let sz = C;
  for (let level = 0; level < 6; level++) {
    for (let face = 0; face < 6; face++) {
      device.queue.writeTexture({ texture: cubeTex, origin: [0, 0, face], mipLevel: level },
        faces[face], { bytesPerRow: sz * 16 }, [sz, sz]);
    }
    if (level < 5) {
      const N = sz >> 1, next = [];
      for (let face = 0; face < 6; face++) {
        const src = faces[face], out = new Float32Array(N * N * 4);
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) for (let c = 0; c < 4; c++) {
          const a = (y * 2 * sz + x * 2) * 4 + c, b = a + 4, d = a + sz * 4, e = d + 4;
          out[(y * N + x) * 4 + c] = (src[a] + src[b] + src[d] + src[e]) * 0.25;
        }
        next.push(out);
      }
      faces = next;
      sz = N;
    }
  }
  const brdfTex = device.createTexture({
    size: [16, 16], format: 'rgba16float',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  const brdfF = new Float32Array(16 * 16 * 4);
  for (let i = 0; i < 16 * 16; i++) for (let c = 0; c < 3; c++) brdfF[i * 4 + c] = brdf[i * 4 + c] / 255;
  device.queue.writeTexture({ texture: brdfTex }, brdfF, { bytesPerRow: 16 * 16 }, [16, 16]);
  const samp = device.createSampler({ magFilter: 'linear', minFilter: 'linear',
    addressModeU: 'repeat', addressModeV: 'repeat' });
  const csamp = device.createSampler({ compare: 'less', magFilter: 'linear', minFilter: 'linear' });
  const esamp = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  const P = s.pipelines[pbrPipe - 1];
  const mapTextures = {};
  for (const [name, m] of Object.entries(materials)) {
    const mk = (data) => {
      const sz = Math.round(Math.sqrt(data.length / 4));
      const t = device.createTexture({ size: [sz, sz], format: 'rgba8unorm',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
      device.queue.writeTexture({ texture: t }, data, { bytesPerRow: sz * 4 }, [sz, sz]);
      return t.createView();
    };
    mapTextures[name] = [mk(m.base), mk(m.norm), mk(m.orm), mk(m.em), mk(m.ao), mk(m.alpha)];
  }
  const makeG1 = (name) => device.createBindGroup({
    layout: P.getBindGroupLayout(1),
    entries: [
      ...mapTextures[name].map((v, i) => ({ binding: i, resource: v })),
      { binding: 6, resource: samp },
    ],
  });
  const materialBG = {};
  for (const name of Object.keys(materials)) materialBG[name] = makeG1(name);
  const g2 = device.createBindGroup({ layout: P.getBindGroupLayout(2), entries: [
    { binding: 0, resource: cubeTex.createView({ dimension: 'cube' }) },
    { binding: 1, resource: brdfTex.createView() },
    { binding: 2, resource: s.shadow.createView({ dimension: '2d-array' }) },
    { binding: 3, resource: csamp },
    { binding: 4, resource: esamp },
  ] });
  // Separate skin/morph groups: static geometry must never be transformed by
  // the guardian's joint palette (morph.params.x == 0 disables skinning).
  // Buffers live here so wgpu-host.js stays byte-for-byte unchanged (24518 B).
  const skinBuf = device.createBuffer({ size: 4096, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const morphStatic = device.createBuffer({ size: 80, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const morphSkinned = device.createBuffer({ size: 80, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const delta = device.createBuffer({ size: 48, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  s.buffers.push(skinBuf, morphStatic, morphSkinned, delta);
  const makeG3 = (morphBuf) => device.createBindGroup({ layout: P.getBindGroupLayout(3), entries: [
    { binding: 0, resource: { buffer: skinBuf } },
    { binding: 1, resource: { buffer: morphBuf } },
    { binding: 2, resource: { buffer: delta } },
  ] });
  const g3Static = makeG3(morphStatic), g3Skinned = makeG3(morphSkinned);
  const adapter = (() => { const i = host.adapter.info || {}; return [i.vendor, i.architecture, i.description].filter(Boolean).join(' ') || 'WebGPU adapter'; })();
  // Buffer cache (keyed by geometry object identity)
  const meshCache = new Map();
  const meshIds = new WeakMap();
  let nextMeshId = 1;
  const getMesh = (g, skinned) => {
    if (!meshIds.has(g)) meshIds.set(g, nextMeshId++);
    const key = meshIds.get(g) + ':' + (skinned ? 1 : 0);
    if (meshCache.has(key)) return meshCache.get(key);
    const packed = packWgpu104(g, skinned ? g.joints : null, skinned ? g.weights : null);
    const vb = device.createBuffer({ size: Math.max(4, packed.verts.byteLength),
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(vb, 0, packed.verts);
    const ib = device.createBuffer({ size: Math.max(4, packed.idx.byteLength),
      usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(ib, 0, packed.idx);
    const inst = device.createBuffer({ size: 96 * 4,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    s.buffers.push(vb, ib, inst);
    const out = { vb, ib, inst, idx: packed.idx.length };
    meshCache.set(key, out);
    return out;
  };
  return {
    adapter, host, session, s, G,
    render(state) {
      if (host.error) throw new Error('WebGPU device error: ' + host.error);
      const { camera, lights, draws, fade, job, sk } = state;
      const viewProj = camera.viewProj;
      const shData = new Float32Array(76);
      const smvp = shadowViewProj();
      for (let c = 0; c < 4; c++) shData.set(smvp, c * 16);
      shData.set([12, 35, 80, 120, 0.0005, 0.02, 1, 1, 1, 4, 1 / 1024, 1 / 1024], 64);
      device.queue.writeBuffer(G.shadow, 0, shData);
      const frameData = new Float32Array(56);
      frameData.set(viewProj, 0); frameData.set(camera.view, 16);
      frameData.set(m4id(), 32);
      frameData.set([camera.eye[0], camera.eye[1], camera.eye[2], 0], 48);
      frameData.set([1, 0.58 * fade, 0, 0], 52);
      device.queue.writeBuffer(G.frame, 0, frameData);
      device.queue.writeBuffer(G.lights, 0, packWgpuLights(lights));
      const envData = new Float32Array(44);
      envData.set(sh9, 0);
      envData.set([0.008 * fade, 0.012 * fade, 0.024 * fade, 1], 36);
      envData.set([0.85, 2.0, 1.0, 1], 40);
      device.queue.writeBuffer(G.env, 0, envData);
      const morphData = new Float32Array(20);
      morphData[0] = sk.morph[0];
      morphData[16] = sk.jointCount; morphData[17] = 0;
      morphData[18] = draws.find(d => d.skinned)?.geo.count || 0;
      device.queue.writeBuffer(morphSkinned, 0, morphData);
      device.queue.writeBuffer(skinBuf, 0, sk.palette);
      G.g2 = g2;
      host.wgpu_begin_frame(session, 0.006 * fade, 0.009 * fade, 0.018 * fade, 1);
      host.wgpu_post_params(session, WGPU_EXPOSURE, 2, 0.15, 2);
      for (const d of draws) {
        const mesh = getMesh(d.geo, d.skinned);
        const m = materials[d.matName] || materials.white;
        const inst = new Float32Array(24);
        inst.set(d.model, 0);
        inst.set([0, 0.005, m.roughness ?? 0.5, m.metallic ?? 0], 16);
        inst.set([1, 1, 1, 1], 20);
        device.queue.writeBuffer(mesh.inst, 0, inst);
        G.g1 = materialBG[d.matName] || materialBG.white;
        G.g3 = d.skinned ? g3Skinned : g3Static;
        const vbh = s.buffers.indexOf(mesh.vb) + 1, ibh = s.buffers.indexOf(mesh.ib) + 1;
        if (!s.pipelines[pbrPipe - 1] || !s.buffers[vbh - 1] || !s.buffers[ibh - 1])
          throw new Error('wgpu bind invalid: pipe=' + pbrPipe + ' vb=' + vbh + ' ib=' + ibh);
        host.wgpu_bind(session, pbrPipe, vbh, ibh, s.buffers.indexOf(mesh.inst) + 1, 0);
        host.wgpu_draw(session, mesh.idx, 0, 1);
      }
      host.wgpu_begin_readback(session);
      host.wgpu_end_frame(session);
      return { async finish() {
        await host.wgpu_sync(session);
        await host.wgpu_readback_ready(session);
        // Read the mapped RGBA16F texture directly with proper row stride
        // (bytesPerRow is padded to 256 B, e.g. 8704 for width 1080).
        const src = new Uint8Array(s.readbackBuf.getMappedRange());
        const hf = (bits) => {
          const e = (bits >>> 10) & 31, m = bits & 1023;
          return e === 0 ? Math.pow(2, -14) * (m / 1024)
               : e === 31 ? 1 : Math.pow(2, e - 15) * (1 + m / 1024);
        };
        const dv = new DataView(src.buffer, src.byteOffset, src.byteLength);
        const row = s.bytesPerRow >> 1; // half-elements per row
        const W = job.width, H = job.height;
        const tl = Math.min(1, hf(dv.getUint16(0, true)));
        const cr = Math.round(tl * 255);
        let lit = 0;
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
          const so = (y * row + x * 4) * 2, o = (y * W + x) * 4;
          for (let c = 0; c < 3; c++)
            readback[o + c] = Math.round(Math.min(1, hf(dv.getUint16(so + c * 2, true))) * 255);
          readback[o + 3] = 255;
          if (Math.max(Math.abs(readback[o] - cr),
                       Math.abs(readback[o + 1] - cr),
                       Math.abs(readback[o + 2] - cr)) > 24) lit++;
        }
        s.readbackBuf.unmap();
        s.readbackReady = false; s.readbackPending = false;
        const rep = host.wgpu_report(session);
        return { raw: readback, lit, gpu_ms: rep.gpu_ms, adapter,
                 gpu_error: rep.gpu_error };
      } };
    },
    destroy() { host.wgpu_destroy_session(session); },
  };
}

// ---------------------------------------------------------------------------
// Overlay text (Canvas2D approximation of film.json overlays)
// ---------------------------------------------------------------------------
function drawOverlays(raw, w, h, t) {
  const active = (film.overlays || []).filter(o =>
    (o.start_s === undefined || t >= o.start_s) && (o.end_s === undefined || t <= o.end_s) && o.text);
  if (!active.length) return raw;
  const oc = document.createElement('canvas');
  oc.width = w; oc.height = h;
  const ctx = oc.getContext('2d', { willReadFrequently: true });
  const img = new ImageData(new Uint8ClampedArray(raw), w, h);
  ctx.putImageData(img, 0, 0);
  for (const o of active) {
    const c = o.color || [1, 1, 1, 1];
    ctx.fillStyle = `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${c[3] ?? 1})`;
    const px = Math.max(8, Math.round(9 * (o.scale || 1)));
    ctx.font = `bold ${px}px monospace`;
    ctx.textBaseline = 'top';
    ctx.fillText(o.text, o.x || 0, o.y || 0);
  }
  return new Uint8Array(ctx.getImageData(0, 0, w, h).data.buffer);
}

// ---------------------------------------------------------------------------
// Deterministic frame loop / HTTP result protocol
// ---------------------------------------------------------------------------
async function main() {
  await initScene();
  let renderer = null, curW = 0, curH = 0;
  let error = null;
  try {
    renderer = BACKEND === 'webgpu'
      ? await createWgpuRenderer(1080, 1920)
      : createGLRenderer(1080, 1920);
    curW = 1080; curH = 1920;
  } catch (e) {
    error = String(e && e.stack || e);
  }
  const reportError = async (job, err) => {
    const stats = {
      frame_index: job.index, time_s: job.time_s, width: job.width, height: job.height,
      backend: BACKEND, seed: job.seed, adapter: error || 'unavailable',
      gpu_error: String(err), lit_pixels: 0, gpu_ms: null,
    };
    try {
      await abortFetch(`/result?token=${TOKEN}&index=${job.index}&phase=meta`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stats }),
      }, 10000);
    } catch (e) {
      signalFatal('harness error report failed: ' + e.message);
    }
  };
  for (;;) {
    const nr = await abortFetch(`/next?token=${TOKEN}`, {}, 25000);
    if (!nr.ok) break;
    const job = await nr.json();
    if (job.done) break;
    if (job.retry) continue;
    currentJob = job;
    if (contextLost) { await reportError(job, contextLost); signalFatal(contextLost); break; }
    if (error) { await reportError(job, error); continue; }
    try {
      if (job.width !== curW || job.height !== curH) {
        renderer.destroy();
        renderer = BACKEND === 'webgpu'
          ? await createWgpuRenderer(job.width, job.height)
          : createGLRenderer(job.width, job.height);
        curW = job.width; curH = job.height;
      }
      const state = prepareFrame(job);
      let out = renderer.render(state);
      if (out.finish) out = await out.finish();
      let raw = drawOverlays(out.raw, job.width, job.height, job.time_s);
      let lit = 0;
      for (let i = 0; i < raw.length; i += 4)
        if (Math.max(raw[i], raw[i + 1], raw[i + 2]) > 8) lit++;
      const stats = {
        frame_index: job.index, time_s: job.time_s, width: job.width, height: job.height,
        pixel_blake3: blake3Hex(raw), backend: BACKEND, seed: job.seed, adapter: renderer.adapter,
        gpu_error: out.gpu_error, lit_pixels: lit,
        gpu_ms: out.gpu_ms === null || out.gpu_ms === undefined ? null : Math.round(out.gpu_ms * 1000) / 1000,
      };
      // PNG via Canvas2D (no external encoder dependency).
      const oc = document.createElement('canvas');
      oc.width = job.width; oc.height = job.height;
      oc.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(raw), job.width, job.height), 0, 0);
      const pngB64 = oc.toDataURL('image/png').split(',')[1];
      const r1 = await abortFetch(`/result?token=${TOKEN}&index=${job.index}&phase=meta`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stats, png_b64: pngB64 }),
      }, 20000);
      if (!r1.ok) throw new Error('meta upload failed ' + r1.status);
      const r2 = await abortFetch(`/result?token=${TOKEN}&index=${job.index}&phase=raw`, {
        method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: raw,
      }, 20000);
      if (!r2.ok) throw new Error('raw upload failed ' + r2.status);
      currentJob = null;
    } catch (e) {
      const msg = String(e && e.stack || e);
      await reportError(job, msg);
      if (/upload failed|harness fetch timeout|context lost/.test(msg)) signalFatal(msg);
    }
  }
  if (renderer) renderer.destroy();
  abortFetch('/bye?token=' + TOKEN, {}, 5000).catch(() => {});
}

main().catch(e => {
  document.title = 'HARNESS_ERROR ' + String(e && e.stack || e);
  fetch('/bye?token=' + TOKEN + '&error=' + encodeURIComponent(String(e))).catch(() => {});
});
