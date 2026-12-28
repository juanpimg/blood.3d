// Reusable exact-mode renderer: given a fixture with captured visibility and
// the Q16.16 shade table (see `tools/blood3d exact-fixture`), renders the
// scene + post-processing + encode on CPU (reference), WebGL2 and WebGPU.
// All three paths execute the same integer operations from exact-tables.js.

import {
  EXACT_SRGB_ENC_LUT,
  EXACT_GLSL,
  EXACT_WGSL,
  EXACT_AGX_CURVE_LUT,
  EXACT_POW22_LUT,
  q16_bary3,
  q16_normalize3,
  q16_pbr_direct,
  q16_sh9_eval,
  q16_film_grain,
  q16_vignette,
  q16_agx_apply,
  q16_mul,
  q16_add_sat,
  bayer4_nudge,
  srgb_encode_q16_u8_dither,
  q16_to_u8_linear,
  q16_sample_rgba8_js,
  SH_COEFFS,
} from "./exact-tables.js";

export const GL_VS = `#version 300 es
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;

export function compileGL(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    throw new Error("shader compile failed: " + log);
  }
  return sh;
}


// ---------------------------------------------------------------------------
// End-to-end multi-pixel scene probe: real captured visibility + shade table
// from `tools/blood3d exact-fixture`, shaded + post-processed + encoded.
// ---------------------------------------------------------------------------

export function sceneBytesJs(fx) {
  const W = fx.width, H = fx.height;
  const out = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const tri = fx.tri[i];
      let col;
      let alpha = 65536;
      if (tri < 0) {
        col = [fx.background[0], fx.background[1], fx.background[2]];
        alpha = fx.background[3];
      } else {
        const t = tri;
        const n0 = [fx.normals[t * 9], fx.normals[t * 9 + 1], fx.normals[t * 9 + 2]];
        const n1 = [fx.normals[t * 9 + 3], fx.normals[t * 9 + 4], fx.normals[t * 9 + 5]];
        const n2 = [fx.normals[t * 9 + 6], fx.normals[t * 9 + 7], fx.normals[t * 9 + 8]];
        const nn = q16_normalize3(q16_bary3(fx.bary[i * 3], fx.bary[i * 3 + 1], fx.bary[i * 3 + 2], n0, n1, n2));
        const b0 = fx.bary[i * 3], b1 = fx.bary[i * 3 + 1], b2 = fx.bary[i * 3 + 2];
        const u = q16_add_sat(q16_add_sat(q16_mul(b0, fx.uvs[t * 6]), q16_mul(b1, fx.uvs[t * 6 + 2])),
          q16_mul(b2, fx.uvs[t * 6 + 4]));
        const v = q16_add_sat(q16_add_sat(q16_mul(b0, fx.uvs[t * 6 + 1]), q16_mul(b1, fx.uvs[t * 6 + 3])),
          q16_mul(b2, fx.uvs[t * 6 + 5]));
        const texel = q16_sample_rgba8_js(fx.base_tex, fx.tex_w, fx.tex_h, u, v);
        const base = [
          q16_mul(fx.bases[t * 3], texel[0]),
          q16_mul(fx.bases[t * 3 + 1], texel[1]),
          q16_mul(fx.bases[t * 3 + 2], texel[2]),
        ];
        const direct = q16_pbr_direct(base, nn, fx.light_dir, fx.view_dir, fx.light_color,
          fx.metallic[t], fx.roughness[t]);
        const amb = q16_sh9_eval(nn, SH_COEFFS);
        const sh = fx.shadow[i];
        col = [
          q16_add_sat(q16_mul(direct[0], sh), q16_mul(base[0], amb[0])),
          q16_add_sat(q16_mul(direct[1], sh), q16_mul(base[1], amb[1])),
          q16_add_sat(q16_mul(direct[2], sh), q16_mul(base[2], amb[2])),
        ];
      }
      let pc = q16_film_grain(col[0], col[1], col[2], x, y, fx.grain_seed, fx.grain_strength);
      pc = q16_vignette(pc[0], pc[1], pc[2], x, y, W, H, fx.vignette_strength);
      if (fx.use_agx) pc = q16_agx_apply(pc);
      const dn = fx.dither ? bayer4_nudge(x, y) : 0;
      out[i * 4] = srgb_encode_q16_u8_dither(pc[0], dn);
      out[i * 4 + 1] = srgb_encode_q16_u8_dither(pc[1], dn);
      out[i * 4 + 2] = srgb_encode_q16_u8_dither(pc[2], dn);
      out[i * 4 + 3] = q16_to_u8_linear(alpha);
    }
  }
  return out;
}

export function compareSceneBytes(exp, got) {
  let mismatches = 0;
  let first = null;
  for (let i = 0; i < exp.length; i++) {
    if (exp[i] !== got[i]) {
      mismatches++;
      if (!first) first = { byte: i, expected: exp[i], got: got[i] };
    }
  }
  return { mismatches, first };
}

const GL_SCENE_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp isampler2D;
uniform isampler2D uVis;
uniform isampler2D uNorm;
uniform isampler2D uMat0;
uniform isampler2D uMat1;
uniform isampler2D uShadow;
uniform isampler2D uUv;
uniform isampler2D uBaseTex;
uniform ivec2 uTexSize;
uniform ivec3 uLightDir;
uniform ivec3 uViewDir;
uniform ivec3 uLightColor;
uniform ivec4 uBg;
uniform int uW;
uniform int uH;
uniform uint uGrainSeed;
uniform int uGrainStrength;
uniform int uVignetteStrength;
uniform int uUseAgx;
uniform int uDither;
out vec4 fragColor;
${EXACT_GLSL}
void main() {
  ivec2 c = ivec2(int(gl_FragCoord.x), int(gl_FragCoord.y));
  ivec4 vis = texelFetch(uVis, c, 0);
  ivec3 col;
  int alpha = 65536;
  if (vis.x < 0) {
    col = ivec3(uBg.x, uBg.y, uBg.z);
    alpha = uBg.w;
  } else {
    int t = vis.x;
    ivec3 n0 = texelFetch(uNorm, ivec2(t * 3, 0), 0).xyz;
    ivec3 n1 = texelFetch(uNorm, ivec2(t * 3 + 1, 0), 0).xyz;
    ivec3 n2 = texelFetch(uNorm, ivec2(t * 3 + 2, 0), 0).xyz;
    ivec4 m0 = texelFetch(uMat0, ivec2(t, 0), 0);
    int metal = m0.w;
    int rough = texelFetch(uMat1, ivec2(t, 0), 0).x;
    int sh = texelFetch(uShadow, c, 0).x;
    ivec3 uv0 = texelFetch(uUv, ivec2(t * 3, 0), 0).xyz;
    ivec3 uv1 = texelFetch(uUv, ivec2(t * 3 + 1, 0), 0).xyz;
    ivec3 uv2 = texelFetch(uUv, ivec2(t * 3 + 2, 0), 0).xyz;
    int u = q16_add_sat(q16_add_sat(q16_mul(vis.y, uv0.x), q16_mul(vis.z, uv1.x)), q16_mul(vis.w, uv2.x));
    int v = q16_add_sat(q16_add_sat(q16_mul(vis.y, uv0.y), q16_mul(vis.z, uv1.y)), q16_mul(vis.w, uv2.y));
    ivec4 texel = q16_sample_rgba8(uBaseTex, uTexSize.x, uTexSize.y, u, v);
    ivec3 base = ivec3(q16_mul(m0.x, texel.x), q16_mul(m0.y, texel.y), q16_mul(m0.z, texel.z));
    ivec3 nn = q16_normalize3(q16_bary3(vis.y, vis.z, vis.w, n0, n1, n2));
    ivec3 direct = q16_pbr_direct(base, nn, uLightDir, uViewDir, uLightColor, metal, rough);
    ivec3 amb = q16_sh9_eval_fixed(nn);
    col = ivec3(
      q16_add_sat(q16_mul(direct.x, sh), q16_mul(base.x, amb.x)),
      q16_add_sat(q16_mul(direct.y, sh), q16_mul(base.y, amb.y)),
      q16_add_sat(q16_mul(direct.z, sh), q16_mul(base.z, amb.z)));
  }
  ivec3 pc = q16_film_grain(col.x, col.y, col.z, uint(c.x), uint(c.y), uGrainSeed, uGrainStrength);
  pc = q16_vignette(pc.x, pc.y, pc.z, uint(c.x), uint(c.y), uint(uW), uint(uH), uVignetteStrength);
  if (uUseAgx == 1) pc = q16_agx_apply(pc);
  int dn = uDither == 1 ? bayer4_nudge(c.x, c.y) : 0;
  int r = srgb_encode_q16_u8_dither_impl(pc.x, dn);
  int g = srgb_encode_q16_u8_dither_impl(pc.y, dn);
  int b = srgb_encode_q16_u8_dither_impl(pc.z, dn);
  int a = q16_to_u8_linear_impl(alpha);
  fragColor = vec4(float(r), float(g), float(b), float(a)) / 255.0;
}`;

function makeIntTex(gl, unit, data, w, h, internal, format) {
  const tex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, gl.INT, data);
  return tex;
}

export async function renderExactGL2(fx) {
  const W = fx.width, H = fx.height;
  const T = fx.normals.length / 9;
  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  document.body.appendChild(canvas);
  const gl = canvas.getContext("webgl2", { antialias: false, preserveDrawingBuffer: true });
  if (!gl) return { ok: false, error: "no webgl2" };
  const prog = gl.createProgram();
  gl.attachShader(prog, compileGL(gl, gl.VERTEX_SHADER, GL_VS));
  gl.attachShader(prog, compileGL(gl, gl.FRAGMENT_SHADER, GL_SCENE_FS));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    return { ok: false, error: "link failed: " + gl.getProgramInfoLog(prog) };
  }
  gl.useProgram(prog);

  const visData = new Int32Array(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    visData[i * 4] = fx.tri[i];
    visData[i * 4 + 1] = fx.bary[i * 3];
    visData[i * 4 + 2] = fx.bary[i * 3 + 1];
    visData[i * 4 + 3] = fx.bary[i * 3 + 2];
  }
  const normData = new Int32Array(T * 3 * 4);
  for (let t = 0; t < T; t++) {
    for (let v = 0; v < 3; v++) {
      const o = (t * 3 + v) * 4;
      normData[o] = fx.normals[t * 9 + v * 3];
      normData[o + 1] = fx.normals[t * 9 + v * 3 + 1];
      normData[o + 2] = fx.normals[t * 9 + v * 3 + 2];
    }
  }
  const mat0 = new Int32Array(T * 4);
  const mat1 = new Int32Array(T * 4);
  for (let t = 0; t < T; t++) {
    mat0[t * 4] = fx.bases[t * 3];
    mat0[t * 4 + 1] = fx.bases[t * 3 + 1];
    mat0[t * 4 + 2] = fx.bases[t * 3 + 2];
    mat0[t * 4 + 3] = fx.metallic[t];
    mat1[t * 4] = fx.roughness[t];
  }
  const shData = new Int32Array(W * H * 4);
  for (let i = 0; i < W * H; i++) shData[i * 4] = fx.shadow[i];
  const uvData = new Int32Array(T * 3 * 4);
  for (let t = 0; t < T; t++) {
    for (let v = 0; v < 3; v++) {
      const o = (t * 3 + v) * 4;
      uvData[o] = fx.uvs[t * 6 + v * 2];
      uvData[o + 1] = fx.uvs[t * 6 + v * 2 + 1];
    }
  }
  const baseData = new Int32Array(fx.tex_w * fx.tex_h * 4);
  for (let i = 0; i < baseData.length; i++) baseData[i] = fx.base_tex[i];

  makeIntTex(gl, 0, visData, W, H, gl.RGBA32I, gl.RGBA_INTEGER);
  makeIntTex(gl, 1, normData, T * 3, 1, gl.RGBA32I, gl.RGBA_INTEGER);
  makeIntTex(gl, 2, mat0, T, 1, gl.RGBA32I, gl.RGBA_INTEGER);
  makeIntTex(gl, 3, mat1, T, 1, gl.RGBA32I, gl.RGBA_INTEGER);
  makeIntTex(gl, 4, shData, W, H, gl.RGBA32I, gl.RGBA_INTEGER);
  makeIntTex(gl, 5, new Int32Array(EXACT_SRGB_ENC_LUT), 257, 1, gl.R32I, gl.RED_INTEGER);
  makeIntTex(gl, 6, new Int32Array(EXACT_AGX_CURVE_LUT), 257, 1, gl.R32I, gl.RED_INTEGER);
  makeIntTex(gl, 7, new Int32Array(EXACT_POW22_LUT), 257, 1, gl.R32I, gl.RED_INTEGER);
  makeIntTex(gl, 9, uvData, T * 3, 1, gl.RGBA32I, gl.RGBA_INTEGER);
  makeIntTex(gl, 10, baseData, fx.tex_w, fx.tex_h, gl.RGBA32I, gl.RGBA_INTEGER);

  gl.uniform1i(gl.getUniformLocation(prog, "uVis"), 0);
  gl.uniform1i(gl.getUniformLocation(prog, "uNorm"), 1);
  gl.uniform1i(gl.getUniformLocation(prog, "uMat0"), 2);
  gl.uniform1i(gl.getUniformLocation(prog, "uMat1"), 3);
  gl.uniform1i(gl.getUniformLocation(prog, "uShadow"), 4);
  gl.uniform1i(gl.getUniformLocation(prog, "exact_lut"), 5);
  gl.uniform1i(gl.getUniformLocation(prog, "exact_agx_lut"), 6);
  gl.uniform1i(gl.getUniformLocation(prog, "exact_pow22_lut"), 7);
  gl.uniform1i(gl.getUniformLocation(prog, "uUv"), 9);
  gl.uniform1i(gl.getUniformLocation(prog, "uBaseTex"), 10);
  gl.uniform2i(gl.getUniformLocation(prog, "uTexSize"), fx.tex_w, fx.tex_h);
  gl.uniform3i(gl.getUniformLocation(prog, "uLightDir"), fx.light_dir[0], fx.light_dir[1], fx.light_dir[2]);
  gl.uniform3i(gl.getUniformLocation(prog, "uViewDir"), fx.view_dir[0], fx.view_dir[1], fx.view_dir[2]);
  gl.uniform3i(gl.getUniformLocation(prog, "uLightColor"), fx.light_color[0], fx.light_color[1], fx.light_color[2]);
  gl.uniform4i(gl.getUniformLocation(prog, "uBg"), fx.background[0], fx.background[1], fx.background[2], fx.background[3]);
  gl.uniform1i(gl.getUniformLocation(prog, "uW"), W);
  gl.uniform1i(gl.getUniformLocation(prog, "uH"), H);
  gl.uniform1ui(gl.getUniformLocation(prog, "uGrainSeed"), fx.grain_seed >>> 0);
  gl.uniform1i(gl.getUniformLocation(prog, "uGrainStrength"), fx.grain_strength);
  gl.uniform1i(gl.getUniformLocation(prog, "uVignetteStrength"), fx.vignette_strength);
  gl.uniform1i(gl.getUniformLocation(prog, "uUseAgx"), fx.use_agx ? 1 : 0);
  gl.uniform1i(gl.getUniformLocation(prog, "uDither"), fx.dither ? 1 : 0);

  const outTex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE8);
  gl.bindTexture(gl.TEXTURE_2D, outTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, outTex, 0);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
    return { ok: false, error: "fbo incomplete" };
  }
  gl.bindVertexArray(gl.createVertexArray());
  gl.viewport(0, 0, W, H);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  const out = new Uint8Array(W * H * 4);
  gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, out);
  canvas.remove();
  return { ok: true, bytes: out };
}

const WGSL_SCENE_MAIN = `
@group(0) @binding(0) var<storage, read> svis: array<vec4<i32>>;
@group(0) @binding(1) var<storage, read> snormals: array<vec4<i32>>;
@group(0) @binding(3) var<storage, read> smat0: array<vec4<i32>>;
@group(0) @binding(6) var<storage, read> smat1: array<vec4<i32>>;
@group(0) @binding(7) var<storage, read> sshadow: array<i32>;
@group(0) @binding(8) var<storage, read_write> sout: array<u32>;
@group(0) @binding(9) var<uniform> sparams: array<vec4<i32>, 7>;
@group(0) @binding(10) var<storage, read> suv: array<vec4<i32>>;
@group(0) @binding(11) var<storage, read> sbase: array<u32>;
${EXACT_WGSL}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  if (idx >= arrayLength(&svis)) { return; }
  let w = u32(sparams[4].x);
  let x = idx % w;
  let y = idx / w;
  let vis = svis[idx];
  var col = vec3<i32>(sparams[3].x, sparams[3].y, sparams[3].z);
  var alpha = 65536i;
  if (vis.x < 0) {
    alpha = sparams[3].w;
  } else {
    let t = u32(vis.x);
    let n0 = vec3<i32>(snormals[t * 3u].x, snormals[t * 3u].y, snormals[t * 3u].z);
    let n1 = vec3<i32>(snormals[t * 3u + 1u].x, snormals[t * 3u + 1u].y, snormals[t * 3u + 1u].z);
    let n2 = vec3<i32>(snormals[t * 3u + 2u].x, snormals[t * 3u + 2u].y, snormals[t * 3u + 2u].z);
    let nn = q16_normalize3(q16_bary3(vis.y, vis.z, vis.w, n0, n1, n2));
    let m0 = smat0[t];
    let metal = m0.w;
    let rough = smat1[t].x;
    let sh = sshadow[idx];
    let uv0 = suv[t * 3u];
    let uv1 = suv[t * 3u + 1u];
    let uv2 = suv[t * 3u + 2u];
    let u = q16_add_sat(q16_add_sat(q16_mul(vis.y, uv0.x), q16_mul(vis.z, uv1.x)), q16_mul(vis.w, uv2.x));
    let v = q16_add_sat(q16_add_sat(q16_mul(vis.y, uv0.y), q16_mul(vis.z, uv1.y)), q16_mul(vis.w, uv2.y));
    let tw = sparams[6].x; let th = sparams[6].y;
    let fx = q16_wrap(u) * tw - 32768;
    let fy = q16_wrap(v) * th - 32768;
    let ix = q16_floor16(fx);
    let iy = q16_floor16(fy);
    let fux = fx - ix * 65536;
    let fvy = fy - iy * 65536;
    let x0 = ((ix % tw) + tw) % tw;
    let x1 = (x0 + 1) % tw;
    let y0 = ((iy % th) + th) % th;
    let y1 = (y0 + 1) % th;
    let p00 = sbase[u32(y0 * tw + x0)];
    let p10 = sbase[u32(y0 * tw + x1)];
    let p01 = sbase[u32(y1 * tw + x0)];
    let p11 = sbase[u32(y1 * tw + x1)];
    let t00 = vec4<i32>(q16_from_u8(i32(p00 & 255u)), q16_from_u8(i32((p00 >> 8u) & 255u)), q16_from_u8(i32((p00 >> 16u) & 255u)), q16_from_u8(i32((p00 >> 24u) & 255u)));
    let t10 = vec4<i32>(q16_from_u8(i32(p10 & 255u)), q16_from_u8(i32((p10 >> 8u) & 255u)), q16_from_u8(i32((p10 >> 16u) & 255u)), q16_from_u8(i32((p10 >> 24u) & 255u)));
    let t01 = vec4<i32>(q16_from_u8(i32(p01 & 255u)), q16_from_u8(i32((p01 >> 8u) & 255u)), q16_from_u8(i32((p01 >> 16u) & 255u)), q16_from_u8(i32((p01 >> 24u) & 255u)));
    let t11 = vec4<i32>(q16_from_u8(i32(p11 & 255u)), q16_from_u8(i32((p11 >> 8u) & 255u)), q16_from_u8(i32((p11 >> 16u) & 255u)), q16_from_u8(i32((p11 >> 24u) & 255u)));
    let texel = q16_bilinear4(t00, t10, t01, t11, fux, fvy);
    let base = vec3<i32>(q16_mul(m0.x, texel.x), q16_mul(m0.y, texel.y), q16_mul(m0.z, texel.z));
    let light = vec3<i32>(sparams[0].x, sparams[0].y, sparams[0].z);
    let view = vec3<i32>(sparams[1].x, sparams[1].y, sparams[1].z);
    let lcol = vec3<i32>(sparams[2].x, sparams[2].y, sparams[2].z);
    let direct = q16_pbr_direct(base, nn, light, view, lcol, metal, rough);
    let amb = q16_sh9_eval_fixed(nn);
    col = vec3<i32>(
      q16_add_sat(q16_mul(direct.x, sh), q16_mul(base.x, amb.x)),
      q16_add_sat(q16_mul(direct.y, sh), q16_mul(base.y, amb.y)),
      q16_add_sat(q16_mul(direct.z, sh), q16_mul(base.z, amb.z)));
  }
  let g0 = q16_film_grain(col.x, col.y, col.z, x, y, bitcast<u32>(sparams[4].z), sparams[4].w);
  let v0 = q16_vignette(g0.x, g0.y, g0.z, x, y, w, u32(sparams[4].y), sparams[5].x);
  var pc = v0;
  if (sparams[5].y == 1) { pc = q16_agx_apply(pc); }
  let dn = select(0, bayer4_nudge(i32(x), i32(y)), sparams[5].z == 1);
  let r = srgb_encode_q16_u8_dither_impl(pc.x, dn);
  let g = srgb_encode_q16_u8_dither_impl(pc.y, dn);
  let b = srgb_encode_q16_u8_dither_impl(pc.z, dn);
  let a = q16_to_u8_linear_impl(alpha);
  sout[idx] = bitcast<u32>(r) | (bitcast<u32>(g) << 8u) | (bitcast<u32>(b) << 16u) | (bitcast<u32>(a) << 24u);
}`;

export async function renderExactWGPU(fx) {
  if (!navigator.gpu) return { ok: false, error: "no navigator.gpu" };
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) return { ok: false, error: "no adapter" };
  const lim = adapter.limits.maxStorageBuffersPerShaderStage;
  const device = await adapter.requestDevice({
    requiredLimits: { maxStorageBuffersPerShaderStage: Math.min(16, lim) },
  });
  const W = fx.width, H = fx.height;
  const N = W * H;
  const T = fx.normals.length / 9;
  const module = device.createShaderModule({ code: WGSL_SCENE_MAIN });
  const info = await module.getCompilationInfo();
  for (const m of info.messages) {
    if (m.type === "error") return { ok: false, error: "wgsl compile: " + m.message };
  }
  const pipeline = await device.createComputePipelineAsync({
    layout: "auto",
    compute: { module, entryPoint: "main" },
  });
  const mk = (arr) => {
    const buf = device.createBuffer({ size: arr.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(buf, 0, arr);
    return buf;
  };
  const visData = new Int32Array(N * 4);
  for (let i = 0; i < N; i++) {
    visData[i * 4] = fx.tri[i];
    visData[i * 4 + 1] = fx.bary[i * 3];
    visData[i * 4 + 2] = fx.bary[i * 3 + 1];
    visData[i * 4 + 3] = fx.bary[i * 3 + 2];
  }
  const normData = new Int32Array(T * 3 * 4);
  for (let t = 0; t < T; t++) {
    for (let v = 0; v < 3; v++) {
      const o = (t * 3 + v) * 4;
      normData[o] = fx.normals[t * 9 + v * 3];
      normData[o + 1] = fx.normals[t * 9 + v * 3 + 1];
      normData[o + 2] = fx.normals[t * 9 + v * 3 + 2];
    }
  }
  const mat0 = new Int32Array(T * 4);
  const mat1 = new Int32Array(T * 4);
  for (let t = 0; t < T; t++) {
    mat0[t * 4] = fx.bases[t * 3];
    mat0[t * 4 + 1] = fx.bases[t * 3 + 1];
    mat0[t * 4 + 2] = fx.bases[t * 3 + 2];
    mat0[t * 4 + 3] = fx.metallic[t];
    mat1[t * 4] = fx.roughness[t];
  }
  const shData = new Int32Array(N);
  for (let i = 0; i < N; i++) shData[i] = fx.shadow[i];
  const uvData = new Int32Array(T * 3 * 4);
  for (let t = 0; t < T; t++) {
    for (let v = 0; v < 3; v++) {
      const o = (t * 3 + v) * 4;
      uvData[o] = fx.uvs[t * 6 + v * 2];
      uvData[o + 1] = fx.uvs[t * 6 + v * 2 + 1];
    }
  }
  const basePacked = new Uint32Array(fx.tex_w * fx.tex_h);
  for (let i = 0; i < basePacked.length; i++) {
    basePacked[i] = (fx.base_tex[i * 4] | (fx.base_tex[i * 4 + 1] << 8)
      | (fx.base_tex[i * 4 + 2] << 16) | (fx.base_tex[i * 4 + 3] << 24)) >>> 0;
  }
  const params = new Int32Array(28);
  params[0] = fx.light_dir[0]; params[1] = fx.light_dir[1]; params[2] = fx.light_dir[2];
  params[4] = fx.view_dir[0]; params[5] = fx.view_dir[1]; params[6] = fx.view_dir[2];
  params[8] = fx.light_color[0]; params[9] = fx.light_color[1]; params[10] = fx.light_color[2];
  params[12] = fx.background[0]; params[13] = fx.background[1]; params[14] = fx.background[2]; params[15] = fx.background[3];
  params[16] = W; params[17] = H; params[18] = fx.grain_seed; params[19] = fx.grain_strength;
  params[20] = fx.vignette_strength; params[21] = fx.use_agx ? 1 : 0; params[22] = fx.dither ? 1 : 0;
  params[24] = fx.tex_w; params[25] = fx.tex_h;

  const inVis = mk(visData);
  const inNorm = mk(normData);
  const inMat0 = mk(mat0);
  const inMat1 = mk(mat1);
  const inShadow = mk(shData);
  const inUv = mk(uvData);
  const inBase = mk(basePacked);
  const inLut = mk(new Int32Array(EXACT_SRGB_ENC_LUT));
  const inAgx = mk(new Int32Array(EXACT_AGX_CURVE_LUT));
  const inPow = mk(new Int32Array(EXACT_POW22_LUT));
  const inParams = device.createBuffer({ size: params.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(inParams, 0, params);
  const outBuf = device.createBuffer({ size: N * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
  const readBuf = device.createBuffer({ size: N * 4, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });

  const bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: inVis } },
      { binding: 1, resource: { buffer: inNorm } },
      { binding: 2, resource: { buffer: inLut } },
      { binding: 3, resource: { buffer: inMat0 } },
      { binding: 4, resource: { buffer: inAgx } },
      { binding: 5, resource: { buffer: inPow } },
      { binding: 6, resource: { buffer: inMat1 } },
      { binding: 7, resource: { buffer: inShadow } },
      { binding: 8, resource: { buffer: outBuf } },
      { binding: 9, resource: { buffer: inParams } },
      { binding: 10, resource: { buffer: inUv } },
      { binding: 11, resource: { buffer: inBase } },
    ],
  });
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginComputePass();
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, bindGroup);
  pass.dispatchWorkgroups(Math.ceil(N / 64));
  pass.end();
  encoder.copyBufferToBuffer(outBuf, 0, readBuf, 0, N * 4);
  device.queue.submit([encoder.finish()]);
  await readBuf.mapAsync(GPUMapMode.READ);
  const u32 = new Uint32Array(readBuf.getMappedRange().slice(0));
  readBuf.unmap();
  const got = new Uint8Array(N * 4);
  for (let i = 0; i < N; i++) {
    const w = u32[i];
    got[i * 4] = w & 255;
    got[i * 4 + 1] = (w >>> 8) & 255;
    got[i * 4 + 2] = (w >>> 16) & 255;
    got[i * 4 + 3] = (w >>> 24) & 255;
  }
  return { ok: true, bytes: got };
}


/// Renders the fixture on the requested backend (`webgl2` or `webgpu`).
export async function renderExact(backend, fx) {
  return backend === "webgpu" ? renderExactWGPU(fx) : renderExactGL2(fx);
}
