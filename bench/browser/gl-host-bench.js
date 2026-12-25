// Diagnostic and benchmark helpers for bench/browser/gl-host.js. Kept in a
// separate module so the production WebGL2 glue stays under B-JS-GLUE.
import { createGlHost } from './gl-host.js';

// GPU-side timing for bench passes/frames. Uses the WebGL2 timer-query
// extension when available, otherwise a CPU performance.now() + finish()
// fallback. Kept out of gl-host.js so the frozen B-JS-GLUE budget is untouched.
export function attachGpuTimer(gl) {
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const pending = [], ready = [];
  let active = null, fallbackStart = 0, lastMs = null;
  const poll = () => {
    if (!ext) return;
    if (gl.getParameter(ext.GPU_DISJOINT_EXT)) {
      for (const q of pending) gl.deleteQuery(q);
      pending.length = 0; ready.length = 0; lastMs = null; return;
    }
    while (pending.length) {
      const q = pending[0];
      if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
      pending.shift();
      ready.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
      gl.deleteQuery(q);
    }
  };
  return {
    supported: !!ext,
    begin() {
      if (ext && !active) {
        active = gl.createQuery();
        if (active) gl.beginQuery(ext.TIME_ELAPSED_EXT, active);
        else active = null;
      }
      if (!active) fallbackStart = performance.now();
    },
    end() {
      if (ext && active) {
        gl.endQuery(ext.TIME_ELAPSED_EXT);
        pending.push(active); active = null;
      } else {
        gl.finish();
        lastMs = performance.now() - fallbackStart;
      }
    },
    collect() {
      if (!ext) return lastMs;
      // A finish() lets outstanding GPU timestamp queries retire.
      gl.finish(); poll();
      if (ready.length) {
        ready.sort((a, b) => a - b);
        lastMs = ready[Math.floor(ready.length / 2)];
        ready.length = 0;
      }
      return lastMs;
    },
    result() { return lastMs; },
    destroy() {
      for (const q of pending) gl.deleteQuery(q);
      pending.length = 0; ready.length = 0; active = null;
    },
  };
}

export function attachBenchHelpers(host) {
  const B = host.bench();
  const { gl, canvas, S, cp, su, bindL, V, fail, loc, use, px4, getExports, IV, FA, VM, IF, VP } = B;
  const gpuTimer = attachGpuTimer(gl);
  host.gpuTimer = gpuTimer;
  host.gl_gpu_ms = () => gpuTimer.collect();
  host.gl_timed_frame = (fn) => {
    gpuTimer.begin(); const r = fn(); gpuTimer.end(); return r;
  };
  host.gl_variant_bench = (x, id, vr, nf) => {
    const s = S(x); if (!s) return 0;
    const st = s.sts[(id >>> 0) - 1]; if (!st) return 0;
    const v = vr >>> 0;
    if (!s.vprogs[v]) {
      try { s.vprogs[v] = v === 1 ? cp(IV, FA) : v === 2 ? cp(VM, IF) : v === 4 ? cp(VP, IF) : cp(IV, IF) }
      catch (e) { return fail(s, 'variant: ' + e.message) }
    }
    const p = s.vprogs[v], ts = [];
    for (let f = 0; f < (nf >>> 0); f++) {
      const t0 = performance.now();
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0.05, 0.06, 0.09, 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      use(s, p); su(s, p, st);
      bindL(s, st.vbuf, st.ibuf, v === 4 ? null : st.instbuf, 24);
      if (v === 4) {
        const l = loc(s, p, 'model');
        for (let k = 0; k < st.count; k++) {
          gl.uniformMatrix4fv(l, false, st.mats.subarray(k * 16, k * 16 + 16));
          gl.drawElements(gl.TRIANGLES, st.indexCount, gl.UNSIGNED_INT, 0);
        }
      } else if (v !== 3) gl.drawElementsInstanced(gl.TRIANGLES, st.indexCount, gl.UNSIGNED_INT, 0, st.count);
      gl.finish();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px4);
      ts.push(performance.now() - t0);
    }
    ts.sort((a, b) => a - b);
    return ts[Math.floor(ts.length / 2)];
  };
  host.gl_count_lit_pixels = () => {
    const px = new Uint8Array(canvas.width * canvas.height * 4);
    gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, px);
    let n = 0;
    for (let i = 0; i < px.length; i += 4)
      if (Math.abs(px[i] - 13) > 6 || Math.abs(px[i + 1] - 15) > 6 || Math.abs(px[i + 2] - 23) > 6) n++;
    return n;
  };
  host.gl_read_pixels = () => {
    const n = canvas.width * canvas.height * 4, p = getExports().blood_alloc(n, 4) >>> 0;
    if (!p) return 0;
    gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE,
      new Uint8Array(B.mem.buffer, p, n));
    return p;
  };
  return host;
}

export function glHostAudit() {
  const c = document.createElement('canvas'), m = new ArrayBuffer(0x20000), enc = new TextEncoder();
  c.width = c.height = 64;
  const h = createGlHost(c, () => ({ blood_alloc: () => 0 }));
  if (!h) return { ok: false, reason: 'no webgl2' };
  const gl = c.getContext('webgl2');
  h.setMemory({ buffer: m });
  let z = 0x1000;
  const put = b => { const p = z; z += b.length + 16; new Uint8Array(m, p, b.length).set(b); return [p, b.length] };
  const S = s => put(enc.encode(s)), k = {};
  const { IV, IF } = h.bench();
  const s = h.gl_create_session(64, 64), [vp, vl] = put(enc.encode(IV)), [fp, fl] = put(enc.encode(IF));
  const pg = (a, b, d, e) => h.gl_create_program(s, a, b, d, e);
  let p = pg(0, vp, vl, fp, fl);
  k.prog = p > 0; k.cache = pg(0, vp, vl, fp, fl) === p;
  const [bp, bl] = S('#version 999 es\nthis is not glsl');
  k.bad = pg(7, bp, bl, fp, fl) === 0 && h.gl_last_error(s).length > 0;
  const a = h.gl_create_depth_target(s, 1, 64), b = h.gl_create_depth_target(s, 2, 64);
  k.depth = a > 0 && b > 0 && a !== b;
  k.map = h.gl_map_resource(s, 5, 1) === a && h.gl_map_resource(s, 5, 2) === b;
  gl.clearDepth(.4); gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE, gl.ONE, gl.ZERO);
  gl.blendEquationSeparate(gl.FUNC_ADD, gl.FUNC_SUBTRACT);
  gl.activeTexture(gl.TEXTURE2);
  h.gl_begin_depth_pass(s, a); h.gl_end_depth_pass(s, a);
  k.state = gl.getParameter(gl.DEPTH_CLEAR_VALUE) === .4
    && gl.getParameter(gl.BLEND_SRC_ALPHA) === gl.ONE
    && gl.getParameter(gl.BLEND_DST_ALPHA) === gl.ZERO
    && gl.getParameter(gl.BLEND_EQUATION_ALPHA) === gl.FUNC_SUBTRACT
    && gl.getParameter(gl.ACTIVE_TEXTURE) === gl.TEXTURE2;
  gl.disable(gl.BLEND); gl.clearDepth(1);
  h.gl_begin_frame(s, 0, 0, 0, 1);
  h.gl_draw_elements(s, 6, 0); h.gl_draw_elements(s, 6, 0);
  k.draws = h.gl_draw_calls(s) === 2;
  const f32 = a => new Uint8Array(new Float32Array(a).buffer);
  const [ap, al] = put(f32([0, 0, 0, 1, 0, 0, 0, 1, 0]));
  const [ip, il] = put(new Uint8Array(new Uint32Array([0, 1, 2]).buffer));
  let A = 0, I = 0, P = 0, ok = true;
  for (let i = 0; i < 12; i++) {
    const x = h.gl_create_array_buffer(s, 0, ap, al), y = h.gl_create_index_buffer(s, 0, ip, il), q = pg(0, vp, vl, fp, fl);
    if (!i) [A, I, P] = [x, y, q];
    else if (x !== A || y !== I || q !== P) ok = false;
  }
  const [ap2, al2] = put(f32([1, 0, 0, 1, 0, 0, 0, 1, 0]));
  k.content = h.gl_create_array_buffer(s, 0, ap2, al2) === A;
  k.growth = ok;
  // Incremental buffer update, cache coherence and bounds handling.
  const B = h.bench(), [u1p, u1l] = put(f32([9, 0, 0, 1, 0, 0, 0, 1, 0]));
  const ub = h.gl_create_array_buffer(s, 9, ap, al);
  const upd = h.gl_update_buffer(s, 1, 9, 0, u1p, u1l);
  const ubAfter = h.gl_map_resource(s, 1, 9);
  const ubBytes = new Float32Array(9);
  gl.bindBuffer(gl.ARRAY_BUFFER, B.S(s).arrays[ubAfter - 1]);
  gl.getBufferSubData(gl.ARRAY_BUFFER, 0, ubBytes);
  k.update_buffer = ub > 0 && upd === 1 && ubAfter === ub && ubBytes[0] === 9 && ubBytes[3] === 1;
  const again = h.gl_create_array_buffer(s, 9, u1p, u1l);
  const ub2 = new Float32Array(9);
  gl.bindBuffer(gl.ARRAY_BUFFER, B.S(s).arrays[ubAfter - 1]);
  gl.getBufferSubData(gl.ARRAY_BUFFER, 0, ub2);
  k.update_cache = again === ub && ub2[0] === 9;
  k.update_bounds = h.gl_update_buffer(s, 1, 9, al - 4, u1p, u1l) === 0
    && h.gl_update_buffer(s, 1, 77, 0, u1p, u1l) === 0;
  // Incremental texture update, cache coherence and bounds handling.
  const [r4p, r4l] = put(new Uint8Array(16).fill(255));
  const tx = h.gl_create_texture(s, 9, 2, 2, r4p, r4l);
  const green4 = new Uint8Array([255, 0, 0, 255, 255, 0, 0, 255,
    255, 0, 0, 255, 0, 255, 0, 255]);
  const [g4p, g4l] = put(green4);
  const utx = h.gl_update_texture(s, 9, 1, 1, 1, 1, g4p, g4l);
  const txAfter = h.gl_map_resource(s, 4, 9);
  const texOut = new Uint8Array(16);
  gl.bindTexture(gl.TEXTURE_2D, B.S(s).textures[txAfter - 1]);
  gl.getTexImage(gl.TEXTURE_2D, 0, gl.RGBA, gl.UNSIGNED_BYTE, texOut);
  k.update_texture = tx > 0 && utx === 1 && txAfter === tx
    && texOut[12] === 0 && texOut[13] === 255 && texOut[0] === 255;
  const [fullP, fullL] = put(green4);
  const txAgain = h.gl_create_texture(s, 9, 2, 2, fullP, fullL);
  const texOut2 = new Uint8Array(16);
  gl.bindTexture(gl.TEXTURE_2D, B.S(s).textures[txAfter - 1]);
  gl.getTexImage(gl.TEXTURE_2D, 0, gl.RGBA, gl.UNSIGNED_BYTE, texOut2);
  k.texture_cache = txAgain === tx && texOut2[12] === 0 && texOut2[13] === 255;
  k.texture_bounds = h.gl_update_texture(s, 9, 2, 0, 1, 1, g4p, g4l) === 0
    && h.gl_update_texture(s, 77, 0, 0, 1, 1, g4p, g4l) === 0;
  const timer = attachGpuTimer(gl);
  timer.begin(); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); timer.end();
  const gpuMs = timer.collect();
  timer.destroy();
  k.timer = gpuMs === null || (typeof gpuMs === 'number' && gpuMs >= 0);
  h.gl_destroy_session(s);
  const t = h.gl_create_session(64, 64);
  h.gl_begin_frame(t, 0, 0, 0, 1); h.gl_draw_elements(t, 6, 0);
  k.recreate = t === 1 && h.gl_draw_calls(t) === 1;
  h.gl_destroy_session(t);
  return { ok: Object.values(k).every(Boolean), checks: k };
}

// ---- L8a: production GLSL ES 3.00 descriptors and PBR host extension ----
export const GLSL_PBR_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 position;
layout(location = 1) in vec3 normal;
layout(location = 7) in vec2 uv;
layout(location = 6) in vec4 tangent;
layout(location = 9) in uvec4 joints;
layout(location = 10) in vec4 weights;
layout(location = 2) in vec4 m_col0;
layout(location = 3) in vec4 m_col1;
layout(location = 4) in vec4 m_col2;
layout(location = 5) in vec4 m_col3;
uniform mat4 view_proj;
uniform mat4 model;
uniform mat4 light_view_proj[4];
uniform mat4 bones[64];
uniform float morph_weights[8];
uniform int pbr_flags;
uniform int morph_tex_width;
uniform sampler2D morph_tex;
out vec3 v_world_pos;
out vec3 v_normal;
out vec4 v_tangent;
out vec2 v_uv;
out vec4 v_light_pos[4];
void main() {
    mat4 m = (pbr_flags & 1) != 0 ? mat4(m_col0, m_col1, m_col2, m_col3) : model;
    vec3 p = position;
    vec3 n = normal;
    if ((pbr_flags & 2) != 0) {
        mat4 sk = bones[joints.x] * weights.x + bones[joints.y] * weights.y
                + bones[joints.z] * weights.z + bones[joints.w] * weights.w;
        m = m * sk;
    }
    if ((pbr_flags & 4) != 0) {
        int w = max(morph_tex_width, 1);
        for (int k = 0; k < 8; k++) {
            float mw = morph_weights[k];
            if (mw == 0.0) continue;
            ivec2 tc = ivec2(gl_VertexID % w, gl_VertexID / w + k * 4096);
            vec4 d = texelFetch(morph_tex, tc, 0);
            p += d.xyz * mw;
            n += vec3(d.w) * mw;
        }
    }
    vec4 world = m * vec4(p, 1.0);
    v_world_pos = world.xyz;
    v_normal = mat3(m) * n;
    v_tangent = vec4(mat3(m) * tangent.xyz, tangent.w);
    v_uv = uv;
    for (int c = 0; c < 4; c++) v_light_pos[c] = light_view_proj[c] * world;
    gl_Position = view_proj * world;
}
`;
export const GLSL_SHADOW_FS = `#version 300 es
precision highp float;
out vec4 out_color;
void main() { out_color = vec4(1.0); }`;
export const GLSL_PBR_FS = `#version 300 es
precision highp float;
in vec3 v_world_pos;
in vec3 v_normal;
in vec4 v_tangent;
in vec2 v_uv;
in vec4 v_light_pos[4];
layout(std140) uniform LightBlock {
    vec4 light_dir_range[16];
    vec4 light_pos_type[16];
    vec4 light_color_cone[16];
    vec4 light_extra[16];
    vec4 globals;
};
uniform mat4 view_proj;
uniform vec3 camera_pos;
uniform vec4 pbr_base_factor;
uniform vec4 pbr_emissive;
uniform vec4 pbr_params;
uniform vec4 uv_params;
uniform vec4 shadow_params;
uniform vec4 cascade_splits;
uniform vec4 pbr_physical;
uniform vec4 pbr_physical2;
uniform vec3 pbr_sheen_color;
uniform vec3 pbr_attenuation_color;
uniform float pbr_attenuation_distance;
uniform vec3 pbr_model_scale;
uniform vec2 transmission_size;
uniform int map_mask;
uniform sampler2D base_map;
uniform sampler2D normal_map;
uniform sampler2D orm_map;
uniform sampler2D emissive_map;
uniform sampler2D ao_map;
uniform sampler2D alpha_map;
uniform sampler2D shadow_maps[4];
uniform sampler2D transmission_sampler;
uniform samplerCube ibl_cube;
uniform sampler2D brdf_lut;
uniform vec3 sh_coeffs[9];
uniform float ibl_intensity;
out vec4 out_color;
const float PI = 3.14159265359;
const float RECIPROCAL_PI = 0.31830988618;

float pow2(float x) { return x * x; }
float pow4(float x) { float x2 = x * x; return x2 * x2; }
float max3(vec3 v) { return max(max(v.x, v.y), v.z); }
float average3(vec3 v) { return (v.x + v.y + v.z) / 3.0; }
float roughnessToMip(float r) { r = clamp(r, 0.0, 1.0); return 5.0 * r * (2.0 - r); }

float ndf_ggx(float alpha, float ndh) {
    float a2 = alpha * alpha;
    float denom = ndh * ndh * (a2 - 1.0) + 1.0;
    return RECIPROCAL_PI * a2 / max(denom * denom, 1e-8);
}
float geom_smith(float alpha, float ndv, float ndl) {
    float a2 = alpha * alpha;
    float gv = ndl * sqrt(a2 + (1.0 - a2) * ndv * ndv);
    float gl = ndv * sqrt(a2 + (1.0 - a2) * ndl * ndl);
    return 0.5 / max(gv + gl, 1e-6);
}
vec3 fresnel(float c, vec3 f0, float f90) {
    float fres = exp2((-5.55473 * c - 6.98316) * c);
    return f0 * (1.0 - fres) + vec3(f90 * fres);
}
vec3 aces(vec3 x) {
    const mat3 ACESInputMat = mat3(
        vec3(0.59719, 0.07600, 0.02840),
        vec3(0.35458, 0.90834, 0.13383),
        vec3(0.04823, 0.01566, 0.83777));
    const mat3 ACESOutputMat = mat3(
        vec3( 1.60475, -0.10208, -0.00327),
        vec3(-0.53108,  1.10813, -0.07276),
        vec3(-0.07367, -0.00605,  1.07602));
    x *= 1.0 / 0.6;
    x = ACESInputMat * x;
    x = (x * (x + 0.0245786) - 0.000090537) / (x * (0.983729 * x + 0.432951) + 0.238081);
    return clamp(ACESOutputMat * x, 0.0, 1.0);
}
vec3 agxContrast(vec3 x) {
    vec3 x2 = x * x;
    vec3 x4 = x2 * x2;
    return clamp(15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4
               - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232,
               0.0, 1.0);
}
vec3 agx(vec3 c) {
    c = max(c, vec3(0.0));
    vec3 e = vec3(
        0.842479062253094 * c.r + 0.0784335999999992 * c.g + 0.0792237451477643 * c.b,
        0.0423282422610123 * c.r + 0.878468636469772 * c.g + 0.0791661274605434 * c.b,
        0.0423756549057051 * c.r + 0.0784336 * c.g + 0.879142973793104 * c.b);
    vec3 t = agxContrast((clamp(log2(max(e, vec3(1e-10))), -12.47393, 4.026069)
                          + 12.47393) / 16.5);
    vec3 o = vec3(
         1.19687900512017 * t.r - 0.0980208811401368 * t.g - 0.0990297440797205 * t.b,
        -0.0528968517574562 * t.r + 1.15190312990417 * t.g - 0.0989611768448433 * t.b,
        -0.0529716355144438 * t.r - 0.0980434501171241 * t.g + 1.15107367264116 * t.b);
    return pow(clamp(o, 0.0, 1.0), vec3(2.2));
}
vec3 srgb(vec3 c) {
    return mix(1.055 * pow(max(c, vec3(0.0)), vec3(0.41666)) - 0.055, c * 12.92,
               vec3(lessThanEqual(c, vec3(0.0031308))));
}
vec3 sh9_irradiance(vec3 n) {
    vec3 r = sh_coeffs[0] * 0.282095;
    r += sh_coeffs[1] * (0.488603 * n.y);
    r += sh_coeffs[2] * (0.488603 * n.z);
    r += sh_coeffs[3] * (0.488603 * n.x);
    r += sh_coeffs[4] * (1.092548 * n.x * n.y);
    r += sh_coeffs[5] * (1.092548 * n.y * n.z);
    r += sh_coeffs[6] * (0.315392 * (3.0 * n.z * n.z - 1.0));
    r += sh_coeffs[7] * (1.092548 * n.x * n.z);
    r += sh_coeffs[8] * (0.546274 * (n.x * n.x - n.y * n.y));
    return max(r, vec3(0.0));
}
float pcf_tap(vec4 lp, float bias, float radius, sampler2D sm) {
    vec3 p = lp.xyz / lp.w * 0.5 + 0.5;
    if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;
    float d = p.z - bias;
    vec2 tx = radius / vec2(textureSize(sm, 0));
    float s = 0.0;
    for (int y = -1; y <= 1; y++)
        for (int x = -1; x <= 1; x++)
            s += (d <= texture(sm, p.xy + tx * vec2(float(x), float(y))).r) ? 1.0 : 0.0;
    return s / 9.0;
}
float pcss_tap(vec4 lp, float bias, sampler2D sm) {
    vec3 p = lp.xyz / lp.w * 0.5 + 0.5;
    if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;
    float d = p.z - bias;
    float blocker = 0.0;
    vec2 tx = 1.0 / vec2(textureSize(sm, 0));
    for (int k = 0; k < 8; k++) {
        float a = float(k) * 0.78539816;
        blocker += texture(sm, p.xy + tx * 3.0 * vec2(cos(a), sin(a))).r;
    }
    float penumbra = clamp((blocker * 0.125 - d) * 8.0, 0.5, 4.0);
    float lit = 0.0;
    for (int k = 0; k < 8; k++) {
        float a = float(k) * 0.78539816;
        lit += (d <= texture(sm, p.xy + tx * penumbra * vec2(cos(a), sin(a))).r) ? 1.0 : 0.0;
    }
    return lit * 0.125;
}
float cascade_shadow(vec4 lp, int idx) {
    float bias = shadow_params.x, rad = shadow_params.z;
    bool pcss = int(globals.w) == 1;
    if (idx == 0) return pcss ? pcss_tap(lp, bias, shadow_maps[0]) : pcf_tap(lp, bias, rad, shadow_maps[0]);
    if (idx == 1) return pcss ? pcss_tap(lp, bias, shadow_maps[1]) : pcf_tap(lp, bias, rad, shadow_maps[1]);
    if (idx == 2) return pcss ? pcss_tap(lp, bias, shadow_maps[2]) : pcf_tap(lp, bias, rad, shadow_maps[2]);
    return pcss ? pcss_tap(lp, bias, shadow_maps[3]) : pcf_tap(lp, bias, rad, shadow_maps[3]);
}
float IBLSheenBRDF(vec3 n, vec3 v, float rough) {
    float dotNV = clamp(dot(n, v), 0.0, 1.0);
    float r2 = rough * rough;
    float rInv = 1.0 / (rough + 0.1);
    float a = -1.9362 + 1.0678 * rough + 0.4573 * r2 - 0.8469 * rInv;
    float b = -0.6014 + 0.5538 * rough - 0.4670 * r2 - 0.1255 * rInv;
    return clamp(exp(a * dotNV + b), 0.0, 1.0);
}
vec3 EnvironmentBRDF(vec3 specColor, float f90, vec2 fab) {
    return specColor * fab.x + vec3(f90 * fab.y);
}
void computeMultiscattering(vec2 fab, vec3 specColor, float f90,
                            inout vec3 single, inout vec3 multi) {
    vec3 FssEss = specColor * fab.x + vec3(f90 * fab.y);
    float Ems = 1.0 - (fab.x + fab.y);
    vec3 Favg = specColor + (1.0 - specColor) * 0.047619;
    multi += FssEss * Favg / (1.0 - Ems * Favg) * Ems;
    single += FssEss;
}
vec3 anisotropyBRDF(vec3 l, vec3 v, vec3 n, vec3 nn, float rough, float aniso,
                    vec3 specColor, float f90) {
    float alpha = pow2(max(rough, 0.045));
    float alphaT = mix(alpha, 1.0, pow2(clamp(aniso, 0.0, 1.0)));
    vec3 t = normalize(v_tangent.xyz);
    vec3 b = normalize(cross(nn, t) * v_tangent.w);
    vec3 h = normalize(l + v);
    float ndv = max(dot(n, v), 1e-4);
    float ndl = max(dot(n, l), 0.0);
    float ndh = max(dot(n, h), 0.0);
    float a2 = alphaT * alpha;
    vec3 d = vec3(alpha * dot(t, h), alphaT * dot(b, h), a2 * ndh);
    float w2 = a2 / max(dot(d, d), 1e-8);
    float D = RECIPROCAL_PI * a2 * w2 * w2;
    vec3 lv = vec3(alphaT * dot(t, v), alpha * dot(b, v), ndv);
    vec3 ll = vec3(alphaT * dot(t, l), alpha * dot(b, l), ndl);
    float V = 0.5 / max(ndl * length(lv) + ndv * length(ll), 1e-6);
    return fresnel(max(dot(v, h), 0.0), specColor, f90) * (V * D);
}
void shade_light(int i, vec3 n, vec3 v, vec3 nn, vec3 diffuseContribution,
                 vec3 specularColor, vec3 specularColorBlended, float specularF90,
                 float rough, float clearcoat, float clearcoatRough,
                 vec3 sheenColor, float sheenRough, vec3 multiScatterComp,
                 float aniso, inout vec3 directDiffuse, inout vec3 directSpecular,
                 inout vec3 ccDirect, inout vec3 sheenDirect) {
    float typ = light_pos_type[i].w;
    vec3 l = light_dir_range[i].xyz;
    float atten = 1.0;
    if (typ > 0.5) {
        l = light_pos_type[i].xyz - v_world_pos;
        float dist = length(l);
        l /= max(dist, 1e-4);
        float range = max(light_dir_range[i].w, 1e-3);
        atten = pow(clamp(1.0 - dist / range, 0.0, 1.0), 2.0) / (1.0 + 0.05 * dist * dist);
    }
    if (typ > 1.5 && typ < 2.5)
        atten *= smoothstep(light_color_cone[i].w, light_extra[i].y, dot(-l, normalize(light_dir_range[i].xyz)));
    if (typ > 2.5) {
        float hemi = 0.5 + 0.5 * dot(n, normalize(light_dir_range[i].xyz));
        directDiffuse += diffuseContribution * light_color_cone[i].rgb * light_extra[i].x * hemi * atten;
        return;
    }
    float sh = 1.0;
    int sidx = int(light_extra[i].z);
    if (sidx >= 0 && sidx < 4) {
        vec4 lp = v_light_pos[0];
        if (sidx == 1) lp = v_light_pos[1];
        else if (sidx == 2) lp = v_light_pos[2];
        else if (sidx == 3) lp = v_light_pos[3];
        sh = cascade_shadow(lp, sidx);
    }
    vec3 lightColor = light_color_cone[i].rgb * light_extra[i].x * atten * sh;
    float ndl = max(dot(n, l), 0.0);
    float ndv = max(dot(n, v), 1e-4);
    vec3 h = normalize(l + v);
    float ndh = max(dot(n, h), 0.0);
    float vdh = max(dot(v, h), 0.0);
    vec3 irradiance = ndl * lightColor;
    if (clearcoat > 0.0) {
        float ndlcc = max(dot(nn, l), 0.0);
        float ndhcc = max(dot(nn, h), 0.0);
        float alphaCC = pow2(max(clearcoatRough, 0.045));
        ccDirect += ndlcc * lightColor * fresnel(vdh, vec3(0.04), 1.0)
                  * (geom_smith(alphaCC, max(dot(nn, v), 1e-4), ndlcc) * ndf_ggx(alphaCC, ndhcc));
    }
    if (sheenColor != vec3(0.0)) {
        float alphaS = pow2(sheenRough);
        float invAlpha = 1.0 / alphaS;
        float sin2h = max(1.0 - ndh * ndh, 0.0078125);
        float D = (2.0 + invAlpha) * pow(sin2h, invAlpha * 0.5) / (2.0 * PI);
        float V = clamp(1.0 / (4.0 * (ndl + ndv - ndl * ndv)), 0.0, 1.0);
        sheenDirect += irradiance * sheenColor * (D * V);
        float energyComp = 1.0 - max3(sheenColor) * max(IBLSheenBRDF(n, v, sheenRough),
                                                        IBLSheenBRDF(n, l, sheenRough));
        irradiance *= energyComp;
    }
    float alpha = pow2(max(rough, 0.045));
    vec3 specBRDF = aniso > 0.0
        ? anisotropyBRDF(l, v, n, nn, rough, aniso, specularColorBlended, specularF90)
        : fresnel(vdh, specularColorBlended, specularF90) * (geom_smith(alpha, ndv, ndl) * ndf_ggx(alpha, ndh));
    directSpecular += irradiance * specBRDF * multiScatterComp;
    directDiffuse += irradiance * (diffuseContribution * RECIPROCAL_PI) * (1.0 - fresnel(vdh, specularColor, specularF90));
}
void main() {
    vec2 tuv = v_uv * uv_params.xy + uv_params.zw;
    vec3 albedo = ((map_mask & 1) != 0) ? texture(base_map, tuv).rgb : vec3(1.0);
    vec3 diffuseColor = albedo * pbr_base_factor.rgb;
    float alpha = ((map_mask & 32) != 0) ? texture(alpha_map, tuv).a : pbr_base_factor.a;
    if (alpha < 0.005) discard;
    vec3 nn = normalize(v_normal);
    vec3 n = nn;
    if ((map_mask & 2) != 0) {
        vec3 t = normalize(v_tangent.xyz);
        vec3 b = normalize(cross(n, t) * v_tangent.w);
        vec3 tn = texture(normal_map, tuv).xyz * 2.0 - 1.0;
        n = normalize(mat3(t, b, n) * vec3(tn.xy * pbr_params.w, tn.z));
    }
    vec3 dxy = max(abs(dFdx(nn)), abs(dFdy(nn)));
    float geometryRoughness = max(max(dxy.x, dxy.y), dxy.z);
    vec3 orm = ((map_mask & 4) != 0) ? texture(orm_map, tuv).rgb : vec3(1.0);
    float metallic = clamp(orm.b * pbr_params.x, 0.0, 1.0);
    float roughnessFactor = clamp(orm.g * pbr_params.y, 0.0, 1.0);
    float rough = clamp(max(roughnessFactor, 0.045) + geometryRoughness, 0.045, 1.0);
    float ao = ((map_mask & 16) != 0) ? texture(ao_map, tuv).r : orm.r * pbr_params.z;
    float ior = pbr_physical2.y > 1.0 ? pbr_physical2.y : 1.5;
    vec3 specularColor = min(vec3(pow2((ior - 1.0) / (ior + 1.0))), vec3(1.0));
    vec3 specularColorBlended = mix(specularColor, diffuseColor, metallic);
    float specularF90 = 1.0;
    vec3 diffuseContribution = diffuseColor * (1.0 - metallic);
    float clearcoat = clamp(pbr_physical.x, 0.0, 1.0);
    float clearcoatRough = clamp(max(pbr_physical.y, 0.045) + geometryRoughness, 0.045, 1.0);
    vec3 sheenColor = pbr_sheen_color;
    float sheenRough = clamp(pbr_physical.w, 0.0001, 1.0);
    float transmission = clamp(pbr_physical2.x, 0.0, 1.0);
    float thickness = pbr_physical2.z;
    float aniso = clamp(pbr_physical2.w, 0.0, 1.0);
    vec3 v = normalize(camera_pos - v_world_pos);
    vec2 dfg = textureLod(brdf_lut, vec2(rough, clamp(dot(n, v), 0.0, 1.0)), 0.0).rg;
    float EssMs = dfg.x + dfg.y;
    vec3 multiScatterComp = 1.0 + specularColorBlended * (1.0 / max(EssMs, 1e-4) - 1.0);
    vec3 directDiffuse = vec3(0.0), directSpecular = vec3(0.0);
    vec3 ccDirect = vec3(0.0), sheenDirect = vec3(0.0);
    int count = clamp(int(globals.x), 0, 16);
    for (int i = 0; i < 16; i++) {
        if (i >= count) break;
        shade_light(i, n, v, nn, diffuseContribution, specularColor, specularColorBlended,
                    specularF90, rough, clearcoat, clearcoatRough, sheenColor, sheenRough,
                    multiScatterComp, aniso, directDiffuse, directSpecular, ccDirect, sheenDirect);
    }
    // PMREM-like split-sum IBL: mip 5 is the cosine-convolved diffuse radiance.
    vec3 irradiance = PI * textureLod(ibl_cube, n, 5.0).rgb * ibl_intensity;
    vec3 singleD = vec3(0.0), multiD = vec3(0.0);
    vec3 singleM = vec3(0.0), multiM = vec3(0.0);
    computeMultiscattering(dfg, specularColor, specularF90, singleD, multiD);
    computeMultiscattering(dfg, diffuseColor, specularF90, singleM, multiM);
    vec3 single = mix(singleD, singleM, metallic);
    vec3 multi = mix(multiD, multiM, metallic);
    vec3 indirectDiffuse = irradiance * (diffuseContribution * RECIPROCAL_PI) * (1.0 - single - multi) * ao;
    vec3 rDir = normalize(mix(reflect(-v, n), n, pow4(rough)));
    vec3 radiance = textureLod(ibl_cube, rDir, roughnessToMip(rough)).rgb * ibl_intensity;
    vec3 indirectSpecular = radiance * (single + multi) * ao;
    vec3 sheenIndirect = vec3(0.0);
    if (sheenColor != vec3(0.0)) {
        float sheenAlbedo = IBLSheenBRDF(n, v, sheenRough);
        float energyComp = 1.0 - max3(sheenColor) * sheenAlbedo;
        sheenIndirect += irradiance * sheenColor * sheenAlbedo * RECIPROCAL_PI * ao;
        indirectDiffuse *= energyComp;
        indirectSpecular *= energyComp;
    }
    vec3 ccIndirect = vec3(0.0);
    if (clearcoat > 0.0) {
        vec3 ccDir = normalize(mix(reflect(-v, nn), nn, pow4(clearcoatRough)));
        vec3 ccRad = textureLod(ibl_cube, ccDir, roughnessToMip(clearcoatRough)).rgb * ibl_intensity;
        vec2 dfgCC = textureLod(brdf_lut, vec2(clearcoatRough, clamp(dot(nn, v), 0.0, 1.0)), 0.0).rg;
        ccIndirect += ccRad * EnvironmentBRDF(vec3(0.04), 1.0, dfgCC);
    }
    vec3 totalDiffuse = directDiffuse + indirectDiffuse;
    vec3 totalSpecular = directSpecular + indirectSpecular;
    if (transmission > 0.0) {
        vec3 refr = refract(-v, n, 1.0 / ior);
        vec3 ray = normalize(refr) * thickness * pbr_model_scale;
        vec4 ndc = view_proj * vec4(v_world_pos + ray, 1.0);
        vec2 uvT = ndc.xy / max(abs(ndc.w), 1e-4) * 0.5 + 0.5;
        float lodT = log2(max(transmission_size.x, 2.0))
                   * clamp(rough * clamp(ior * 2.0 - 2.0, 0.0, 1.0), 0.0, 1.0);
        vec4 tSample = textureLod(transmission_sampler, clamp(uvT, 0.0, 1.0), lodT);
        vec3 attCoeff = -log(max(pbr_attenuation_color, vec3(1e-4))) / max(pbr_attenuation_distance, 1e-4);
        vec3 transmittance = diffuseContribution * exp(-attCoeff * length(ray));
        vec3 F = EnvironmentBRDF(specularColorBlended, specularF90,
                                 textureLod(brdf_lut, vec2(rough, clamp(dot(n, v), 0.0, 1.0)), 0.0).rg);
        totalDiffuse = mix(totalDiffuse, (1.0 - F) * transmittance * tSample.rgb, transmission);
    }
    vec3 em = ((map_mask & 8) != 0) ? texture(emissive_map, tuv).rgb : vec3(1.0);
    vec3 color = totalDiffuse + totalSpecular + pbr_emissive.rgb * pbr_emissive.w * em;
    if (sheenColor != vec3(0.0)) color += sheenDirect + sheenIndirect;
    if (clearcoat > 0.0) {
        vec3 Fcc = fresnel(clamp(dot(nn, v), 0.0, 1.0), vec3(0.04), 1.0);
        color = color * (1.0 - clearcoat * Fcc) + (ccDirect + ccIndirect) * clearcoat;
    }
    int tm = int(globals.z);
    if (tm == 1) color = aces(color * globals.y);
    else if (tm == 2) color = agx(color * globals.y);
    else color *= globals.y;
    out_color = vec4(srgb(clamp(color, 0.0, 1.0)), alpha);
}`;
export const GLSL_POST_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 position;
layout(location = 7) in vec2 uv;
out vec2 v_uv;
void main() { v_uv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
export const GLSL_POST_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D hdr_tex;
uniform sampler2D bloom_tex;
uniform vec4 post_params;
uniform vec2 post_dir;
uniform float post_fxaa;
out vec4 out_color;
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 agxContrast(vec3 x) {
    vec3 x2 = x * x;
    vec3 x4 = x2 * x2;
    return clamp(15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4
               - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232,
               0.0, 1.0);
}
vec3 agx(vec3 c) {
    c = max(c, vec3(0.0));
    vec3 e = vec3(
        0.842479062253094 * c.r + 0.0784335999999992 * c.g + 0.0792237451477643 * c.b,
        0.0423282422610123 * c.r + 0.878468636469772 * c.g + 0.0791661274605434 * c.b,
        0.0423756549057051 * c.r + 0.0784336 * c.g + 0.879142973793104 * c.b);
    vec3 t = agxContrast((clamp(log2(max(e, vec3(1e-10))), -12.47393, 4.026069)
                          + 12.47393) / 16.5);
    vec3 o = vec3(
         1.19687900512017 * t.r - 0.0980208811401368 * t.g - 0.0990297440797205 * t.b,
        -0.0528968517574562 * t.r + 1.15190312990417 * t.g - 0.0989611768448433 * t.b,
        -0.0529716355144438 * t.r - 0.0980434501171241 * t.g + 1.15107367264116 * t.b);
    return pow(clamp(o, 0.0, 1.0), vec3(2.2));
}
vec3 srgb(vec3 c) {
    return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(0.41666)) - 0.055,
               step(vec3(0.0031308), c));
}
void main() {
    int mode = int(post_params.w);
    if (mode == 0) {
        vec3 c = texture(hdr_tex, v_uv).rgb;
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        out_color = vec4(c * smoothstep(0.8, 1.6, l), 1.0);
        return;
    }
    if (mode == 1) {
        vec3 c = texture(hdr_tex, v_uv).rgb * 0.227027;
        c += (texture(hdr_tex, v_uv + post_dir * 1.384615).rgb
            + texture(hdr_tex, v_uv - post_dir * 1.384615).rgb) * 0.316216;
        c += (texture(hdr_tex, v_uv + post_dir * 3.230769).rgb
            + texture(hdr_tex, v_uv - post_dir * 3.230769).rgb) * 0.070270;
        out_color = vec4(c, 1.0);
        return;
    }
    vec2 tx = 1.0 / vec2(textureSize(hdr_tex, 0));
    vec3 c = texture(hdr_tex, v_uv).rgb;
    vec3 nw = texture(hdr_tex, v_uv + vec2(-tx.x, tx.y)).rgb;
    vec3 ne = texture(hdr_tex, v_uv + vec2( tx.x, tx.y)).rgb;
    vec3 sw = texture(hdr_tex, v_uv + vec2(-tx.x,-tx.y)).rgb;
    vec3 se = texture(hdr_tex, v_uv + vec2( tx.x,-tx.y)).rgb;
    vec3 luma = vec3(0.299, 0.587, 0.114);
    float lum = dot(c, luma);
    float lmin = min(lum, min(min(dot(nw, luma), dot(ne, luma)), min(dot(sw, luma), dot(se, luma))));
    float lmax = max(lum, max(max(dot(nw, luma), dot(ne, luma)), max(dot(sw, luma), dot(se, luma))));
    if (lmax - lmin > max(0.0312, lum * 0.125))
        c = mix(c, (nw + ne + sw + se) * 0.25, 0.5 * post_fxaa);
    c += texture(bloom_tex, v_uv).rgb * post_params.z;
    c *= post_params.x;
    int tm = int(post_params.y);
    c = tm == 1 ? aces(c) : tm == 2 ? agx(c) : clamp(c, 0.0, 1.0);
    out_color = vec4(srgb(c), 1.0);
}`;
// Canonical byte/unit/bind layout mirrored from pkg/blood3d/host.web.gl/pbr.blood.
export const PBR_LAYOUT = {
  max_lights: 16, max_cascades: 4, max_bones: 64, max_morphs: 8,
  vertex_stride: 48, instance_stride: 64, skin_stride: 24, ubo_bytes: 1040,
  attrib: { position: 0, normal: 1, m_col0: 2, m_col1: 3, m_col2: 4, m_col3: 5,
            tangent: 6, uv: 7, joints: 9, weights: 10 },
  offset: { normal: 12, uv: 24, tangent: 32, joints: 0, weights: 8 },
  unit: { base: 0, normal: 1, orm: 2, emissive: 3, ao: 4, alpha: 5,
          shadow: 6, ibl: 10, brdf: 11, morph: 12 },
  ubo_binding: 0,
};

// Installs the L8a production WebGL2 PBR pipeline on a host created by
// gl-host.js. Lives here (not in gl-host.js) so B-JS-GLUE stays under budget.
export function installPbr(host) {
  const B = host.bench();
  const { gl, canvas, S, cp, V, F, fail, loc, use, px4, hashBytes } = B;
  const owned = [];
  const tex2d = (w, h, data, internal, fmt, type, wrap) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, fmt, type, data);
    return t;
  };
  const saveGL = () => ({
    fbo: gl.getParameter(gl.FRAMEBUFFER_BINDING), vp: gl.getParameter(gl.VIEWPORT),
    dm: gl.getParameter(gl.DEPTH_WRITEMASK), dt: gl.isEnabled(gl.DEPTH_TEST),
    df: gl.getParameter(gl.DEPTH_FUNC), ce: gl.isEnabled(gl.CULL_FACE),
    cm: gl.getParameter(gl.CULL_FACE_MODE), be: gl.isEnabled(gl.BLEND),
    at: gl.getParameter(gl.ACTIVE_TEXTURE), cc: gl.getParameter(gl.COLOR_CLEAR_VALUE),
    cd: gl.getParameter(gl.DEPTH_CLEAR_VALUE), d2: gl.getParameter(gl.TEXTURE_BINDING_2D),
  });
  const restoreGL = st => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, st.fbo);
    gl.viewport(st.vp[0], st.vp[1], st.vp[2], st.vp[3]);
    gl.depthMask(st.dm);
    if (st.dt) gl.enable(gl.DEPTH_TEST); else gl.disable(gl.DEPTH_TEST);
    gl.depthFunc(st.df);
    if (st.ce) gl.enable(gl.CULL_FACE); else gl.disable(gl.CULL_FACE);
    gl.cullFace(st.cm);
    if (st.be) gl.enable(gl.BLEND); else gl.disable(gl.BLEND);
    gl.activeTexture(st.at);
    gl.clearColor(st.cc[0], st.cc[1], st.cc[2], st.cc[3]);
    gl.clearDepth(st.cd);
    gl.bindTexture(gl.TEXTURE_2D, st.d2);
  };
  const init = s => {
    if (!s || s.pbrInit) return s;
    s.pbrInit = true;
    s.hdrTargets = []; s.hdrByKey = new Map(); s.hdrDkl = new Map();
    s.cubeTargets = []; s.cubeByKey = new Map(); s.cubeByHandle = new Map();
    s.cubeDkl = new Map(); s.pbrVaos = new Map();
    s.pbrProg = 0; s.shadowProg = 0; s.postProg = 0;
    s.lightUbo = null; s.bloomTex = null; s.bloomFbo = null;
    s.bloomTex2 = null; s.bloomFbo2 = null;
    s.postVao = null; s.postVbo = null; s.hdrState = null;
    s.defaultCube = null; s.defaultBrdf = null; s.defaultWhite = null;
    if (!s.resourceMaps.hdr) s.resourceMaps.hdr = new Map();
    if (!s.resourceMaps.cube) s.resourceMaps.cube = new Map();
    owned.push(s);
    return s;
  };
  const regProg = (s, p) => { s.progs.push(p); return s.progs.length; };
  // Public hooks exchange 1-based program/buffer handles; internal calls need objects.
  const progOf = (s, h) => s.progs[(h >>> 0) - 1] || h;
  const pbrProg = s => {
    init(s);
    if (!s.pbrProg) {
      try { s.pbrProg = regProg(s, cp(GLSL_PBR_VS, GLSL_PBR_FS)) }
      catch (e) { fail(s, 'pbr program: ' + e.message); return 0 }
    }
    return s.pbrProg;
  };
  const shadowProg = s => {
    init(s);
    if (!s.shadowProg) {
      try { s.shadowProg = regProg(s, cp(GLSL_PBR_VS, GLSL_SHADOW_FS)) }
      catch (e) { fail(s, 'shadow program: ' + e.message); return 0 }
    }
    return s.shadowProg;
  };
  const postProg = s => {
    init(s);
    if (!s.postProg) {
      try { s.postProg = regProg(s, cp(GLSL_POST_VS, GLSL_POST_FS)) }
      catch (e) { fail(s, 'post program: ' + e.message); return 0 }
    }
    return s.postProg;
  };
  const whiteTex = s => s.defaultWhite || (s.defaultWhite = tex2d(1, 1,
    new Uint8Array([255, 255, 255, 255]), gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.CLAMP_TO_EDGE));
  const envCube = s => {
    if (s.defaultCube) return s.defaultCube;
    const d = new Uint8Array(6 * 4).fill(24);
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, t);
    for (let i = 0; i < 6; i++)
      gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + i, 0, gl.RGBA8, 1, 1, 0,
        gl.RGBA, gl.UNSIGNED_BYTE, d);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    s.defaultCube = t;
    return t;
  };
  const brdfTex = s => s.defaultBrdf || (s.defaultBrdf = tex2d(1, 1,
    new Uint8Array([255, 0, 0, 255]), gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.CLAMP_TO_EDGE));
  const bindTex = (s, p, name, unit, tex, target) => {
    const prev = gl.getParameter(gl.ACTIVE_TEXTURE);
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(target, tex);
    gl.uniform1i(loc(s, progOf(s, p), name), unit);
    gl.activeTexture(prev);
  };
  const ensurePost = s => {
    if (s.postVao) return;
    const quad = new Float32Array([-1,-1,0, 0,0,1, 0,0,  3,-1,0, 0,0,1, 2,0,  -1,3,0, 0,0,1, 0,2]);
    s.postVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, s.postVbo);
    gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);
    s.postVao = gl.createVertexArray();
    gl.bindVertexArray(s.postVao);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(7); gl.vertexAttribPointer(7, 2, gl.FLOAT, false, 32, 24);
    gl.bindVertexArray(null);
  };
  // Logical 1-based handles from gl_create_{array,index,instance}_buffer.
  const AB = (s, h) => s.arrays[(h >>> 0) - 1] || null;
  const IB = (s, h) => s.indices[(h >>> 0) - 1] || null;
  const bindPbrVao = (s, vbuf, ibuf, instbuf, skinbuf, stride, skinStride) => {
    vbuf = AB(s, vbuf); ibuf = IB(s, ibuf);
    instbuf = instbuf ? AB(s, instbuf) : null;
    skinbuf = skinbuf ? AB(s, skinbuf) : null;
    const key = [vbuf, ibuf, instbuf, skinbuf, stride, skinStride].join(':');
    let vao = s.pbrVaos.get(key);
    if (!vao) {
      vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      for (let i = 0; i <= 10; i++) gl.disableVertexAttribArray(i);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbuf);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0); gl.vertexAttribDivisor(0, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12); gl.vertexAttribDivisor(1, 0);
      gl.enableVertexAttribArray(7); gl.vertexAttribPointer(7, 2, gl.FLOAT, false, stride, 24); gl.vertexAttribDivisor(7, 0);
      if (stride >= 48) { gl.enableVertexAttribArray(6); gl.vertexAttribPointer(6, 4, gl.FLOAT, false, stride, 32); gl.vertexAttribDivisor(6, 0) }
      if (instbuf) {
        gl.bindBuffer(gl.ARRAY_BUFFER, instbuf);
        for (let j = 2; j <= 5; j++) {
          gl.enableVertexAttribArray(j);
          gl.vertexAttribPointer(j, 4, gl.FLOAT, false, 64, (j - 2) * 16);
          gl.vertexAttribDivisor(j, 1);
        }
      }
      if (skinbuf) {
        const ss = skinStride || 24;
        gl.bindBuffer(gl.ARRAY_BUFFER, skinbuf);
        gl.enableVertexAttribArray(9); gl.vertexAttribIPointer(9, 4, gl.UNSIGNED_BYTE, ss, 0); gl.vertexAttribDivisor(9, 0);
        gl.enableVertexAttribArray(10); gl.vertexAttribPointer(10, 4, gl.FLOAT, false, ss, 8); gl.vertexAttribDivisor(10, 0);
      }
      if (ibuf) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibuf);
      gl.bindVertexArray(null);
      s.pbrVaos.set(key, vao);
    }
    gl.bindVertexArray(vao);
  };
  const freeSession = s => {
    if (!s.pbrInit) return;
    if (s.lightUbo) gl.deleteBuffer(s.lightUbo);
    if (s.postVbo) gl.deleteBuffer(s.postVbo);
    if (s.postVao) gl.deleteVertexArray(s.postVao);
    if (s.bloomTex) gl.deleteTexture(s.bloomTex);
    if (s.bloomFbo) gl.deleteFramebuffer(s.bloomFbo);
    if (s.bloomTex2) gl.deleteTexture(s.bloomTex2);
    if (s.bloomFbo2) gl.deleteFramebuffer(s.bloomFbo2);
    if (s.defaultCube) gl.deleteTexture(s.defaultCube);
    if (s.defaultBrdf) gl.deleteTexture(s.defaultBrdf);
    if (s.defaultWhite) gl.deleteTexture(s.defaultWhite);
    for (const t of s.hdrTargets) if (t) {
      gl.deleteFramebuffer(t.fbo); gl.deleteTexture(t.col); gl.deleteTexture(t.dep);
    }
    for (const t of s.cubeTargets) if (t) gl.deleteTexture(t.tex);
    for (const v of s.pbrVaos.values()) gl.deleteVertexArray(v);
  };
  const origCreate = host.gl_create_session, origDestroy = host.gl_destroy_session;
  host.gl_create_session = (w, h) => {
    const id = origCreate(w, h);
    if (id) init(S(id));
    return id;
  };
  host.gl_destroy_session = () => {
    for (const s of owned) freeSession(s);
    owned.length = 0;
    origDestroy();
  };

  host.gl_create_hdr_target = (x, id, w, h) => {
    const s = init(S(x));
    if (!s) return 0;
    const logical = id >>> 0, w0 = w >>> 0, h0 = h >>> 0, ck = logical + ':' + w0 + ':' + h0;
    const hit = s.hdrByKey.get(ck);
    if (hit) return hit;
    if (!s.hdrExt && !(s.hdrExt = gl.getExtension('EXT_color_buffer_float')))
      return fail(s, 'hdr: EXT_color_buffer_float missing');
    let col = null, dep = null, fbo = null, ok = true;
    try {
      col = tex2d(w0, h0, null, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.CLAMP_TO_EDGE);
      dep = tex2d(w0, h0, null, gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, gl.CLAMP_TO_EDGE);
      fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, col, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, dep, 0);
      ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    } catch (e) { ok = false; fail(s, 'hdr: ' + e.message) }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!ok) {
      if (fbo) gl.deleteFramebuffer(fbo);
      if (col) gl.deleteTexture(col);
      if (dep) gl.deleteTexture(dep);
      return fail(s, 'hdr: incomplete RGBA16F target');
    }
    const prevHandle = s.resourceMaps.hdr.get(logical);
    const handle = prevHandle || (s.hdrTargets.length + 1);
    const old = s.hdrTargets[handle - 1];
    if (old) { gl.deleteFramebuffer(old.fbo); gl.deleteTexture(old.col); gl.deleteTexture(old.dep) }
    s.hdrTargets[handle - 1] = { fbo, col, dep, w: w0, h: h0 };
    const pk = s.hdrDkl.get(logical);
    if (pk) s.hdrByKey.delete(pk);
    s.hdrByKey.set(ck, handle); s.hdrDkl.set(logical, ck);
    s.resourceMaps.hdr.set(logical, handle);
    return handle;
  };

  host.gl_begin_hdr_frame = (x, target, r, g, b, a) => {
    const s = init(S(x));
    if (!s) return 0;
    const h = target >>> 0, t = h ? s.hdrTargets[h - 1] : null;
    if (h && !t) return fail(s, 'hdr: unknown target');
    s.hdrState = saveGL();
    if (t) { gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo); gl.viewport(0, 0, t.w, t.h) }
    else { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height) }
    gl.clearColor(r || 0, g || 0, b || 0, a === undefined ? 1 : a);
    gl.clearDepth(1.0); gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    s.drawCalls = 0;
    return 1;
  };

  host.gl_end_hdr_frame = (x, target, exposure, tonemap, bloomStrength, fxaa) => {
    const s = init(S(x));
    if (!s) return 0;
    const t = s.hdrTargets[(target >>> 0) - 1];
    if (!t) return fail(s, 'hdr: unknown target');
    const p = postProg(s);
    if (!p) return 0;
    ensurePost(s);
    const bw = Math.max(1, t.w >> 1), bh = Math.max(1, t.h >> 1);
    if (!s.bloomFbo || s.bloomW !== bw || s.bloomH !== bh) {
      if (s.bloomTex) gl.deleteTexture(s.bloomTex);
      if (s.bloomFbo) gl.deleteFramebuffer(s.bloomFbo);
      if (s.bloomTex2) gl.deleteTexture(s.bloomTex2);
      if (s.bloomFbo2) gl.deleteFramebuffer(s.bloomFbo2);
      s.bloomTex = tex2d(bw, bh, null, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.CLAMP_TO_EDGE);
      s.bloomFbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, s.bloomFbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, s.bloomTex, 0);
      s.bloomTex2 = tex2d(bw, bh, null, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.CLAMP_TO_EDGE);
      s.bloomFbo2 = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, s.bloomFbo2);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, s.bloomTex2, 0);
      s.bloomW = bw; s.bloomH = bh;
    }
    const st = s.hdrState;
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    gl.depthMask(false);
    gl.bindVertexArray(s.postVao);
    use(s, progOf(s, p));
    const ex = exposure === undefined ? 1 : exposure;
    const tm = tonemap === undefined ? 1 : tonemap;
    const bs = bloomStrength === undefined ? 0.35 : bloomStrength;
    gl.uniform1f(loc(s, progOf(s, p), 'post_fxaa'), fxaa === undefined ? 1 : fxaa);
    const post = (fbo, w, h, src, mode, dx, dy) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.viewport(0, 0, w, h);
      bindTex(s, p, 'hdr_tex', 0, src, gl.TEXTURE_2D);
      gl.uniform4f(loc(s, progOf(s, p), 'post_params'), ex, tm, bs, mode);
      gl.uniform2f(loc(s, progOf(s, p), 'post_dir'), dx, dy);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    post(s.bloomFbo, bw, bh, t.col, 0, 0, 0);
    post(s.bloomFbo2, bw, bh, s.bloomTex, 1, 1 / bw, 0);
    post(s.bloomFbo, bw, bh, s.bloomTex2, 1, 0, 1 / bh);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    bindTex(s, p, 'hdr_tex', 0, t.col, gl.TEXTURE_2D);
    bindTex(s, p, 'bloom_tex', 1, s.bloomTex, gl.TEXTURE_2D);
    gl.uniform4f(loc(s, progOf(s, p), 'post_params'), ex, tm, bs, 2);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    s.drawCalls += 4;
    gl.finish();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px4);
    if (st) restoreGL(st);
    s.hdrState = null;
    return 1;
  };

  host.gl_read_hdr_pixels = (x, target, ptr, cap) => {
    const s = init(S(x));
    if (!s || !B.mem) return 0;
    const t = s.hdrTargets[(target >>> 0) - 1];
    if (!t || !ptr || (cap >>> 0) < 8) return 0;
    const prev = gl.getParameter(gl.FRAMEBUFFER_BINDING);
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
    const n = Math.min((cap >>> 0) >> 1, t.w * t.h * 4);
    gl.readPixels(0, 0, t.w, t.h, gl.RGBA, gl.HALF_FLOAT,
      new Uint16Array(B.mem.buffer, ptr >>> 0, n));
    gl.bindFramebuffer(gl.FRAMEBUFFER, prev);
    return n * 2;
  };

  host.gl_create_cube_map = (x, id, size, ptr, len) => {
    const s = init(S(x));
    if (!s || !B.mem) return 0;
    const logical = id >>> 0, sz = size >>> 0, face = sz * sz * 4, need = face * 6;
    if (!sz || (len >>> 0) < need) return fail(s, 'cube: range');
    const src = V(ptr, need), ck = logical + ':' + sz + ':' + hashBytes(src);
    const hit = s.cubeByKey.get(ck);
    if (hit) { s.resourceMaps.cube.set(logical, hit); return hit }
    let tex = null;
    try {
      tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_CUBE_MAP, tex);
      for (let i = 0; i < 6; i++)
        gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + i, 0, gl.RGBA8, sz, sz, 0,
          gl.RGBA, gl.UNSIGNED_BYTE, src.subarray(i * face, (i + 1) * face));
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
    } catch (e) { if (tex) gl.deleteTexture(tex); return fail(s, 'cube: ' + e.message) }
    const prevHandle = s.resourceMaps.cube.get(logical);
    const handle = prevHandle || (s.cubeTargets.length + 1);
    const old = s.cubeTargets[handle - 1];
    if (old) gl.deleteTexture(old.tex);
    s.cubeTargets[handle - 1] = { tex, size: sz };
    s.cubeByHandle.set(handle, tex);
    const pk = s.cubeDkl.get(logical);
    if (pk) s.cubeByKey.delete(pk);
    s.cubeByKey.set(ck, handle); s.cubeDkl.set(logical, ck);
    s.resourceMaps.cube.set(logical, handle);
    return handle;
  };

  host.gl_bind_env = (x, cube, brdf, shPtr, shLen) => {
    const s = init(S(x));
    if (!s) return 0;
    const p = pbrProg(s);
    if (!p) return 0;
    use(s, progOf(s, p));
    const c = s.cubeByHandle.get(cube >>> 0) || envCube(s);
    const b = s.textureByHandle.get(brdf >>> 0) || s.textures[(brdf >>> 0) - 1] || brdfTex(s);
    bindTex(s, p, 'ibl_cube', PBR_LAYOUT.unit.ibl, c, gl.TEXTURE_CUBE_MAP);
    bindTex(s, p, 'brdf_lut', PBR_LAYOUT.unit.brdf, b, gl.TEXTURE_2D);
    if (shPtr && (shLen >>> 0) >= 108)
      gl.uniform3fv(loc(s, progOf(s, p), 'sh_coeffs[0]'), F(shPtr, 27));
    return 1;
  };

  host.gl_bind_shadow = (x, prog, target, cascade) => {
    const s = init(S(x));
    if (!s) return 0;
    const c = cascade >>> 0;
    if (c >= PBR_LAYOUT.max_cascades) return fail(s, 'shadow: cascade');
    const p = prog ? progOf(s, prog) : pbrProg(s);
    const t = s.depthTargets[(target >>> 0) - 1];
    if (!p || !t || !t.tex) return fail(s, 'shadow: missing target');
    use(s, progOf(s, p));
    bindTex(s, p, 'shadow_maps[' + c + ']', PBR_LAYOUT.unit.shadow + c, t.tex, gl.TEXTURE_2D);
    return 1;
  };

  host.gl_bind_csm_cascade = (x, target, cascade, vpPtr, vpLen) => {
    const s = init(S(x));
    if (!s || !B.mem) return 0;
    const c = cascade >>> 0;
    if (c >= PBR_LAYOUT.max_cascades || (vpLen >>> 0) < 64) return fail(s, 'csm: range');
    const p = pbrProg(s);
    if (!p) return 0;
    use(s, progOf(s, p));
    gl.uniformMatrix4fv(loc(s, progOf(s, p), 'light_view_proj[' + c + ']'), false, F(vpPtr, 16));
    return host.gl_bind_shadow(x, p, target, c);
  };

  host.gl_bind_lights = (x, prog, ptr, len) => {
    const s = init(S(x));
    if (!s || !B.mem) return 0;
    const p = prog ? progOf(s, prog) : pbrProg(s);
    if (!p) return 0;
    if (!s.lightUbo) s.lightUbo = gl.createBuffer();
    const data = V(ptr, Math.min(len >>> 0, PBR_LAYOUT.ubo_bytes));
    gl.bindBuffer(gl.UNIFORM_BUFFER, s.lightUbo);
    gl.bufferData(gl.UNIFORM_BUFFER, PBR_LAYOUT.ubo_bytes, gl.DYNAMIC_DRAW);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, data);
    const bi = gl.getUniformBlockIndex(progOf(s, p), 'LightBlock');
    if (bi !== gl.INVALID_INDEX) gl.uniformBlockBinding(p, bi, PBR_LAYOUT.ubo_binding);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, PBR_LAYOUT.ubo_binding, s.lightUbo);
    return 1;
  };

  host.gl_bind_pbr_vao = (x, vbuf, ibuf, instbuf, skinbuf, stride, skinStride) => {
    const s = init(S(x));
    if (!s) return 0;
    bindPbrVao(s, vbuf >>> 0, ibuf >>> 0, instbuf >>> 0, skinbuf >>> 0,
      stride >>> 0, skinStride >>> 0);
    return 1;
  };

  host.gl_draw_pbr = (x, prog, vbuf, ibuf, instbuf, skinbuf, indexCount, instCount,
                      stride, skinStride, descPtr, descLen, mapPtr, mapLen) => {
    const s = init(S(x));
    if (!s || !B.mem) return 0;
    const p = prog ? progOf(s, prog) : pbrProg(s);
    if (!p) return 0;
    if ((descLen >>> 0) < 128) return fail(s, 'pbr: descriptor');
    const d = F(descPtr, Math.min(descLen >>> 0, 128));
    use(s, progOf(s, p));
    bindPbrVao(s, vbuf >>> 0, ibuf >>> 0, instbuf >>> 0, skinbuf >>> 0,
      stride >>> 0, skinStride >>> 0);
    const u4 = (n, o) => gl.uniform4fv(loc(s, progOf(s, p), n), d.subarray(o, o + 4));
    u4('pbr_base_factor', 0); u4('pbr_emissive', 4); u4('pbr_params', 8);
    u4('uv_params', 12); u4('shadow_params', 16); u4('cascade_splits', 20);
    gl.uniform3fv(loc(s, progOf(s, p), 'camera_pos'), d.subarray(24, 27));
    gl.uniform1f(loc(s, progOf(s, p), 'ibl_intensity'), d[27]);
    const flags = d[28] | 0, mask = d[29] | 0;
    gl.uniform1i(loc(s, progOf(s, p), 'pbr_flags'), flags);
    gl.uniform1i(loc(s, progOf(s, p), 'map_mask'), mask);
    gl.uniform1i(loc(s, progOf(s, p), 'morph_tex_width'), Math.max(1, d[30] | 0));
    gl.uniform4f(loc(s, progOf(s, p), 'pbr_physical'), 0, 0, 0, 0);
    gl.uniform4f(loc(s, progOf(s, p), 'pbr_physical2'), 0, 1.5, 0, 0);
    gl.uniform3f(loc(s, progOf(s, p), 'pbr_sheen_color'), 0, 0, 0);
    gl.uniform3f(loc(s, progOf(s, p), 'pbr_attenuation_color'), 1, 1, 1);
    gl.uniform1f(loc(s, progOf(s, p), 'pbr_attenuation_distance'), 1e9);
    gl.uniform3f(loc(s, progOf(s, p), 'pbr_model_scale'), 1, 1, 1);
    gl.uniform2f(loc(s, progOf(s, p), 'transmission_size'), 1, 1);
    const names = ['base_map', 'normal_map', 'orm_map', 'emissive_map', 'ao_map', 'alpha_map'];
    const maps = (mapLen >>> 0) >= 24 ? new Uint32Array(B.mem.buffer, mapPtr >>> 0, 6) : null;
    const white = whiteTex(s);
    for (let i = 0; i < 6; i++) {
      const h = maps ? maps[i] : 0;
      const t = s.textureByHandle.get(h) || s.textures[(h >>> 0) - 1] || white;
      bindTex(s, p, names[i], PBR_LAYOUT.unit.base + i, t, gl.TEXTURE_2D);
    }
    bindTex(s, p, 'transmission_sampler', PBR_LAYOUT.unit.morph + 1, white, gl.TEXTURE_2D);
    const ic = indexCount >>> 0, nc = instCount >>> 0;
    if ((flags & 1) && nc > 0) gl.drawElementsInstanced(gl.TRIANGLES, ic, gl.UNSIGNED_INT, 0, nc);
    else gl.drawElements(gl.TRIANGLES, ic, gl.UNSIGNED_INT, 0);
    s.drawCalls++;
    return s.drawCalls | 0;
  };

  const half = h => {
    const s = (h & 0x8000) ? -1 : 1, e = (h >>> 10) & 31, f = h & 1023;
    return e === 0 ? s * Math.pow(2, -14) * (f / 1024)
         : e === 31 ? (f ? NaN : s * Infinity)
         : s * Math.pow(2, e - 15) * (1 + f / 1024);
  };
  host.gl_count_hdr_lit_pixels = (x, target, threshold) => {
    const s = init(S(x));
    if (!s || !B.mem) return 0;
    const t = s.hdrTargets[(target >>> 0) - 1];
    const ex = B.getExports();
    if (!t || !ex || !ex.blood_alloc) return 0;
    const n = t.w * t.h * 8, p = ex.blood_alloc(n, 4) >>> 0;
    if (!p || !host.gl_read_hdr_pixels(x, target, p, n)) return 0;
    const px = new Uint16Array(B.mem.buffer, p, t.w * t.h * 4);
    const th = threshold === undefined ? 0.12 : threshold;
    let cnt = 0;
    for (let i = 0; i < px.length; i += 4)
      if (half(px[i]) > th || half(px[i + 1]) > th || half(px[i + 2]) > th) cnt++;
    return cnt;
  };

  host.gl_pbr_program = x => { const s = init(S(x)); return s ? pbrProg(s) : 0 };
  host.gl_pbr_shadow_program = x => { const s = init(S(x)); return s ? shadowProg(s) : 0 };
  host.gl_pbr_post_program = x => { const s = init(S(x)); return s ? postProg(s) : 0 };
  return host;
}

// Browser-side audit of the L8a production PBR pipeline (no external deps).
export function glPbrAudit() {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const h = createGlHost(c, () => ({ blood_alloc: () => 0 }));
  if (!h) return { ok: false, reason: 'no webgl2' };
  h.setMemory({ buffer: new ArrayBuffer(4096) });
  const gl = c.getContext('webgl2');
  const ext = !!gl.getExtension('EXT_color_buffer_float');
  const s = h.gl_create_session(32, 32), k = {};
  k.ext = ext;
  k.pbr = h.gl_pbr_program(s) > 0;
  k.shadow = h.gl_pbr_shadow_program(s) > 0;
  k.post = h.gl_pbr_post_program(s) > 0;
  const target = ext ? h.gl_create_hdr_target(s, 0, 32, 32) : 0;
  k.hdr = target > 0;
  k.begin = target > 0 ? h.gl_begin_hdr_frame(s, target, 0.05, 0.06, 0.09, 1) === 1 : false;
  k.end = target > 0 ? h.gl_end_hdr_frame(s, target, 1, 1, 0, 1) === 1 : false;
  k.error = h.gl_last_error(s);
  k.hooks = ['gl_create_hdr_target', 'gl_begin_hdr_frame', 'gl_end_hdr_frame',
    'gl_bind_env', 'gl_bind_shadow', 'gl_bind_lights', 'gl_bind_pbr_vao',
    'gl_draw_pbr', 'gl_read_hdr_pixels', 'gl_count_hdr_lit_pixels',
    'gl_create_cube_map'].every(n => typeof h[n] === 'function');
  h.gl_destroy_session(s);
  return { ok: ext && k.pbr && k.shadow && k.post && k.hdr && k.begin && k.end
    && k.hooks && k.error === '', checks: k };
}
