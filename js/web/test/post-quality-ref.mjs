// Independent AO reference for the web post-processing quality benchmark.
// Parses a GLB, builds a BVH over its world-space triangles, rasterizes the
// scene with its own CPU z-buffer at the benchmark resolution and estimates
// ground-truth ambient occlusion by casting many deterministic cosine-weighted
// hemisphere rays per visible pixel. Uses no shader, depth buffer or AO kernel
// from cherry3d or three.js; only the shared scene geometry and camera.
import fs from 'node:fs';

function mat4Mul(a, b) {
  const o = new Float64Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
    o[c * 4 + r] = s;
  }
  return o;
}
function trs(node) {
  if (node.matrix) return Float64Array.from(node.matrix);
  const t = node.translation || [0, 0, 0];
  const q = node.rotation || [0, 0, 0, 1];
  const s = node.scale || [1, 1, 1];
  const [x, y, z, w] = q;
  const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2;
  const yy = y * y2, yz = y * z2, zz = z * z2;
  const wx = w * x2, wy = w * y2, wz = w * z2;
  return new Float64Array([
    (1 - (yy + zz)) * s[0], (xy + wz) * s[0], (xz - wy) * s[0], 0,
    (xy - wz) * s[1], (1 - (xx + zz)) * s[1], (yz + wx) * s[1], 0,
    (xz + wy) * s[2], (yz - wx) * s[2], (1 - (xx + yy)) * s[2], 0,
    t[0], t[1], t[2], 1,
  ]);
}
function transformPoint(m, p) {
  return [
    m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
    m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
    m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
  ];
}
function transformDir(m, d) {
  const x = d[0], y = d[1], z = d[2];
  return [
    m[0] * x + m[4] * y + m[8] * z,
    m[1] * x + m[5] * y + m[9] * z,
    m[2] * x + m[6] * y + m[10] * z,
  ];
}
export function loadGLBTriangles(file) {
  const b = fs.readFileSync(file);
  if (b.readUInt32LE(0) !== 0x46546c67) throw new Error('not GLB: ' + file);
  const jlen = b.readUInt32LE(12);
  const j = JSON.parse(b.subarray(20, 20 + jlen).toString('utf8'));
  let boff = 20 + jlen;
  let bin = null;
  while (boff + 8 <= b.length) {
    const len = b.readUInt32LE(boff), type = b.readUInt32LE(boff + 4);
    if (type === 0x004e4942) { bin = b.subarray(boff + 8, boff + 8 + len); break; }
    boff += 8 + len;
  }
  if (!bin) throw new Error('no BIN chunk: ' + file);
  const comp = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
  const ncomp = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
  function readAcc(idx) {
    const a = j.accessors[idx], v = j.bufferViews[a.bufferView];
    const stride = v.byteStride || comp[a.componentType] * ncomp[a.type];
    const base = (v.byteOffset || 0) + (a.byteOffset || 0);
    const nc = ncomp[a.type], size = comp[a.componentType], out = new Float64Array(a.count * nc);
    for (let v = 0; v < a.count; v++) for (let c = 0; c < nc; c++) {
      const o = base + v * stride + c * size;
      const i = v * nc + c;
      if (a.componentType === 5126) out[i] = bin.readFloatLE(o);
      else if (a.componentType === 5125) out[i] = bin.readUInt32LE(o);
      else if (a.componentType === 5123) out[i] = bin.readUInt16LE(o);
      else if (a.componentType === 5121) out[i] = bin.readUInt8(o);
      else if (a.componentType === 5122) out[i] = bin.readInt16LE(o);
      else out[i] = bin.readInt8(o);
    }
    return out;
  }
  const tris = [];
  const scene = j.scenes[j.scene || 0];
  const visit = (ni, parent) => {
    const node = j.nodes[ni], world = mat4Mul(parent, trs(node));
    if (node.mesh !== undefined) {
      for (const prim of j.meshes[node.mesh].primitives) {
        const pos = readAcc(prim.attributes.POSITION);
        const nor = prim.attributes.NORMAL !== undefined ? readAcc(prim.attributes.NORMAL) : null;
        const idx = prim.indices !== undefined ? readAcc(prim.indices) : null;
        const count = idx ? idx.length : pos.length / 3;
        for (let i = 0; i + 2 < count; i += 3) {
          const ia = idx ? idx[i] : i, ib = idx ? idx[i + 1] : i + 1, ic = idx ? idx[i + 2] : i + 2;
          const a = transformPoint(world, [pos[ia * 3], pos[ia * 3 + 1], pos[ia * 3 + 2]]);
          const b2 = transformPoint(world, [pos[ib * 3], pos[ib * 3 + 1], pos[ib * 3 + 2]]);
          const c = transformPoint(world, [pos[ic * 3], pos[ic * 3 + 1], pos[ic * 3 + 2]]);
          const e1 = [b2[0] - a[0], b2[1] - a[1], b2[2] - a[2]];
          const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
          let fn = [
            e1[1] * e2[2] - e1[2] * e2[1],
            e1[2] * e2[0] - e1[0] * e2[2],
            e1[0] * e2[1] - e1[1] * e2[0],
          ];
          const nl = Math.hypot(fn[0], fn[1], fn[2]) || 1;
          fn = [fn[0] / nl, fn[1] / nl, fn[2] / nl];
          let na = fn, nb = fn, nc = fn;
          if (nor) {
            na = transformDir(world, [nor[ia * 3], nor[ia * 3 + 1], nor[ia * 3 + 2]]);
            nb = transformDir(world, [nor[ib * 3], nor[ib * 3 + 1], nor[ib * 3 + 2]]);
            nc = transformDir(world, [nor[ic * 3], nor[ic * 3 + 1], nor[ic * 3 + 2]]);
            const norm = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
            na = norm(na); nb = norm(nb); nc = norm(nc);
          }
          const min = [Math.min(a[0], b2[0], c[0]), Math.min(a[1], b2[1], c[1]), Math.min(a[2], b2[2], c[2])];
          const max = [Math.max(a[0], b2[0], c[0]), Math.max(a[1], b2[1], c[1]), Math.max(a[2], b2[2], c[2])];
          tris.push({ a, b: b2, c, na, nb, nc, fn, min, max });
        }
      }
    }
    for (const ch of node.children || []) visit(ch, world);
  };
  for (const n of scene.nodes || []) visit(n, new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]));
  return tris;
}

// Flat BVH in typed arrays (9 f32 bounds + 2 i32 children/leaf range per node).
export function buildBVH(tris) {
  const tmp = [];
  const build = (list) => {
    const min = [1e30, 1e30, 1e30], max = [-1e30, -1e30, -1e30];
    for (const t of list) for (let k = 0; k < 3; k++) {
      if (t.min[k] < min[k]) min[k] = t.min[k];
      if (t.max[k] > max[k]) max[k] = t.max[k];
    }
    const id = tmp.length;
    tmp.push({ min, max, left: -1, right: -1, start: 0, count: 0 });
    if (list.length <= 4) { tmp[id].start = 0; tmp[id].count = list.length; tmp[id].list = list; return id; }
    const axis = max[0] - min[0] > max[1] - min[1]
      ? (max[0] - min[0] > max[2] - min[2] ? 0 : 2)
      : (max[1] - min[1] > max[2] - min[2] ? 1 : 2);
    const sorted = list.slice().sort((p, q) => (p.min[axis] + p.max[axis]) - (q.min[axis] + q.max[axis]));
    const mid = sorted.length >> 1;
    tmp[id].left = build(sorted.slice(0, mid));
    tmp[id].right = build(sorted.slice(mid));
    return id;
  };
  if (tris.length) build(tris);
  const order = [];
  const flat = new Float32Array(9 * tmp.length);
  const kids = new Int32Array(2 * tmp.length);
  const leafStart = new Int32Array(tmp.length), leafCount = new Int32Array(tmp.length);
  const collect = (n) => {
    const t = tmp[n];
    for (let k = 0; k < 3; k++) { flat[9 * n + k] = t.min[k]; flat[9 * n + 3 + k] = t.max[k]; }
    if (t.list) {
      kids[2 * n] = -1; leafStart[n] = order.length; leafCount[n] = t.list.length;
      for (const tr of t.list) order.push(tr);
    } else {
      kids[2 * n] = t.left; kids[2 * n + 1] = t.right;
      collect(t.left); collect(t.right);
    }
  };
  if (tmp.length) collect(0);
  const P = new Float32Array(order.length * 9);
  for (let i = 0; i < order.length; i++) {
    const t = order[i];
    P[i * 9] = t.a[0]; P[i * 9 + 1] = t.a[1]; P[i * 9 + 2] = t.a[2];
    P[i * 9 + 3] = t.b[0] - t.a[0]; P[i * 9 + 4] = t.b[1] - t.a[1]; P[i * 9 + 5] = t.b[2] - t.a[2];
    P[i * 9 + 6] = t.c[0] - t.a[0]; P[i * 9 + 7] = t.c[1] - t.a[1]; P[i * 9 + 8] = t.c[2] - t.a[2];
  }
  return { flat, kids, leafStart, leafCount, P, stack: new Int32Array(128) };
}

function anyHit(bvh, ox, oy, oz, dx, dy, dz, maxT) {
  const { flat, kids, leafStart, leafCount, P, stack } = bvh;
  const ix = 1 / (Math.abs(dx) < 1e-12 ? 1e-12 : dx);
  const iy = 1 / (Math.abs(dy) < 1e-12 ? 1e-12 : dy);
  const iz = 1 / (Math.abs(dz) < 1e-12 ? 1e-12 : dz);
  let sp = 0;
  stack[sp++] = 0;
  while (sp > 0) {
    const n = stack[--sp], o = 9 * n;
    let t0 = 0, t1 = maxT;
    let a = (flat[o] - ox) * ix, b = (flat[o + 3] - ox) * ix;
    if (a > b) { const q = a; a = b; b = q; }
    if (a > t0) t0 = a; if (b < t1) t1 = b; if (t0 > t1) continue;
    a = (flat[o + 1] - oy) * iy; b = (flat[o + 4] - oy) * iy;
    if (a > b) { const q = a; a = b; b = q; }
    if (a > t0) t0 = a; if (b < t1) t1 = b; if (t0 > t1) continue;
    a = (flat[o + 2] - oz) * iz; b = (flat[o + 5] - oz) * iz;
    if (a > b) { const q = a; a = b; b = q; }
    if (a > t0) t0 = a; if (b < t1) t1 = b; if (t0 > t1) continue;
    const left = kids[2 * n];
    if (left < 0) {
      const start = leafStart[n], end = start + leafCount[n];
      for (let i = start; i < end; i++) {
        const q = 9 * i;
        const e1x = P[q + 3], e1y = P[q + 4], e1z = P[q + 5];
        const e2x = P[q + 6], e2y = P[q + 7], e2z = P[q + 8];
        const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
        const det = e1x * px + e1y * py + e1z * pz;
        if (det > -1e-12 && det < 1e-12) continue;
        const idet = 1 / det;
        const tx = ox - P[q], ty = oy - P[q + 1], tz = oz - P[q + 2];
        const u = (tx * px + ty * py + tz * pz) * idet;
        if (u < 0 || u > 1) continue;
        const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
        const v = (dx * qx + dy * qy + dz * qz) * idet;
        if (v < 0 || u + v > 1) continue;
        const dist = (e2x * qx + e2y * qy + e2z * qz) * idet;
        if (dist > 1e-4 && dist < maxT) return true;
      }
    } else { stack[sp++] = left; stack[sp++] = kids[2 * n + 1]; }
  }
  return false;
}

function halton(i, b) {
  let f = 1 / b, r = 0;
  while (i > 0) { r += f * (i % b); i = Math.floor(i / b); f /= b; }
  return r;
}
function hash2(x, y) {
  let h = Math.imul(x + 1, 374761393) + Math.imul(y + 1, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return [(h & 0xffff) / 65536, ((h >>> 16) & 0xffff) / 65536];
}

// Camera: column-major view and projection, matching three.js PerspectiveCamera
// and cherry3d's look_at_rh / perspective_rh_zo.
export function cameraMatrices(eye, target, fovRad, near, far, W, H) {
  const f = [target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]];
  const fl = Math.hypot(f[0], f[1], f[2]) || 1;
  f[0] /= fl; f[1] /= fl; f[2] /= fl;
  let s = [f[1] * 0 - f[2] * 1, f[2] * 0 - f[0] * 0, f[0] * 1 - f[1] * 0]; // cross(f, up=(0,1,0)) = (-fz,0,fx)
  s = [-f[2], 0, f[0]];
  const sl = Math.hypot(s[0], s[1], s[2]) || 1;
  s = [s[0] / sl, s[1] / sl, s[2] / sl];
  const u = [s[1] * f[2] - s[2] * f[1], s[2] * f[0] - s[0] * f[2], s[0] * f[1] - s[1] * f[0]];
  const view = new Float64Array([
    s[0], u[0], -f[0], 0,
    s[1], u[1], -f[1], 0,
    s[2], u[2], -f[2], 0,
    -(s[0] * eye[0] + s[1] * eye[1] + s[2] * eye[2]),
    -(u[0] * eye[0] + u[1] * eye[1] + u[2] * eye[2]),
    f[0] * eye[0] + f[1] * eye[1] + f[2] * eye[2], 1,
  ]);
  const t = 1 / Math.tan(fovRad / 2), a = W / H;
  const proj = new Float64Array([
    t / a, 0, 0, 0,
    0, t, 0, 0,
    0, 0, (far + near) / (near - far), -1,
    0, 0, (2 * far * near) / (near - far), 0,
  ]);
  return { view, proj };
}
function xform(m, v) {
  return [
    m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12],
    m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13],
    m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14],
    m[3] * v[0] + m[7] * v[1] + m[11] * v[2] + m[15],
  ];
}

export function buildScene(file) {
  const tris = loadGLBTriangles(file);
  return { tris, nodes: buildBVH(tris) };
}

// Returns { ao, mask, viewPos, viewNor } at resolution W x H (float arrays).
// `rays` cosine-weighted hemisphere rays of max length `radius`.
export function traceAO(scene, eye, target, fovRad, near, far, W, H, radius = 0.25, rays = 128, step = 2) {
  const { view, proj } = cameraMatrices(eye, target, fovRad, near, far, W, H);
  const vp = mat4Mul(proj, view);
  const zbuf = new Float64Array(W * H).fill(1e30);
  const vpBuf = new Float64Array(W * H * 3);
  const vnBuf = new Float64Array(W * H * 3);
  const mask = new Uint8Array(W * H);
  const { tris } = scene;
  // Rasterize world triangles into a z-buffer with interpolated view position/normal.
  for (const t of tris) {
    const va = xform(vp, [t.a[0], t.a[1], t.a[2], 1]);
    const vb = xform(vp, [t.b[0], t.b[1], t.b[2], 1]);
    const vc = xform(vp, [t.c[0], t.c[1], t.c[2], 1]);
    if (va[3] <= 0 || vb[3] <= 0 || vc[3] <= 0) continue;
    const ax = (va[0] / va[3] * 0.5 + 0.5) * W, ay = (va[1] / va[3] * 0.5 + 0.5) * H, az = va[2] / va[3];
    const bx = (vb[0] / vb[3] * 0.5 + 0.5) * W, by = (vb[1] / vb[3] * 0.5 + 0.5) * H, bz = vb[2] / vb[3];
    const cx = (vc[0] / vc[3] * 0.5 + 0.5) * W, cy = (vc[1] / vc[3] * 0.5 + 0.5) * H, cz = vc[2] / vc[3];
    const minX = Math.max(0, Math.floor(Math.min(ax, bx, cx))), maxX = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx)));
    const minY = Math.max(0, Math.floor(Math.min(ay, by, cy))), maxY = Math.min(H - 1, Math.ceil(Math.max(ay, by, cy)));
    const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(area) < 1e-9) continue;
    const invA = 1 / area;
    for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
      const px = x + 0.5, py = y + 0.5;
      const w0 = ((bx - px) * (cy - py) - (cx - px) * (by - py)) * invA;
      const w1 = ((cx - px) * (ay - py) - (ax - px) * (cy - py)) * invA;
      const w2 = 1 - w0 - w1;
      if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
      const zw = w0 * az + w1 * bz + w2 * cz;
      const p = y * W + x;
      if (zw < -1 || zw > 1 || zw >= zbuf[p]) continue;
      // Perspective-correct interpolation weights.
      const iw = w0 / va[3] + w1 / vb[3] + w2 / vc[3];
      const u0 = w0 / va[3] / iw, u1 = w1 / vb[3] / iw, u2 = w2 / vc[3] / iw;
      const wp = [
        u0 * t.a[0] + u1 * t.b[0] + u2 * t.c[0],
        u0 * t.a[1] + u1 * t.b[1] + u2 * t.c[1],
        u0 * t.a[2] + u1 * t.b[2] + u2 * t.c[2],
      ];
      const vp0 = xform(view, [wp[0], wp[1], wp[2], 1]);
      const nm = [
        u0 * t.na[0] + u1 * t.nb[0] + u2 * t.nc[0],
        u0 * t.na[1] + u1 * t.nb[1] + u2 * t.nc[1],
        u0 * t.na[2] + u1 * t.nb[2] + u2 * t.nc[2],
      ];
      const vn = transformDir(view, nm);
      const nl = Math.hypot(vn[0], vn[1], vn[2]) || 1;
      zbuf[p] = zw;
      mask[p] = 1;
      vpBuf[p * 3] = vp0[0]; vpBuf[p * 3 + 1] = vp0[1]; vpBuf[p * 3 + 2] = vp0[2];
      vnBuf[p * 3] = vn[0] / nl; vnBuf[p * 3 + 1] = vn[1] / nl; vnBuf[p * 3 + 2] = vn[2] / nl;
    }
  }
  // Evaluate AO on the subsampled grid (same pixel centres in both engines).
  const gw = Math.floor((W + step - 1) / step), gh = Math.floor((H + step - 1) / step);
  const ao = new Float32Array(gw * gh).fill(1);
  const gmask = new Uint8Array(gw * gh);
  const gpos = new Float32Array(gw * gh * 3);
  const gnor = new Float32Array(gw * gh * 3);
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    const x = gx * step, y = gy * step, p = y * W + x, q = gy * gw + gx;
    if (!mask[p]) continue;
    const P = [vpBuf[p * 3], vpBuf[p * 3 + 1], vpBuf[p * 3 + 2]];
    const N = [vnBuf[p * 3], vnBuf[p * 3 + 1], vnBuf[p * 3 + 2]];
    // World-space origin and normal for BVH queries: world = R^T * view + eye.
    const wP = [
      view[0] * P[0] + view[1] * P[1] + view[2] * P[2] + eye[0],
      view[4] * P[0] + view[5] * P[1] + view[6] * P[2] + eye[1],
      view[8] * P[0] + view[9] * P[1] + view[10] * P[2] + eye[2],
    ];
    const wN = [
      view[0] * N[0] + view[1] * N[1] + view[2] * N[2],
      view[4] * N[0] + view[5] * N[1] + view[6] * N[2],
      view[8] * N[0] + view[9] * N[1] + view[10] * N[2],
    ];
    const nlen = Math.hypot(wN[0], wN[1], wN[2]) || 1;
    wN[0] /= nlen; wN[1] /= nlen; wN[2] /= nlen;
    const origin = [wP[0] + wN[0] * 1e-4, wP[1] + wN[1] * 1e-4, wP[2] + wN[2] * 1e-4];
    // Tangent frame.
    const up = Math.abs(wN[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    let T = [up[1] * wN[2] - up[2] * wN[1], up[2] * wN[0] - up[0] * wN[2], up[0] * wN[1] - up[1] * wN[0]];
    const tl = Math.hypot(T[0], T[1], T[2]) || 1;
    T = [T[0] / tl, T[1] / tl, T[2] / tl];
    const B = [wN[1] * T[2] - wN[2] * T[1], wN[2] * T[0] - wN[0] * T[2], wN[0] * T[1] - wN[1] * T[0]];
    const [s1, s2] = hash2(x, y);
    let hits = 0;
    for (let i = 0; i < rays; i++) {
      const u1 = (halton(i + 1, 2) + s1) % 1;
      const u2 = (halton(i + 1, 3) + s2) % 1;
      const r = Math.sqrt(u1), phi = 2 * Math.PI * u2;
      const c = r * Math.cos(phi), s = r * Math.sin(phi), nz = Math.sqrt(Math.max(0, 1 - u1));
      const d = [
        T[0] * c + B[0] * s + wN[0] * nz,
        T[1] * c + B[1] * s + wN[1] * nz,
        T[2] * c + B[2] * s + wN[2] * nz,
      ];
      if (anyHit(scene.nodes, origin[0], origin[1], origin[2], d[0], d[1], d[2], radius)) hits++;
    }
    gmask[q] = 1;
    ao[q] = 1 - hits / rays;
    gpos[q * 3] = P[0]; gpos[q * 3 + 1] = P[1]; gpos[q * 3 + 2] = P[2];
    gnor[q * 3] = N[0]; gnor[q * 3 + 1] = N[1]; gnor[q * 3 + 2] = N[2];
  }
  return { ao, mask: gmask, gw, gh, step, viewPos: gpos, viewNor: gnor };
}

// CLI: node post-quality-ref.mjs <glb> <yaw> <pitch> <dist> <out.bin>
// Writes gw,gh,step as u32 header followed by float32 AO and u8 mask.
if (process.argv[1] && process.argv[1].endsWith('post-quality-ref.mjs')) {
  const [file, yawS, pitchS, distS, out] = process.argv.slice(2);
  const yaw = +yawS, pitch = +pitchS, dist = +distS;
  const cp = Math.cos(pitch);
  const eye = [dist * cp * Math.sin(yaw), dist * Math.sin(pitch), dist * cp * Math.cos(yaw)];
  const scene = buildScene(file);
  const r = traceAO(scene, eye, [0, 0, 0], 0.9, 0.1, 100, 512, 512, 0.25, 128, 2);
  const head = Buffer.alloc(16);
  head.writeUInt32LE(r.gw, 0); head.writeUInt32LE(r.gh, 4); head.writeUInt32LE(r.step, 8);
  head.writeUInt32LE(r.ao.length, 12);
  fs.writeFileSync(out, Buffer.concat([head,
    Buffer.from(r.ao.buffer, r.ao.byteOffset, r.ao.byteLength),
    Buffer.from(r.mask.buffer, r.mask.byteOffset, r.mask.byteLength)]));
  let n = 0, s = 0, m = 1;
  for (let i = 0; i < r.ao.length; i++) if (r.mask[i]) { n++; s += r.ao[i]; if (r.ao[i] < m) m = r.ao[i]; }
  console.log(JSON.stringify({ file, yaw, pitch, dist, tris: scene.tris.length,
    gw: r.gw, gh: r.gh, covered: n, mean_ao: +(s / n).toFixed(4), min_ao: +m.toFixed(4) }));
}
