// Deterministic GPU harness for films/showcase ("Materia y luz").
// Mirrors films/showcase/scene.blood + film.json (1080x1920, 30 s, 900 frames):
//   DamagedHelmet.glb (PBR JPEG 2048^2), Fox.glb (skinned, Walk),
//   studio_small_09_1k.hdr (RGBE -> cube32 -> SH9 + GGX mips), 5-shot camera,
//   3-point lighting + ember, pedestal, single ACES, film.json overlays.
// Production shaders: GLSL_PBR_* (gl-host-bench.js) and WGSL_PBR_* (pbr_wgsl.blood).
// No external JS dependencies; every value is a pure function of (frame, seed).

import { createGlHost } from './gl-host.js';
import { installPbr, attachGpuTimer, PBR_LAYOUT, GLSL_PBR_VS, GLSL_PBR_FS }
  from './gl-host-bench.js';
import { SHOWCASE_GLSL_PBR_FS, SHOWCASE_WGSL_PBR_FS, SHOWCASE_POST_GLSL, SHOWCASE_POST_WGSL,
         SHOWCASE_PBR_VS_NORMAL_FIX, SHOWCASE_WGSL_PBR_VS_FIX }
  from './showcase-shaders.js';
import { createWgpuHost } from './wgpu-host.js';

import { drawSdfText } from './sdf-font.js';
import { SHOWCASE_IBL_B64 } from './showcase-ibl.js';
import { SHOWCASE_DECAL_B64 } from './showcase-decal.js';
import { SHOWCASE_SDEC_B64 } from './showcase-sdec.js';

// Exact CPU IBL blob from serialize_ibl (SH9, 3 GGX mips, 16x16 BRDF LUT).
function decodeShowcaseIbl() {
  const bin = atob(SHOWCASE_IBL_B64), u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const dv = new DataView(u8.buffer);
  const u64 = (p) => dv.getUint32(p, true) + dv.getUint32(p + 4, true) * 4294967296;
  let o = 0;
  if (u64(o) !== 27) throw new Error('bad IBL SH9');
  o += 8;
  const sh = new Float32Array(27);
  for (let i = 0; i < 27; i++) { sh[i] = dv.getFloat32(o, true); o += 4; }
  const nm = u64(o); o += 8;
  const mips = [];
  for (let m = 0; m < nm; m++) {
    const size = dv.getUint32(o, true); o += 4;
    const len = u64(o); o += 8;
    const faces = Array.from({ length: 6 }, () => new Float32Array(size * size * 4));
    const per = size * size * 4;
    for (let i = 0; i < len; i++) {
      faces[Math.floor(i / per)][i % per] = dv.getFloat32(o, true); o += 4;
    }
    mips.push({ size, faces: faces.map(floatRgbaToHalf) });
  }
  const lutSize = dv.getUint32(o, true); o += 4;
  const lutLen = u64(o); o += 8;
  const lutRg = new Float32Array(lutLen);
  for (let i = 0; i < lutLen; i++) { lutRg[i] = dv.getFloat32(o, true); o += 4; }
  const lut = new Float32Array(lutSize * lutSize * 4);
  for (let i = 0; i < lutSize * lutSize; i++) {
    lut[i * 4] = lutRg[i * 2]; lut[i * 4 + 1] = lutRg[i * 2 + 1]; lut[i * 4 + 3] = 1;
  }
  return { sh, mips, lut };
}

const SDEC = (() => {
  const bin = atob(SHOWCASE_SDEC_B64);
  const dv = new DataView(new ArrayBuffer(1024));
  for (let i = 0; i < 1024; i++) dv.setUint8(i, bin.charCodeAt(i));
  const out = new Float32Array(256);
  for (let i = 0; i < 256; i++) out[i] = dv.getFloat32(i * 4, true);
  return out;
})();
const f32 = Math.fround;
const sencExact = (x) => {
  const v = x < 0 ? 0 : x > 1 ? 1 : f32(x);
  return v <= 0.0031308 ? f32(12.92 * v)
    : f32(f32(1.055 * f32(Math.exp(0.4166666666666667 * Math.log(v)))) - 0.055);
};
function applyCpuExtraSrgb(raw) {
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      const q = raw[i + c];
      const e2 = sencExact(sencExact(SDEC[q]));
      out[i + c] = Math.floor(Math.min(1, Math.max(0, e2)) * 255 + 0.5);
    }
    out[i + 3] = raw[i + 3];
  }
  return out;
}
const linFromBytes = (data, srgb = false) => {
  const out = new Float32Array(data.length);
  for (let i = 0; i < data.length; i++) out[i] = srgb ? SDEC[data[i]] : data[i] / 255;
  return out;
};
const QS = new URLSearchParams(location.search);
const BACKEND = QS.get('backend') === 'webgpu' ? 'webgpu' : 'webgl2';
const TOKEN = QS.get('token') || 'showcase';
// Calibrated against the CPU raster reference for the current showcase scene.
const EXPOSURE_SCALE = Number(QS.get('ex') || 1.12);
const WGPU_EXPOSURE_SCALE = EXPOSURE_SCALE;
const SPEC_BOOST = Number(QS.get('sb') || 1.0);
const canvas = document.getElementById('c');
let contextLost = null;
let currentJob = null;

const abortFetch = (url, opts = {}, ms = 20000) => {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(new Error('harness fetch timeout ' + ms + 'ms')), ms);
  return fetch(url, { ...opts, signal: ctl.signal }).finally(() => clearTimeout(timer));
};
const getAsset = async (url, ms = 20000) => {
  const r = await abortFetch(url, {}, ms);
  if (!r.ok) throw new Error('HTTP ' + r.status + ' loading ' + url);
  return new Uint8Array(await r.arrayBuffer());
};
const signalFatal = (msg) => {
  const text = String((msg && msg.stack) || msg);
  document.title = 'HARNESS_ERROR ' + text;
  abortFetch('/bye?token=' + TOKEN + '&error=' + encodeURIComponent(text), {}, 5000).catch(() => {});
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
    b3G(s,2,7,8,14,m[12],m[13]); b3G(s,3,4,9,15,m[14],m[15]);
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
const add3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale3 = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm3 = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

function m4inv(a) {
  const o = new Float32Array(16);
  const b00 = a[0]*a[5]-a[1]*a[4], b01 = a[0]*a[6]-a[2]*a[4], b02 = a[0]*a[7]-a[3]*a[4];
  const b03 = a[1]*a[6]-a[2]*a[5], b04 = a[1]*a[7]-a[3]*a[5], b05 = a[2]*a[7]-a[3]*a[6];
  const b06 = a[8]*a[13]-a[9]*a[12], b07 = a[8]*a[14]-a[10]*a[12], b08 = a[8]*a[15]-a[11]*a[12];
  const b09 = a[9]*a[14]-a[10]*a[13], b10 = a[9]*a[15]-a[11]*a[13], b11 = a[10]*a[15]-a[11]*a[14];
  let det = b00*b11-b01*b10+b02*b09+b03*b08-b04*b07+b05*b06;
  if (!det) return m4id();
  det = 1 / det;
  o[0]=(a[5]*b11-a[6]*b10+a[7]*b09)*det; o[1]=(-a[1]*b11+a[2]*b10-a[3]*b09)*det;
  o[2]=(a[13]*b05-a[14]*b04+a[15]*b03)*det; o[3]=(-a[9]*b05+a[10]*b04-a[11]*b03)*det;
  o[4]=(-a[4]*b11+a[6]*b08-a[7]*b07)*det; o[5]=(a[0]*b11-a[2]*b08+a[3]*b07)*det;
  o[6]=(-a[12]*b05+a[14]*b02-a[15]*b01)*det; o[7]=(a[8]*b05-a[10]*b02+a[11]*b01)*det;
  o[8]=(a[4]*b10-a[5]*b08+a[7]*b06)*det; o[9]=(-a[0]*b10+a[1]*b08-a[3]*b06)*det;
  o[10]=(a[12]*b04-a[13]*b02+a[15]*b00)*det; o[11]=(-a[8]*b04+a[9]*b02-a[11]*b00)*det;
  o[12]=(-a[4]*b09+a[5]*b07-a[6]*b06)*det; o[13]=(a[0]*b09-a[1]*b07+a[2]*b06)*det;
  o[14]=(-a[12]*b03+a[13]*b01-a[14]*b00)*det; o[15]=(a[8]*b03-a[9]*b01+a[10]*b00)*det;
  return o;
}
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
function mOrtho(half, near, far, webgpu) {
  const lr = 1 / half, fb = 1 / half, d = far - near;
  const z0 = webgpu ? -near / d : -(far + near) / d;
  const z1 = webgpu ? -1 / d : -2 / d;
  return new Float32Array([lr,0,0,0, 0,fb,0,0, 0,0,z1,0, 0,0,z0,1]);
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
  const m = m4id();
  m[0] = cy * cz * s[0]; m[1] = sz * s[0]; m[2] = -sy * cz * s[0];
  m[4] = -cy * sz * s[1]; m[5] = cz * s[1]; m[6] = sy * sz * s[1];
  m[8] = sy * s[2]; m[9] = 0; m[10] = cy * s[2];
  m[12] = p[0]; m[13] = p[1]; m[14] = p[2];
  return m;
}
function mQuatTrs(p, s, q) {
  const m = quatToMat(q);
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) m[c * 4 + r] *= s[c];
  m[12] = p[0]; m[13] = p[1]; m[14] = p[2];
  return m;
}
function quatMul(a, b) {
  return [
    a[3]*b[0] + a[0]*b[3] + a[1]*b[2] - a[2]*b[1],
    a[3]*b[1] - a[0]*b[2] + a[1]*b[3] + a[2]*b[0],
    a[3]*b[2] + a[0]*b[1] - a[1]*b[0] + a[2]*b[3],
    a[3]*b[3] - a[0]*b[0] - a[1]*b[1] - a[2]*b[2],
  ];
}
function quatY(a) { return [0, Math.sin(a / 2), 0, Math.cos(a / 2)]; }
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
function mTrsVec(m) {
  return new Float32Array([m[0], m[1], m[2], 0, m[4], m[5], m[6], 0,
                           m[8], m[9], m[10], 0, m[12], m[13], m[14], 1]);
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
function sampleQuatTrack(times, values, t) {
  const n = times.length;
  if (!n) return [0, 0, 0, 1];
  if (t <= times[0]) return Array.from(values.subarray(0, 4));
  if (t >= times[n - 1]) return Array.from(values.subarray((n - 1) * 4, n * 4));
  let i = 0;
  while (i + 1 < n && times[i + 1] < t) i++;
  // CPU Track.sample(.Linear) for rotations: component-wise lerp + normalize.
  const u = clamp((t - times[i]) / Math.max(1e-8, times[i + 1] - times[i]), 0, 1);
  const a = i * 4, b = (i + 1) * 4, q = new Array(4);
  for (let k = 0; k < 4; k++) q[k] = lerp(values[a + k], values[b + k], u);
  const l = Math.hypot(...q) || 1;
  return q.map(v => v / l);
}

// ---------------------------------------------------------------------------
// GLB 2.0 reader (JPEG/PNG images via browser decoder, skins, named clips)
// ---------------------------------------------------------------------------
const COMP_SIZE = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const COMP_COUNT = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

function decodeImage(bytes, mime) {
  return new Promise((resolve, reject) => {
    const blob = new Blob([bytes], { type: mime || 'image/png' });
    createImageBitmap(blob).then(bmp => {
      const oc = document.createElement('canvas');
      oc.width = bmp.width; oc.height = bmp.height;
      const ctx = oc.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(bmp, 0, 0);
      const img = ctx.getImageData(0, 0, bmp.width, bmp.height);
      const out = { width: bmp.width, height: bmp.height,
                    data: new Uint8Array(img.data.buffer), mime };
      bmp.close();
      resolve(out);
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
  const binStart = bin.byteOffset;
  const accessor = (idx) => {
    const a = json.accessors[idx], bv = json.bufferViews[a.bufferView];
    const comps = COMP_COUNT[a.type], size = COMP_SIZE[a.componentType];
    const count = a.count, stride = bv.byteStride || comps * size;
    const start = binStart + (bv.byteOffset || 0) + (a.byteOffset || 0);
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
    const raw = bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
    images.push(await decodeImage(raw, img.mimeType || 'image/png'));
  }
  const texSource = (idx) => idx === undefined || idx === null ? -1 : (json.textures[idx].source ?? -1);
  const materials = (json.materials || []).map(m => {
    const pbr = m.pbrMetallicRoughness || {};
    return {
      name: m.name || 'material',
      baseFactor: pbr.baseColorFactor || [1, 1, 1, 1],
      baseTex: texSource(pbr.baseColorTexture?.index),
      ormTex: texSource(pbr.metallicRoughnessTexture?.index),
      normalTex: texSource(m.normalTexture?.index),
      emissiveTex: texSource(m.emissiveTexture?.index),
      occlusionTex: texSource(m.occlusionTexture?.index),
      metallic: pbr.metallicFactor ?? 0,
      roughness: pbr.roughnessFactor ?? 1,
      emissiveFactor: m.emissiveFactor || [0, 0, 0],
      doubleSided: !!m.doubleSided,
    };
  });
  const meshes = (json.meshes || []).map(mesh => ({
    name: mesh.name || 'mesh',
    primitives: mesh.primitives.map(p => {
      const A = p.attributes;
      const pos = accessor(A.POSITION);
      const count = pos.count;
      const idx = p.indices !== undefined
        ? accessor(p.indices).values
        : Uint32Array.from({ length: count }, (_, i) => i);
      return {
        position: pos.values,
        normal: A.NORMAL !== undefined ? accessor(A.NORMAL).values : null,
        uv: A.TEXCOORD_0 !== undefined ? accessor(A.TEXCOORD_0).values : null,
        joints: A.JOINTS_0 !== undefined ? accessor(A.JOINTS_0).values : null,
        weights: A.WEIGHTS_0 !== undefined ? accessor(A.WEIGHTS_0).values : null,
        indices: idx, count,
        material: p.material ?? -1,
      };
    }),
  }));
  let skin = null;
  if (json.skins && json.skins.length) {
    const s = json.skins[0];
    skin = { joints: s.joints, inverseBind: accessor(s.inverseBindMatrices).values };
  }
  let clip = null;
  if (json.animations && json.animations.length) {
    const a = json.animations.find(x => x.name === 'Walk') || json.animations[0];
    const channels = [];
    let dur = 0;
    for (const ch of a.channels) {
      const smp = a.samplers[ch.sampler];
      const times = accessor(smp.input).values;
      dur = Math.max(dur, times[times.length - 1] || 0);
      channels.push({ node: ch.target.node, path: ch.target.path, times,
                      values: accessor(smp.output).values });
    }
    clip = { name: a.name || 'clip', duration: dur, channels };
  }
  return { json, images, materials, meshes, nodes: json.nodes || [], skin, clip };
}

// ---------------------------------------------------------------------------
// Radiance RGBE HDR -> cube32 mip chain + SH9 + BRDF LUT
// ---------------------------------------------------------------------------
function decodeHdrRgbe(bytes) {
  let p = 0;
  if (bytes[0] !== 35 || bytes[1] !== 63) throw new Error('invalid Radiance HDR header');
  let blank = false;
  while (p < bytes.length) {
    let start = p;
    while (p < bytes.length && bytes[p] !== 10) p++;
    const len = p - start;
    if (p < bytes.length) p++;
    if (len === 0 || (len === 1 && bytes[start] === 13)) { blank = true; break; }
  }
  if (!blank) throw new Error('Radiance HDR missing blank line');
  const rstart = p;
  while (p < bytes.length && bytes[p] !== 10) p++;
  const line = new TextDecoder().decode(bytes.subarray(rstart, p)).trim();
  const m = /^[+-]Y\s+(\d+)\s+[+-]X\s+(\d+)$/.exec(line);
  if (!m) throw new Error('invalid HDR resolution: ' + line);
  const h = Number(m[1]), w = Number(m[2]);
  if (p < bytes.length) p++;
  const out = new Float32Array(w * h * 4);
  const scan = new Uint8Array(w * 4);
  for (let y = 0; y < h; y++) {
    const rle = w >= 8 && w <= 0x7FFF && p + 4 <= bytes.length
      && bytes[p] === 2 && bytes[p + 1] === 2
      && ((bytes[p + 2] << 8) | bytes[p + 3]) === w;
    if (rle) {
      p += 4;
      for (let ch = 0; ch < 4; ch++) {
        let x = 0;
        while (x < w) {
          const code = bytes[p++];
          if (code > 128) {
            const run = code - 128, val = bytes[p++];
            for (let k = 0; k < run; k++) scan[(x + k) * 4 + ch] = val;
            x += run;
          } else {
            for (let k = 0; k < code; k++) scan[(x + k) * 4 + ch] = bytes[p + k];
            p += code; x += code;
          }
        }
      }
    } else {
      scan.set(bytes.subarray(p, p + w * 4)); p += w * 4;
    }
    for (let x = 0; x < w; x++) {
      const b = x * 4, o = (y * w + x) * 4, e = scan[b + 3];
      const s = e === 0 ? 0 : Math.pow(2, e - 136);
      out[o] = scan[b] * s; out[o + 1] = scan[b + 1] * s;
      out[o + 2] = scan[b + 2] * s; out[o + 3] = 1;
    }
  }
  return { width: w, height: h, pixels: out };
}
const faceDir = (face, u, v) => {
  const d = face === 0 ? [1, -v, -u] : face === 1 ? [-1, -v, u]
    : face === 2 ? [u, 1, v] : face === 3 ? [u, -1, -v]
    : face === 4 ? [u, -v, 1] : [-u, -v, -1];
  return norm3(d);
};
// Mirrors cherry3d.render.cpu.equirect_to_cube(..., 32) + prefilter_ggx_cube(3,16)
// + SH9 cosine diffuse; mip chain 128..4 for GLSL/WGSL split-sum IBL.
const Y_SH = [0.282095, 0.488603, 0.488603, 0.488603,
              1.092548, 1.092548, 0.315392, 1.092548, 0.546274];
const SH_LAMBDA = [1, 2 / 3, 2 / 3, 2 / 3, 1 / 4, 1 / 4, 1 / 4, 1 / 4, 1 / 4];
const shEval = (sh, d, conv = false) => {
  const [x, y, z] = d;
  const B = [Y_SH[0], Y_SH[1] * y, Y_SH[2] * z, Y_SH[3] * x,
             Y_SH[4] * x * y, Y_SH[5] * y * z,
             Y_SH[6] * (3 * z * z - 1), Y_SH[7] * x * z,
             Y_SH[8] * (x * x - y * y)];
  const out = [0, 0, 0];
  for (let k = 0; k < 9; k++) for (let c = 0; c < 3; c++)
    out[c] += sh[k * 3 + c] * B[k] * (conv ? SH_LAMBDA[k] : 1) / (conv ? Math.PI : 1);
  return out;
};
function cubeFaceUv(dir) {
  const [dx, dy, dz] = dir;
  const ax = Math.abs(dx), ay = Math.abs(dy), az = Math.abs(dz);
  let face = 0, uc = 0, vc = 0, ma = 1;
  if (ax >= ay && ax >= az) {
    ma = ax;
    if (dx >= 0) { face = 0; uc = -dz; vc = -dy; }
    else { face = 1; uc = dz; vc = -dy; }
  } else if (ay >= ax && ay >= az) {
    ma = ay;
    if (dy >= 0) { face = 2; uc = dx; vc = dz; }
    else { face = 3; uc = dx; vc = -dz; }
  } else {
    ma = az;
    if (dz >= 0) { face = 4; uc = dx; vc = -dy; }
    else { face = 5; uc = -dx; vc = -dy; }
  }
  const inv = ma > 0 ? 0.5 / ma : 0;
  return [face, clamp(uc * inv + 0.5, 0, 1), clamp(vc * inv + 0.5, 0, 1)];
}
// Exact port of cherry3d.render.cpu.CubeTexture.sample (bilinear, repeat-clamp).
function cubeSampleBilinear(faces, size, dir) {
  const [face, u, v] = cubeFaceUv(dir);
  const f = faces[face], sm = size - 1;
  const fx = u * sm, fy = v * sm;
  const x0 = Math.floor(fx), y0 = Math.floor(fy);
  const x1 = Math.min(x0 + 1, sm), y1 = Math.min(y0 + 1, sm);
  const tx = fx - x0, ty = fy - y0;
  const a = (y0 * size + x0) * 4, b = (y0 * size + x1) * 4;
  const c = (y1 * size + x0) * 4, d = (y1 * size + x1) * 4;
  const out = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const t = f[a + k] + (f[b + k] - f[a + k]) * tx;
    const q = f[c + k] + (f[d + k] - f[c + k]) * tx;
    out[k] = t + (q - t) * ty;
  }
  return out;
}
function basisIbl(n) {
  const up = Math.abs(n[1]) < 0.99 ? [0, 1, 0] : [1, 0, 0];
  const t = norm3(cross3(up, n));
  const b = cross3(n, t);
  return [t, b];
}
function radicalInverse2(k) {
  let bits = k, weight = 0.5, out = 0;
  while (bits > 0) { if (bits & 1) out += weight; bits >>= 1; weight *= 0.5; }
  return out;
}
function prefilterLevel(srcFaces, srcSize, rough, size, samples = 16) {
  const alpha = rough * rough, a2 = alpha * alpha;
  const faces = [];
  for (let f = 0; f < 6; f++) {
    const out = new Float32Array(size * size * 4);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size * 2 - 1, v = (y + 0.5) / size * 2 - 1;
      const r = faceDir(f, u, v);
      const [t, b] = basisIbl(r);
      let acc0 = 0, acc1 = 0, acc2 = 0, wsum = 0;
      for (let k = 0; k < samples; k++) {
        const hu = (k + 0.5) / samples, hv = radicalInverse2(k);
        const phi = 2 * Math.PI * hu;
        const denom = 1 + (a2 - 1) * hv;
        const ct = Math.sqrt(clamp((1 - hv) / denom, 0, 1));
        const st = Math.sqrt(Math.max(0, 1 - ct * ct));
        const cp = Math.cos(phi), sp = Math.sin(phi);
        const h = norm3([t[0] * st * cp + b[0] * st * sp + r[0] * ct,
                         t[1] * st * cp + b[1] * st * sp + r[1] * ct,
                         t[2] * st * cp + b[2] * st * sp + r[2] * ct]);
        const voh = dot3(r, h);
        const ld = norm3([2 * voh * h[0] - r[0], 2 * voh * h[1] - r[1], 2 * voh * h[2] - r[2]]);
        const w = clamp(dot3(r, ld), 0, 1);
        const c = cubeSampleBilinear(srcFaces, srcSize, ld);
        acc0 += c[0] * w; acc1 += c[1] * w; acc2 += c[2] * w; wsum += w;
      }
      const inv = wsum > 0 ? 1 / wsum : 0, o = (y * size + x) * 4;
      out[o] = acc0 * inv; out[o + 1] = acc1 * inv; out[o + 2] = acc2 * inv; out[o + 3] = 1;
    }
    faces.push(out);
  }
  return faces;
}
// Exact port of films/showcase/scene.blood showcase_env:
// equirect_to_cube(gain, 32) + prefilter_ggx_cube(cube, 3, 16) whose three
// mips have roughness 0, 0.5, 1.0 and sizes 32, 32, 16.  Mip 0 pads to 64
// (nearest expansion) so WebGL2/WebGPU share one complete 64/32/16/8 chain
// with shader lod = 1 + 2*roughness.
function hdrCubeLevels(hdrBytes, gain = 0.055) {
  const hdr = decodeHdrRgbe(hdrBytes);
  const W = hdr.width, H = hdr.height, px = hdr.pixels, S = 32;
  const base = [];
  for (let f = 0; f < 6; f++) {
    const data = new Float32Array(S * S * 4);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const u = (x + 0.5) / S * 2 - 1, v = (y + 0.5) / S * 2 - 1;
      const d = faceDir(f, u, v);
      const eu = clamp(Math.atan2(d[2], d[0]) / (2 * Math.PI) + 0.5, 0, 1);
      const ev = clamp(Math.acos(clamp(d[1], -1, 1)) / Math.PI, 0, 1);
      const tx = Math.min(W - 1, Math.max(0, Math.floor(eu * W - 0.5)));
      const ty = Math.min(H - 1, Math.max(0, Math.floor(ev * H - 0.5)));
      const so = (ty * W + tx) * 4, o = (y * S + x) * 4;
      data[o] = px[so] * gain; data[o + 1] = px[so + 1] * gain;
      data[o + 2] = px[so + 2] * gain; data[o + 3] = 1;
    }
    base.push(data);
  }
  const up64 = [];
  for (let f = 0; f < 6; f++) {
    const out = new Float32Array(64 * 64 * 4);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      const si = ((y >> 1) * S + (x >> 1)) * 4, o = (y * 64 + x) * 4;
      out.set(base[f].subarray(si, si + 4), o);
    }
    up64.push(out);
  }
  return [
    { size: 64, faces: up64 },
    { size: 32, faces: base },
    { size: 16, faces: prefilterLevel(base, S, 0.5, 16, 16) },
    { size: 8, faces: prefilterLevel(base, S, 1.0, 8, 16) },
  ];
}
function sh9FromCube(face, size) {
  const sh = new Float32Array(27);
  const Y = Y_SH;
  let wsum = 0;
  for (let f = 0; f < 6; f++) for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = (x + 0.5) / size * 2 - 1, v = (y + 0.5) / size * 2 - 1;
    const d = faceDir(f, u, v), q = 1 + u * u + v * v;
    const w = 1 / (q * Math.sqrt(q)), i = (y * size + x) * 4;
    const B = [Y[0], Y[1] * d[1], Y[2] * d[2], Y[3] * d[0],
               Y[4] * d[0] * d[1], Y[5] * d[1] * d[2],
               Y[6] * (3 * d[2] * d[2] - 1), Y[7] * d[0] * d[2],
               Y[8] * (d[0] * d[0] - d[1] * d[1])];
    for (let k = 0; k < 9; k++) for (let c = 0; c < 3; c++) sh[k * 3 + c] += face[f][i + c] * B[k] * w;
    wsum += w;
  }
  for (let k = 0; k < 27; k++) sh[k] *= 4 * Math.PI / wsum;
  return sh;
}
// Exact port of cherry3d.render.cpu.ggx_brdf_lut(16,16), transposed so the GPU
// shaders' textureLod(lut, vec2(rough, ndv)) reads lut[rough, ndv].
function brdfLutData(n = 16, samples = 16) {
  const d = new Float32Array(n * n * 4);
  for (let iy = 0; iy < n; iy++) {
    const rough = (iy + 0.5) / n;
    const alpha = rough * rough, a2 = alpha * alpha;
    for (let ix = 0; ix < n; ix++) {
      const ndv = (ix + 0.5) / n;
      const v = [Math.sqrt(Math.max(0, 1 - ndv * ndv)), 0, ndv];
      let a0 = 0, a1 = 0;
      for (let k = 0; k < samples; k++) {
        let bits = k, hv = 0, weight = 0.5;
        while (bits > 0) { if (bits & 1) hv += weight; bits >>= 1; weight *= 0.5; }
        const hu = (k + 0.5) / samples;
        const phi = 2 * Math.PI * hu;
        const denom = 1 + (a2 - 1) * hv;
        const ct = Math.sqrt(clamp((1 - hv) / denom, 0, 1));
        const st = Math.sqrt(Math.max(0, 1 - ct * ct));
        const h = norm3([st * Math.cos(phi), st * Math.sin(phi), ct]);
        const voh = clamp(dot3(v, h), 0, 1);
        const l = [2 * voh * h[0] - v[0], 2 * voh * h[1] - v[1], 2 * voh * h[2] - v[2]];
        const ndl = Math.max(0, l[2]), ndh = h[2] > 1e-4 ? h[2] : 0;
        if (ndl > 0 && ndh > 0) {
          const l2 = ndl * ndl, v2 = ndv * ndv;
          const den = ndl * Math.sqrt(v2 * (1 - a2) + a2) + ndv * Math.sqrt(l2 * (1 - a2) + a2);
          const vis = 0.5 / den;
          const f5 = 1 - voh, f5_2 = f5 * f5, f5_5 = f5_2 * f5_2 * f5;
          const contrib = 4 * vis * ndl * voh / ndh;
          a0 += (1 - f5_5) * contrib;
          a1 += f5_5 * contrib;
        }
      }
      const i = (iy * n + ix) * 4;
      d[i] = clamp(a0 / samples, 0, 1);
      d[i + 1] = clamp(a1 / samples, 0, 1);
      d[i + 2] = 0; d[i + 3] = 1;
    }
  }
  return d;
}
function toHalf(v) {
  const f = new Float32Array(1), u = new Uint32Array(f.buffer);
  f[0] = v;
  const x = u[0], sign = (x >>> 16) & 0x8000;
  let exp = ((x >>> 23) & 255) - 127 + 15, mant = x & 0x7fffff;
  if (exp <= 0) {
    if (exp < -10) return sign;
    mant = (mant | 0x800000) >>> (1 - exp);
    return sign | ((mant + 0x1000) >>> 13);
  }
  if (exp >= 31) return sign | 0x7c00;
  return sign | (exp << 10) | ((mant + 0x1000) >>> 13);
}
function floatRgbaToHalf(data) {
  const out = new Uint16Array(data.length);
  for (let i = 0; i < data.length; i++) out[i] = toHalf(data[i]);
  return out;
}
function rgba8ToFloat(data) {
  const out = new Float32Array(data.length);
  for (let i = 0; i < data.length; i++) out[i] = data[i] / 255;
  return out;
}

// ---------------------------------------------------------------------------
// Procedural set maps, backdrop and glTF material assembly
// ---------------------------------------------------------------------------
const SRGB_TO_LINEAR = new Uint8Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  SRGB_TO_LINEAR[i] = Math.round(255 * (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
}
const srgbToLinearByte = (b) => SRGB_TO_LINEAR[b];
const srgbToLinearRgba = (data) => {
  const out = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i += 4) {
    out[i] = SRGB_TO_LINEAR[data[i]]; out[i + 1] = SRGB_TO_LINEAR[data[i + 1]];
    out[i + 2] = SRGB_TO_LINEAR[data[i + 2]]; out[i + 3] = data[i + 3];
  }
  return out;
};
// Exact port of pkg/cherry3d/loaders/textures/procedural.blood (64-bit SplitMix64 hash).
const M64 = (1n << 64n) - 1n;
const C1 = 0x9E3779B97F4A7C15n, C2 = 0xBF58476D1CE4E5B9n, C3 = 0x94D049BB133111EBn;
function hash2d(ix, iy, seed) {
  const x = (BigInt(ix) * C1) & M64;
  const y = (BigInt(iy) * C2) & M64;
  let z = ((x ^ y ^ seed) + C1) & M64;
  let a = ((z ^ (z >> 30n)) * C2) & M64;
  let b = ((a ^ (a >> 27n)) * C3) & M64;
  return (b ^ (b >> 31n)) & M64;
}
const hash01 = (ix, iy, seed) => Number((hash2d(ix, iy, seed) >> 40n) & 0xFFFFFFn) / 16777216;
const wrapI = (v, p) => ((v % p) + p) % p;
function valueNoise2d(u, v, px, py, seed) {
  const x = u * px, y = v * py, ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const x0 = wrapI(ix, px), x1 = wrapI(ix + 1, px);
  const y0 = wrapI(iy, py), y1 = wrapI(iy + 1, py);
  const a = hash01(x0, y0, seed), b = hash01(x1, y0, seed);
  const c = hash01(x0, y1, seed), d = hash01(x1, y1, seed);
  return clamp((a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sy, 0, 1);
}
function fbm(u, v, period, octaves, seed) {
  let sum = 0, norm = 0, amp = 1;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2d(u, v, period << i, period << i, (seed + BigInt(i) * 0x9E3779B9n) & M64) * amp;
    norm += amp; amp *= 0.5;
  }
  return sum / norm;
}
function procSmooth(a, b, x) { return smoothstep((x - a) / (b - a)); }
const linearU8 = (x) => Math.round(clamp(x, 0, 1) * 255);
const srgbU8 = (x) => linearU8(x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 0.4166666666666667) - 0.055);
function sampleMarble(u, v, seed) {
  const warp = fbm(u, v, 4, 4, seed);
  const phase = u * 3 + v + 1.35 * warp;
  const vein = procSmooth(0.55, 0.95, 0.5 + 0.5 * Math.sin(phase * Math.PI * 2));
  const fine = valueNoise2d(u, v, 16, 16, (seed + 31n) & M64);
  const h = clamp(0.52 + 0.10 * vein + 0.05 * fine, 0, 1);
  const g = 0.96 + 0.08 * fine;
  return {
    h,
    base: [(0.92 + (0.28 - 0.92) * vein) * g, (0.91 + (0.30 - 0.91) * vein) * g, (0.88 + (0.36 - 0.88) * vein) * g],
    roughness: clamp(0.18 + 0.18 * vein + 0.05 * fine, 0, 1),
    occlusion: clamp(1 - 0.15 * vein, 0, 1),
  };
}
function makeMarbleMap(size, seed, tint, metallic, roughness) {
  const base = new Uint8Array(size * size * 4);
  const baseF32 = new Float32Array(size * size * 4);
  const orm = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);
  const samples = new Array(size * size);
  const s = BigInt(seed);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    samples[y * size + x] = sampleMarble((x + 0.5) / size, (y + 0.5) / size, s);
    height[y * size + x] = samples[y * size + x].h;
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4, sm = samples[y * size + x];
    let avg = 0;
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      if (ox || oy) avg += height[wrapI(y + oy, size) * size + wrapI(x + ox, size)];
    }
    const cavity = Math.max(0, avg / 8 - height[y * size + x]);
    const ao = clamp(1 - 2.5 * cavity, 0, 1) * sm.occlusion;
    // CPU stores the procedural base as an sRGB-marked texture and multiplies
    // by tint in linear space; decode the procedural channel to match.
    base[i] = linearU8(SRGB_TO_LINEAR[linearU8(sm.base[0])] / 255 * tint[0]);
    base[i + 1] = linearU8(SRGB_TO_LINEAR[linearU8(sm.base[1])] / 255 * tint[1]);
    base[i + 2] = linearU8(SRGB_TO_LINEAR[linearU8(sm.base[2])] / 255 * tint[2]);
    base[i + 3] = 255;
    baseF32[i] = SDEC[linearU8(sm.base[0])] * tint[0];
    baseF32[i + 1] = SDEC[linearU8(sm.base[1])] * tint[1];
    baseF32[i + 2] = SDEC[linearU8(sm.base[2])] * tint[2];
    baseF32[i + 3] = 1;
    orm[i] = linearU8(ao);
    orm[i + 1] = 255; // CPU set_material binds only BaseColor + Occlusion
    orm[i + 2] = 255;
    orm[i + 3] = 255;
  }
  return { base, baseF32, orm, ao: orm };
}
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
// Exact port of films/showcase/scene.blood backdrop_srgb_64x128.bin (v9 uniform 0.0070/0.0085/0.0120).
function backdropMap() {
  const w = 64, h = 128, px = new Uint8Array(w * h * 4), pxF32 = new Float32Array(w * h * 4);
  const lin = [0.0070, 0.0085, 0.0120];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const d = (BAYER4[(y % 4) * 4 + (x % 4)] + 0.5) / 16 - 0.5;
    const i = (y * w + x) * 4;
    for (let c = 0; c < 3; c++) {
      const s = sencExact(lin[c]);
      const q = clamp(Math.floor(s * 255 + 0.5 + d), 0, 255);
      px[i + c] = q;
      pxF32[i + c] = SDEC[q];
    }
    px[i + 3] = 255; pxF32[i + 3] = 1;
  }
  return { width: w, height: h, base: px, baseF32: pxF32 };
}
const MAP_BASE = 1, MAP_NORMAL = 2, MAP_ORM = 4, MAP_EM = 8, MAP_AO = 16, MAP_ALPHA = 32;
function materialOf(opts) {
  const w = opts.width || 1, h = opts.height || 1;
  const white = new Uint8Array(w * h * 4).fill(255);
  const norm = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) { norm[i * 4] = 128; norm[i * 4 + 1] = 128; norm[i * 4 + 2] = 255; norm[i * 4 + 3] = 255; }
  const black = new Uint8Array(w * h * 4);
  const m = {
    width: w, height: h,
    base: opts.base || white, norm: opts.norm || norm,
    orm: opts.orm || white, em: opts.em || black,
    ao: opts.ao || white, alpha: white,
    emissive: opts.emissive || [0, 0, 0],
    baseFactor: opts.baseFactor || [1, 1, 1, 1],
    metallic: opts.metallic ?? 1,
    roughnessFactor: opts.roughnessFactor ?? 1,
    flipY: !!opts.flipY,
    mapMask: opts.mapMask ?? (MAP_BASE | MAP_ORM | MAP_AO | MAP_ALPHA),
  };
  m.baseF32 = opts.baseF32 || linFromBytes(m.base, false);
  m.normF32 = opts.normF32 || linFromBytes(m.norm, false);
  m.ormF32 = opts.ormF32 || linFromBytes(m.orm, false);
  m.emF32 = opts.emF32 || (m.emHdr ? m.emHdr : linFromBytes(m.em, false));
  m.aoF32 = opts.aoF32 || linFromBytes(m.ao, false);
  m.alphaF32 = opts.alphaF32 || linFromBytes(m.alpha, false);
  if (opts.emHdr) m.emHdr = opts.emHdr;
  return m;
}
function uniformPbr(rgb, metallic, roughness) {
  const n = 1, base = new Uint8Array([Math.round(rgb[0] * 255), Math.round(rgb[1] * 255), Math.round(rgb[2] * 255), 255]);
  const orm = new Uint8Array([255, Math.round(roughness * 255), 255, 255]);
  const baseF32 = new Float32Array([rgb[0], rgb[1], rgb[2], 1]);
  const ormF32 = new Float32Array([1, roughness, 1, 1]);
  return materialOf({ width: n, height: n, base, orm, ao: orm, baseF32,
    ormF32, aoF32: ormF32, metallic });
}
function makeMaterials(seed, gltfs) {
  const FS = 512;
  const floor = makeMarbleMap(FS, seed + 1, [0.017, 0.020, 0.027], 0.02, 0.82);
  const bd = backdropMap();
  const bdOrm = new Uint8Array(bd.width * bd.height * 4);
  for (let i = 0; i < bd.width * bd.height; i++) {
    bdOrm[i * 4] = 255; bdOrm[i * 4 + 1] = Math.round(0.95 * 255);
    bdOrm[i * 4 + 2] = 255; bdOrm[i * 4 + 3] = 255;
  }
  const decalBin = atob(SHOWCASE_DECAL_B64), decalSrgb = new Uint8Array(decalBin.length);
  for (let i = 0; i < decalBin.length; i++) decalSrgb[i] = decalBin.charCodeAt(i);
  const decalBase = new Uint8Array(decalSrgb.length);
  const decalBaseF32 = new Float32Array(decalSrgb.length);
  for (let i = 0; i < decalSrgb.length; i += 4) {
    decalBase[i] = linearU8(SRGB_TO_LINEAR[decalSrgb[i]] / 255 * 0.017);
    decalBase[i + 1] = linearU8(SRGB_TO_LINEAR[decalSrgb[i + 1]] / 255 * 0.020);
    decalBase[i + 2] = linearU8(SRGB_TO_LINEAR[decalSrgb[i + 2]] / 255 * 0.027);
    decalBase[i + 3] = 255;
    decalBaseF32[i] = SDEC[decalSrgb[i]] * 0.017;
    decalBaseF32[i + 1] = SDEC[decalSrgb[i + 1]] * 0.020;
    decalBaseF32[i + 2] = SDEC[decalSrgb[i + 2]] * 0.027;
    decalBaseF32[i + 3] = 1;
  }
  const decalOrm = new Uint8Array([255, 255, 255, 255]);
  const out = {
    floor: materialOf({ width: FS, height: FS, base: floor.base, orm: floor.orm, ao: floor.ao,
      baseF32: floor.baseF32, metallic: 0.02, roughnessFactor: 0.82 }),
    backdrop: materialOf({ width: bd.width, height: bd.height, base: bd.base, orm: bdOrm, ao: bdOrm,
      baseF32: bd.baseF32, ormF32: linFromBytes(bdOrm, false),
      emissive: [0.004, 0.006, 0.012], metallic: 0 }),
    plinth: uniformPbr([0.050, 0.058, 0.074], 0.55, 0.54),
    trim: uniformPbr([0.68, 0.46, 0.20], 0.85, 0.38),
    ember: materialOf({ width: 1, height: 1,
      base: new Uint8Array([64, 23, 5, 255]),
      orm: new Uint8Array([255, Math.round(0.35 * 255), 255, 255]),
      em: new Uint8Array([255, 255, 255, 255]),
      emHdr: new Float32Array([1.8, 0.62, 0.14, 1]),
      baseF32: new Float32Array([0.25, 0.09, 0.02, 1]),
      ormF32: new Float32Array([1, 0.35, 1, 1]),
      emissive: [1.8, 0.62, 0.14], metallic: 0, mapMask: MAP_BASE | MAP_ORM | MAP_EM }),
    decal: materialOf({ width: 128, height: 128,
      base: decalBase, orm: decalOrm, ao: decalOrm,
      baseF32: decalBaseF32, metallic: 0.02, roughnessFactor: 0.82,
      mapMask: MAP_BASE | MAP_ORM | MAP_AO }),
    white: materialOf({}),
  };
  for (const g of gltfs) {
    const m = g.materials[0];
    if (!m) continue;
    const img = (idx) => idx >= 0 && g.images[idx] ? g.images[idx] : null;
    const base = img(m.baseTex), orm = img(m.ormTex), nrm = img(m.normalTex);
    const em = img(m.emissiveTex), occ = img(m.occlusionTex);
    // glTF baseColor/emissive textures are sRGB; the GPU shaders sample linear maps.
    const baseF32 = base ? linFromBytes(base.data, true) : null;
    const emF32 = em ? linFromBytes(em.data, true) : null;
    const w = base ? base.width : 1, h = base ? base.height : 1;
    const defOrm = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      defOrm[i * 4] = 255;
      defOrm[i * 4 + 1] = Math.round(clamp(m.roughness, 0.045, 1) * 255);
      defOrm[i * 4 + 2] = 255;
      defOrm[i * 4 + 3] = 255;
    }
    const defEm = new Uint8Array(4 * w * h);
    const emFactor = m.emissiveFactor || [0, 0, 0];
    // glTF multiplies emissiveFactor * emissiveTexture; the GLSL host does the same.
    const emRgb = em ? [0, 0, 0] : emFactor;
    let emHdr = null;
    if (em) {
      emHdr = new Float32Array(w * h * 4);
      for (let i = 0; i < w * h; i++) for (let c = 0; c < 3; c++)
        emHdr[i * 4 + c] = emF32[i * 4 + c] * emFactor[c];
      for (let i = 0; i < w * h; i++) emHdr[i * 4 + 3] = 1;
    }
    let mask = MAP_BASE | MAP_ORM | MAP_AO | MAP_ALPHA;
    if (nrm) mask |= MAP_NORMAL;
    if (em) mask |= MAP_EM;
    out[g === gltfs[0] ? 'helmet' : 'fox'] = materialOf({
      width: w, height: h,
      base: base ? srgbToLinearRgba(base.data) : null,
      baseF32: baseF32 || null,
      norm: nrm ? nrm.data : null,
      normF32: nrm ? linFromBytes(nrm.data, false) : null,
      orm: orm ? orm.data : defOrm,
      ormF32: orm ? linFromBytes(orm.data, false) : linFromBytes(defOrm, false),
      em: defEm,
      emF32: emF32 || linFromBytes(defEm, false),
      ao: occ ? occ.data : null,
      aoF32: occ ? linFromBytes(occ.data, false) : null,
      emissive: emRgb,
      baseFactor: m.baseFactor,
      metallic: m.metallic,
      flipY: false, // test: CPU image rows top-down
      mapMask: mask, emHdr,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Geometry builders (36-byte GL / 104-byte WGSL base records)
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
// 8B: 24-segment contact disk matching scene.blood decal_geometry.
function buildDecal() {
  const segments = 24;
  const pos = [0, 0, 0], nrm = [0, 1, 0], uv = [0.5, 0.5], idx = [];
  for (let i = 0; i <= segments; i++) {
    const a = i / segments * 6.2831853;
    const x = 0.5 * Math.cos(a), z = 0.5 * Math.sin(a);
    pos.push(x, 0, z); nrm.push(0, 1, 0); uv.push(0.5 + x, 0.5 + z);
  }
  for (let i = 0; i < segments; i++) idx.push(0, i + 2, i + 1);
  return { pos: new Float32Array(pos), nrm: new Float32Array(nrm),
           uv: new Float32Array(uv), idx: new Uint32Array(idx), count: pos.length / 3 };
}
function buildSphere(r = 1, segU = 24, segV = 14) {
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
// CPU scene uses cylinder(..., open_ended = true): torso only, no caps.
function buildCylinder(r = 1, h = 1, seg = 48) {
  const p = [], n = [], uv = [], idx = [];
  for (let i = 0; i <= seg; i++) {
    const u = i / seg, a = u * Math.PI * 2, sa = Math.sin(a), ca = Math.cos(a);
    p.push(r * sa, -h * 0.5, r * ca, r * sa, h * 0.5, r * ca);
    n.push(sa, 0, ca, sa, 0, ca);
    uv.push(u, 0, u, 1);
  }
  for (let i = 0; i < seg; i++) {
    const b = i * 2;
    idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
  }
  return { pos: new Float32Array(p), nrm: new Float32Array(n), uv: new Float32Array(uv),
           idx: new Uint32Array(idx), count: p.length / 3 };
}
function computeNormals(g) {
  const n = new Float32Array(g.count * 3);
  for (let i = 0; i < g.idx.length; i += 3) {
    const a = g.idx[i] * 3, b = g.idx[i + 1] * 3, c = g.idx[i + 2] * 3;
    const e1 = sub3([g.pos[b], g.pos[b + 1], g.pos[b + 2]], [g.pos[a], g.pos[a + 1], g.pos[a + 2]]);
    const e2 = sub3([g.pos[c], g.pos[c + 1], g.pos[c + 2]], [g.pos[a], g.pos[a + 1], g.pos[a + 2]]);
    const fn = cross3(e1, e2);
    for (const o of [a, b, c]) { n[o] += fn[0]; n[o + 1] += fn[1]; n[o + 2] += fn[2]; }
  }
  for (let i = 0; i < g.count; i++) {
    const v = norm3([n[i * 3], n[i * 3 + 1], n[i * 3 + 2]]);
    n[i * 3] = v[0]; n[i * 3 + 1] = v[1]; n[i * 3 + 2] = v[2];
  }
  return n;
}
// Exact port of cherry3d.loaders.gltf.scene_import_geometry.derive_smooth_normals
// (weld 1e-4, crease angle 60 deg, f32 accumulation, unit face normals).
function computeSmoothNormals(g, angleDeg) {
  const pos = g.pos, idx = g.idx, nverts = g.count, ntri = Math.floor(idx.length / 3);
  const F = Math.fround;
  const cosThreshold = F(Math.cos(F(angleDeg * 0.017453292519943295)));
  const faceN = new Float32Array(ntri * 3), faceU = new Float32Array(ntri * 3);
  for (let t = 0; t < ntri; t++) {
    const ia = idx[t * 3], ib = idx[t * 3 + 1], ic = idx[t * 3 + 2];
    const a = ia * 3, b = ib * 3, c = ic * 3;
    const nx = F(F(F(pos[b + 1] - pos[a + 1]) * F(pos[c + 2] - pos[a + 2])) - F(F(pos[b + 2] - pos[a + 2]) * F(pos[c + 1] - pos[a + 1])));
    const ny = F(F(F(pos[b + 2] - pos[a + 2]) * F(pos[c] - pos[a])) - F(F(pos[b] - pos[a]) * F(pos[c + 2] - pos[a + 2])));
    const nz = F(F(F(pos[b] - pos[a]) * F(pos[c + 1] - pos[a + 1])) - F(F(pos[b + 1] - pos[a + 1]) * F(pos[c] - pos[a])));
    const o = t * 3;
    faceN[o] = nx; faceN[o + 1] = ny; faceN[o + 2] = nz;
    const l2 = F(F(F(nx * nx) + F(ny * ny)) + F(nz * nz));
    if (l2 > 1e-16 && Number.isFinite(l2)) {
      const inv = F(1 / Math.sqrt(l2));
      faceU[o] = F(nx * inv); faceU[o + 1] = F(ny * inv); faceU[o + 2] = F(nz * inv);
    }
  }
  const weld = (v) => {
    const q = F(F(F(v * 10000) + 0.5));
    return q > 1e12 ? 1e12 : q < -1e12 ? -1e12 : Math.floor(q);
  };
  const groupOf = new Int32Array(nverts), keyToGroup = new Map();
  for (let i = 0; i < nverts; i++) {
    const o = i * 3;
    const key = weld(pos[o]) + ',' + weld(pos[o + 1]) + ',' + weld(pos[o + 2]);
    let g = keyToGroup.get(key);
    if (g === undefined) { g = keyToGroup.size; keyToGroup.set(key, g); }
    groupOf[i] = g;
  }
  const trisOfGroup = Array.from({ length: keyToGroup.size }, () => []);
  const facesOfVert = Array.from({ length: nverts }, () => []);
  for (let t = 0; t < ntri; t++) for (let k = 0; k < 3; k++) {
    const vi = idx[t * 3 + k];
    if (vi < nverts) { trisOfGroup[groupOf[vi]].push(t); facesOfVert[vi].push(t); }
  }
  const out = new Float32Array(nverts * 3);
  for (let i = 0; i < nverts; i++) {
    const bucket = trisOfGroup[groupOf[i]], own = facesOfVert[i];
    let sx = 0, sy = 0, sz = 0;
    for (let j = 0; j < bucket.length; j++) {
      const b2 = bucket[j] * 3;
      let include = false;
      for (let k = 0; k < own.length && !include; k++) {
        const b1 = own[k] * 3;
        const dot = F(F(F(faceU[b1] * faceU[b2]) + F(faceU[b1 + 1] * faceU[b2 + 1])) + F(faceU[b1 + 2] * faceU[b2 + 2]));
        if (dot >= cosThreshold) include = true;
      }
      if (include) { sx = F(sx + faceN[b2]); sy = F(sy + faceN[b2 + 1]); sz = F(sz + faceN[b2 + 2]); }
    }
    const o = i * 3;
    const l2 = F(F(F(sx * sx) + F(sy * sy)) + F(sz * sz));
    if (l2 > 1e-12 && Number.isFinite(l2)) {
      const inv = F(1 / Math.sqrt(l2));
      out[o] = F(sx * inv); out[o + 1] = F(sy * inv); out[o + 2] = F(sz * inv);
    } else if (own.length > 0) {
      const fb = own[0] * 3;
      out[o] = faceU[fb]; out[o + 1] = faceU[fb + 1]; out[o + 2] = faceU[fb + 2];
    } else { out[o] = 0; out[o + 1] = 0; out[o + 2] = 1; }
  }
  return out;
}
function computeTangents(g) {
  const t = new Float32Array(g.count * 4);
  const tan = new Float32Array(g.count * 3), bit = new Float32Array(g.count * 3);
  const dets = new Float32Array(g.count);
  for (let i = 0; i < g.idx.length; i += 3) {
    const ia = g.idx[i], ib = g.idx[i + 1], ic = g.idx[i + 2];
    const a = ia * 3, b = ib * 3, c = ic * 3;
    const e1 = sub3([g.pos[b], g.pos[b + 1], g.pos[b + 2]], [g.pos[a], g.pos[a + 1], g.pos[a + 2]]);
    const e2 = sub3([g.pos[c], g.pos[c + 1], g.pos[c + 2]], [g.pos[a], g.pos[a + 1], g.pos[a + 2]]);
    const du1 = g.uv[ib * 2] - g.uv[ia * 2], dv1 = g.uv[ib * 2 + 1] - g.uv[ia * 2 + 1];
    const du2 = g.uv[ic * 2] - g.uv[ia * 2], dv2 = g.uv[ic * 2 + 1] - g.uv[ia * 2 + 1];
    const det = du1 * dv2 - du2 * dv1;
    if (Number.isFinite(det) && Math.abs(det) > 1e-12) {
      const r = 1 / det;
      const T = [(e1[0] * dv2 - e2[0] * dv1) * r, (e1[1] * dv2 - e2[1] * dv1) * r, (e1[2] * dv2 - e2[2] * dv1) * r];
      const B = [(e2[0] * du1 - e1[0] * du2) * r, (e2[1] * du1 - e1[1] * du2) * r, (e2[2] * du1 - e1[2] * du2) * r];
      for (const v of [ia, ib, ic]) {
        tan[v * 3] += T[0]; tan[v * 3 + 1] += T[1]; tan[v * 3 + 2] += T[2];
        bit[v * 3] += B[0]; bit[v * 3 + 1] += B[1]; bit[v * 3 + 2] += B[2];
        dets[v] += det;
      }
    }
  }
  for (let i = 0; i < g.count; i++) {
    const n = norm3([g.nrm[i * 3], g.nrm[i * 3 + 1], g.nrm[i * 3 + 2]]);
    const tv = [tan[i * 3], tan[i * 3 + 1], tan[i * 3 + 2]];
    const d = dot3(n, tv);
    const p = [tv[0] - n[0] * d, tv[1] - n[1] * d, tv[2] - n[2] * d];
    const len2 = dot3(p, p);
    let o;
    if (Number.isFinite(len2) && len2 > 1e-12) {
      const inv = 1 / Math.sqrt(len2); o = [p[0] * inv, p[1] * inv, p[2] * inv];
    } else {
      const axis = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      o = norm3(cross3(axis, n));
    }
    const bv = [bit[i * 3], bit[i * 3 + 1], bit[i * 3 + 2]];
    const w = dot3(bv, bv) > 1e-12 ? (dot3(cross3(n, o), bv) < 0 ? -1 : 1) : (dets[i] < 0 ? -1 : 1);
    const len = Math.hypot(o[0], o[1], o[2]);
    if (!Number.isFinite(len) || len < 0.5) {
      t[i * 4] = 1; t[i * 4 + 1] = 0; t[i * 4 + 2] = 0; t[i * 4 + 3] = 1;
      continue;
    }
    t[i * 4] = o[0]; t[i * 4 + 1] = o[1]; t[i * 4 + 2] = o[2]; t[i * 4 + 3] = w;
  }
  return t;
}
function packGL48(g, joints = null, weights = null) {
  const out = new Float32Array(g.count * 12);
  for (let i = 0; i < g.count; i++) {
    const o = i * 12;
    out[o] = g.pos[i * 3]; out[o + 1] = g.pos[i * 3 + 1]; out[o + 2] = g.pos[i * 3 + 2];
    out[o + 3] = g.nrm ? g.nrm[i * 3] : 0; out[o + 4] = g.nrm ? g.nrm[i * 3 + 1] : 1; out[o + 5] = g.nrm ? g.nrm[i * 3 + 2] : 0;
    out[o + 6] = g.uv ? g.uv[i * 2] : 0; out[o + 7] = g.uv ? g.uv[i * 2 + 1] : 0;
    out[o + 8] = g.tan ? g.tan[i * 4] : 1; out[o + 9] = g.tan ? g.tan[i * 4 + 1] : 0;
    out[o + 10] = g.tan ? g.tan[i * 4 + 2] : 0; out[o + 11] = g.tan ? g.tan[i * 4 + 3] : 1;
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
    out[o + 10] = g.tan ? g.tan[i * 4] : 1; out[o + 11] = g.tan ? g.tan[i * 4 + 1] : 0;
    out[o + 12] = g.tan ? g.tan[i * 4 + 2] : 0; out[o + 13] = g.tan ? g.tan[i * 4 + 3] : 1;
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
// Camera timeline (5 shots from scene.blood)
// ---------------------------------------------------------------------------
const SHOTS = [
  { kind: 'crane', start_time: 0, duration: 5,
    start: [2.60, 2.55, 7.60], end: [1.75, 2.25, 5.90],
    target: [0, 1.35, 0], arc: 0.30, fov: 0.98, rigEasing: 'quad', easing: 'smooth', trans: 0 },
  { kind: 'orbit', start_time: 5, duration: 6, target: [0, 1.55, 0], radius: 3.65,
    yaw0: 0.24, yaw1: -0.38, pitch0: 0.12, pitch1: 0.04, fov: 0.94,
    rigEasing: 'smooth', easing: 'cubic', trans: 0.8 },
  { kind: 'dolly', start_time: 11, duration: 6,
    start: [-2.10, 1.60, 5.60], end: [0.85, 1.50, 5.25], target: [-0.12, 0.55, 1.60],
    fov: 0.96, rigEasing: 'quad', easing: 'smooth', trans: 0.9 },
  { kind: 'orbit', start_time: 17, duration: 6, target: [0.32, 1.15, 0.20], radius: 6.40,
    yaw0: -0.55, yaw1: 0.48, pitch0: 0.14, pitch1: 0.08, fov: 1.10,
    rigEasing: 'smooth', easing: 'quad', trans: 0.9 },
  { kind: 'crane', start_time: 23, duration: 7,
    start: [-1.60, 2.10, 6.20], end: [0.55, 2.75, 8.20], target: [0.30, 1.10, 0.10],
    arc: 0.25, fov: 1.10, rigEasing: 'outquad', easing: 'smooth', trans: 1.0 },
];
function ease(kind, u) {
  u = clamp(u, 0, 1);
  if (kind === 'quad') return u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
  if (kind === 'cubic') return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
  if (kind === 'outquad') return 1 - (1 - u) * (1 - u);
  return u * u * (3 - 2 * u);
}
function evalRig(shot, u) {
  const e = ease(shot.rigEasing, u);
  if (shot.kind === 'orbit') {
    const yaw = lerp(shot.yaw0, shot.yaw1, e), pitch = lerp(shot.pitch0, shot.pitch1, e);
    const cp = Math.cos(pitch);
    return { eye: add3(shot.target, [cp * Math.sin(yaw) * shot.radius, Math.sin(pitch) * shot.radius,
                                    cp * Math.cos(yaw) * shot.radius]),
             target: shot.target, fov: shot.fov };
  }
  const p = [lerp(shot.start[0], shot.end[0], e), lerp(shot.start[1], shot.end[1], e),
             lerp(shot.start[2], shot.end[2], e)];
  if (shot.kind === 'crane') p[1] += shot.arc * 4 * e * (1 - e);
  return { eye: p, target: shot.target, fov: shot.fov };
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
    const a = ease(shot.easing, local / shot.trans);
    eye = [lerp(p.eye[0], eye[0], a), lerp(p.eye[1], eye[1], a), lerp(p.eye[2], eye[2], a)];
    target = [lerp(p.target[0], target[0], a), lerp(p.target[1], target[1], a), lerp(p.target[2], target[2], a)];
    fov = lerp(p.fov, fov, a);
  }
  eye = [eye[0], eye[1] + 0.015 * Math.sin(t * 1.4), eye[2]];
  const view = mLookAt(eye, target);
  const proj = mPerspective(fov, aspect, 0.1, 50.0);
  return { eye, view, proj, viewProj: mMul(proj, view), fov };
}

// ---------------------------------------------------------------------------
// Skinning (Fox, Walk clip, 24 joints with full node parent chain)
// ---------------------------------------------------------------------------
function evalSkin(gltf, t) {
  const skin = gltf.skin, nodes = gltf.json.nodes, joints = skin.joints;
  const dur = gltf.clip ? gltf.clip.duration : 1;
  const ct = dur > 0 ? t - Math.floor(t / dur) * dur : 0;
  const local = nodes.map(n => ({
    t: n.translation ? [...n.translation] : [0, 0, 0],
    q: n.rotation ? [...n.rotation] : [0, 0, 0, 1],
    s: n.scale ? [...n.scale] : [1, 1, 1],
  }));
  if (gltf.clip) for (const ch of gltf.clip.channels) {
    const slot = local[ch.node];
    if (!slot) continue;
    if (ch.path === 'rotation') slot.q = sampleQuatTrack(ch.times, ch.values, ct);
    else if (ch.path === 'translation') slot.t = sampleTrack(ch.times, ch.values, 3, ct);
    else if (ch.path === 'scale') slot.s = sampleTrack(ch.times, ch.values, 3, ct);
  }
  const parentOf = new Array(nodes.length).fill(-1);
  nodes.forEach((n, i) => (n.children || []).forEach(c => { parentOf[c] = i; }));
  const global = new Array(nodes.length);
  const computeGlobal = (i) => {
    if (global[i]) return global[i];
    const nd = local[i], R = quatToMat(nd.q);
    const m = new Float32Array(16);
    for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) m[c * 4 + r] = R[c * 4 + r] * nd.s[c];
    m[12] = nd.t[0]; m[13] = nd.t[1]; m[14] = nd.t[2]; m[15] = 1;
    const p = parentOf[i];
    global[i] = p >= 0 ? mMul(computeGlobal(p), m) : m;
    return global[i];
  };
  const palette = new Float32Array(64 * 16);
  for (let i = 0; i < 64; i++) {
    palette[i * 16] = 1; palette[i * 16 + 5] = 1;
    palette[i * 16 + 10] = 1; palette[i * 16 + 15] = 1;
  }
  for (let j = 0; j < joints.length && j < 64; j++) {
    const g = computeGlobal(joints[j]);
    palette.set(mMul(g, skin.inverseBind.subarray(j * 16, j * 16 + 16)), j * 16);
  }
  return { palette, morph: [0, 0, 0, 0], jointCount: Math.min(joints.length, 64) };
}

// ---------------------------------------------------------------------------
// Scene draw list (mirrors World.build_base + helmet + fox)
// ---------------------------------------------------------------------------
function buildDrawList(prims, add) {
  const trs = (p, s, rz = 0, ry = 0) => mTRS(p, s, rz, ry);
  add(prims.box, 'floor', trs([0, -0.10, -1.0], [22, 0.20, 20]));
  add(prims.plane, 'backdrop', trs([0, 4.2, -8.0], [26, 12, 1]));
  add(prims.cyl, 'plinth', trs([0, 0.06, 0], [0.88, 0.12, 0.88]));
  add(prims.cyl, 'trim', trs([0, 0.135, 0], [0.90, 0.03, 0.90]));
  add(prims.cyl, 'plinth', trs([0, 0.44, 0], [0.58, 0.60, 0.58]));
  add(prims.cyl, 'plinth', trs([0, 0.79, 0], [0.72, 0.10, 0.72]));
  add(prims.cyl, 'plinth', trs([-2.10, 0.20, -1.45], [0.24, 0.40, 0.24]));
  add(prims.sphere, 'ember', trs([-2.10, 0.48, -1.45], [0.075, 0.095, 0.075]));
  add(prims.decal, 'decal', trs([0, 0.0025, 0], [1.10, 1.0, 0.65]));
  add(prims.decal, 'decal', trs([0, 0.002, 0], [2.20, 1.0, 2.20]));
  return trs;
}

// ---------------------------------------------------------------------------
// Lighting (scene.blood showcase_lighting: key + fill + rim + ember)
// ---------------------------------------------------------------------------
function lightArray(t, fade) {
  const pulse = 0.96 + 0.04 * Math.sin(t * 1.9);
  return [
    // Directional `dir` is light travel; `L.dir` here is the vector toward the light.
    { kind: 0, pos: [0, 0, 0], dir: [0.55, 0.72, 0.42], color: [1, 0.80, 0.58], intensity: 3.20 * pulse * fade, shadow: QS.has('ns') ? undefined : 0 },
    { kind: 0, pos: [0, 0, 0], dir: [-0.62, 0.36, 0.70], color: [0.42, 0.64, 1.0], intensity: 0.06 * fade },
    { kind: 0, pos: [0, 0, 0], dir: [0.18, 0.42, -0.89], color: [0.62, 0.82, 1.0], intensity: 1.35 * fade },
    { kind: 1, pos: [-2.10, 0.58, -1.45], dir: [0, -1, 0], color: [1, 0.50, 0.18], intensity: 2.8 * pulse * fade, range: 4.8 },
  ];
}
function packGlLights(lights, exposure, tonemap, sh9) {
  const d = new Float32Array(PBR_LAYOUT.ubo_bytes / 4);
  for (let i = 0; i < lights.length; i++) {
    const L = lights[i], o = i * 4;
    const dir = norm3(L.dir);
    if (L.kind === 0) { d[o] = dir[0]; d[o + 1] = dir[1]; d[o + 2] = dir[2]; }
    else { d[o] = L.pos[0]; d[o + 1] = L.pos[1]; d[o + 2] = L.pos[2]; }
    d[o + 3] = L.range || 0;
    d[64 + o] = dir[0]; d[64 + o + 1] = dir[1]; d[64 + o + 2] = dir[2]; d[64 + o + 3] = L.kind;
    d[128 + o] = L.color[0]; d[128 + o + 1] = L.color[1]; d[128 + o + 2] = L.color[2];
    d[128 + o + 3] = Math.cos(1.2);
    d[192 + o] = L.intensity; d[192 + o + 1] = Math.cos(0.4);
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
    d[o + 12] = Math.cos(0.4); d[o + 13] = Math.cos(0.8);
    d[o + 14] = L.shadow ?? -1; d[o + 15] = L.shadow !== undefined ? 1 : 0;
  }
  return d;
}
function shadowViewProj(webgpu) {
  const dir = norm3([0.55, 0.72, 0.42]), center = [0, 1.10, 0], half = 5.2;
  const eye = add3(center, scale3(dir, 5.2 + 18.0));
  return mMul(mOrtho(half, 0.3, 28.4, webgpu), mLookAt(eye, center));
}

// ---------------------------------------------------------------------------
// Frame state assembly
// ---------------------------------------------------------------------------
let film, helmet, fox, materials, cubeLevels, cubeHalf, cubeHalfWgpu, sh9, brdf;
let prims, ident, trs, helmetGeo, foxGeo;
let glslSources = null, wgslSources = null;

async function initScene() {
  const [filmResp, helmetResp, foxResp, hdrResp, ...shaderResps] = await Promise.all([
    abortFetch('/project/film.json'),
    getAsset('/project/assets/DamagedHelmet.glb', 40000),
    getAsset('/project/assets/Fox.glb', 40000),
    getAsset('/project/assets/studio_small_09_1k.hdr', 40000),
    abortFetch('/shaders/wgsl_pbr_vs'),
    abortFetch('/shaders/wgsl_pbr_fs'),
    abortFetch('/shaders/wgsl_shadow_vs'),
    abortFetch('/shaders/glsl_pbr_vs'),
    abortFetch('/shaders/glsl_pbr_fs'),
    abortFetch('/shaders/glsl_post_vs'),
    abortFetch('/shaders/glsl_post_fs'),
  ]);
  if (!filmResp.ok) throw new Error('HTTP ' + filmResp.status + ' loading film.json');
  film = await filmResp.json();
  helmet = await readGlb(helmetResp);
  fox = await readGlb(foxResp);
  glslSources = {
    vs: await shaderResps[3].text(), fs: await shaderResps[4].text(),
    post_vs: await shaderResps[5].text(), post_fs: await shaderResps[6].text(),
  };
  wgslSources = {
    vs: await shaderResps[0].text(), fs: await shaderResps[1].text(), shadow: await shaderResps[2].text(),
  };
  if (glslSources.vs.trim() !== GLSL_PBR_VS.trim() || glslSources.fs.trim() !== GLSL_PBR_FS.trim())
    throw new Error('GLSL_PBR descriptor mismatch vs gl-host-bench.js');
  const hp = helmet.meshes[0].primitives[0];
  helmetGeo = { pos: hp.position, nrm: hp.normal, uv: hp.uv, idx: new Uint32Array(hp.indices), count: hp.count };
  helmetGeo.tan = computeTangents(helmetGeo);
  assertFinite('helmet.pos', helmetGeo.pos);
  assertFinite('helmet.tan', helmetGeo.tan);
  const fp = fox.meshes[0].primitives[0];
  const fidx = new Uint32Array(fp.indices);
  const foxBase = { pos: fp.position, uv: fp.uv, idx: fidx, count: fp.count,
                    joints: fp.joints, weights: fp.weights };
  foxBase.nrm = fp.normal || computeSmoothNormals(foxBase, 60.0);
  foxGeo = foxBase;
  materials = makeMaterials(film.seed, [helmet, fox]);
  // CPU shade_pixel_v2 adds mat.emissive + tex.emissive once per light (4)
  // plus once in the pixel tail; the exact showcase shaders reproduce this.
  const be = Number(QS.get('be') || 1.0);
  materials.backdrop.emissive = [0.004 * be, 0.006 * be, 0.012 * be];
  // Both GPU backends use the scene's real HDRI gain (0.055).
  const exactIbl = decodeShowcaseIbl();
  cubeHalf = exactIbl.mips;
  cubeHalfWgpu = cubeHalf;
  sh9 = exactIbl.sh;
  brdf = exactIbl.lut;
  prims = {
    box: buildBox(), plane: buildPlane(), sphere: buildSphere(1, 24, 14),
    cyl: buildCylinder(1, 1, 48), decal: buildDecal(),
  };
  ident = m4id();

}

function prepareFrame(job) {
  const t = job.time_s, w = job.width, h = job.height;
  const fade = (0.38 + 0.62 * ramp(0.0, 0.55, t)) * (1.0 - 0.65 * ramp(29.1, 30.0, t));
  const camera = cameraAt(t, w / h);
  const lights = lightArray(t, fade);
  for (let i = 0; i < lights.length; i++) {
    assertFinite('light.pos', lights[i].pos);
    assertFinite('light.dir', lights[i].dir);
    assertFinite('light.color', lights[i].color);
    if (!Number.isFinite(lights[i].intensity)) throw new Error('non-finite light intensity');
  }
  assertFinite('camera.eye', camera.eye);
  assertFinite('camera.viewProj', camera.viewProj);
  const base = [];
  const add = (geo, matName, model, opts = {}) =>
    base.push({ geo, matName, model, skin: opts.skin || null, skinned: !!opts.skinned });
  trs = buildDrawList(prims, add);
  // Helmet: +90 X glTF node rotation + slow Y spin.
  const qGlTF = [0.7071068, 0, 0, 0.7071068];
  const qSpin = quatMul(quatY(-1.25 + t * 0.085), qGlTF);
  add(helmetGeo, 'helmet', mQuatTrs([0, 1.49, 0], [0.72, 0.72, 0.72], qSpin));
  // Fox: Walk clip on an arc around the pedestal (scene.blood 5C).
  const arc = (t - 13.5) * 0.060 + ramp(23.0, 30.0, t) * 0.75, radius = 1.85;
  const fx = radius * Math.sin(arc), fz = radius * Math.cos(arc);
  const yaw = arc + 1.5707963 + 0.06 * Math.sin(t * 0.9);
  base[8].model = mTRS([fx, 0.0025, fz], [1.10, 1.0, 0.65], 0, yaw);
  const sk = evalSkin(fox, t);
  assertFinite('skin.palette', sk.palette);
  const foxModel = mQuatTrs([fx, 0.004, fz], [0.0125, 0.0125, 0.0125], quatY(yaw));
  assertFinite('fox.model', foxModel);
  add(foxGeo, 'fox', foxModel, { skinned: true, skin: sk.palette });
  return { job, t, fade, camera, lights, draws: base, sk };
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
  gl.getExtension('OES_texture_float_linear');
  const timer = attachGpuTimer(gl);
  host.setMemory({ buffer: new ArrayBuffer(65536) });
  const session = host.gl_create_session(w, h);
  const cp = (v, f) => host.bench().cp(v, f);
  const dbgPbr = SHOWCASE_GLSL_PBR_FS.replace(
    'out_color = vec4(max(color + idiff + ispec + surfEm, vec3(0.0)), alpha);',
    QS.get('only') === 'direct' ? 'out_color = vec4(max(color, vec3(0.0)), alpha);'
    : QS.get('only') === 'indirect' ? 'out_color = vec4(max(idiff + ispec, vec3(0.0)), alpha);'
    : QS.get('only') === 'albedo' ? 'out_color = vec4(albedo, alpha);'
    : QS.get('only') === 'ndv' ? 'out_color = vec4(vec3(max(dot(nd, v), 0.0)), alpha);'
    : 'out_color = vec4(max(color + idiff + ispec + surfEm, vec3(0.0)), alpha);');
  const pbrFs = dbgPbr
    .replace('out vec4 out_color;', 'layout(location = 0) out vec4 out_color;\nlayout(location = 1) out float out_lin_depth;')
    .replace('uniform mat4 view_proj;', 'uniform mat4 view_proj;\nuniform mat4 inverse_view_proj;\nuniform vec2 shade_size;')
    .replace('out_color = vec4(max(color + idiff + ispec + surfEm, vec3(0.0)), alpha);',
             'out_color = vec4(max(color + idiff + ispec + surfEm, vec3(0.0)), alpha);\n    out_lin_depth = gl_FragCoord.z;');
  const pbrProg = cp(SHOWCASE_PBR_VS_NORMAL_FIX(GLSL_PBR_VS), pbrFs);
  const U = n => gl.getUniformLocation(pbrProg, n);
  const shadowProg = cp(GLSL_PBR_VS, '#version 300 es\nprecision highp float;\nout vec4 out_color;\nvoid main(){out_color=vec4(1.0);}');
  const SU = n => gl.getUniformLocation(shadowProg, n);
  const P = SHOWCASE_POST_GLSL;
  const ssaoProg = cp(P.vs, P.ssao), brightProg = cp(P.vs, P.bright);
  const downProg = cp(P.vs, P.downsample), upProg = cp(P.vs, P.upsample);
  const compProg = cp(P.vs, P.composite), fxaaProg = cp(P.vs, P.fxaa);
  const vigProg = cp(P.vs, P.vignette), grainProg = cp(P.vs, P.grain);
  const postProg = cp(P.vs, P.final);
  const sdecF32 = (() => {
    const bits = atob(SHOWCASE_SDEC_B64);
    const dv = new DataView(new ArrayBuffer(1024));
    for (let i = 0; i < 1024; i++) dv.setUint8(i, bits.charCodeAt(i));
    const out = new Float32Array(256);
    for (let i = 0; i < 256; i++) out[i] = dv.getFloat32(i * 4, true);
    return out;
  })();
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
  const mkTex2d = (w0, h0, internal, fmt, typ, filter, data = null) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w0, h0, 0, fmt, typ, data);
    return t;
  };
  const mkFbo = (tex, depth = null) => {
    const f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    if (depth) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
      throw new Error('FBO incomplete: ' + gl.checkFramebufferStatus(gl.FRAMEBUFFER));
    return f;
  };
  const sceneHdr = mkTex2d(w, h, gl.RGBA32F, gl.RGBA, gl.FLOAT, gl.NEAREST);
  const sceneDepth = mkTex2d(w, h, gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, gl.NEAREST);
  const sceneFbo = mkFbo(sceneHdr, sceneDepth);
  const F32 = (tw, th) => mkTex2d(tw, th, gl.RGBA32F, gl.RGBA, gl.FLOAT, gl.NEAREST);
  const ssaoTex = F32(w, h), brightTex = F32(w, h);
  const ssaoFbo = mkFbo(ssaoTex), brightFbo = mkFbo(brightTex);
  const hw = w >> 1, hh = h >> 1, qw = hw >> 1, qh = hh >> 1, ew = qw >> 1, eh = qh >> 1;
  const half0 = F32(hw, hh), half1 = F32(hw, hh);
  const quarter0 = F32(qw, qh), quarter1 = F32(qw, qh);
  const eighth = F32(ew, eh);
  const half0Fbo = mkFbo(half0), half1Fbo = mkFbo(half1);
  const quarter0Fbo = mkFbo(quarter0), quarter1Fbo = mkFbo(quarter1), eighthFbo = mkFbo(eighth);
  const compTex = F32(w, h), fxaaTex = F32(w, h), vigTex = F32(w, h), grainTex = F32(w, h);
  const compFbo = mkFbo(compTex), fxaaFbo = mkFbo(fxaaTex), vigFbo = mkFbo(vigTex), grainFbo = mkFbo(grainTex);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const tex2d = (data, w0, h0, nearest = false, flip = false, hdr = false) => {
    if (data.length === 4 && w0 * h0 > 1) {
      const full = new data.constructor(w0 * h0 * 4);
      for (let i = 0; i < full.length; i += 4) full.set(data, i);
      data = full;
    }
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, nearest ? gl.NEAREST : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, nearest ? gl.NEAREST : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flip);
    const isF32 = data instanceof Float32Array;
    if (isF32) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w0, h0, 0, gl.RGBA, gl.FLOAT, data);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, hdr ? gl.RGBA16F : gl.RGBA8, w0, h0, 0, gl.RGBA,
        hdr ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, hdr ? floatRgbaToHalf(data) : data);
    }
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    return t;
  };
  const mapTextures = {};
  for (const [name, m] of Object.entries(materials)) {
    const f = m.flipY, W = m.width, H = m.height;
    mapTextures[name] = {
      base: tex2d(m.baseF32 || m.base, W, H, false, f), norm: tex2d(m.normF32 || m.norm, W, H, false, f),
      orm: tex2d(m.ormF32 || m.orm, W, H, false, f),
      em: tex2d(m.emHdr || m.emF32 || m.em, W, H, false, f, !!m.emHdr),
      ao: tex2d(m.aoF32 || m.ao, W, H, false, f), alpha: tex2d(m.alphaF32 || m.alpha, W, H, false, f),
    };
  }
  const iblCubes = cubeHalf.map(lvl => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, t);
    for (let face = 0; face < 6; face++)
      gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + face, 0, gl.RGBA16F,
                    lvl.size, lvl.size, 0, gl.RGBA, gl.HALF_FLOAT, lvl.faces[face]);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
    return t;
  });
  const brdfTex = tex2d(brdf, 16, 16, true, false, true);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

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

  const lightUbo = gl.createBuffer();
  gl.bindBuffer(gl.UNIFORM_BUFFER, lightUbo);
  gl.bufferData(gl.UNIFORM_BUFFER, PBR_LAYOUT.ubo_bytes, gl.DYNAMIC_DRAW);
  const bi = gl.getUniformBlockIndex(pbrProg, 'LightBlock');
  gl.uniformBlockBinding(pbrProg, bi, PBR_LAYOUT.ubo_binding);
  gl.bindBufferBase(gl.UNIFORM_BUFFER, PBR_LAYOUT.ubo_binding, lightUbo);

  const meshCache = new Map(), meshIds = new WeakMap();
  let nextMeshId = 1;
  const getMesh = (g, skinned) => {
    if (!meshIds.has(g)) meshIds.set(g, nextMeshId++);
    const key = meshIds.get(g) + ':' + (skinned ? 1 : 0);
    if (meshCache.has(key)) return meshCache.get(key);
    const packed = packGL48(g, skinned ? g.joints : null, skinned ? g.weights : null);
    gl.bindVertexArray(null);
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
  const postPass = (fbo, w0, h0, prog, setup) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, w0, h0);
    gl.useProgram(prog);
    setup(n => gl.getUniformLocation(prog, n));
    gl.bindVertexArray(postVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  const bindPostTex = (u, name, unit, tex) => {
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(u(name), unit);
  };
  const adapter = (() => {
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    return dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  })();
  return {
    adapter, timer,
    render(state) {
      const { camera, lights, draws, fade, job } = state;
      const exposure = EXPOSURE_SCALE * fade;
      const smvp = shadowViewProj(false);
      for (let u = 0; u < 16; u++) {
        gl.activeTexture(gl.TEXTURE0 + u);
        gl.bindTexture(gl.TEXTURE_2D, null);
      }
      gl.bindTexture(gl.TEXTURE_CUBE_MAP, null);
      gl.activeTexture(gl.TEXTURE0);
      const errs = [];
      while (gl.getError() !== gl.NO_ERROR) {}
      const checkErr = (stage) => {
        const e = gl.getError();
        if (e !== gl.NO_ERROR && errs.length < 8) errs.push(stage + ':gl=' + e);
      };
      // Shadow depth pass (CPU shadow_light_view_proj, 1024^2, no culling).
      gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFbo);
      checkErr('shadow:bindfbo');
      gl.viewport(0, 0, SH, SH);
      gl.colorMask(false, false, false, false);
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
      gl.disable(gl.CULL_FACE);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      checkErr('shadow:clear');
      gl.useProgram(shadowProg);
      gl.uniformMatrix4fv(SU('view_proj'), false, smvp);
      gl.uniform1i(SU('pbr_flags'), 0);
      for (const d of draws) {
        if (d.matName === 'decal') continue;
        const mesh = getMesh(d.geo, d.skinned);
        gl.bindVertexArray(mesh.vao);
        gl.uniformMatrix4fv(SU('model'), false, d.model);
        gl.uniform1i(SU('pbr_flags'), d.skinned ? 2 : 0);
        if (d.skinned) gl.uniformMatrix4fv(SU('bones[0]'), false, d.skin);
        gl.drawElements(gl.TRIANGLES, mesh.idx, gl.UNSIGNED_INT, 0);
        checkErr('shadow:draw ' + d.matName);
      }
      checkErr('shadow');
      gl.colorMask(true, true, true, true);
      // Main PBR pass into linear HDR + depth.
      timer.begin();
      gl.bindFramebuffer(gl.FRAMEBUFFER, sceneFbo);
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 1); gl.clearDepth(1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
      gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
      gl.useProgram(pbrProg);
      const ubo = packGlLights(lights, 1, 0, sh9);
      gl.bindBuffer(gl.UNIFORM_BUFFER, lightUbo);
      gl.bufferSubData(gl.UNIFORM_BUFFER, 0, ubo);
      gl.uniformMatrix4fv(U('view_proj'), false, camera.viewProj);
      gl.uniformMatrix4fv(U('inverse_view_proj'), false, m4inv(camera.viewProj));
      gl.uniform2f(U('shade_size'), w, h);
      gl.uniform3fv(U('camera_pos'), camera.eye);
      gl.uniform1f(U('ibl_intensity'), 1.0);
      for (let c = 0; c < 4; c++) {
        gl.uniformMatrix4fv(U('light_view_proj[' + c + ']'), false, smvp);
        gl.activeTexture(gl.TEXTURE0 + PBR_LAYOUT.unit.shadow + c);
        gl.bindTexture(gl.TEXTURE_2D, depthTex);
        gl.uniform1i(U('shadow_maps[' + c + ']'), PBR_LAYOUT.unit.shadow + c);
      }
      gl.uniform3fv(U('sh_coeffs[0]'), sh9);
      for (let k = 0; k < 3; k++) bindTex('ibl_cube' + k, [10, 13, 14][k], iblCubes[k], gl.TEXTURE_CUBE_MAP);
      bindTex('brdf_lut', PBR_LAYOUT.unit.brdf, brdfTex);
      bindTex('transmission_sampler', PBR_LAYOUT.unit.morph + 1, mapTextures.white.base);
      gl.uniform2f(U('transmission_size'), job.width, job.height);
      gl.uniform4f(U('uv_params'), 1, 1, 0, 0);
      gl.uniform4f(U('shadow_params'), 0.00098828, 0.02048828, 0.08, 1);
      for (const d of draws) {
        const mesh = getMesh(d.geo, d.skinned);
        const m = materials[d.matName] || materials.white, tx = mapTextures[d.matName] || mapTextures.white;
        gl.bindVertexArray(mesh.vao);
        if (d.matName === 'helmet') { gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); }
        else gl.disable(gl.CULL_FACE);
        gl.uniformMatrix4fv(U('model'), false, d.model);
        gl.uniform1i(U('pbr_flags'), d.skinned ? 2 : 0);
        if (d.skinned) gl.uniformMatrix4fv(U('bones[0]'), false, d.skin);
        gl.uniform4fv(U('pbr_base_factor'), m.baseFactor);
        gl.uniform4f(U('pbr_emissive'), ...m.emissive, 1);
        gl.uniform4f(U('pbr_params'), m.metallic, m.roughnessFactor, 1, 1);
        gl.uniform1i(U('map_mask'), m.mapMask);
        bindTex('base_map', PBR_LAYOUT.unit.base, tx.base);
        bindTex('normal_map', PBR_LAYOUT.unit.normal, tx.norm);
        bindTex('orm_map', PBR_LAYOUT.unit.orm, tx.orm);
        bindTex('emissive_map', PBR_LAYOUT.unit.emissive, tx.em);
        bindTex('ao_map', PBR_LAYOUT.unit.ao, tx.ao);
        bindTex('alpha_map', PBR_LAYOUT.unit.alpha, tx.alpha);
        gl.drawElements(gl.TRIANGLES, mesh.idx, gl.UNSIGNED_INT, 0);
        checkErr('pbr:draw ' + d.matName);
      }
      checkErr('pbr');
      // Exact CPU post stack.
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
      gl.depthMask(false);
      if (QS.has('dbghdr')) {
        timer.end();
        gl.bindFramebuffer(gl.FRAMEBUFFER, sceneFbo);
        const f32 = new Float32Array(w * h * 4);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.FLOAT, f32);
        const raw = new Uint8Array(f32.buffer);
        const flip = new Uint8Array(raw.length);
        const stride = w * 16;
        for (let y = 0; y < h; y++)
          flip.set(raw.subarray((h - 1 - y) * stride, (h - y) * stride), y * stride);
        return { raw: flip, gpu_ms: timer.collect(), adapter, gpu_error: errs.length ? errs.join(' | ') : null };
      }
      postPass(ssaoFbo, w, h, ssaoProg, u => {
        bindPostTex(u, 'hdr_tex', 0, sceneHdr);
        bindPostTex(u, 'depth_tex', 1, sceneDepth);
        gl.uniform4f(u('p'), w, h, 0.01, QS.has('nossao') ? 0 : 0.75);
      });
      postPass(brightFbo, w, h, brightProg, u => bindPostTex(u, 'hdr_tex', 0, ssaoTex));
      postPass(half0Fbo, hw, hh, downProg, u => bindPostTex(u, 'hdr_tex', 0, brightTex));
      postPass(quarter0Fbo, qw, qh, downProg, u => bindPostTex(u, 'hdr_tex', 0, half0));
      postPass(eighthFbo, ew, eh, downProg, u => bindPostTex(u, 'hdr_tex', 0, quarter0));
      postPass(quarter1Fbo, qw, qh, upProg, u => {
        bindPostTex(u, 'hdr_tex', 0, eighth);
        bindPostTex(u, 'dst_tex', 1, quarter0);
        gl.uniform4f(u('p'), qw, qh, 0, 0);
      });
      postPass(half1Fbo, hw, hh, upProg, u => {
        bindPostTex(u, 'hdr_tex', 0, quarter1);
        bindPostTex(u, 'dst_tex', 1, half0);
        gl.uniform4f(u('p'), hw, hh, 0, 0);
      });
      postPass(compFbo, w, h, compProg, u => {
        bindPostTex(u, 'hdr_tex', 0, ssaoTex);
        bindPostTex(u, 'bloom_tex', 1, half1);
        gl.uniform4f(u('p'), w, h, QS.has('nobloom') ? 0 : 0.18, 0);
      });
      postPass(fxaaFbo, w, h, fxaaProg, u => bindPostTex(u, 'hdr_tex', 0, compTex));
      postPass(vigFbo, w, h, vigProg, u => bindPostTex(u, 'hdr_tex', 0, fxaaTex));
      postPass(grainFbo, w, h, grainProg, u => {
        bindPostTex(u, 'hdr_tex', 0, vigTex);
        gl.uniform4f(u('p'), w, h, job.frame_index + 1, QS.has('nograin') ? 0 : 0.0008);
      });
      postPass(null, w, h, postProg, u => {
        bindPostTex(u, 'hdr_tex', 0, grainTex);
        gl.uniform4f(u('post_params'), exposure, QS.has('qbyte') ? 1 : 0, 0, w);
        gl.uniform1fv(u('sdec[0]'), sdecF32);
      });
      checkErr('post');
      timer.end();
      const gpuMs = timer.collect();
      const rawBottom = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, rawBottom);
      const raw = new Uint8Array(rawBottom.length);
      const stride = w * 4;
      for (let y = 0; y < h; y++)
        raw.set(rawBottom.subarray((h - 1 - y) * stride, (h - y) * stride), y * stride);
      return { raw, gpu_ms: gpuMs, adapter, gpu_error: errs.length ? errs.join(' | ') : null };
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
  const device = host.device;
  const readback = new Uint8Array(w * h * 4);
  host.setMemory({ buffer: readback.buffer });
  const session = host.wgpu_create_session(w, h);
  const s = host.sessions[session - 1];
  const wgslPbrFs = SHOWCASE_WGSL_PBR_FS
    .replace('@fragment fn fs(i: VSOut) -> @location(0) vec4f {',
             'struct FOut{@location(0) color:vec4f,@location(1) lindepth:f32};\n@fragment fn fs(i: VSOut) -> FOut {')
    .replace('return vec4f(max(color + idiff + ispec + surfEm, vec3f(0.0)), alpha);',
             'var fout:FOut; fout.color=vec4f(max(color + idiff + ispec + surfEm, vec3f(0.0)), alpha); fout.lindepth=i.pos.z; return fout;');
  const chk = await device.createShaderModule({ code: wgslPbrFs }).getCompilationInfo();
  const wsErr = chk.messages.filter(m => m.type === 'error').map(m => m.lineNum + ':' + m.linePos + ' ' + m.message);
  if (wsErr.length) throw new Error('WGSL PBR FS: ' + wsErr.join(' | '));
  const wgslPbrVs = SHOWCASE_WGSL_PBR_VS_FIX(wgslSources.vs);
  s.hdr.destroy();
  s.hdr = device.createTexture({ size: [w, h], format: 'rgba32float',
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
  const pbrVertexLayout = () => [{ arrayStride: 104, attributes: [
    ['float32x3',0],['float32x3',12],['float32x2',24],['float32x2',32],
    ['float32x4',40],['uint32x4',56],['float32x4',72],['float32x4',88]]
    .map(([format, offset], k) => ({ shaderLocation: k, format, offset })) },
    { arrayStride: 96, stepMode: 'instance',
      attributes: [8,9,10,11,12,13].map((l, k) => ({ shaderLocation: l, offset: k * 16, format: 'float32x4' })) }];
  if (!host.wgpu_pbr_bind_groups(session, {})) throw new Error('pbr bind groups failed: ' + (host.error || s.lastError || 'unknown'));
  const pbrPipe = await device.createRenderPipelineAsync({
    layout: s.pbrLayouts.p,
    vertex: { module: device.createShaderModule({ code: wgslPbrVs }), entryPoint: 'vs',
      buffers: pbrVertexLayout() },
    fragment: { module: device.createShaderModule({ code: wgslPbrFs }), entryPoint: 'fs',
      targets: [{ format: 'rgba32float' }, { format: 'r32float' }] },
    primitive: { topology: 'triangle-list', cullMode: 'none' },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' },
  });
  s.pipelines.push(pbrPipe);
  const helmetPipe = await device.createRenderPipelineAsync({
    layout: s.pbrLayouts.p,
    vertex: { module: device.createShaderModule({ code: wgslPbrVs }), entryPoint: 'vs',
      buffers: [{ arrayStride: 104, attributes: [
        ['float32x3',0],['float32x3',12],['float32x2',24],['float32x2',32],
        ['float32x4',40],['uint32x4',56],['float32x4',72],['float32x4',88]]
        .map(([format, offset], k) => ({ shaderLocation: k, format, offset })) },
      { arrayStride: 96, stepMode: 'instance',
        attributes: [8,9,10,11,12,13].map((l, k) => ({ shaderLocation: l, offset: k * 16, format: 'float32x4' })) }] },
    fragment: { module: device.createShaderModule({ code: wgslPbrFs }), entryPoint: 'fs',
      targets: [{ format: 'rgba32float' }, { format: 'r32float' }] },
    primitive: { topology: 'triangle-list', cullMode: 'back' },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' },
  });
  s.pipelines.push(helmetPipe);
  const helmetPipeHandle = s.pipelines.length;
  const shadowPipe = await host.wgpu_pbr_shadow_pipeline(session, 1, wgslSources.shadow);
  if (!shadowPipe) throw new Error(host.error || 'wgpu_pbr_shadow_pipeline failed');
  const G = s.pbrGroups;
  const shadowTex = device.createTexture({ size: [1024, 1024, 4], format: 'depth32float',
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
  const shadowUbo = device.createBuffer({ size: 304, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  s.buffers.push(shadowUbo);
  const csmPipe = await device.createRenderPipelineAsync({
    layout: 'auto',
    vertex: {
      module: device.createShaderModule({ code: wgslSources.shadow }), entryPoint: 'vs',
      buffers: [{
        arrayStride: 104,
        attributes: [['float32x3',0],['float32x3',12],['float32x2',24],['float32x2',32],
                     ['float32x4',40],['uint32x4',56],['float32x4',72],['float32x4',88]]
          .map(([format, offset], k) => ({ shaderLocation: k, format, offset })),
      }, {
        arrayStride: 96, stepMode: 'instance',
        attributes: [8,9,10,11,12,13].map((l, k) => ({ shaderLocation: l, offset: k * 16, format: 'float32x4' })),
      }],
    },
    primitive: { topology: 'triangle-list', cullMode: 'none' },
    depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less' },
  });
  const sLo = csmPipe.getBindGroupLayout(0);
  const shadowBG = [0, 1, 2, 3].map(c => {
    const ib = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(ib, 0, new Float32Array([c, 0, 0, 0]));
    s.buffers.push(ib);
    return device.createBindGroup({ layout: sLo, entries: [
      { binding: 0, resource: { buffer: shadowUbo } },
      { binding: 1, resource: { buffer: ib } },
    ] });
  });
  const downsampleHalf = (lvl) => {
    const s = lvl.size, d = s >> 1;
    const faces = [];
    const hf = (bits) => {
      const e = (bits >>> 10) & 31, m = bits & 1023;
      return e === 0 ? Math.pow(2, -14) * (m / 1024)
           : e === 31 ? 1 : Math.pow(2, e - 15) * (1 + m / 1024);
    };
    for (let f = 0; f < 6; f++) {
      const src = lvl.faces[f], out = new Float32Array(d * d * 4);
      for (let y = 0; y < d; y++) for (let x = 0; x < d; x++)
        for (let c = 0; c < 4; c++) {
          const i0 = ((y * 2) * s + x * 2) * 4 + c, i1 = i0 + 4;
          const i2 = ((y * 2 + 1) * s + x * 2) * 4 + c, i3 = i2 + 4;
          out[(y * d + x) * 4 + c] = (hf(src[i0]) + hf(src[i1]) + hf(src[i2]) + hf(src[i3])) * 0.25;
        }
      faces.push(floatRgbaToHalf(out));
    }
    return { size: d, faces };
  };
  cubeHalfWgpu = [cubeHalfWgpu[0], cubeHalfWgpu[2]];
  const L = cubeHalfWgpu[0].size;
  const cubeTex = device.createTexture({
    size: [L, L, 6], format: 'rgba16float', mipLevelCount: 2,
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  for (let level = 0; level < cubeHalfWgpu.length; level++) {
    const lvl = cubeHalfWgpu[level], row = lvl.size * 8;
    for (let face = 0; face < 6; face++) {
      device.queue.writeTexture({ texture: cubeTex, origin: [0, 0, face], mipLevel: level },
        lvl.faces[face], { bytesPerRow: row }, [lvl.size, lvl.size]);
    }
  }
  const brdfTex = device.createTexture({
    size: [16, 16], format: 'rgba16float',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  device.queue.writeTexture({ texture: brdfTex }, floatRgbaToHalf(brdf),
    { bytesPerRow: 16 * 8 }, [16, 16]);
  const samp = device.createSampler({ magFilter: 'linear', minFilter: 'linear',
    addressModeU: 'repeat', addressModeV: 'repeat' });
  const csamp = device.createSampler({ compare: 'less', magFilter: 'linear', minFilter: 'linear' });
  const esamp = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  const P = pbrPipe;
  const mapTextures = {};
  for (const [name, m] of Object.entries(materials)) {
    const flipRows = (data, rowFloats) => {
      if (!m.flipY) return data;
      const out = new data.constructor(data.length), row = m.width * rowFloats;
      for (let y = 0; y < m.height; y++)
        out.set(data.subarray((m.height - 1 - y) * row, (m.height - y) * row), y * row);
      return out;
    };
    const mk = (data, hdr) => {
      if (data.length === 4 && m.width * m.height > 1) {
        const full = new data.constructor(m.width * m.height * 4);
        for (let i = 0; i < full.length; i += 4) full.set(data, i);
        data = full;
      }
      if (hdr || data instanceof Float32Array) {
        const t = device.createTexture({ size: [m.width, m.height], format: 'rgba16float',
          usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
        device.queue.writeTexture({ texture: t }, floatRgbaToHalf(flipRows(data, 4)),
          { bytesPerRow: m.width * 8 }, [m.width, m.height]);
        return t.createView();
      }
      const t = device.createTexture({ size: [m.width, m.height], format: 'rgba8unorm',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
      device.queue.writeTexture({ texture: t }, flipRows(data, 4),
        { bytesPerRow: m.width * 4 }, [m.width, m.height]);
      return t.createView();
    };
    let emHdr = m.emHdr;
    if (!emHdr && m.emissive.some(v => v > 0)) {
      emHdr = new Float32Array(m.width * m.height * 4);
      for (let i = 0; i < m.width * m.height; i++) {
        emHdr[i * 4] = m.emissive[0] * m.em[i * 4] / 255;
        emHdr[i * 4 + 1] = m.emissive[1] * m.em[i * 4 + 1] / 255;
        emHdr[i * 4 + 2] = m.emissive[2] * m.em[i * 4 + 2] / 255;
        emHdr[i * 4 + 3] = 1;
      }
    }
    const em = emHdr ? mk(emHdr, true) : mk(m.emF32 || rgba8ToFloat(m.em), true);
    mapTextures[name] = [mk(m.baseF32 || m.base, false), mk(m.normF32 || m.norm, false),
                         mk(m.ormF32 || m.orm, false),
                         em, mk(m.aoF32 || m.ao, false), mk(m.alphaF32 || m.alpha, false)];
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
    { binding: 2, resource: shadowTex.createView({ dimension: '2d-array' }) },
    { binding: 3, resource: csamp },
    { binding: 4, resource: esamp },
  ] });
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

  // Exact CPU post-stack targets and pipelines (f32 throughout).
  const TU = GPUTextureUsage;
  const mkPostTex = (tw, th, fmt = 'rgba32float', extra = 0) => device.createTexture({
    size: [tw, th], format: fmt,
    usage: TU.RENDER_ATTACHMENT | TU.TEXTURE_BINDING | extra,
  });
  const hw = w >> 1, hh = h >> 1, qw = hw >> 1, qh = hh >> 1, ew = qw >> 1, eh = qh >> 1;
  const depthTex = device.createTexture({ size: [w, h], format: 'depth24plus',
    usage: TU.RENDER_ATTACHMENT | TU.TEXTURE_BINDING });
  const linDepthTex = mkPostTex(w, h, 'r32float');
  const hdrTex = mkPostTex(w, h, 'rgba32float', TU.COPY_SRC), ssaoTex = mkPostTex(w, h), brightTex = mkPostTex(w, h);
  const half0 = mkPostTex(hw, hh), half1 = mkPostTex(hw, hh);
  const quarter0 = mkPostTex(qw, qh), quarter1 = mkPostTex(qw, qh);
  const eighthTex = mkPostTex(ew, eh);
  const compTex = mkPostTex(w, h), fxaaTex = mkPostTex(w, h), vigTex = mkPostTex(w, h);
  const grainTex = mkPostTex(w, h);
  const finalTex = mkPostTex(w, h, 'rgba32float', TU.COPY_SRC);
  const bytesPerRow = Math.ceil(w * 16 / 256) * 256;
  const readbackBuf = device.createBuffer({ size: bytesPerRow * h,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const Q = SHOWCASE_POST_WGSL;
  const sdecF32 = (() => {
    const bits = atob(SHOWCASE_SDEC_B64);
    const dv = new DataView(new ArrayBuffer(1024));
    for (let i = 0; i < 256; i++) dv.setUint8(i, bits.charCodeAt(i));
    const out = new Float32Array(256);
    for (let i = 0; i < 256; i++) out[i] = dv.getFloat32(i * 4, true);
    return out;
  })();
  const sdecBuf = device.createBuffer({ size: 1024,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(sdecBuf, 0, sdecF32);
  const mkPipe = (fs) => {
    const module = device.createShaderModule({ code: Q.vs + '\n' + fs });
    module.getCompilationInfo().then(inf => {
      for (const m of inf.messages) if (m.type === 'error') host.error = 'WGSL post: ' + m.message;
    }).catch(() => {});
    return device.createRenderPipeline({
      layout: 'auto',
      vertex: { module: device.createShaderModule({ code: Q.vs }), entryPoint: 'vs' },
      fragment: { module, entryPoint: 'fs', targets: [{ format: 'rgba32float' }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
    });
  };
  const uBuf = (floats) => {
    const b = device.createBuffer({ size: Math.max(16, floats.length * 4),
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(b, 0, new Float32Array(floats));
    s.buffers.push(b);
    return b;
  };
  const ssaoPipe = mkPipe(Q.ssao), brightPipe = mkPipe(Q.bright);
  const downPipe = mkPipe(Q.downsample), upPipe = mkPipe(Q.upsample);
  const compPipe = mkPipe(Q.composite), fxaaPipe = mkPipe(Q.fxaa);
  const vigPipe = mkPipe(Q.vignette), grainPipe = mkPipe(Q.grain), finalPipe = mkPipe(Q.final);
  const ssaoBG = device.createBindGroup({ layout: ssaoPipe.getBindGroupLayout(0), entries: [
    { binding: 0, resource: hdrTex.createView() },
    { binding: 1, resource: depthTex.createView() },
    { binding: 2, resource: { buffer: uBuf([w, h, 0.01, QS.has('nossao') ? 0 : 0.75, 0, 0, 0, 0]) } },
  ] });
  const mkBg = (pipe, entries) => device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries });
  const brightBG = mkBg(brightPipe, [{ binding: 0, resource: ssaoTex.createView() }]);
  const downBG = (v) => mkBg(downPipe, [{ binding: 0, resource: v }]);
  const upBG = (src, dst, dw, dh) => mkBg(upPipe, [
    { binding: 0, resource: src }, { binding: 1, resource: dst },
    { binding: 2, resource: { buffer: uBuf([dw, dh, 0, 0]) } },
  ]);
  const downBright = downBG(brightTex.createView());
  const downHalf = downBG(half0.createView());
  const downQuarter = downBG(quarter0.createView());
  const upQuarter = upBG(eighthTex.createView(), quarter0.createView(), qw, qh);
  const upHalf = upBG(quarter1.createView(), half0.createView(), hw, hh);
  const compBG = mkBg(compPipe, [
    { binding: 0, resource: ssaoTex.createView() },
    { binding: 1, resource: half1.createView() },
    { binding: 2, resource: { buffer: uBuf([w, h, 0.18, 0]) } },
  ]);
  const fxaaBG = mkBg(fxaaPipe, [{ binding: 0, resource: compTex.createView() }]);
  const vigBG = mkBg(vigPipe, [{ binding: 0, resource: fxaaTex.createView() }]);
  const grainU = uBuf([w, h, 1, 0.0008]);
  const grainBG = mkBg(grainPipe, [
    { binding: 0, resource: vigTex.createView() },
    { binding: 1, resource: { buffer: grainU } },
  ]);
  const finalU = uBuf([1.12, 0, 0, 0]);
  const finalBG = mkBg(finalPipe, [
    { binding: 0, resource: grainTex.createView() },
    { binding: 1, resource: { buffer: finalU } },
  ]);
  const runPost = (enc, frameIndex, exposure) => {
    device.queue.writeBuffer(grainU, 0, new Float32Array([w, h, frameIndex + 1, QS.has('nograin') ? 0 : 0.0008]));
    device.queue.writeBuffer(finalU, 0, new Float32Array([exposure, QS.has('qbyte') ? 1 : 0, 0, 0]));
    const step = (pipe, bg, view) => {
      const pass = enc.beginRenderPass({ colorAttachments: [{
        view, clearValue: { r: 0, g: 0, b: 0, a: 1 }, loadOp: 'clear', storeOp: 'store' }] });
      pass.setPipeline(pipe); pass.setBindGroup(0, bg); pass.draw(3); pass.end();
    };
    step(ssaoPipe, ssaoBG, ssaoTex.createView());
    step(brightPipe, brightBG, brightTex.createView());
    step(downPipe, downBright, half0.createView());
    step(downPipe, downHalf, quarter0.createView());
    step(downPipe, downQuarter, eighthTex.createView());
    step(upPipe, upQuarter, quarter1.createView());
    step(upPipe, upHalf, half1.createView());
    step(compPipe, compBG, compTex.createView());
    step(fxaaPipe, fxaaBG, fxaaTex.createView());
    step(vigPipe, vigBG, vigTex.createView());
    step(grainPipe, grainBG, grainTex.createView());
    step(finalPipe, finalBG, finalTex.createView());
  };

  const adapter = (() => { const i = host.adapter.info || {}; return [i.vendor, i.architecture, i.description].filter(Boolean).join(' ') || 'WebGPU adapter'; })();
  const meshCache = new Map();
  const getMesh = (g, skinned, drawIdx) => {
    const key = 'd' + drawIdx;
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
      const smvp = shadowViewProj(true);
      for (let c = 0; c < 4; c++) shData.set(smvp, c * 16);
      shData.set([12, 35, 80, 120, 0.00098828, 0.02048828, 1, 0.08, 1, 4, 1 / 1024, 1 / 1024], 64);
      device.queue.writeBuffer(G.shadow, 0, shData);
      device.queue.writeBuffer(shadowUbo, 0, shData);
      const frameData = new Float32Array(56);
      frameData.set(viewProj, 0); frameData.set(camera.view, 16);
      frameData.set(m4inv(viewProj), 32);
      frameData.set([camera.eye[0], camera.eye[1], camera.eye[2], 0], 48);
      frameData.set([1, w, 0, h], 52);
      device.queue.writeBuffer(G.frame, 0, frameData);
      device.queue.writeBuffer(G.lights, 0, packWgpuLights(lights));
      const envData = new Float32Array(44);
      for (let k = 0; k < 9; k++) envData.set([sh9[k * 3], sh9[k * 3 + 1], sh9[k * 3 + 2], 0], k * 4);
      envData.set([0.004 * fade, 0.006 * fade, 0.011 * fade, 1], 36);
      envData.set([1.0, 5.0, 1.0, 1], 40);
      device.queue.writeBuffer(G.env, 0, envData);
      const morphData = new Float32Array(20);
      morphData[0] = sk.morph[0];
      morphData[16] = sk.jointCount; morphData[17] = 0;
      morphData[18] = draws.find(d => d.skinned)?.geo.count || 0;
      device.queue.writeBuffer(morphSkinned, 0, morphData);
      device.queue.writeBuffer(skinBuf, 0, sk.palette);
      G.g2 = g2;
      const meshes = draws.map((d, di) => getMesh(d.geo, d.skinned, di));
      for (let di = 0; di < draws.length; di++) {
        const m = materials[draws[di].matName] || materials.white;
        const inst = new Float32Array(24);
        inst.set(draws[di].model, 0);
        inst.set([0, 0.005, m.roughnessFactor, m.metallic], 16);
        inst.set([...m.emissive, 1], 20);
        device.queue.writeBuffer(meshes[di].inst, 0, inst);
      }
      device.pushErrorScope('validation');
      const enc = device.createCommandEncoder();
      // Shadow depth pass (1024^2 x4).
      for (let c = 0; c < 4; c++) {
        const sp = enc.beginRenderPass({
          colorAttachments: [],
          depthStencilAttachment: { view: shadowTex.createView({ baseArrayLayer: c, arrayLayerCount: 1, dimension: '2d' }),
            depthClearValue: 1.0, depthLoadOp: 'clear', depthStoreOp: 'store' },
        });
        sp.setPipeline(csmPipe); sp.setBindGroup(0, shadowBG[c]);
        for (let di = 0; di < meshes.length; di++) {
          if (draws[di].matName === 'decal') continue;
          const mesh = meshes[di];
          sp.setVertexBuffer(0, mesh.vb); sp.setVertexBuffer(1, mesh.inst);
          sp.setIndexBuffer(mesh.ib, 'uint32');
          sp.drawIndexed(mesh.idx, 1, 0, 0, 0);
        }
        sp.end();
      }
      // Main PBR pass into linear HDR + depth32float.
      const mp = enc.beginRenderPass({
        colorAttachments: [
          { view: hdrTex.createView(), clearValue: { r: 0, g: 0, b: 0, a: 1 },
            loadOp: 'clear', storeOp: 'store' },
          { view: linDepthTex.createView(), clearValue: { r: 1, g: 0, b: 0, a: 1 },
            loadOp: 'clear', storeOp: 'store' },
        ],
        depthStencilAttachment: { view: depthTex.createView(), depthClearValue: 1.0,
          depthLoadOp: 'clear', depthStoreOp: 'store' },
      });
      for (let di = 0; di < draws.length; di++) {
        const d = draws[di], mesh = meshes[di];
        G.g1 = materialBG[d.matName] || materialBG.white;
        G.g3 = d.skinned ? g3Skinned : g3Static;
        mp.setPipeline(d.matName === 'helmet' ? helmetPipe : P);
        for (let g = 0; g < 4; g++) mp.setBindGroup(g, [G.g0, G.g1, G.g2, G.g3][g]);
        mp.setVertexBuffer(0, mesh.vb); mp.setVertexBuffer(1, mesh.inst);
        mp.setIndexBuffer(mesh.ib, 'uint32');
        mp.drawIndexed(mesh.idx, 1, 0, 0, 0);
      }
      mp.end();
      if (QS.has('dbghdr')) {
        enc.copyTextureToBuffer({ texture: hdrTex }, { buffer: readbackBuf, bytesPerRow }, [w, h]);
      } else runPost(enc, job.frame_index, WGPU_EXPOSURE_SCALE * fade);
      if (!QS.has('dbghdr'))
        enc.copyTextureToBuffer({ texture: finalTex }, { buffer: readbackBuf, bytesPerRow }, [w, h]);
      device.queue.submit([enc.finish()]);
      return { async finish() {
        const err = await device.popErrorScope();
        await device.queue.onSubmittedWorkDone();
        await readbackBuf.mapAsync(GPUMapMode.READ);
        const src = new Uint8Array(readbackBuf.getMappedRange());
        const dv = new DataView(src.buffer, src.byteOffset, src.byteLength);
        if (QS.has('dbghdr')) {
          const out = new Uint8Array(w * h * 16);
          for (let y = 0; y < h; y++) out.set(src.subarray(y * bytesPerRow, y * bytesPerRow + w * 16), y * w * 16);
          return { raw: out, lit: 0, gpu_ms: null, gpu_error: null, adapter };
        }
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          const so = y * bytesPerRow + x * 16, o = (y * w + x) * 4;
          for (let c = 0; c < 3; c++)
            readback[o + c] = Math.round(Math.min(1, Math.max(0, dv.getFloat32(so + c * 4, true))) * 255);
          readback[o + 3] = 255;
        }
        readbackBuf.unmap();
        return { raw: readback, lit: 0, gpu_ms: null,
                 gpu_error: err ? String(err.message) : (host.error || null), adapter };
      } };
    },
    destroy() { host.wgpu_destroy_session(session); },
  };
}


// ---------------------------------------------------------------------------
// Overlay text (Canvas2D approximation of film.json overlays)
// ---------------------------------------------------------------------------
// CPU post stack: vignette (0.22) applied in linear HDR before ACES + sRGB.
// Precomputed byte -> linear * k -> sRGB byte table (k quantized to 1024).
const VIG_Q = 1024;
const VIG_LUT = (() => {
  const t = new Uint8Array(VIG_Q * 256);
  for (let b = 0; b < 256; b++) {
    const c = b / 255;
    const lin = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    for (let q = 0; q < VIG_Q; q++) {
      const v = clamp(lin * (q / (VIG_Q - 1)), 0, 1);
      const s = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 0.4166666666666667) - 0.055;
      t[q * 256 + b] = Math.round(clamp(s, 0, 1) * 255);
    }
  }
  return t;
})();
function applyVignette(raw, w, h, strength = 0.22) {
  if (!(strength > 0)) return raw;
  const cx = (w - 1) * 0.5, cy = (h - 1) * 0.5;
  for (let y = 0; y < h; y++) {
    const dy = (y - cy) / cy;
    for (let x = 0; x < w; x++) {
      const dx = (x - cx) / cx;
      const r = Math.sqrt(dx * dx + dy * dy) * 0.70710678;
      const t = clamp((r - 0.3) / 0.7, 0, 1);
      const k = 1 - strength * (t * t * (3 - 2 * t));
      const q = Math.round(k * (VIG_Q - 1)) * 256;
      const o = (y * w + x) * 4;
      raw[o] = VIG_LUT[q + raw[o]];
      raw[o + 1] = VIG_LUT[q + raw[o + 1]];
      raw[o + 2] = VIG_LUT[q + raw[o + 2]];
    }
  }
  return raw;
}
function drawOverlays(raw, w, h, t) {
  const active = (film.overlays || []).filter(o =>
    (o.start_s === undefined || t >= o.start_s) && (o.end_s === undefined || t <= o.end_s) && o.text);
  for (const o of active) {
    const c = o.color || [1, 1, 1, 1];
    drawSdfText(raw, w, h, o.text, o.x || 0, o.y || 0, o.scale || 1,
      [clamp(c[0], 0, 1), clamp(c[1], 0, 1), clamp(c[2], 0, 1), c[3] ?? 1]);
  }
  return raw;
}

// ---------------------------------------------------------------------------
// Deterministic frame loop / HTTP result protocol
// ---------------------------------------------------------------------------
async function exactMain() {
  const { EXACT_SCENE_FIXTURE } = await import('./exact-scene-fixture.js');
  const { renderExact } = await import('./exact-render.js');
  const fx = EXACT_SCENE_FIXTURE;
  const reportExactError = async (job, err) => {
    const stats = {
      frame_index: job.index, time_s: job.time_s, width: fx.width, height: fx.height,
      backend: BACKEND, seed: job.seed, adapter: 'unavailable',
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
    try {
      const r = await renderExact(BACKEND, fx);
      if (!r.ok) throw new Error(r.error || 'exact render failed');
      const raw = r.bytes;
      let lit = 0;
      for (let i = 0; i < raw.length; i += 4)
        if (Math.max(raw[i], raw[i + 1], raw[i + 2]) > 8) lit++;
      const stats = {
        frame_index: job.index, time_s: job.time_s, width: fx.width, height: fx.height,
        pixel_blake3: blake3Hex(raw), backend: BACKEND, seed: job.seed,
        adapter: BACKEND === 'webgpu' ? 'exact-webgpu' : 'exact-webgl2',
        gpu_error: null, lit_pixels: lit, gpu_ms: null,
      };
      const oc = document.createElement('canvas');
      oc.width = fx.width; oc.height = fx.height;
      oc.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(raw), fx.width, fx.height), 0, 0);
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
      await reportExactError(job, e);
    }
  }
  abortFetch('/bye?token=' + TOKEN, {}, 5000).catch(() => {});
}

async function main() {
  if (QS.get('exact') === '1') return exactMain();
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
      let raw = applyVignette(out.raw, job.width, job.height, 0);
      if (!QS.has('qbyte')) raw = applyCpuExtraSrgb(raw);
      if (QS.has('dbghdr')) {
        const st = {
          frame_index: job.index, time_s: job.time_s, width: job.width, height: job.height,
          pixel_blake3: blake3Hex(raw), backend: BACKEND, seed: job.seed, adapter: renderer.adapter,
          gpu_error: out.gpu_error, lit_pixels: 0, gpu_ms: out.gpu_ms,
        };
        const tiny = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
        await abortFetch(`/result?token=${TOKEN}&index=${job.index}&phase=meta`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ stats: st, png_b64: tiny }),
        }, 20000);
        await abortFetch(`/result?token=${TOKEN}&index=${job.index}&phase=raw`, {
          method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: raw,
        }, 20000);
        currentJob = null;
        continue;
      }
      raw = drawOverlays(raw, job.width, job.height, job.time_s);
      let lit = 0;
      for (let i = 0; i < raw.length; i += 4)
        if (Math.max(raw[i], raw[i + 1], raw[i + 2]) > 8) lit++;
      const stats = {
        frame_index: job.index, time_s: job.time_s, width: job.width, height: job.height,
        pixel_blake3: blake3Hex(raw), backend: BACKEND, seed: job.seed, adapter: renderer.adapter,
        gpu_error: out.gpu_error, lit_pixels: lit, camera_eye: state.camera.eye, floor_stats: [materials.floor.base[0],materials.floor.base[1],materials.floor.base[2],materials.floor.mapMask], norm_stats: (() => { const a = materials.helmet.norm; let mn=255,mx=0,sum=0; for (let i=0;i<a.length;i+=4){ mn=Math.min(mn,a[i]); mx=Math.max(mx,a[i]); sum+=a[i]; } return [mn,mx,Math.round(sum/(a.length/4))]; })(),
        gpu_ms: out.gpu_ms === null || out.gpu_ms === undefined ? null : Math.round(out.gpu_ms * 1000) / 1000,
      };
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
  const text = String(e && e.stack || e);
  document.title = 'HARNESS_ERROR ' + text;
  fetch('/bye?token=' + TOKEN + '&error=' + encodeURIComponent(text)).catch(() => {});
});
