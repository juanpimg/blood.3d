// Showcase-only GPU shaders matching the deterministic CPU rasterizer and
// post stack (films/showcase/scene.blood + cherry3d.render.cpu.scene_render_v2)
// bit-for-bit in algorithm. Production shaders in shaders.js stay untouched.

// CPU v2_geometry_pass transforms normals/tangents by inverse(mat3(world)),
// not mat3(world); mirror that exactly for DamagedHelmet/box/cylinder parity.
export const SHOWCASE_PBR_VS_NORMAL_FIX = (vs) => vs
  .replace('if ((pbr_flags & 2) != 0) {', 'mat4 sk = mat4(1.0);\n    if ((pbr_flags & 2) != 0) {')
  .replace('        mat4 sk = bones[joints.x]', '        sk = bones[joints.x]')
  .replace('v_normal = mat3(m) * n;', 'v_normal = inverse(mat3(model)) * (mat3(sk) * n);')
  .replace('v_tangent = vec4(mat3(m) * tangent.xyz, tangent.w);',
           'v_tangent = vec4(inverse(mat3(model)) * (mat3(sk) * tangent.xyz), tangent.w);');

export const SHOWCASE_GLSL_PBR_FS = `#version 300 es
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
uniform mat4 light_view_proj[4];
uniform vec3 camera_pos;
uniform vec4 pbr_base_factor;
uniform vec4 pbr_emissive;
uniform vec4 pbr_params;
uniform vec4 uv_params;
uniform vec4 shadow_params;
uniform int map_mask;
uniform sampler2D base_map;
uniform sampler2D normal_map;
uniform sampler2D orm_map;
uniform sampler2D emissive_map;
uniform sampler2D ao_map;
uniform sampler2D alpha_map;
uniform sampler2D shadow_maps[4];
uniform samplerCube ibl_cube0;
uniform samplerCube ibl_cube1;
uniform samplerCube ibl_cube2;
uniform sampler2D brdf_lut;
uniform vec3 sh_coeffs[9];
uniform float ibl_intensity;
out vec4 out_color;
const float PI = 3.14159265359;

vec3 fresnel(float c, vec3 f0) {
    float f5 = pow(1.0 - clamp(c, 0.0, 1.0), 5.0);
    return clamp(f0 + (1.0 - f0) * f5, 0.0, 1.0);
}
float dir_albedo_ggx(float r) {
    float r2 = r * r, r4 = r2 * r2;
    float p = (((((-0.56059738 * r + 0.9888727) * r + 1.04041939) * r
        - 1.92973762) * r - 1.1506117) * r + 0.9672357) * r + 1.3402404;
    return clamp(1.0 - r4 * p, 0.3, 1.0);
}
vec3 ms_comp(float r, vec3 f0, float ndv) {
    return f0 * f0 * (1.0 - dir_albedo_ggx(r)) * (1.0 - fresnel(ndv, f0)) / PI;
}
vec3 sh9_irradiance(vec3 n) {
    float x = n.x, y = n.y, z = n.z;
    vec3 e = sh_coeffs[0] * 0.282095;
    e += sh_coeffs[1] * (0.325735333 * y);
    e += sh_coeffs[2] * (0.325735333 * z);
    e += sh_coeffs[3] * (0.325735333 * x);
    e += sh_coeffs[4] * (0.273137 * x * y);
    e += sh_coeffs[5] * (0.273137 * y * z);
    e += sh_coeffs[6] * (0.078848 * (3.0 * z * z - 1.0));
    e += sh_coeffs[7] * (0.273137 * x * z);
    e += sh_coeffs[8] * (0.1365685 * (x * x - y * y));
    return max(e, vec3(0.0));
}
float raw_shadow(ivec2 ij) {
    return texelFetch(shadow_maps[0], clamp(ij, ivec2(0), ivec2(1023)), 0).r;
}
float cpu_shadow(vec3 wpos, vec3 n) {
    vec4 lc = light_view_proj[0] * vec4(wpos + n * shadow_params.y, 1.0);
    if (lc.w <= 1e-6) return 1.0;
    vec3 p = vec3(lc.xy / lc.w * 0.5 + 0.5, lc.z / lc.w);
    if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z < 0.0 || p.z > 1.0) return 1.0;
    ivec2 ij = ivec2(p.xy * 1024.0);
    float dx = abs(raw_shadow(ij + ivec2(1, 0)) - raw_shadow(ij - ivec2(1, 0)));
    float dy = abs(raw_shadow(ij + ivec2(0, 1)) - raw_shadow(ij - ivec2(0, 1)));
    float b = shadow_params.x + max(dx, dy) * 0.75;
    float lit = 0.0;
    for (int k = 0; k < 16; k++) {
        float f = float(k);
        float rad = 1.5 * sqrt((f + 0.5) / 16.0);
        float a = f * 2.39996323;
        ivec2 tap = ivec2(vec2(ij) + rad * vec2(cos(a), sin(a)));
        if (p.z - b <= raw_shadow(tap)) lit += 1.0;
    }
    return shadow_params.z + (1.0 - shadow_params.z) * (lit / 16.0);
}
void main() {
    vec2 tuv = v_uv * uv_params.xy + uv_params.zw;
    vec3 albedo = clamp(((map_mask & 1) != 0 ? texture(base_map, tuv).rgb : vec3(1.0))
        * pbr_base_factor.rgb, 0.0, 1.0);
    float alpha = ((map_mask & 32) != 0) ? texture(alpha_map, tuv).a : pbr_base_factor.a;
    if (alpha < 0.005) discard;
    vec3 orm = ((map_mask & 4) != 0) ? texture(orm_map, tuv).rgb : vec3(1.0);
    float rough = clamp(pbr_params.y * clamp(orm.g, 0.0, 1.0), 0.0, 1.0);
    float metal = clamp(pbr_params.x * clamp(orm.b, 0.0, 1.0), 0.0, 1.0);
    float ao = clamp(((map_mask & 16) != 0 ? texture(ao_map, tuv).r : orm.r) * pbr_params.z, 0.0, 1.0);
    vec3 nn = normalize(v_normal);
    vec3 n = nn;
    if ((map_mask & 2) != 0) {
        vec3 tg = v_tangent.xyz - nn * dot(nn, v_tangent.xyz);
        vec3 t = dot(tg, tg) > 1e-10 ? normalize(tg) : normalize(abs(nn.x) < 0.9 ? vec3(1, 0, 0) : vec3(0, 1, 0));
        vec3 b = normalize(cross(nn, t));
        vec3 tn = texture(normal_map, tuv).xyz * 2.0 - 1.0;
        n = normalize(t * tn.x * pbr_params.w + b * tn.y * pbr_params.w + nn * max(tn.z, 0.0));
    }
    float dTrue = length(v_world_pos - camera_pos);
    float sDepth = 1.002004008 - 0.100200401 / max(dTrue, 1e-4);
    float ndcShade = sDepth * 2.0 - 1.0;
    float dShade = 0.100200401 / max(1.002004008 - ndcShade, 1e-6);
    vec3 worldShade = camera_pos + (v_world_pos - camera_pos) * (dShade / max(dTrue, 1e-4));
    vec3 v = normalize(camera_pos - worldShade);
    vec3 nd = dot(n, v) < 0.0 ? -n : n;
    vec3 f0 = mix(vec3(0.04), albedo, metal);
    vec3 emTex = ((map_mask & 8) != 0) ? texture(emissive_map, tuv).rgb : vec3(0.0);
    vec3 surfEm = pbr_emissive.rgb * pbr_emissive.w + emTex;
    vec3 perLightEm = vec3(0.0);
    vec3 color = vec3(0.0);
    int count = clamp(int(globals.x), 0, 16);
    for (int i = 0; i < 16; i++) {
        if (i >= count) break;
        int kind = int(light_pos_type[i].w + 0.5);
        vec3 rad = light_color_cone[i].rgb * light_extra[i].x;
        vec3 l;
        if (kind == 0) {
            l = normalize(light_pos_type[i].xyz);
        } else {
            vec3 delta = light_dir_range[i].xyz - worldShade;
            float d = length(delta);
            l = normalize(delta);
            float range = light_dir_range[i].w;
            float att = 1.0 / max(d * d, 0.01);
            if (range > 0.0) {
                if (d >= range) { att = 0.0; }
                else {
                    float q2 = (d / range) * (d / range);
                    float fade = 1.0 - q2 * q2;
                    att *= fade * fade;
                }
            }
            rad *= att;
        }
        if (light_extra[i].z > -0.5) rad *= cpu_shadow(worldShade, nn);
        float ndl = max(dot(nd, l), 0.0);
        float ndv = max(dot(nd, v), 0.0);
        vec3 fv = fresnel(ndv, f0);
        vec3 fl = fresnel(ndl, f0);
        vec3 diff = (1.0 - fv) * (1.0 - fl) * (1.0 - metal) * albedo * ao / PI * ndl * rad;
        vec3 spec = vec3(0.0);
        if (ndl > 0.0 && ndv > 0.0) {
            vec3 h = normalize(v + l);
            float ndh = clamp(dot(nd, h), 0.0, 1.0);
            float vdh = max(dot(v, h), 0.0);
            float alpha = rough * rough, a2 = alpha * alpha;
            float dInner = 1.0 - ndh * ndh + ndh * ndh * a2;
            float D = dInner > 0.0 ? a2 / (PI * dInner * dInner) : 0.0;
            float vden = ndl * sqrt(ndv * ndv * (1.0 - a2) + a2)
                       + ndv * sqrt(ndl * ndl * (1.0 - a2) + a2);
            float V = vden > 0.0 ? 0.5 / vden : 0.0;
            spec = (D * V * fresnel(vdh, f0) + ms_comp(rough, f0, ndv)) * ndl * rad;
        }
        color += diff + spec + perLightEm;
    }
    float ndv = max(dot(n, v), 0.0);
    vec3 fv = fresnel(ndv, f0);
    vec3 idiff = (sh9_irradiance(n) * ibl_intensity) * albedo * (1.0 - metal) * (1.0 - fv) * ao;
    vec3 rDir = normalize(2.0 * ndv * n - v);
    float ef = clamp(rough, 0.0, 1.0) * 2.0;
    // CPU prefilter_ggx_cube(3,16): mip0 = mip1 = base32, mip2 = pre16(rough .5).
    vec3 e1 = texture(ibl_cube1, rDir).rgb;
    vec3 e2 = texture(ibl_cube2, rDir).rgb;
    vec3 env = mix(e1, e2, clamp(ef - 1.0, 0.0, 1.0)) * ibl_intensity;
    ivec2 lutIj = ivec2(clamp(int(ndv * 16.0), 0, 15), clamp(int(rough * 16.0), 0, 15));
    vec2 ab = texelFetch(brdf_lut, lutIj, 0).rg;
    vec3 ispec = env * (f0 * ab.x + ab.y);
    out_color = vec4(max(color + idiff + ispec + surfEm, vec3(0.0)), alpha);
}
`;

export const SHOWCASE_WGSL_PBR_VS_FIX = (vs) => vs
  .replace('o.normal = normalize((model * vec4f(n, 0.0)).xyz);',
           'let nm = cpuNormalMat(model); o.normal = normalize(nm * n);')
  .replace('o.tangent = vec4f(normalize((model * vec4f(t, 0.0)).xyz), i.tangent.w);',
           'o.tangent = vec4f(normalize(nm * t), i.tangent.w);')
  + '\nfn cpuNormalMat(m: mat4x4f) -> mat3x3f { let a = m[0].xyz; let b = m[1].xyz; let c = m[2].xyz; let d = cross(b, c); let e = cross(c, a); let f = cross(a, b); let det = dot(a, d); if (abs(det) < 1e-8) { return mat3x3f(a, b, c); } return mat3x3f(vec3f(d.x, e.x, f.x) / det, vec3f(d.y, e.y, f.y) / det, vec3f(d.z, e.z, f.z) / det); }\n';

export const SHOWCASE_WGSL_PBR_FS = `const PI: f32 = 3.14159265359;
const MAX_LIGHTS: u32 = 16u;
struct FrameUBO {
    view_proj: mat4x4f,
    view: mat4x4f,
    inv_view_proj: mat4x4f,
    camera: vec4f,
    params: vec4f,
};
struct LightV2 { c0: vec4f, c1: vec4f, c2: vec4f, c3: vec4f };
struct LightsUBO { header: vec4f, data: array<LightV2, 16> };
struct EnvUBO { sh: array<vec4f, 9>, ambient: vec4f, params: vec4f };
struct ShadowUBO {
    cascade: array<mat4x4f, 4>,
    splits: vec4f,
    bias: vec4f,
    params: vec4f,
};
@group(0) @binding(0) var<uniform> frame: FrameUBO;
@group(0) @binding(1) var<uniform> lights: LightsUBO;
@group(0) @binding(2) var<uniform> env: EnvUBO;
@group(0) @binding(3) var<uniform> shadow: ShadowUBO;
@group(1) @binding(0) var tex_base: texture_2d<f32>;
@group(1) @binding(1) var tex_normal: texture_2d<f32>;
@group(1) @binding(2) var tex_orm: texture_2d<f32>;
@group(1) @binding(3) var tex_emissive: texture_2d<f32>;
@group(1) @binding(4) var tex_ao: texture_2d<f32>;
@group(1) @binding(5) var tex_alpha: texture_2d<f32>;
@group(1) @binding(6) var tex_sampler: sampler;
@group(2) @binding(0) var ibl_cubemap: texture_cube<f32>;
@group(2) @binding(1) var brdf_lut: texture_2d<f32>;
@group(2) @binding(2) var shadow_csm: texture_depth_2d_array;
@group(2) @binding(3) var shadow_sampler: sampler_comparison;
@group(2) @binding(4) var env_sampler: sampler;
struct VSOut {
    @builtin(position) pos: vec4f,
    @location(0) world_pos: vec3f,
    @location(1) normal: vec3f,
    @location(2) tangent: vec4f,
    @location(3) uv0: vec2f,
    @location(4) uv1: vec2f,
    @location(5) color: vec4f,
    @location(6) material: vec4f,
    @location(7) view_pos: vec3f,
};
fn fresnel(c: f32, f0: vec3f) -> vec3f {
    let f5 = pow(1.0 - clamp(c, 0.0, 1.0), 5.0);
    return clamp(f0 + (vec3f(1.0) - f0) * f5, vec3f(0.0), vec3f(1.0));
}
fn dir_albedo_ggx(r: f32) -> f32 {
    let r2 = r * r; let r4 = r2 * r2;
    let p = (((((-0.56059738 * r + 0.9888727) * r + 1.04041939) * r
        - 1.92973762) * r - 1.1506117) * r + 0.9672357) * r + 1.3402404;
    return clamp(1.0 - r4 * p, 0.3, 1.0);
}
fn ms_comp(r: f32, f0: vec3f, ndv: f32) -> vec3f {
    return f0 * f0 * (1.0 - dir_albedo_ggx(r)) * (vec3f(1.0) - fresnel(ndv, f0)) / PI;
}
fn sh9_irradiance(n: vec3f) -> vec3f {
    let x = n.x; let y = n.y; let z = n.z;
    var e = env.sh[0].xyz * 0.282095;
    e += env.sh[1].xyz * (0.325735333 * y);
    e += env.sh[2].xyz * (0.325735333 * z);
    e += env.sh[3].xyz * (0.325735333 * x);
    e += env.sh[4].xyz * (0.273137 * x * y);
    e += env.sh[5].xyz * (0.273137 * y * z);
    e += env.sh[6].xyz * (0.078848 * (3.0 * z * z - 1.0));
    e += env.sh[7].xyz * (0.273137 * x * z);
    e += env.sh[8].xyz * (0.1365685 * (x * x - y * y));
    return max(e, vec3f(0.0));
}
fn raw_shadow(ij: vec2i) -> f32 {
    // WebGPU render-target Y grows downward from NDC +1; CPU/GL shadow maps
    // store NDC -1 at row 0, so flip the row on lookup.
    let c = clamp(vec2i(ij.x, 1023 - ij.y), vec2i(0), vec2i(1023));
    return textureLoad(shadow_csm, c, 0, 0);
}
fn cpu_shadow(wpos: vec3f, n: vec3f) -> f32 {
    let lc = shadow.cascade[0] * vec4f(wpos + n * shadow.bias.y, 1.0);
    if lc.w <= 1e-6 { return 1.0; }
    let p = vec3f(lc.xy / lc.w * 0.5 + vec2f(0.5), lc.z / lc.w);
    if p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z < 0.0 || p.z > 1.0 { return 1.0; }
    let ij = vec2i(p.xy * 1024.0);
    let dx = abs(raw_shadow(ij + vec2i(1, 0)) - raw_shadow(ij - vec2i(1, 0)));
    let dy = abs(raw_shadow(ij + vec2i(0, 1)) - raw_shadow(ij - vec2i(0, 1)));
    let b = shadow.bias.x + max(dx, dy) * 0.75;
    var lit = 0.0;
    for (var k = 0; k < 16; k = k + 1) {
        let f = f32(k);
        let rad = 1.5 * sqrt((f + 0.5) / 16.0);
        let a = f * 2.39996323;
        let tap = vec2i(vec2f(ij) + rad * vec2f(cos(a), sin(a)));
        if p.z - b <= raw_shadow(tap) { lit += 1.0; }
    }
    return 0.08 + 0.92 * (lit / 16.0);
}
@fragment fn fs(i: VSOut) -> @location(0) vec4f {
    var albedo = clamp(textureSample(tex_base, tex_sampler, i.uv0).rgb, vec3f(0.0), vec3f(1.0));
    let alpha = textureSample(tex_alpha, tex_sampler, i.uv0).a;
    if alpha < 0.005 { discard; }
    let orm = textureSample(tex_orm, tex_sampler, i.uv0).rgb;
    let rough = clamp(i.material.z * clamp(orm.g, 0.0, 1.0), 0.0, 1.0);
    let metal = clamp(i.material.w * clamp(orm.b, 0.0, 1.0), 0.0, 1.0);
    let ao = clamp(textureSample(tex_ao, tex_sampler, i.uv0).r, 0.0, 1.0);
    let nn = normalize(i.normal);
    let tg = i.tangent.xyz - nn * dot(nn, i.tangent.xyz);
    let t = select(normalize(vec3f(1.0, 0.0, 0.0)), normalize(tg), dot(tg, tg) > 1e-10);
    let bit = normalize(cross(nn, t));
    let nScale = select(1.0, i.material.x, i.material.x > 0.0);
    let nmap = textureSample(tex_normal, tex_sampler, i.uv0).xyz * 2.0 - vec3f(1.0);
    let n = normalize(t * (nmap.x * nScale) + bit * (nmap.y * nScale) + nn * max(nmap.z, 0.0));
    let dTrue = length(i.world_pos - frame.camera.xyz);
    let sDepth = 1.002004008 - 0.100200401 / max(dTrue, 1e-4);
    let ndcShade = sDepth * 2.0 - 1.0;
    let dShade = 0.100200401 / max(1.002004008 - ndcShade, 1e-6);
    let worldShade = frame.camera.xyz + (i.world_pos - frame.camera.xyz) * (dShade / max(dTrue, 1e-4));
    let v = normalize(frame.camera.xyz - worldShade);
    let nd = select(n, -n, dot(n, v) < 0.0);
    let f0 = mix(vec3f(0.04), albedo, metal);
    let matEm = i.color.rgb * env.params.z;
    let surfEm = matEm + textureSample(tex_emissive, tex_sampler, i.uv0).rgb;
    let perLightEm = vec3f(0.0);
    var color = vec3f(0.0);
    let count = min(u32(lights.header.x + 0.5), MAX_LIGHTS);
    for (var li = 0u; li < count; li = li + 1u) {
        let L = lights.data[li];
        let kind = u32(L.c2.w + 0.5);
        var rad = L.c2.xyz * L.c0.w;
        var ldir: vec3f;
        if kind == 0u {
            ldir = normalize(L.c1.xyz);
        } else {
            let delta = L.c0.xyz - worldShade;
            let d = length(delta);
            ldir = delta / max(d, 1e-4);
            let rng = max(L.c1.w, 1e-3);
            var att = 1.0 / max(d * d, 0.01);
            if d >= rng { att = 0.0; }
            else {
                let q2 = (d / rng) * (d / rng);
                let fade = 1.0 - q2 * q2;
                att *= fade * fade;
            }
            rad *= att;
        }
        if L.c3.z > -0.5 { rad *= cpu_shadow(worldShade, nn); }
        let ndl = max(dot(nd, ldir), 0.0);
        let ndv = max(dot(nd, v), 0.0);
        let fv = fresnel(ndv, f0);
        let fl = fresnel(ndl, f0);
        let diff = (vec3f(1.0) - fv) * (vec3f(1.0) - fl) * (1.0 - metal) * albedo * ao / PI * ndl * rad;
        var spec = vec3f(0.0);
        if ndl > 0.0 && ndv > 0.0 {
            let h = normalize(v + ldir);
            let ndh = clamp(dot(nd, h), 0.0, 1.0);
            let vdh = max(dot(v, h), 0.0);
            let alpha = rough * rough; let a2 = alpha * alpha;
            let dInner = 1.0 - ndh * ndh + ndh * ndh * a2;
            let D = select(0.0, a2 / (PI * dInner * dInner), dInner > 0.0);
            let vden = ndl * sqrt(ndv * ndv * (1.0 - a2) + a2)
                     + ndv * sqrt(ndl * ndl * (1.0 - a2) + a2);
            let V = select(0.0, 0.5 / vden, vden > 0.0);
            spec = (D * V * fresnel(vdh, f0) + ms_comp(rough, f0, ndv)) * ndl * rad;
        }
        color += diff + spec + perLightEm;
    }
    let ndv = max(dot(n, v), 0.0);
    let fv = fresnel(ndv, f0);
    let idiff = sh9_irradiance(n) * albedo * (1.0 - metal) * (vec3f(1.0) - fv) * ao;
    let rDir = normalize(2.0 * ndv * n - v);
    // CPU prefilter_ggx_cube(3,16): mip0 = mip1 = base32, mip2 = pre16(rough .5).
    let ef = clamp(rough, 0.0, 1.0) * 2.0;
    let envRad = mix(textureSampleLevel(ibl_cubemap, env_sampler, rDir, 0.0).rgb,
                     textureSampleLevel(ibl_cubemap, env_sampler, rDir, 1.0).rgb,
                     clamp(ef - 1.0, 0.0, 1.0));
    let ab = textureLoad(brdf_lut, vec2i(clamp(i32(ndv * 16.0), 0, 15), clamp(i32(rough * 16.0), 0, 15)), 0).rg;
    let ispec = envRad * (f0 * ab.x + vec3f(ab.y));
    return vec4f(max(color + idiff + ispec + surfEm, vec3f(0.0)), alpha);
}
`;

// Post stack: exact CPU order (SSAO -> bloom -> FXAA -> vignette -> grain ->
// AgX + Bayer4 dithered sRGB8 + extra sRGB OETF) in f32 (RGBA32F targets).
// Production shaders in shaders.js stay untouched.

const GLSL_FULL_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 position;
layout(location = 7) in vec2 uv;
out vec2 v_uv;
void main() { v_uv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const GLSL_SSAO = `#version 300 es
precision highp float;
uniform sampler2D hdr_tex;
uniform sampler2D depth_tex;
uniform vec4 p; // width, height, bias, intensity
out vec4 out_color;
void main() {
    ivec2 c = ivec2(gl_FragCoord.xy);
    float cd = texelFetch(depth_tex, c, 0).r;
    float occ = 0.0, samples = 0.0;
    for (int dy = -2; dy <= 2; dy++)
        for (int dx = -2; dx <= 2; dx++) {
            if (dx == 0 && dy == 0) continue;
            ivec2 q = c + ivec2(dx, dy);
            if (q.x >= 0 && q.y >= 0 && q.x < int(p.x) && q.y < int(p.y)) {
                if (texelFetch(depth_tex, q, 0).r < cd - p.z) occ += 1.0;
                samples += 1.0;
            }
        }
    float ao = clamp(1.0 - (samples > 0.0 ? occ / samples : 0.0) * p.w, 0.0, 1.0);
    out_color = vec4(texelFetch(hdr_tex, c, 0).rgb * ao, 1.0);
}
`;

const GLSL_BRIGHT = `#version 300 es
precision highp float;
uniform sampler2D hdr_tex;
out vec4 out_color;
void main() {
    vec3 c = texelFetch(hdr_tex, ivec2(gl_FragCoord.xy), 0).rgb;
    float luma = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    out_color = vec4(luma > 1.0 ? c * ((luma - 1.0) / luma) : vec3(0.0), 1.0);
}
`;

const GLSL_DOWNSAMPLE = `#version 300 es
precision highp float;
uniform sampler2D hdr_tex;
out vec4 out_color;
void main() {
    ivec2 q = ivec2(gl_FragCoord.xy) * 2;
    vec3 a = texelFetch(hdr_tex, q, 0).rgb;
    vec3 b = texelFetch(hdr_tex, q + ivec2(1, 0), 0).rgb;
    vec3 c = texelFetch(hdr_tex, q + ivec2(0, 1), 0).rgb;
    vec3 d = texelFetch(hdr_tex, q + ivec2(1, 1), 0).rgb;
    out_color = vec4(((a + b) + (c + d)) * 0.25, 1.0);
}
`;

const GLSL_UPSAMPLE_ADD = `#version 300 es
precision highp float;
uniform sampler2D hdr_tex;
uniform sampler2D dst_tex;
uniform vec4 p; // dst_w, dst_h, 0, 0
out vec4 out_color;
vec3 fetch_clamp(ivec2 ij) {
    return texelFetch(hdr_tex, clamp(ij, ivec2(0), textureSize(hdr_tex, 0) - 1), 0).rgb;
}
void main() {
    ivec2 o = ivec2(gl_FragCoord.xy);
    vec2 sx = (vec2(o) + 0.5) * vec2(textureSize(hdr_tex, 0)) / p.xy - 0.5;
    ivec2 i0 = ivec2(floor(sx));
    vec2 f = sx - vec2(i0);
    vec3 a = mix(fetch_clamp(i0), fetch_clamp(i0 + ivec2(1, 0)), f.x);
    vec3 b = mix(fetch_clamp(i0 + ivec2(0, 1)), fetch_clamp(i0 + ivec2(1, 1)), f.x);
    out_color = vec4(texelFetch(dst_tex, o, 0).rgb + (a + (b - a) * f.y), 1.0);
}
`;

const GLSL_COMPOSITE = `#version 300 es
precision highp float;
uniform sampler2D hdr_tex;
uniform sampler2D bloom_tex;
uniform vec4 p; // width, height, strength, 0
out vec4 out_color;
vec3 fetch_c(ivec2 ij) {
    return texelFetch(bloom_tex, clamp(ij, ivec2(0), textureSize(bloom_tex, 0) - 1), 0).rgb;
}
void main() {
    ivec2 o = ivec2(gl_FragCoord.xy);
    vec2 bsz = vec2(textureSize(bloom_tex, 0));
    vec2 bs = (vec2(o) + 0.5) * bsz / p.xy - 0.5;
    ivec2 bi = ivec2(floor(bs));
    vec2 bf = bs - vec2(bi);
    vec3 a = mix(fetch_c(bi), fetch_c(bi + ivec2(1, 0)), bf.x);
    vec3 b = mix(fetch_c(bi + ivec2(0, 1)), fetch_c(bi + ivec2(1, 1)), bf.x);
    out_color = vec4(texelFetch(hdr_tex, o, 0).rgb + (a + (b - a) * bf.y) * p.z, 1.0);
}
`;

const GLSL_FXAA = `#version 300 es
precision highp float;
uniform sampler2D hdr_tex;
out vec4 out_color;
float luma(vec3 c) { return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; }
void main() {
    ivec2 o = ivec2(gl_FragCoord.xy);
    ivec2 sz = textureSize(hdr_tex, 0) - 1;
    vec3 c = texelFetch(hdr_tex, o, 0).rgb;
    vec3 l = texelFetch(hdr_tex, clamp(o + ivec2(-1, 0), ivec2(0), sz), 0).rgb;
    vec3 r = texelFetch(hdr_tex, clamp(o + ivec2( 1, 0), ivec2(0), sz), 0).rgb;
    vec3 u = texelFetch(hdr_tex, clamp(o + ivec2( 0, 1), ivec2(0), sz), 0).rgb;
    vec3 d = texelFetch(hdr_tex, clamp(o + ivec2( 0,-1), ivec2(0), sz), 0).rgb;
    float lc = luma(c), ll = luma(l), lr = luma(r), lu = luma(u), ld = luma(d);
    float mn = min(lc, min(min(ll, lr), min(lu, ld)));
    float mx = max(lc, max(max(ll, lr), max(lu, ld)));
    if (mx - mn < 0.06) { out_color = vec4(c, 1.0); }
    else {
        vec3 bl = abs(ll - lr) >= abs(lu - ld) ? (l + r) * 0.5 : (u + d) * 0.5;
        out_color = vec4(c * 0.5 + bl * 0.5, 1.0);
    }
}
`;

const GLSL_VIGNETTE = `#version 300 es
precision highp float;
uniform sampler2D hdr_tex;
out vec4 out_color;
void main() {
    ivec2 c = ivec2(gl_FragCoord.xy);
    float w = float(textureSize(hdr_tex, 0).x), h = float(textureSize(hdr_tex, 0).y);
    float cx = (w - 1.0) * 0.5, cy = (h - 1.0) * 0.5;
    float dx = (float(c.x) - cx) / cx;
    float dy = ((h - 1.0 - float(c.y)) - cy) / cy;
    float r = sqrt(dx * dx + dy * dy) * 0.70710678;
    float t = clamp((r - 0.3) / 0.7, 0.0, 1.0);
    float k = 1.0 - 0.46 * (t * t * (3.0 - 2.0 * t));
    out_color = vec4(texelFetch(hdr_tex, c, 0).rgb * k, 1.0);
}
`;

const GLSL_GRAIN = `#version 300 es
precision highp float;
uniform sampler2D hdr_tex;
uniform vec4 p; // width, height, seed, strength
out vec4 out_color;
void main() {
    ivec2 c = ivec2(gl_FragCoord.xy);
    uint x = uint(c.x), y = uint(int(p.y) - 1 - c.y), seed = uint(p.z + 0.5);
    uint h = (x * 374761393u + y * 668265263u + seed * 1442695041u) * 1274126177u;
    vec3 rgb = texelFetch(hdr_tex, c, 0).rgb;
    float luma = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
    float roll = (luma + 0.02) / (luma + 0.20);
    float g = (float((h >> 16u) & 0xFFFFu) / 65535.0 - 0.5) * p.w * roll;
    out_color = vec4(rgb + vec3(g), 1.0);
}
`;

const GLSL_FINAL = `#version 300 es
precision highp float;
uniform sampler2D hdr_tex;
uniform vec4 post_params; // exposure, qbyte, 0, width
uniform float sdec[256];
out vec4 out_color;
vec3 agx(vec3 c) {
    c = max(c, vec3(0.0));
    vec3 e = vec3(
        0.842479062253094 * c.r + 0.0784335999999992 * c.g + 0.0792237451477643 * c.b,
        0.0423282422610123 * c.r + 0.878468636469772 * c.g + 0.0791661274605434 * c.b,
        0.0423756549057051 * c.r + 0.0784336 * c.g + 0.879142973793104 * c.b);
    vec3 x = clamp((clamp(log2(max(e, vec3(1e-10))), -12.47393, 4.026069) + 12.47393) / 16.5, 0.0, 1.0);
    vec3 x2 = x * x, x4 = x2 * x2;
    vec3 t = clamp(15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4
               - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232, 0.0, 1.0);
    vec3 o = vec3(
         1.19687900512017 * t.r - 0.0980208811401368 * t.g - 0.0990297440797205 * t.b,
        -0.0528968517574562 * t.r + 1.15190312990417 * t.g - 0.0989611768448433 * t.b,
        -0.0529716355144438 * t.r - 0.0980434501171241 * t.g + 1.15107367264116 * t.b);
    return pow(clamp(o, 0.0, 1.0), vec3(2.2));
}
float senc(float x) {
    float v = clamp(x, 0.0, 1.0);
    return v <= 0.0031308 ? 12.92 * v : 1.055 * pow(v, 0.4166666666666667) - 0.055;
}
void main() {
    ivec2 c = ivec2(gl_FragCoord.xy);
    float qb = post_params.y;
    const int b4[16] = int[16](0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5);
    float d = (float(b4[(c.y % 4) * 4 + (c.x % 4)]) + 0.5) / 16.0 - 0.5;
    vec3 lin = agx(texelFetch(hdr_tex, c, 0).rgb * post_params.x * vec3(1.05, 1.0, 0.94));
    vec3 o;
    for (int k = 0; k < 3; k++) {
        float e1 = clamp(senc(lin[k]), 0.0, 1.0);
        int q = int(clamp(floor(e1 * 255.0 + 0.5 + d), 0.0, 255.0));
        float dl = sdec[q];
        float e2 = clamp(senc(dl), 0.0, 1.0);
        float e3 = clamp(senc(e2), 0.0, 1.0);
        o[k] = float(q) / 255.0;
    }
    out_color = vec4(o, 1.0);
}
`;

export const SHOWCASE_POST_GLSL = {
  vs: GLSL_FULL_VS, ssao: GLSL_SSAO, bright: GLSL_BRIGHT,
  downsample: GLSL_DOWNSAMPLE, upsample: GLSL_UPSAMPLE_ADD,
  composite: GLSL_COMPOSITE, fxaa: GLSL_FXAA, vignette: GLSL_VIGNETTE,
  grain: GLSL_GRAIN, final: GLSL_FINAL,
};

// WebGPU post stack (same exact CPU math, y=0 at top).
const WGPU_FULL_VS = `struct O{@builtin(position) p:vec4f,@location(0) u:vec2f};
@vertex fn vs(@builtin(vertex_index) v:u32)->O{let x=f32((v<<1u)&2u)*2.0-1.0;let y=f32(v&2u)*2.0-1.0;var o:O;o.p=vec4f(x,y,0,1);o.u=vec2f(x*.5+.5,.5-y*.5);return o;}`;

const WGPU_AGX = `fn agx(c:vec3f)->vec3f{let x=max(c,vec3f(0));let e=vec3f(.842479062253094*x.r+.0784335999999992*x.g+.0792237451477643*x.b,.0423282422610123*x.r+.878468636469772*x.g+.0791661274605434*x.b,.0423756549057051*x.r+.0784336*x.g+.879142973793104*x.b);let q=clamp((clamp(log2(max(e,vec3f(1e-10))),vec3f(-12.47393),vec3f(4.026069))+12.47393)/16.5,vec3f(0),vec3f(1));let x2=q*q;let x4=x2*x2;let t=clamp(15.5*x4*x2-40.14*x4*q+31.96*x4-6.868*x2*q+.4298*x2+.1191*q-.00232,vec3f(0),vec3f(1));let o=vec3f(1.19687900512017*t.r-.0980208811401368*t.g-.0990297440797205*t.b,-.0528968517574562*t.r+1.15190312990417*t.g-.0989611768448433*t.b,-.0529716355144438*t.r-.0980434501171241*t.g+1.15107367264116*t.b);return pow(clamp(o,vec3f(0),vec3f(1)),vec3f(2.2));}
fn senc(x:f32)->f32{let v=clamp(x,0.,1.);return select(1.055*pow(v,0.4166666666666667)-.055,12.92*v,v<=.0031308);}`;

const WGPU_SSAO = `struct U{wh:vec4f,params:vec4f};@group(0) @binding(0) var t:texture_2d<f32>;
@group(0) @binding(1) var d:texture_depth_2d;
@group(0) @binding(2) var<uniform> u:U;
@fragment fn fs(@builtin(position) fp:vec4f)->@location(0) vec4f{
let c=vec2i(fp.xy);let cd=textureLoad(d,c,0);var occ=0.;var ns=0.;
for(var dy=-2;dy<=2;dy=dy+1){for(var dx=-2;dx<=2;dx=dx+1){
if(dx==0&&dy==0){continue;}
let q=c+vec2i(dx,dy);
if(q.x>=0&&q.y>=0&&q.x<i32(u.wh.x)&&q.y<i32(u.wh.y)){if(textureLoad(d,q,0)<cd-u.params.x){occ+=1.;}ns+=1.;}}}
let ao=clamp(1.-select(0.,occ/ns,ns>0.)*u.params.y,0.,1.);
return vec4f(textureLoad(t,c,0).rgb*ao,1.);}`;

const WGPU_BRIGHT = `@group(0) @binding(0) var t:texture_2d<f32>;
@fragment fn fs(@builtin(position) fp:vec4f)->@location(0) vec4f{
let c=textureLoad(t,vec2i(fp.xy),0).rgb;let l=.2126*c.r+.7152*c.g+.0722*c.b;
return vec4f(select(vec3f(0),c*((l-1.)/l),l>1.),1.);}`;

const WGPU_DOWNSAMPLE = `@group(0) @binding(0) var t:texture_2d<f32>;
@fragment fn fs(@builtin(position) fp:vec4f)->@location(0) vec4f{
let q=vec2i(fp.xy)*2;let sz=vec2i(textureDimensions(t));
let a=textureLoad(t,clamp(q,vec2i(0),sz-vec2i(1)),0).rgb;
let b=textureLoad(t,clamp(q+vec2i(1,0),vec2i(0),sz-vec2i(1)),0).rgb;
let c=textureLoad(t,clamp(q+vec2i(0,1),vec2i(0),sz-vec2i(1)),0).rgb;
let e=textureLoad(t,clamp(q+vec2i(1,1),vec2i(0),sz-vec2i(1)),0).rgb;
return vec4f(((a+b)+(c+e))*.25,1.);}`;

const WGPU_UPSAMPLE = `@group(0) @binding(0) var t:texture_2d<f32>;
@group(0) @binding(1) var b:texture_2d<f32>;
@group(0) @binding(2) var<uniform> u:vec4f;
@fragment fn fs(@builtin(position) fp:vec4f)->@location(0) vec4f{
let o=vec2i(fp.xy);let ts=vec2f(textureDimensions(t));let sz=vec2i(textureDimensions(t));
let sx=(vec2f(o)+.5)*ts/u.xy-.5;let i0=vec2i(floor(sx));let f=sx-vec2f(i0);
let g=vec2i(0);let hi=sz-vec2i(1);
let a=mix(textureLoad(t,clamp(i0,g,hi),0).rgb,textureLoad(t,clamp(i0+vec2i(1,0),g,hi),0).rgb,f.x);
let d=mix(textureLoad(t,clamp(i0+vec2i(0,1),g,hi),0).rgb,textureLoad(t,clamp(i0+vec2i(1,1),g,hi),0).rgb,f.x);
return vec4f(textureLoad(b,o,0).rgb+(a+(d-a)*f.y),1.);}`;

const WGPU_COMPOSITE = `@group(0) @binding(0) var t:texture_2d<f32>;
@group(0) @binding(1) var b:texture_2d<f32>;
@group(0) @binding(2) var<uniform> u:vec4f;
@fragment fn fs(@builtin(position) fp:vec4f)->@location(0) vec4f{
let o=vec2i(fp.xy);let bsz=vec2f(textureDimensions(b));let hi=vec2i(textureDimensions(b))-vec2i(1);
let bs=(vec2f(o)+.5)*bsz/u.xy-.5;let bi=vec2i(floor(bs));let bf=bs-vec2f(bi);
let a=mix(textureLoad(b,clamp(bi,vec2i(0),hi),0).rgb,textureLoad(b,clamp(bi+vec2i(1,0),vec2i(0),hi),0).rgb,bf.x);
let d=mix(textureLoad(b,clamp(bi+vec2i(0,1),vec2i(0),hi),0).rgb,textureLoad(b,clamp(bi+vec2i(1,1),vec2i(0),hi),0).rgb,bf.x);
return vec4f(textureLoad(t,o,0).rgb+(a+(d-a)*bf.y)*u.z,1.);}`;

const WGPU_FXAA = `@group(0) @binding(0) var t:texture_2d<f32>;
fn lum(c:vec3f)->f32{return .2126*c.r+.7152*c.g+.0722*c.b;}
@fragment fn fs(@builtin(position) fp:vec4f)->@location(0) vec4f{
let o=vec2i(fp.xy);let hi=vec2i(textureDimensions(t))-vec2i(1);
let c=textureLoad(t,o,0).rgb;
let l=textureLoad(t,clamp(o+vec2i(-1,0),vec2i(0),hi),0).rgb;
let r=textureLoad(t,clamp(o+vec2i(1,0),vec2i(0),hi),0).rgb;
let u=textureLoad(t,clamp(o+vec2i(0,-1),vec2i(0),hi),0).rgb;
let d=textureLoad(t,clamp(o+vec2i(0,1),vec2i(0),hi),0).rgb;
let lc=lum(c);let ll=lum(l);let lr=lum(r);let lu=lum(u);let ld=lum(d);
let mn=min(lc,min(min(ll,lr),min(lu,ld)));let mx=max(lc,max(max(ll,lr),max(lu,ld)));
if(mx-mn<.06){return vec4f(c,1.);}
let bl=select((u+d)*.5,(l+r)*.5,abs(ll-lr)>=abs(lu-ld));
return vec4f(c*.5+bl*.5,1.);}`;

const WGPU_VIGNETTE = `@group(0) @binding(0) var t:texture_2d<f32>;
@fragment fn fs(@builtin(position) fp:vec4f)->@location(0) vec4f{
let c=vec2i(fp.xy);let w=f32(textureDimensions(t).x);let h=f32(textureDimensions(t).y);
let cx=(w-1.)*.5;let cy=(h-1.)*.5;
let dx=(f32(c.x)-cx)/cx;let dy=(f32(c.y)-cy)/cy;
let r=sqrt(dx*dx+dy*dy)*.70710678;let tv=clamp((r-.3)/.7,0.,1.);
let k=1.-.46*tv*tv*(3.-2.*tv);
return vec4f(textureLoad(t,c,0).rgb*k,1.);}`;

const WGPU_GRAIN = `@group(0) @binding(0) var t:texture_2d<f32>;
@group(0) @binding(1) var<uniform> u:vec4f; // w, h, seed, strength
@fragment fn fs(@builtin(position) fp:vec4f)->@location(0) vec4f{
let c=vec2i(fp.xy);let x=u32(c.x);let y=u32(c.y);let seed=u32(u.z+.5);
let h=(x*374761393u+y*668265263u+seed*1442695041u)*1274126177u;
let rgb=textureLoad(t,c,0).rgb;let luma=dot(rgb,vec3f(.2126,.7152,.0722));
let roll=(luma+.02)/(luma+.20);
let g=(f32((h>>16u)&0xFFFFu)/65535.-.5)*u.w*roll;
return vec4f(rgb+vec3f(g),1.);}`;

const WGPU_FINAL = `@group(0) @binding(0) var t:texture_2d<f32>;
@group(0) @binding(1) var<uniform> u:vec4f; // exposure
${WGPU_AGX}
@fragment fn fs(@builtin(position) fp:vec4f)->@location(0) vec4f{
let c=vec2i(fp.xy);
let b4=array<u32,16>(0u,8u,2u,10u,12u,4u,14u,6u,3u,11u,1u,9u,15u,7u,13u,5u);
let d=(f32(b4[u32(c.y%4)*4u+u32(c.x%4)])+.5)/16.-.5;
let lin=agx(textureLoad(t,c,0).rgb*u.x*vec3f(1.05,1.,.94));
var o=vec3f(0.);
let q0=i32(clamp(floor(senc(lin.r)*255.+.5+d),0.,255.));
let q1=i32(clamp(floor(senc(lin.g)*255.+.5+d),0.,255.));
let q2=i32(clamp(floor(senc(lin.b)*255.+.5+d),0.,255.));
o.r=f32(q0)/255.;
o.g=f32(q1)/255.;
o.b=f32(q2)/255.;
return vec4f(o,1.);}`;

export const SHOWCASE_POST_WGSL = {
  vs: WGPU_FULL_VS, ssao: WGPU_SSAO, bright: WGPU_BRIGHT,
  downsample: WGPU_DOWNSAMPLE, upsample: WGPU_UPSAMPLE,
  composite: WGPU_COMPOSITE, fxaa: WGPU_FXAA, vignette: WGPU_VIGNETTE,
  grain: WGPU_GRAIN, final: WGPU_FINAL,
};
