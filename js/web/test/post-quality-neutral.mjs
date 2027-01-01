// Independent neutral PBR reference for bench-post-quality.mjs.
//
// Implements the glTF 2.0 metallic-roughness shading equation in an
// independent GLSL shader (neither cherry3d's nor three.js's PBR program),
// with a cosine-weighted HDR irradiance atlas built by deterministic
// spherical quadrature in JavaScript (no PMREM, no prefilter_ggx_cube_mips).
// Geometry, camera, GLTF textures and directional light are shared with both
// engines, so base PBR fidelity is measured against a neutral reference.

import fs from 'node:fs';

export function decodeRgbeHdr(file) {
  const b = fs.readFileSync(file);
  let p = 0;
  while (p < b.length) {
    const e = b.indexOf(10, p);
    if (e < 0) throw new Error('HDR header not terminated');
    if (e === p) { p = e + 1; break; }
    p = e + 1;
  }
  const res = b.toString('latin1', p, b.indexOf(10, p)).trim();
  const [, hS, wS] = res.match(/^-Y (\d+) \+X (\d+)/);
  const W = +wS, H = +hS;
  p = b.indexOf(10, p) + 1;
  const pix = new Float32Array(W * H * 3);
  const scan = new Uint8Array(W * 4);
  for (let y = 0; y < H; y++) {
    if (b[p] === 2 && b[p + 1] === 2 && ((b[p + 2] << 8) | b[p + 3]) === W) {
      p += 4;
      for (let c = 0; c < 4; c++) {
        let x = 0;
        while (x < W) {
          const run = b[p++];
          if (run > 128) {
            const v = b[p++];
            for (let k = 0; k < run - 128; k++) scan[x++ * 4 + c] = v;
          } else {
            for (let k = 0; k < run; k++) scan[x++ * 4 + c] = b[p++];
          }
        }
      }
    } else {
      scan.set(b.subarray(p, p + W * 4)); p += W * 4;
    }
    for (let x = 0; x < W; x++) {
      const o = x * 4, e = scan[o + 3];
      const s = e === 0 ? 0 : Math.pow(2, e - 128) / 255;
      for (let k = 0; k < 3; k++) pix[(y * W + x) * 3 + k] = scan[o + k] * s;
    }
  }
  return { width: W, height: H, pixels: pix };
}

export function buildNeutralIrradianceAtlas(hdr, faceSize = 16, nCos = 32, nPhi = 64) {
  const { width: W, height: H, pixels } = hdr;
  function sample(dx, dy, dz) {
    const u = Math.atan2(dz, dx) / (2 * Math.PI) + 0.5;
    const v = Math.asin(Math.max(-1, Math.min(1, dy))) / Math.PI + 0.5;
    const x = ((u * W - 0.5 + W) % W + W) % W;
    const y = Math.max(0, Math.min(H - 1, (1 - v) * H - 0.5));
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    const x1 = (x0 + 1) % W, y1 = Math.min(H - 1, y0 + 1);
    const out = [0, 0, 0];
    for (let k = 0; k < 3; k++) {
      const a = pixels[(y0 * W + x0) * 3 + k] * (1 - fx) + pixels[(y0 * W + x1) * 3 + k] * fx;
      const c = pixels[(y1 * W + x0) * 3 + k] * (1 - fx) + pixels[(y1 * W + x1) * 3 + k] * fx;
      out[k] = a * (1 - fy) + c * fy;
    }
    return out;
  }
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = a => { const l = Math.hypot(a[0], a[1], a[2]); return a.map(v => v / l); };
  function faceDir(face, u, v) {
    return [norm([1, -v, -u]), norm([-1, -v, u]), norm([u, 1, v]),
            norm([u, -1, -v]), norm([u, -v, 1]), norm([-u, -v, -1])][face];
  }
  const out = new Float32Array(6 * faceSize * faceSize * 4);
  for (let face = 0; face < 6; face++) {
    for (let y = 0; y < faceSize; y++) {
      const v = (y + 0.5) / faceSize * 2 - 1;
      for (let x = 0; x < faceSize; x++) {
        const u = (x + 0.5) / faceSize * 2 - 1;
        const n = faceDir(face, u, v);
        const up = Math.abs(n[1]) < 0.99 ? [0, 1, 0] : [1, 0, 0];
        const t = norm(cross(up, n)), b = cross(n, t);
        const acc = [0, 0, 0];
        let wsum = 0;
        for (let j = 0; j < nCos; j++) {
          const c = (j + 0.5) / nCos;
          const s = Math.sqrt(Math.max(0, 1 - c * c));
          for (let i = 0; i < nPhi; i++) {
            const phi = (i + 0.5 + (j & 1) * 0.5) / nPhi * 2 * Math.PI;
            const dx = n[0] * c + (t[0] * Math.cos(phi) + b[0] * Math.sin(phi)) * s;
            const dy = n[1] * c + (t[1] * Math.cos(phi) + b[1] * Math.sin(phi)) * s;
            const dz = n[2] * c + (t[2] * Math.cos(phi) + b[2] * Math.sin(phi)) * s;
            const L = sample(dx, dy, dz);
            for (let k = 0; k < 3; k++) acc[k] += L[k] * c;
            wsum += c;
          }
        }
        const o = (face * faceSize * faceSize + y * faceSize + x) * 4;
        out[o] = acc[0] / wsum;
        out[o + 1] = acc[1] / wsum;
        out[o + 2] = acc[2] / wsum;
        out[o + 3] = 1;
      }
    }
  }
  return { size: faceSize, data: out };
}

// glTF 2.0 metallic-roughness BRDF + exact cosine-weighted HDR irradiance.
// Used with THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3 }).
export const NEUTRAL_PBR_VS = `
precision highp float;
in vec3 position;
in vec3 normal;
in vec2 uv;
uniform mat4 modelMatrix, viewMatrix, projectionMatrix;
out vec3 v_wpos, v_wnor;
out vec2 v_uv;
void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    v_wpos = w.xyz;
    v_wnor = normalize(mat3(transpose(inverse(modelMatrix))) * normal);
    v_uv = uv;
    gl_Position = projectionMatrix * viewMatrix * w;
}`;

export const NEUTRAL_PBR_FS = `
precision highp float;
in vec3 v_wpos, v_wnor;
in vec2 v_uv;
uniform sampler2D envIrr;
uniform sampler2D baseMap, ormMap;
uniform vec4 bc;
uniform vec2 mr;
uniform vec3 ld, lc, cp;
uniform int hasBase, hasOrm;
out vec4 out_color;
const float PI = 3.141592653589793;
vec3 srgbToLin(vec3 c) {
    return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)),
               vec3(greaterThan(c, vec3(0.04045))));
}
vec3 sampleIrr(vec3 d) {
    vec3 a = abs(d);
    int face;
    float u, v;
    if (a.x >= a.y && a.x >= a.z) {
        face = d.x > 0.0 ? 0 : 1;
        float s = d.x > 0.0 ? -1.0 : 1.0;
        u = d.z * s / max(a.x, 1e-6); v = -d.y / max(a.x, 1e-6);
    } else if (a.y >= a.x && a.y >= a.z) {
        face = d.y > 0.0 ? 2 : 3;
        float s = d.y > 0.0 ? 1.0 : -1.0;
        u = d.x * s / max(a.y, 1e-6); v = d.z * s / max(a.y, 1e-6);
    } else {
        face = d.z > 0.0 ? 4 : 5;
        float s = d.z > 0.0 ? -1.0 : 1.0;
        u = d.x * s / max(a.z, 1e-6); v = -d.y / max(a.z, 1e-6);
    }
    // Half-texel inset avoids bilinear bleeding between atlas faces.
    float tu = (float(face) + clamp(u * 0.5 + 0.5, 0.032, 0.968)) / 6.0;
    float tv = clamp(v * 0.5 + 0.5, 0.032, 0.968);
    return texture(envIrr, vec2(tu, tv)).rgb;
}
void main() {
    vec3 N = normalize(v_wnor);
    vec3 V = normalize(cp - v_wpos);
    vec3 L = normalize(ld);
    vec3 base = bc.rgb * (hasBase == 1 ? srgbToLin(texture(baseMap, v_uv).rgb) : vec3(1.0));
    vec3 orm = hasOrm == 1 ? texture(ormMap, v_uv).rgb : vec3(1.0);
    float metal = mr.x * orm.b;
    float rough = clamp(mr.y * orm.g, 0.045, 1.0);
    vec3 f0 = mix(vec3(0.04), base, metal);
    vec3 diff = base * (1.0 - metal);
    float ndl = max(dot(N, L), 0.0), ndv = max(dot(N, V), 0.0);
    vec3 H = normalize(L + V);
    float ndh = max(dot(N, H), 0.0), vdh = max(dot(V, H), 0.0);
    float a = rough * rough, a2 = a * a;
    float D = a2 / (PI * pow(ndh * ndh * (a2 - 1.0) + 1.0, 2.0));
    float gv = ndl * sqrt(a2 + (1.0 - a2) * ndv * ndv);
    float gl = ndv * sqrt(a2 + (1.0 - a2) * ndl * ndl);
    float Vis = 0.5 / max(gv + gl, 1e-6);
    vec3 F = f0 + (vec3(1.0) - f0) * pow(1.0 - vdh, 5.0);
    vec3 direct = ndl * lc * (diff / PI * (vec3(1.0) - F) + F * D * Vis);
    vec3 envDiff = sampleIrr(N);
    vec3 envSpec = sampleIrr(normalize(mix(reflect(-V, N), N, rough * rough)));
    vec3 indirect = diff * envDiff * (vec3(1.0) - f0) + f0 * envSpec;
    vec3 c = max(direct + indirect, vec3(0.0));
    vec3 srgb = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055,
                    vec3(greaterThan(c, vec3(0.0031308))));
    out_color = vec4(srgb, 1.0);
}`;
