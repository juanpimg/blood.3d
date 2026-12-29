// Reusable exact-mode renderer: given a fixture with captured visibility and
// the Q16.16 shade table (see `tools/cherry3d exact-fixture`), renders the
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
  q16_reflect3,
  q16_ibl_sample_js,
  q16_brdf_lut_sample_js,
  q16_ibl_specular,
  q16_pbr_indirect,
  q16_pbr_combine,
  q16_f0,
  q16_lambert,
  q16_clamp,
  q16_fxaa_cross,
  q16_ssao_factor,
  q16_ssao_apply,
  q16_bright_pass,
  q16_bloom_combine,
  q16_blend_over,
  q16_from_u8,
  q16_agx_graded,
  q16_tbn_tangent,
  q16_tbn_bitangent,
  q16_normal_map,
  q16_apply_orm,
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
// from `tools/cherry3d exact-fixture`, shaded + post-processed + encoded.
// ---------------------------------------------------------------------------

export function sceneBytesJs(fx) {
  const W = fx.width, H = fx.height;
  const n = W * H;
  const hdr = new Int32Array(n * 4);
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
        const b0 = fx.bary[i * 3], b1 = fx.bary[i * 3 + 1], b2 = fx.bary[i * 3 + 2];
        const nn = q16_normalize3(q16_bary3(b0, b1, b2, n0, n1, n2));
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
        const g0 = [fx.tangents[t * 9], fx.tangents[t * 9 + 1], fx.tangents[t * 9 + 2]];
        const g1 = [fx.tangents[t * 9 + 3], fx.tangents[t * 9 + 4], fx.tangents[t * 9 + 5]];
        const g2 = [fx.tangents[t * 9 + 6], fx.tangents[t * 9 + 7], fx.tangents[t * 9 + 8]];
        const tt = q16_tbn_tangent(nn, q16_bary3(b0, b1, b2, g0, g1, g2));
        const bb = q16_tbn_bitangent(nn, tt);
        const ns = q16_sample_rgba8_js(fx.normal_tex, fx.tex_w, fx.tex_h, u, v);
        const nm = q16_normal_map(nn, tt, bb, ns, fx.normal_scale);
        const os = q16_sample_rgba8_js(fx.orm_tex, fx.tex_w, fx.tex_h, u, v);
        const rm = q16_apply_orm(fx.roughness[t], fx.metallic[t], os);
        const m = rm[1];
        const rough = rm[0];
        const direct = q16_pbr_direct(base, nm, fx.light_dir, fx.view_dir, fx.light_color, m, rough);
        const sh = q16_clamp(fx.shadow[i], 0, 65536);
        const dsh = [q16_mul(direct[0], sh), q16_mul(direct[1], sh), q16_mul(direct[2], sh)];
        const indirect = q16_pbr_indirect(base, m, nm, fx.view_dir, fx.aos[t], SH_COEFFS, fx.ambient);
        const rdir = q16_reflect3(nm, fx.view_dir);
        const env = q16_ibl_sample_js(fx.env_cube, fx.env_size, rdir);
        const ndv = q16_lambert(nm, fx.view_dir);
        const ab = q16_brdf_lut_sample_js(fx.brdf_lut, fx.brdf_size, ndv, rough);
        const f0 = [q16_f0(base[0], m), q16_f0(base[1], m), q16_f0(base[2], m)];
        const spec = q16_ibl_specular([env[0], env[1], env[2]], f0, ab);
        const em = [fx.emissive[t * 3], fx.emissive[t * 3 + 1], fx.emissive[t * 3 + 2]];
        col = q16_pbr_combine(dsh, indirect, spec, em, fx.emissive_strength);
      }
      hdr[i * 4] = col[0];
      hdr[i * 4 + 1] = col[1];
      hdr[i * 4 + 2] = col[2];
      hdr[i * 4 + 3] = alpha;
    }
  }
  const at = (x, y) => {
    const cx = x < 0 ? 0 : (x > W - 1 ? W - 1 : x);
    const cy = y < 0 ? 0 : (y > H - 1 ? H - 1 : y);
    const o = (cy * W + cx) * 4;
    return [hdr[o], hdr[o + 1], hdr[o + 2]];
  };
  const out = new Uint8Array(n * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const center = at(x, y);
      const hn = at(x, y - 1);
      const hs = at(x, y + 1);
      const he = at(x + 1, y);
      const hw = at(x - 1, y);
      const fxaa = q16_fxaa_cross(center, hn, hs, he, hw, fx.fxaa_threshold);
      const ao = q16_ssao_factor(fx.depth, W, H, x, y, fx.ssao_radius, fx.ssao_bias);
      const aoed = q16_ssao_apply(fxaa, ao);
      const b0 = q16_bright_pass(center, fx.bloom_threshold);
      const b1 = q16_bright_pass(hn, fx.bloom_threshold);
      const b2 = q16_bright_pass(hs, fx.bloom_threshold);
      const b3 = q16_bright_pass(he, fx.bloom_threshold);
      const b4 = q16_bright_pass(hw, fx.bloom_threshold);
      const avg = [
        Math.trunc((b0[0] + b1[0] + b2[0] + b3[0] + b4[0]) / 5),
        Math.trunc((b0[1] + b1[1] + b2[1] + b3[1] + b4[1]) / 5),
        Math.trunc((b0[2] + b1[2] + b2[2] + b3[2] + b4[2]) / 5),
      ];
      const bloomed = q16_bloom_combine(aoed, avg, fx.bloom_strength);
      const oa = i * 4;
      const ovSrc = [
        q16_from_u8(fx.overlay[oa]),
        q16_from_u8(fx.overlay[oa + 1]),
        q16_from_u8(fx.overlay[oa + 2]),
        q16_from_u8(fx.overlay[oa + 3]),
      ];
      const ov = q16_blend_over([bloomed[0], bloomed[1], bloomed[2], 65536], ovSrc, ovSrc[3]);
      const g = q16_film_grain(ov[0], ov[1], ov[2], x, y, fx.grain_seed, fx.grain_strength);
      let pc = q16_vignette(g[0], g[1], g[2], x, y, W, H, fx.vignette_strength);
      if (fx.use_agx) pc = q16_agx_graded(pc, fx.exposure, fx.white_balance);
      const dn = fx.dither ? bayer4_nudge(x, y) : 0;
      out[i * 4] = srgb_encode_q16_u8_dither(pc[0], dn);
      out[i * 4 + 1] = srgb_encode_q16_u8_dither(pc[1], dn);
      out[i * 4 + 2] = srgb_encode_q16_u8_dither(pc[2], dn);
      out[i * 4 + 3] = q16_to_u8_linear(hdr[i * 4 + 3]);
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

const GL_SHADE_FS = `#version 300 es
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
uniform isampler2D uNormalTex;
uniform isampler2D uOrmTex;
uniform ivec2 uTexSize;
uniform isampler2D uEnvTex;
uniform isampler2D uBrdfTex;
uniform isampler2D uAoEmis;
uniform int uEnvSize;
uniform int uBrdfSize;
uniform ivec3 uAmbient;
uniform int uEmisStrength;
uniform int uNormalScale;
uniform ivec3 uLightDir;
uniform ivec3 uViewDir;
uniform ivec3 uLightColor;
uniform ivec4 uBg;
out ivec4 outHdr;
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
    ivec3 tg0 = texelFetch(uNorm, ivec2(t * 3, 1), 0).xyz;
    ivec3 tg1 = texelFetch(uNorm, ivec2(t * 3 + 1, 1), 0).xyz;
    ivec3 tg2 = texelFetch(uNorm, ivec2(t * 3 + 2, 1), 0).xyz;
    ivec3 tt = q16_tbn_tangent(nn, q16_bary3(vis.y, vis.z, vis.w, tg0, tg1, tg2));
    ivec3 bb = q16_tbn_bitangent(nn, tt);
    ivec4 ns = q16_sample_rgba8(uNormalTex, uTexSize.x, uTexSize.y, u, v);
    ivec3 nm = q16_normal_map(nn, tt, bb, ns, uNormalScale);
    ivec4 os = q16_sample_rgba8(uOrmTex, uTexSize.x, uTexSize.y, u, v);
    ivec2 rm = q16_apply_orm(rough, metal, os);
    int rough2 = rm.x;
    int metal2 = rm.y;
    ivec4 ae = texelFetch(uAoEmis, ivec2(t, 0), 0);
    ivec3 direct = q16_pbr_direct(base, nm, uLightDir, uViewDir, uLightColor, metal2, rough2);
    int shc = q16_clamp(sh, 0, 65536);
    ivec3 dsh = ivec3(q16_mul(direct.x, shc), q16_mul(direct.y, shc), q16_mul(direct.z, shc));
    ivec3 indirect = q16_pbr_indirect(base, metal2, nm, uViewDir, ae.x, uAmbient);
    ivec3 rdir = q16_reflect3(nm, uViewDir);
    ivec4 env = q16_ibl_sample(uEnvTex, uEnvSize, rdir);
    int ndv = q16_lambert(nm, uViewDir);
    ivec2 ab = q16_brdf_lut_sample(uBrdfTex, uBrdfSize, ndv, rough2);
    ivec3 f0 = ivec3(q16_f0(base.x, metal2), q16_f0(base.y, metal2), q16_f0(base.z, metal2));
    ivec3 spec = q16_ibl_specular(ivec3(env.x, env.y, env.z), f0, ab);
    col = q16_pbr_combine(dsh, indirect, spec, ivec3(ae.y, ae.z, ae.w), uEmisStrength);
  }
  outHdr = ivec4(col.x, col.y, col.z, alpha);
}`;

const GL_POST_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp isampler2D;
uniform isampler2D uHdr;
uniform isampler2D uPost;
uniform int uW;
uniform int uH;
uniform uint uGrainSeed;
uniform int uGrainStrength;
uniform int uVignetteStrength;
uniform int uUseAgx;
uniform int uDither;
uniform int uSsaoRadius;
uniform int uSsaoBias;
uniform int uBloomThreshold;
uniform int uBloomStrength;
uniform int uFxaaThreshold;
uniform int uExposure;
uniform ivec3 uWb;
out vec4 fragColor;
${EXACT_GLSL}
ivec3 hdr_at(ivec2 c, int w, int h) {
  int cx = c.x < 0 ? 0 : (c.x > w - 1 ? w - 1 : c.x);
  int cy = c.y < 0 ? 0 : (c.y > h - 1 ? h - 1 : c.y);
  return texelFetch(uHdr, ivec2(cx, cy), 0).xyz;
}
void main() {
  ivec2 c = ivec2(int(gl_FragCoord.x), int(gl_FragCoord.y));
  int cx = c.x; int cy = c.y;
  ivec4 own = texelFetch(uHdr, c, 0);
  ivec3 center = ivec3(own.x, own.y, own.z);
  ivec3 hn = hdr_at(ivec2(cx, cy - 1), uW, uH);
  ivec3 hs = hdr_at(ivec2(cx, cy + 1), uW, uH);
  ivec3 he = hdr_at(ivec2(cx + 1, cy), uW, uH);
  ivec3 hw = hdr_at(ivec2(cx - 1, cy), uW, uH);
  ivec3 fxaa = q16_fxaa_cross(center, hn, hs, he, hw, uFxaaThreshold);
  int ao = q16_ssao_factor(uPost, uW, uH, cx, cy, uSsaoRadius, uSsaoBias);
  ivec3 aoed = q16_ssao_apply(fxaa, ao);
  ivec3 b0 = q16_bright_pass(center, uBloomThreshold);
  ivec3 b1 = q16_bright_pass(hn, uBloomThreshold);
  ivec3 b2 = q16_bright_pass(hs, uBloomThreshold);
  ivec3 b3 = q16_bright_pass(he, uBloomThreshold);
  ivec3 b4 = q16_bright_pass(hw, uBloomThreshold);
  ivec3 avg = ivec3((b0.x + b1.x + b2.x + b3.x + b4.x) / 5,
                    (b0.y + b1.y + b2.y + b3.y + b4.y) / 5,
                    (b0.z + b1.z + b2.z + b3.z + b4.z) / 5);
  ivec3 bloomed = q16_bloom_combine(aoed, avg, uBloomStrength);
  ivec4 po = texelFetch(uPost, c, 0);
  uint ou = uint(po.y);
  ivec4 ovq = ivec4(q16_from_u8(int(ou & 255u)), q16_from_u8(int((ou >> 8u) & 255u)),
                    q16_from_u8(int((ou >> 16u) & 255u)), q16_from_u8(int((ou >> 24u) & 255u)));
  ivec4 ov = q16_blend_over(ivec4(bloomed.x, bloomed.y, bloomed.z, 65536), ovq, ovq.w);
  ivec3 g = q16_film_grain(ov.x, ov.y, ov.z, uint(cx), uint(cy), uGrainSeed, uGrainStrength);
  ivec3 vg = q16_vignette(g.x, g.y, g.z, uint(cx), uint(cy), uint(uW), uint(uH), uVignetteStrength);
  ivec3 pc = uUseAgx == 1 ? q16_agx_graded(vg, uExposure, uWb) : vg;
  int dn = uDither == 1 ? bayer4_nudge(cx, cy) : 0;
  int r = srgb_encode_q16_u8_dither_impl(pc.x, dn);
  int gg = srgb_encode_q16_u8_dither_impl(pc.y, dn);
  int b = srgb_encode_q16_u8_dither_impl(pc.z, dn);
  int a = q16_to_u8_linear_impl(own.w);
  fragColor = vec4(float(r), float(gg), float(b), float(a)) / 255.0;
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

function makeFboTex(gl, w, h, internal, format, type) {
  const tex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, null);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  return { tex, fbo, ok };
}

export async function renderExactGL2(fx) {
  const W = fx.width, H = fx.height;
  const T = fx.normals.length / 9;
  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  document.body.appendChild(canvas);
  const gl = canvas.getContext("webgl2", { antialias: false, preserveDrawingBuffer: true });
  if (!gl) return { ok: false, error: "no webgl2" };
  const mkProg = (fs) => {
    const prog = gl.createProgram();
    gl.attachShader(prog, compileGL(gl, gl.VERTEX_SHADER, GL_VS));
    gl.attachShader(prog, compileGL(gl, gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      return { err: "link failed: " + gl.getProgramInfoLog(prog) };
    }
    return { prog };
  };
  const sh = mkProg(GL_SHADE_FS);
  if (sh.err) return { ok: false, error: sh.err };
  const po = mkProg(GL_POST_FS);
  if (po.err) return { ok: false, error: po.err };
  const progShade = sh.prog, progPost = po.prog;

  const visData = new Int32Array(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    visData[i * 4] = fx.tri[i];
    visData[i * 4 + 1] = fx.bary[i * 3];
    visData[i * 4 + 2] = fx.bary[i * 3 + 1];
    visData[i * 4 + 3] = fx.bary[i * 3 + 2];
  }
  const normData = new Int32Array(T * 3 * 2 * 4);
  for (let t = 0; t < T; t++) {
    for (let v = 0; v < 3; v++) {
      const col = t * 3 + v;
      const o = col * 4;
      normData[o] = fx.normals[t * 9 + v * 3];
      normData[o + 1] = fx.normals[t * 9 + v * 3 + 1];
      normData[o + 2] = fx.normals[t * 9 + v * 3 + 2];
      const o1 = (T * 3 + col) * 4;
      normData[o1] = fx.tangents[t * 9 + v * 3];
      normData[o1 + 1] = fx.tangents[t * 9 + v * 3 + 1];
      normData[o1 + 2] = fx.tangents[t * 9 + v * 3 + 2];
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
  const normalData = new Int32Array(fx.tex_w * fx.tex_h * 4);
  for (let i = 0; i < normalData.length; i++) normalData[i] = fx.normal_tex[i];
  const ormData = new Int32Array(fx.tex_w * fx.tex_h * 4);
  for (let i = 0; i < ormData.length; i++) ormData[i] = fx.orm_tex[i];
  const es = fx.env_size;
  const envData = new Int32Array(6 * es * es * 4);
  for (let f = 0; f < 6; f++) {
    for (let y = 0; y < es; y++) {
      for (let x = 0; x < es; x++) {
        const src = ((f * es + y) * es + x) * 4;
        const dst = (y * (6 * es) + f * es + x) * 4;
        for (let c = 0; c < 4; c++) envData[dst + c] = fx.env_cube[src + c];
      }
    }
  }
  const bs = fx.brdf_size;
  const brdfData = new Int32Array(bs * bs * 4);
  for (let i = 0; i < bs * bs; i++) {
    brdfData[i * 4] = fx.brdf_lut[i * 2];
    brdfData[i * 4 + 1] = fx.brdf_lut[i * 2 + 1];
  }
  const aoData = new Int32Array(T * 4);
  for (let t = 0; t < T; t++) {
    aoData[t * 4] = fx.aos[t];
    aoData[t * 4 + 1] = fx.emissive[t * 3];
    aoData[t * 4 + 2] = fx.emissive[t * 3 + 1];
    aoData[t * 4 + 3] = fx.emissive[t * 3 + 2];
  }
  const postData = new Int32Array(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    postData[i * 4] = fx.depth[i];
    postData[i * 4 + 1] = (fx.overlay[i * 4] | (fx.overlay[i * 4 + 1] << 8)
      | (fx.overlay[i * 4 + 2] << 16) | (fx.overlay[i * 4 + 3] << 24)) | 0;
  }

  const visTex = makeIntTex(gl, 0, visData, W, H, gl.RGBA32I, gl.RGBA_INTEGER);
  makeIntTex(gl, 1, normData, T * 3, 2, gl.RGBA32I, gl.RGBA_INTEGER);
  makeIntTex(gl, 2, mat0, T, 1, gl.RGBA32I, gl.RGBA_INTEGER);
  makeIntTex(gl, 3, mat1, T, 1, gl.RGBA32I, gl.RGBA_INTEGER);
  makeIntTex(gl, 4, shData, W, H, gl.RGBA32I, gl.RGBA_INTEGER);
  makeIntTex(gl, 5, new Int32Array(EXACT_SRGB_ENC_LUT), 257, 1, gl.R32I, gl.RED_INTEGER);
  makeIntTex(gl, 6, new Int32Array(EXACT_AGX_CURVE_LUT), 257, 1, gl.R32I, gl.RED_INTEGER);
  makeIntTex(gl, 7, new Int32Array(EXACT_POW22_LUT), 257, 1, gl.R32I, gl.RED_INTEGER);
  makeIntTex(gl, 8, normalData, fx.tex_w, fx.tex_h, gl.RGBA32I, gl.RGBA_INTEGER);
  makeIntTex(gl, 9, uvData, T * 3, 1, gl.RGBA32I, gl.RGBA_INTEGER);
  makeIntTex(gl, 10, baseData, fx.tex_w, fx.tex_h, gl.RGBA32I, gl.RGBA_INTEGER);
  makeIntTex(gl, 11, envData, 6 * es, es, gl.RGBA32I, gl.RGBA_INTEGER);
  makeIntTex(gl, 12, brdfData, bs, bs, gl.RGBA32I, gl.RGBA_INTEGER);
  makeIntTex(gl, 13, aoData, T, 1, gl.RGBA32I, gl.RGBA_INTEGER);
  makeIntTex(gl, 14, ormData, fx.tex_w, fx.tex_h, gl.RGBA32I, gl.RGBA_INTEGER);
  makeIntTex(gl, 15, postData, W, H, gl.RGBA32I, gl.RGBA_INTEGER);

  const hdr = makeFboTex(gl, W, H, gl.RGBA32I, gl.RGBA_INTEGER, gl.INT);
  if (!hdr.ok) { canvas.remove(); return { ok: false, error: "hdr fbo incomplete" }; }
  const outFboTex = makeFboTex(gl, W, H, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE);
  if (!outFboTex.ok) { canvas.remove(); return { ok: false, error: "out fbo incomplete" }; }

  const va = gl.createVertexArray();
  gl.bindVertexArray(va);

  // Pass 1: shade into the Q16.16 integer HDR texture.
  gl.useProgram(progShade);
  gl.uniform1i(gl.getUniformLocation(progShade, "uVis"), 0);
  gl.uniform1i(gl.getUniformLocation(progShade, "uNorm"), 1);
  gl.uniform1i(gl.getUniformLocation(progShade, "uMat0"), 2);
  gl.uniform1i(gl.getUniformLocation(progShade, "uMat1"), 3);
  gl.uniform1i(gl.getUniformLocation(progShade, "uShadow"), 4);
  gl.uniform1i(gl.getUniformLocation(progShade, "exact_lut"), 5);
  gl.uniform1i(gl.getUniformLocation(progShade, "exact_agx_lut"), 6);
  gl.uniform1i(gl.getUniformLocation(progShade, "exact_pow22_lut"), 7);
  gl.uniform1i(gl.getUniformLocation(progShade, "uNormalTex"), 8);
  gl.uniform1i(gl.getUniformLocation(progShade, "uUv"), 9);
  gl.uniform1i(gl.getUniformLocation(progShade, "uBaseTex"), 10);
  gl.uniform1i(gl.getUniformLocation(progShade, "uEnvTex"), 11);
  gl.uniform1i(gl.getUniformLocation(progShade, "uBrdfTex"), 12);
  gl.uniform1i(gl.getUniformLocation(progShade, "uAoEmis"), 13);
  gl.uniform1i(gl.getUniformLocation(progShade, "uOrmTex"), 14);
  gl.uniform2i(gl.getUniformLocation(progShade, "uTexSize"), fx.tex_w, fx.tex_h);
  gl.uniform1i(gl.getUniformLocation(progShade, "uEnvSize"), fx.env_size);
  gl.uniform1i(gl.getUniformLocation(progShade, "uBrdfSize"), fx.brdf_size);
  gl.uniform3i(gl.getUniformLocation(progShade, "uAmbient"), fx.ambient[0], fx.ambient[1], fx.ambient[2]);
  gl.uniform1i(gl.getUniformLocation(progShade, "uEmisStrength"), fx.emissive_strength);
  gl.uniform1i(gl.getUniformLocation(progShade, "uNormalScale"), fx.normal_scale);
  gl.uniform3i(gl.getUniformLocation(progShade, "uLightDir"), fx.light_dir[0], fx.light_dir[1], fx.light_dir[2]);
  gl.uniform3i(gl.getUniformLocation(progShade, "uViewDir"), fx.view_dir[0], fx.view_dir[1], fx.view_dir[2]);
  gl.uniform3i(gl.getUniformLocation(progShade, "uLightColor"), fx.light_color[0], fx.light_color[1], fx.light_color[2]);
  gl.uniform4i(gl.getUniformLocation(progShade, "uBg"), fx.background[0], fx.background[1], fx.background[2], fx.background[3]);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, visTex);
  gl.bindFramebuffer(gl.FRAMEBUFFER, hdr.fbo);
  gl.viewport(0, 0, W, H);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  let glErr = gl.getError();
  if (glErr !== gl.NO_ERROR) { canvas.remove(); return { ok: false, error: "gl shade error " + glErr }; }

  // Pass 2: post chain from the HDR texture into RGBA8.
  gl.useProgram(progPost);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, hdr.tex);
  gl.uniform1i(gl.getUniformLocation(progPost, "uHdr"), 0);
  gl.uniform1i(gl.getUniformLocation(progPost, "uPost"), 15);
  gl.uniform1i(gl.getUniformLocation(progPost, "exact_lut"), 5);
  gl.uniform1i(gl.getUniformLocation(progPost, "exact_agx_lut"), 6);
  gl.uniform1i(gl.getUniformLocation(progPost, "exact_pow22_lut"), 7);
  gl.uniform1i(gl.getUniformLocation(progPost, "uW"), W);
  gl.uniform1i(gl.getUniformLocation(progPost, "uH"), H);
  gl.uniform1ui(gl.getUniformLocation(progPost, "uGrainSeed"), fx.grain_seed >>> 0);
  gl.uniform1i(gl.getUniformLocation(progPost, "uGrainStrength"), fx.grain_strength);
  gl.uniform1i(gl.getUniformLocation(progPost, "uVignetteStrength"), fx.vignette_strength);
  gl.uniform1i(gl.getUniformLocation(progPost, "uUseAgx"), fx.use_agx ? 1 : 0);
  gl.uniform1i(gl.getUniformLocation(progPost, "uDither"), fx.dither ? 1 : 0);
  gl.uniform1i(gl.getUniformLocation(progPost, "uSsaoRadius"), fx.ssao_radius);
  gl.uniform1i(gl.getUniformLocation(progPost, "uSsaoBias"), fx.ssao_bias);
  gl.uniform1i(gl.getUniformLocation(progPost, "uBloomThreshold"), fx.bloom_threshold);
  gl.uniform1i(gl.getUniformLocation(progPost, "uBloomStrength"), fx.bloom_strength);
  gl.uniform1i(gl.getUniformLocation(progPost, "uFxaaThreshold"), fx.fxaa_threshold);
  gl.uniform1i(gl.getUniformLocation(progPost, "uExposure"), fx.exposure);
  gl.uniform3i(gl.getUniformLocation(progPost, "uWb"), fx.white_balance[0], fx.white_balance[1], fx.white_balance[2]);
  gl.bindFramebuffer(gl.FRAMEBUFFER, outFboTex.fbo);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  glErr = gl.getError();
  if (glErr !== gl.NO_ERROR) { canvas.remove(); return { ok: false, error: "gl post error " + glErr }; }
  const out = new Uint8Array(W * H * 4);
  gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, out);
  canvas.remove();
  return { ok: true, bytes: out };
}

const WGSL_SHADE_MAIN = `
@group(0) @binding(0) var<storage, read> svis: array<vec4<i32>>;
@group(0) @binding(1) var<storage, read> snormals: array<vec4<i32>>;
@group(0) @binding(3) var<storage, read> smat0: array<vec4<i32>>;
@group(0) @binding(6) var<storage, read> smat1: array<vec4<i32>>;
@group(0) @binding(7) var<storage, read> sshadow: array<i32>;
@group(0) @binding(8) var<storage, read_write> shdr: array<vec4<i32>>;
@group(0) @binding(9) var<uniform> sparams: array<vec4<i32>, 11>;
@group(0) @binding(11) var<storage, read> sbase: array<u32>;
@group(0) @binding(14) var<storage, read> saoe: array<vec4<i32>>;
${EXACT_WGSL}
fn unpack_q16_rgba(p: u32) -> vec4<i32> {
  return vec4<i32>(q16_from_u8(i32(p & 255u)), q16_from_u8(i32((p >> 8u) & 255u)),
                   q16_from_u8(i32((p >> 16u) & 255u)), q16_from_u8(i32((p >> 24u) & 255u)));
}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  if (idx >= arrayLength(&svis)) { return; }
  let vis = svis[idx];
  var col = vec3<i32>(sparams[3].x, sparams[3].y, sparams[3].z);
  var alpha = 65536i;
  if (vis.x < 0) {
    alpha = sparams[3].w;
  } else {
    let t = u32(vis.x);
    let n0 = snormals[(t * 3u) * 2u].xyz;
    let n1 = snormals[(t * 3u + 1u) * 2u].xyz;
    let n2 = snormals[(t * 3u + 2u) * 2u].xyz;
    let nn = q16_normalize3(q16_bary3(vis.y, vis.z, vis.w, n0, n1, n2));
    let g0 = snormals[(t * 3u) * 2u + 1u].xyz;
    let g1 = snormals[(t * 3u + 1u) * 2u + 1u].xyz;
    let g2 = snormals[(t * 3u + 2u) * 2u + 1u].xyz;
    let tt = q16_tbn_tangent(nn, q16_bary3(vis.y, vis.z, vis.w, g0, g1, g2));
    let bb = q16_tbn_bitangent(nn, tt);
    let m0 = smat0[t];
    let metal = m0.w;
    let rough = smat1[t].x;
    let sh = sshadow[idx];
    let u0 = snormals[(t * 3u) * 2u].w;
    let u1 = snormals[(t * 3u + 1u) * 2u].w;
    let u2 = snormals[(t * 3u + 2u) * 2u].w;
    let v0 = snormals[(t * 3u) * 2u + 1u].w;
    let v1 = snormals[(t * 3u + 1u) * 2u + 1u].w;
    let v2 = snormals[(t * 3u + 2u) * 2u + 1u].w;
    let u = q16_add_sat(q16_add_sat(q16_mul(vis.y, u0), q16_mul(vis.z, u1)), q16_mul(vis.w, u2));
    let v = q16_add_sat(q16_add_sat(q16_mul(vis.y, v0), q16_mul(vis.z, v1)), q16_mul(vis.w, v2));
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
    let toff = u32(tw * th);
    let i00 = u32(y0 * tw + x0);
    let i10 = u32(y0 * tw + x1);
    let i01 = u32(y1 * tw + x0);
    let i11 = u32(y1 * tw + x1);
    let texel = q16_bilinear4(unpack_q16_rgba(sbase[i00]), unpack_q16_rgba(sbase[i10]),
                              unpack_q16_rgba(sbase[i01]), unpack_q16_rgba(sbase[i11]), fux, fvy);
    let base = vec3<i32>(q16_mul(m0.x, texel.x), q16_mul(m0.y, texel.y), q16_mul(m0.z, texel.z));
    let ns = q16_bilinear4(unpack_q16_rgba(sbase[toff + i00]), unpack_q16_rgba(sbase[toff + i10]),
                           unpack_q16_rgba(sbase[toff + i01]), unpack_q16_rgba(sbase[toff + i11]), fux, fvy);
    let nm = q16_normal_map(nn, tt, bb, ns, sparams[10].y);
    let os = q16_bilinear4(unpack_q16_rgba(sbase[2u * toff + i00]), unpack_q16_rgba(sbase[2u * toff + i10]),
                           unpack_q16_rgba(sbase[2u * toff + i01]), unpack_q16_rgba(sbase[2u * toff + i11]), fux, fvy);
    let rm = q16_apply_orm(rough, metal, os);
    let rough2 = rm.x;
    let metal2 = rm.y;
    let light = vec3<i32>(sparams[0].x, sparams[0].y, sparams[0].z);
    let view = vec3<i32>(sparams[1].x, sparams[1].y, sparams[1].z);
    let lcol = vec3<i32>(sparams[2].x, sparams[2].y, sparams[2].z);
    let ae = saoe[t];
    let direct = q16_pbr_direct(base, nm, light, view, lcol, metal2, rough2);
    let shc = q16_clamp(sh, 0, 65536);
    let dsh = vec3<i32>(q16_mul(direct.x, shc), q16_mul(direct.y, shc), q16_mul(direct.z, shc));
    let amb = vec3<i32>(sparams[7].x, sparams[7].y, sparams[7].z);
    let indirect = q16_pbr_indirect(base, metal2, nm, view, ae.x, amb);
    let rdir = q16_reflect3(nm, view);
    let fuv = q16_cube_face_uv(rdir);
    let es = sparams[6].z;
    let efx = q16_clamp(fuv.y, 0, 65536) * es - 32768;
    let efy = q16_clamp(fuv.z, 0, 65536) * es - 32768;
    let eix = q16_floor16(efx);
    let eiy = q16_floor16(efy);
    let efux = efx - eix * 65536;
    let efvy = efy - eiy * 65536;
    let ex0 = select(select(eix, es - 1, eix > es - 1), 0, eix < 0);
    let ex1 = select(select(eix + 1, es - 1, eix + 1 > es - 1), 0, eix + 1 < 0);
    let ey0 = select(select(eiy, es - 1, eiy > es - 1), 0, eiy < 0);
    let ey1 = select(select(eiy + 1, es - 1, eiy + 1 > es - 1), 0, eiy + 1 < 0);
    let eface = fuv.x;
    let ebase = 3u * toff;
    let ei00 = ebase + u32((eface * es + ey0) * es + ex0);
    let ei10 = ebase + u32((eface * es + ey0) * es + ex1);
    let ei01 = ebase + u32((eface * es + ey1) * es + ex0);
    let ei11 = ebase + u32((eface * es + ey1) * es + ex1);
    let env = q16_bilinear4(unpack_q16_rgba(sbase[ei00]), unpack_q16_rgba(sbase[ei10]),
                            unpack_q16_rgba(sbase[ei01]), unpack_q16_rgba(sbase[ei11]), efux, efvy);
    let ndv = q16_lambert(nm, view);
    let bs = sparams[6].w;
    let bc = q16_brdf_lut_index(bs, ndv, rough2);
    let brdf_base = u32(sparams[10].z);
    let bp = saoe[brdf_base + u32(bc.y * bs + bc.x)];
    let f0 = vec3<i32>(q16_f0(base.x, metal2), q16_f0(base.y, metal2), q16_f0(base.z, metal2));
    let spec = q16_ibl_specular(vec3<i32>(env.x, env.y, env.z), f0, vec2<i32>(bp.x, bp.y));
    col = q16_pbr_combine(dsh, indirect, spec, vec3<i32>(ae.y, ae.z, ae.w), sparams[7].w);
  }
  shdr[idx] = vec4<i32>(col.x, col.y, col.z, alpha);
}`;

const WGSL_POST_MAIN = `
@group(0) @binding(0) var<storage, read> shdr: array<vec4<i32>>;
@group(0) @binding(1) var<storage, read> spost: array<vec4<i32>>;
@group(0) @binding(8) var<storage, read_write> sout: array<u32>;
@group(0) @binding(9) var<uniform> sparams: array<vec4<i32>, 11>;
${EXACT_WGSL}
fn hdr_at(xx: i32, yy: i32, w: i32, h: i32) -> vec3<i32> {
  let cx = select(select(xx, w - 1, xx > w - 1), 0, xx < 0);
  let cy = select(select(yy, h - 1, yy > h - 1), 0, yy < 0);
  let p = shdr[u32(cy * w + cx)];
  return vec3<i32>(p.x, p.y, p.z);
}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  if (idx >= arrayLength(&shdr)) { return; }
  let w = u32(sparams[4].x);
  let h = u32(sparams[4].y);
  let x = idx % w;
  let y = idx / w;
  let dw = i32(w); let dh = i32(h);
  let cx = i32(x); let cy = i32(y);
  let own = shdr[idx];
  let center = vec3<i32>(own.x, own.y, own.z);
  let hn = hdr_at(cx, cy - 1, dw, dh);
  let hs = hdr_at(cx, cy + 1, dw, dh);
  let he = hdr_at(cx + 1, cy, dw, dh);
  let hw = hdr_at(cx - 1, cy, dw, dh);
  let fxaa = q16_fxaa_cross(center, hn, hs, he, hw, sparams[9].x);
  let rad = sparams[8].x;
  let r = select(rad, 1, rad == 0);
  let dc = spost[idx].x;
  let nx8 = array<i32, 8>(cx - r, cx + r, cx, cx, cx - r, cx + r, cx - r, cx + r);
  let ny8 = array<i32, 8>(cy, cy, cy - r, cy + r, cy - r, cy - r, cy + r, cy + r);
  var occ = 0i;
  for (var k = 0; k < 8; k++) {
    let ax = select(select(nx8[k], dw - 1, nx8[k] > dw - 1), 0, nx8[k] < 0);
    let ay = select(select(ny8[k], dh - 1, ny8[k] > dh - 1), 0, ny8[k] < 0);
    let d = spost[u32(ay * dw + ax)].x;
    if (d + sparams[8].y < dc) { occ += 1; }
  }
  let ao = q16_clamp(65536 - occ * 8192, 0, 65536);
  let aoed = q16_ssao_apply(fxaa, ao);
  let b0 = q16_bright_pass(center, sparams[8].z);
  let b1 = q16_bright_pass(hn, sparams[8].z);
  let b2 = q16_bright_pass(hs, sparams[8].z);
  let b3 = q16_bright_pass(he, sparams[8].z);
  let b4 = q16_bright_pass(hw, sparams[8].z);
  let avg = vec3<i32>((b0.x + b1.x + b2.x + b3.x + b4.x) / 5,
                      (b0.y + b1.y + b2.y + b3.y + b4.y) / 5,
                      (b0.z + b1.z + b2.z + b3.z + b4.z) / 5);
  let bloomed = q16_bloom_combine(aoed, avg, sparams[8].w);
  let ou = bitcast<u32>(spost[idx].y);
  let ovsrc = vec4<i32>(q16_from_u8(i32(ou & 255u)), q16_from_u8(i32((ou >> 8u) & 255u)),
                        q16_from_u8(i32((ou >> 16u) & 255u)), q16_from_u8(i32((ou >> 24u) & 255u)));
  let ov = q16_blend_over(vec4<i32>(bloomed.x, bloomed.y, bloomed.z, 65536), ovsrc, ovsrc.w);
  let g = q16_film_grain(ov.x, ov.y, ov.z, x, y, bitcast<u32>(sparams[4].z), sparams[4].w);
  let vg = q16_vignette(g.x, g.y, g.z, x, y, w, h, sparams[5].x);
  let wb = vec3<i32>(sparams[9].z, sparams[9].w, sparams[10].x);
  var pc = vg;
  if (sparams[5].y == 1) { pc = q16_agx_graded(vg, sparams[9].y, wb); }
  let dn = select(0, bayer4_nudge(i32(x), i32(y)), sparams[5].z == 1);
  let rch = srgb_encode_q16_u8_dither_impl(pc.x, dn);
  let gch = srgb_encode_q16_u8_dither_impl(pc.y, dn);
  let bch = srgb_encode_q16_u8_dither_impl(pc.z, dn);
  let ach = q16_to_u8_linear_impl(own.w);
  sout[idx] = bitcast<u32>(rch) | (bitcast<u32>(gch) << 8u) | (bitcast<u32>(bch) << 16u) | (bitcast<u32>(ach) << 24u);
}`;

export async function renderExactWGPU(fx) {
  if (!navigator.gpu) return { ok: false, error: "no navigator.gpu" };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let adapter = null;
  let device = null;
  let lastErr = "no adapter";
  for (let attempt = 0; attempt < 8 && !device; attempt++) {
    adapter = await navigator.gpu.requestAdapter();
    if (!adapter) { lastErr = "no adapter"; await sleep(500); continue; }
    try {
      device = await adapter.requestDevice();
    } catch (e) {
      lastErr = String(e);
      await sleep(500);
    }
  }
  if (!device) return { ok: false, error: lastErr };
  const W = fx.width, H = fx.height;
  const N = W * H;
  const T = fx.normals.length / 9;
  const mkPipe = async (code) => {
    const module = device.createShaderModule({ code });
    const info = await module.getCompilationInfo();
    for (const m of info.messages) {
      if (m.type === "error") return { err: "wgsl compile: " + m.message };
    }
    const pipeline = await device.createComputePipelineAsync({
      layout: "auto",
      compute: { module, entryPoint: "main" },
    });
    return { pipeline };
  };
  const sh = await mkPipe(WGSL_SHADE_MAIN);
  if (sh.err) return { ok: false, error: sh.err };
  const po = await mkPipe(WGSL_POST_MAIN);
  if (po.err) return { ok: false, error: po.err };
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
  const normData = new Int32Array(T * 3 * 2 * 4);
  for (let t = 0; t < T; t++) {
    for (let v = 0; v < 3; v++) {
      const col = t * 3 + v;
      const o = col * 2 * 4;
      normData[o] = fx.normals[t * 9 + v * 3];
      normData[o + 1] = fx.normals[t * 9 + v * 3 + 1];
      normData[o + 2] = fx.normals[t * 9 + v * 3 + 2];
      normData[o + 3] = fx.uvs[t * 6 + v * 2];
      const o1 = (col * 2 + 1) * 4;
      normData[o1] = fx.tangents[t * 9 + v * 3];
      normData[o1 + 1] = fx.tangents[t * 9 + v * 3 + 1];
      normData[o1 + 2] = fx.tangents[t * 9 + v * 3 + 2];
      normData[o1 + 3] = fx.uvs[t * 6 + v * 2 + 1];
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
  const texN = fx.tex_w * fx.tex_h;
  const es = fx.env_size;
  const envN = 6 * es * es;
  const basePacked = new Uint32Array(3 * texN + envN);
  for (let i = 0; i < texN; i++) {
    basePacked[i] = (fx.base_tex[i * 4] | (fx.base_tex[i * 4 + 1] << 8)
      | (fx.base_tex[i * 4 + 2] << 16) | (fx.base_tex[i * 4 + 3] << 24)) >>> 0;
    basePacked[texN + i] = (fx.normal_tex[i * 4] | (fx.normal_tex[i * 4 + 1] << 8)
      | (fx.normal_tex[i * 4 + 2] << 16) | (fx.normal_tex[i * 4 + 3] << 24)) >>> 0;
    basePacked[2 * texN + i] = (fx.orm_tex[i * 4] | (fx.orm_tex[i * 4 + 1] << 8)
      | (fx.orm_tex[i * 4 + 2] << 16) | (fx.orm_tex[i * 4 + 3] << 24)) >>> 0;
  }
  for (let i = 0; i < envN; i++) {
    basePacked[3 * texN + i] = (fx.env_cube[i * 4] | (fx.env_cube[i * 4 + 1] << 8)
      | (fx.env_cube[i * 4 + 2] << 16) | (fx.env_cube[i * 4 + 3] << 24)) >>> 0;
  }
  const bs = fx.brdf_size;
  const aoData = new Int32Array((T + bs * bs) * 4);
  for (let t = 0; t < T; t++) {
    aoData[t * 4] = fx.aos[t];
    aoData[t * 4 + 1] = fx.emissive[t * 3];
    aoData[t * 4 + 2] = fx.emissive[t * 3 + 1];
    aoData[t * 4 + 3] = fx.emissive[t * 3 + 2];
  }
  for (let i = 0; i < bs * bs; i++) {
    const o = (T + i) * 4;
    aoData[o] = fx.brdf_lut[i * 2];
    aoData[o + 1] = fx.brdf_lut[i * 2 + 1];
  }
  const postData = new Int32Array(N * 4);
  for (let i = 0; i < N; i++) {
    postData[i * 4] = fx.depth[i];
    postData[i * 4 + 1] = (fx.overlay[i * 4] | (fx.overlay[i * 4 + 1] << 8)
      | (fx.overlay[i * 4 + 2] << 16) | (fx.overlay[i * 4 + 3] << 24)) | 0;
  }
  const params = new Int32Array(44);
  params[0] = fx.light_dir[0]; params[1] = fx.light_dir[1]; params[2] = fx.light_dir[2];
  params[4] = fx.view_dir[0]; params[5] = fx.view_dir[1]; params[6] = fx.view_dir[2];
  params[8] = fx.light_color[0]; params[9] = fx.light_color[1]; params[10] = fx.light_color[2];
  params[12] = fx.background[0]; params[13] = fx.background[1]; params[14] = fx.background[2]; params[15] = fx.background[3];
  params[16] = W; params[17] = H; params[18] = fx.grain_seed; params[19] = fx.grain_strength;
  params[20] = fx.vignette_strength; params[21] = fx.use_agx ? 1 : 0; params[22] = fx.dither ? 1 : 0;
  params[24] = fx.tex_w; params[25] = fx.tex_h;
  params[26] = fx.env_size; params[27] = fx.brdf_size;
  params[28] = fx.ambient[0]; params[29] = fx.ambient[1]; params[30] = fx.ambient[2];
  params[31] = fx.emissive_strength;
  params[32] = fx.ssao_radius; params[33] = fx.ssao_bias;
  params[34] = fx.bloom_threshold; params[35] = fx.bloom_strength;
  params[36] = fx.fxaa_threshold; params[37] = fx.exposure;
  params[38] = fx.white_balance[0]; params[39] = fx.white_balance[1];
  params[40] = fx.white_balance[2]; params[41] = fx.normal_scale;
  params[42] = T;

  const inVis = mk(visData);
  const inNorm = mk(normData);
  const inMat0 = mk(mat0);
  const inMat1 = mk(mat1);
  const inShadow = mk(shData);
  const inBase = mk(basePacked);
  const inAo = mk(aoData);
  const inPost = mk(postData);
  const inLut = mk(new Int32Array(EXACT_SRGB_ENC_LUT));
  const inAgx = mk(new Int32Array(EXACT_AGX_CURVE_LUT));
  const inPow = mk(new Int32Array(EXACT_POW22_LUT));
  const inParams = device.createBuffer({ size: params.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(inParams, 0, params);
  const hdrBuf = device.createBuffer({ size: N * 16, usage: GPUBufferUsage.STORAGE });
  const outBuf = device.createBuffer({ size: N * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
  const readBuf = device.createBuffer({ size: N * 4, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });

  const shadeBG = device.createBindGroup({
    layout: sh.pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: inVis } },
      { binding: 1, resource: { buffer: inNorm } },
      { binding: 3, resource: { buffer: inMat0 } },
      { binding: 6, resource: { buffer: inMat1 } },
      { binding: 7, resource: { buffer: inShadow } },
      { binding: 8, resource: { buffer: hdrBuf } },
      { binding: 9, resource: { buffer: inParams } },
      { binding: 11, resource: { buffer: inBase } },
      { binding: 14, resource: { buffer: inAo } },
    ],
  });
  const postBG = device.createBindGroup({
    layout: po.pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: hdrBuf } },
      { binding: 1, resource: { buffer: inPost } },
      { binding: 2, resource: { buffer: inLut } },
      { binding: 4, resource: { buffer: inAgx } },
      { binding: 5, resource: { buffer: inPow } },
      { binding: 8, resource: { buffer: outBuf } },
      { binding: 9, resource: { buffer: inParams } },
    ],
  });
  const encoder = device.createCommandEncoder();
  const pass1 = encoder.beginComputePass();
  pass1.setPipeline(sh.pipeline);
  pass1.setBindGroup(0, shadeBG);
  pass1.dispatchWorkgroups(Math.ceil(N / 64));
  pass1.end();
  const pass2 = encoder.beginComputePass();
  pass2.setPipeline(po.pipeline);
  pass2.setBindGroup(0, postBG);
  pass2.dispatchWorkgroups(Math.ceil(N / 64));
  pass2.end();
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
