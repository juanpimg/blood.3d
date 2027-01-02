// WGSL of the GLB pipeline: a port of `GLSL_WEB_PBR_VS`, `GLSL_WEB_PBR_FS`
// and `GLSL_WEB_SHADOW_FS` with the same math, so both backends give the same
// image. The preprocessor variants become the `FLAGS` pipeline constant (same
// bit values). Conventions that differ from WebGL2 are handled here: `dpdy`
// points down, and the shadow map stores `[0, 1]` depth with a top-left origin
// (hence the doubled bias and the flipped `v`).
struct Frame {
    vp: mat4x4f, lvp: mat4x4f, cp: vec4f, ld: vec4f, lc: vec4f, amb: vec4f, ipar: vec4f, spar: vec4f,
    view: mat4x4f, tpar: vec4f, screen: vec4f,
    gi0: vec4f, gi1: vec4f,
};
struct Draw {
    model: mat4x4f, n: array<f32, 9>, morph: array<f32, 4>, material: u32, skin: u32, flat_normal: u32,
};
struct Material {
    bc: vec4f, em: vec4f, pp: vec4f, ap: vec4f, uvx: array<vec4f, 6>, uvm: array<vec4f, 6>,
};
// Packed layout of the 24 physical floats per material in `du` (gltf_abi.blood).
struct Phys {
    x0: vec4f, x1: vec4f, x2: vec4f,
    s3r: f32, s3g: f32, s3b: f32,
    s4r: f32, s4g: f32, s4b: f32,
    s5r: f32, s5g: f32, s5b: f32,
    pad: f32,
};
fn x3(p: Phys) -> vec3f { return vec3f(p.s3r, p.s3g, p.s3b); }
fn x4(p: Phys) -> vec3f { return vec3f(p.s4r, p.s4g, p.s4b); }
fn x5(p: Phys) -> vec3f { return vec3f(p.s5r, p.s5g, p.s5b); }
override FLAGS: u32 = 0u;
/// 1 in the punctual/cascade lit variants, 0 in the legacy single-shadow path.
override LIT: u32 = 0u;
/// 1 when the SH9 probe grid is bound (`gi.wgsl` spliced into this module).
override GI: u32 = 0u;
const NONE: u32 = 0xffffffffu;
const PI: f32 = 3.141592653589793;
const RECIPROCAL_PI: f32 = 0.3183098861837907;
const EPSILON: f32 = 1e-6;

@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var<storage, read> draws: array<Draw>;
@group(0) @binding(2) var<storage, read> bones: array<mat4x4f>;
@group(0) @binding(3) var<storage, read> materials: array<Material>;
@group(0) @binding(4) var icube: texture_cube<f32>;
@group(0) @binding(5) var blut: texture_2d<f32>;
@group(0) @binding(6) var smap: texture_depth_2d;
@group(0) @binding(7) var env_sampler: sampler;
@group(0) @binding(8) var<storage, read> phys: array<Phys>;
@group(0) @binding(9) var ts: texture_2d<f32>;
@group(0) @binding(10) var<storage, read> light_data: array<vec4f>;
@group(0) @binding(11) var<storage, read> shadow_vp: array<mat4x4f>;
@group(0) @binding(12) var<storage, read> shadow_par: array<vec4f>;
@group(0) @binding(13) var smap_cmp: sampler_comparison;
@group(1) @binding(0) var bmap: texture_2d<f32>;
@group(1) @binding(1) var nmap: texture_2d<f32>;
@group(1) @binding(2) var omap: texture_2d<f32>;
@group(1) @binding(3) var emap: texture_2d<f32>;
@group(1) @binding(4) var amap: texture_2d<f32>;
@group(1) @binding(5) var pmap: texture_2d<f32>;
@group(1) @binding(6) var bsmp: sampler;
@group(1) @binding(7) var nsmp: sampler;
@group(1) @binding(8) var osmp: sampler;
@group(1) @binding(9) var esmp: sampler;
@group(1) @binding(10) var asmp: sampler;
@group(1) @binding(11) var psmp: sampler;

struct In {
    @location(0) position: vec3f,
    @location(1) normal: vec3f,
    @location(2) uv0: vec2f,
    @location(13) uv1: vec2f,
    @location(3) joints: vec4f,
    @location(4) weights: vec4f,
    @location(5) morph0_pos: vec3f,
    @location(6) morph0_nrm: vec3f,
    @location(7) morph1_pos: vec3f,
    @location(8) morph1_nrm: vec3f,
    @location(9) morph2_pos: vec3f,
    @location(10) morph2_nrm: vec3f,
    @location(11) morph3_pos: vec3f,
    @location(12) morph3_nrm: vec3f,
};
struct V {
    @builtin(position) pos: vec4f,
    @location(0) world: vec3f,
    @location(1) normal: vec3f,
    @location(2) uv0: vec2f,
    @location(3) uv1: vec2f,
    @location(4) @interpolate(flat) material: u32,
    @location(5) @interpolate(flat) flat_normal: u32,
};

fn model_of(i: u32, joints: vec4f, weights: vec4f) -> mat4x4f {
    let skin = draws[i].skin;
    if skin == NONE { return draws[i].model; }
    let sk = bones[skin + u32(joints.x)] * weights.x + bones[skin + u32(joints.y)] * weights.y
           + bones[skin + u32(joints.z)] * weights.z + bones[skin + u32(joints.w)] * weights.w;
    return draws[i].model * sk;
}
fn morphed(i: u32, in: In) -> vec3f {
    return in.position + in.morph0_pos * draws[i].morph[0] + in.morph1_pos * draws[i].morph[1]
         + in.morph2_pos * draws[i].morph[2] + in.morph3_pos * draws[i].morph[3];
}

@vertex fn vs(in: In, @builtin(instance_index) i: u32) -> V {
    let n = in.normal + in.morph0_nrm * draws[i].morph[0] + in.morph1_nrm * draws[i].morph[1]
          + in.morph2_nrm * draws[i].morph[2] + in.morph3_nrm * draws[i].morph[3];
    let m = model_of(i, in.joints, in.weights);
    var o: V;
    if draws[i].skin == NONE {
        o.normal = mat3x3f(
            draws[i].n[0], draws[i].n[1], draws[i].n[2],
            draws[i].n[3], draws[i].n[4], draws[i].n[5],
            draws[i].n[6], draws[i].n[7], draws[i].n[8]) * n;
    } else {
        o.normal = mat3x3f(m[0].xyz, m[1].xyz, m[2].xyz) * n;
    }
    let world = m * vec4f(morphed(i, in), 1.0);
    o.world = world.xyz;
    o.uv0 = in.uv0;
    o.uv1 = in.uv1;
    o.material = draws[i].material;
    o.flat_normal = draws[i].flat_normal;
    o.pos = frame.vp * world;
    return o;
}

@vertex fn vs_shadow(in: In, @builtin(instance_index) i: u32) -> @builtin(position) vec4f {
    return frame.lvp * (model_of(i, in.joints, in.weights) * vec4f(morphed(i, in), 1.0));
}

// Instanced GLB draw: the last vertex buffer carries the 64-byte store record
// (3x4 instance matrix in words 0..11, GLB draw index in word 12).
struct InInst {
    @location(0) position: vec3f,
    @location(1) normal: vec3f,
    @location(2) uv0: vec2f,
    @location(13) uv1: vec2f,
    @location(3) joints: vec4f,
    @location(4) weights: vec4f,
    @location(5) morph0_pos: vec3f,
    @location(6) morph0_nrm: vec3f,
    @location(7) morph1_pos: vec3f,
    @location(8) morph1_nrm: vec3f,
    @location(9) morph2_pos: vec3f,
    @location(10) morph2_nrm: vec3f,
    @location(12) inst0: vec4f,
    @location(14) inst1: vec4f,
    @location(15) inst2: vec4f,
    @location(11) rec: vec4f,
};

fn inst_axes(in: InInst) -> array<vec3f, 3> {
    return array<vec3f, 3>(
        in.inst0.xyz,
        vec3f(in.inst0.w, in.inst1.x, in.inst1.y),
        vec3f(in.inst1.z, in.inst1.w, in.inst2.x));
}
fn inst_model(in: InInst, p: vec3f) -> vec3f {
    let a = inst_axes(in);
    return a[0] * p.x + a[1] * p.y + a[2] * p.z + in.inst2.yzw;
}
fn inst_cofactor(in: InInst, n: vec3f) -> vec3f {
    let a = inst_axes(in);
    let det = dot(a[0], cross(a[1], a[2]));
    let cof = mat3x3f(cross(a[1], a[2]), cross(a[2], a[0]), cross(a[0], a[1]));
    return cof * n * select(1.0, -1.0, det < 0.0);
}
fn inst_morph(i: u32, in: InInst) -> vec3f {
    return in.position + in.morph0_pos * draws[i].morph[0] + in.morph1_pos * draws[i].morph[1]
         + in.morph2_pos * draws[i].morph[2];
}
fn inst_morph_nrm(i: u32, in: InInst) -> vec3f {
    return in.normal + in.morph0_nrm * draws[i].morph[0] + in.morph1_nrm * draws[i].morph[1]
         + in.morph2_nrm * draws[i].morph[2];
}

@vertex fn vs_inst(in: InInst) -> V {
    let i = u32(in.rec.x);
    let n = inst_morph_nrm(i, in);
    let m = model_of(i, in.joints, in.weights);
    var o: V;
    if draws[i].skin == NONE {
        o.normal = mat3x3f(
            draws[i].n[0], draws[i].n[1], draws[i].n[2],
            draws[i].n[3], draws[i].n[4], draws[i].n[5],
            draws[i].n[6], draws[i].n[7], draws[i].n[8]) * n;
    } else {
        o.normal = mat3x3f(m[0].xyz, m[1].xyz, m[2].xyz) * n;
    }
    let world = inst_model(in, (m * vec4f(inst_morph(i, in), 1.0)).xyz);
    o.world = world;
    o.normal = inst_cofactor(in, o.normal);
    o.uv0 = in.uv0;
    o.uv1 = in.uv1;
    o.material = draws[i].material;
    o.flat_normal = draws[i].flat_normal;
    o.pos = frame.vp * vec4f(world, 1.0);
    return o;
}

@vertex fn vs_inst_shadow(in: InInst) -> @builtin(position) vec4f {
    let i = u32(in.rec.x);
    let m = model_of(i, in.joints, in.weights);
    return frame.lvp * vec4f(inst_model(in, (m * vec4f(inst_morph(i, in), 1.0)).xyz), 1.0);
}

// Lit shadow passes use the GL view-projection matrix from a dynamic uniform
// slot; its clip z is [-1,1], while WebGPU stores [0,1] in the depth texture.
fn gl_to_wgpu_depth(p: vec4f) -> vec4f {
    return vec4f(p.x, p.y, 0.5 * p.z + 0.5 * p.w, p.w);
}
@vertex fn vs_shadow_lit(in: In, @builtin(instance_index) i: u32) -> @builtin(position) vec4f {
    return gl_to_wgpu_depth(frame.lvp * (model_of(i, in.joints, in.weights)
        * vec4f(morphed(i, in), 1.0)));
}
@vertex fn vs_inst_shadow_lit(in: InInst) -> @builtin(position) vec4f {
    let i = u32(in.rec.x);
    let m = model_of(i, in.joints, in.weights);
    return gl_to_wgpu_depth(frame.lvp * vec4f(
        inst_model(in, (m * vec4f(inst_morph(i, in), 1.0)).xyz), 1.0));
}

fn srgb(c: vec3f) -> vec3f {
    return select(1.055 * pow(max(c, vec3f(0.0)), vec3f(0.4166666667)) - 0.055,
                  c * 12.92, c <= vec3f(0.0031308));
}
fn f_schlick(f0: vec3f, f90: f32, dot_vh: f32) -> vec3f {
    let fresnel = exp2((-5.55473 * dot_vh - 6.98316) * dot_vh);
    return f0 * (1.0 - fresnel) + vec3f(f90 * fresnel);
}
fn v_ggx(alpha: f32, dot_nl: f32, dot_nv: f32) -> f32 {
    let a2 = alpha * alpha;
    let gv = dot_nl * sqrt(a2 + (1.0 - a2) * dot_nv * dot_nv);
    let gl = dot_nv * sqrt(a2 + (1.0 - a2) * dot_nl * dot_nl);
    return 0.5 / max(gv + gl, EPSILON);
}
fn d_ggx(alpha: f32, dot_nh: f32) -> f32 {
    let a2 = alpha * alpha;
    let denom = dot_nh * dot_nh * (a2 - 1.0) + 1.0;
    return RECIPROCAL_PI * a2 / max(denom * denom, 1e-12);
}
fn brdf_ggx(l: vec3f, v: vec3f, n: vec3f, f0: vec3f, f90: f32, rough: f32,
            irid_fresnel: vec3f, irid: f32) -> vec3f {
    let alpha = rough * rough;
    let h = normalize(l + v);
    let dot_nl = clamp(dot(n, l), 0.0, 1.0);
    let dot_nv = clamp(dot(n, v), 0.0, 1.0);
    let dot_nh = clamp(dot(n, h), 0.0, 1.0);
    let dot_vh = clamp(dot(v, h), 0.0, 1.0);
    var f = f_schlick(f0, f90, dot_vh);
    if (FLAGS & 16384u) != 0u { f = mix(f, irid_fresnel, irid); }
    return f * (v_ggx(alpha, dot_nl, dot_nv) * d_ggx(alpha, dot_nh));
}
fn irid_sensitivity(opd: f32, shift: vec3f) -> vec3f {
    let phase = 2.0 * PI * opd * 1.0e-9;
    let val = vec3f(5.4856e-13, 4.4201e-13, 5.2481e-13);
    let pos = vec3f(1.6810e+06, 1.7953e+06, 2.2084e+06);
    let vr = vec3f(4.3278e+09, 9.3046e+09, 6.6121e+09);
    var xyz = val * sqrt(2.0 * PI * vr) * cos(pos * phase + shift) * exp(-phase * phase * vr);
    xyz.x += 9.7470e-14 * sqrt(2.0 * PI * 4.5282e+09)
           * cos(2.2399e+06 * phase + shift.x) * exp(-4.5282e+09 * phase * phase);
    xyz /= 1.0685e-7;
    let xyz_to_rec709 = mat3x3f(
        vec3f(3.2404542, -0.9692660, 0.0556434),
        vec3f(-1.5371385, 1.8760108, -0.2040259),
        vec3f(-0.4985314, 0.0415560, 1.0572252));
    return xyz_to_rec709 * xyz;
}
fn irid_schlick_to_f0(f: vec3f, dotVH: f32) -> vec3f {
    let x5 = pow(clamp(1.0 - dotVH, 0.0, 1.0), 5.0);
    return (f - vec3f(x5)) / (1.0 - x5);
}
fn eval_iridescence(outsideIOR: f32, eta2: f32, cosTheta1: f32,
                    thickness: f32, baseF0: vec3f) -> vec3f {
    let iridIOR = mix(outsideIOR, eta2, smoothstep(0.0, 0.03, thickness));
    let sin2 = (outsideIOR / iridIOR) * (outsideIOR / iridIOR) * (1.0 - cosTheta1 * cosTheta1);
    let cos2sq = 1.0 - sin2;
    if (cos2sq < 0.0) { return vec3f(1.0); }
    let cosTheta2 = sqrt(cos2sq);
    let R0 = pow((iridIOR - outsideIOR) / (iridIOR + outsideIOR), 2.0);
    let R12 = f_schlick(vec3f(R0), 1.0, cosTheta1).x;
    let T121 = 1.0 - R12;
    let phi21 = PI;
    let root = sqrt(clamp(baseF0, vec3f(0.0), vec3f(0.9999)));
    let baseIOR = (vec3f(1.0) + root) / (vec3f(1.0) - root);
    let R1 = pow((baseIOR - vec3f(iridIOR)) / (baseIOR + vec3f(iridIOR)), vec3f(2.0));
    let R23 = f_schlick(R1, 1.0, cosTheta2);
    var phi23 = vec3f(0.0);
    if (baseIOR.x < iridIOR) { phi23.x = PI; }
    if (baseIOR.y < iridIOR) { phi23.y = PI; }
    if (baseIOR.z < iridIOR) { phi23.z = PI; }
    let OPD = 2.0 * iridIOR * thickness * cosTheta2;
    let phi = vec3f(phi21) + phi23;
    let R123 = clamp(R12 * R23, vec3f(1e-5), vec3f(0.9999));
    let r123 = sqrt(R123);
    let Rs = T121 * T121 * R23 / (vec3f(1.0) - R123);
    let I0 = vec3f(R12) + Rs;
    var Cm = Rs - vec3f(T121);
    var I = I0;
    for (var m = 1; m <= 2; m++) {
        Cm *= r123;
        I += Cm * 2.0 * irid_sensitivity(f32(m) * OPD, f32(m) * phi);
    }
    return max(I, vec3f(0.0));
}
fn irid_multiscattering(fab: vec2f, specColor: vec3f, f90: f32,
                        iridF0: vec3f, irid: f32) -> Scatter {
    let fr = mix(specColor, iridF0, irid);
    let fss = fr * fab.x + vec3f(f90 * fab.y);
    let ess = fab.x + fab.y;
    let ems = 1.0 - ess;
    let favg = fr + (vec3f(1.0) - fr) * 0.047619;
    let fms = fss * favg / max(vec3f(1.0) - ems * favg, vec3f(1e-6));
    return Scatter(fss, fms * ems);
}
struct Scatter { single: vec3f, multi: vec3f };
fn multiscattering(fab: vec2f, spec: vec3f, f90: f32) -> Scatter {
    let fss = spec * fab.x + vec3f(f90 * fab.y);
    let ems = 1.0 - (fab.x + fab.y);
    let favg = spec + (vec3f(1.0) - spec) * 0.047619;
    let fms = fss * favg / max(vec3f(1.0) - ems * favg, vec3f(1e-6));
    return Scatter(fss, fms * ems);
}
fn specular_occlusion(dot_nv: f32, ao: f32, rough: f32) -> f32 {
    return clamp(pow(dot_nv + ao, exp2(-16.0 * rough - 1.0)) - 1.0 + ao, 0.0, 1.0);
}
fn multi_bounce(visibility: f32, albedo: vec3f) -> vec3f {
    let a = 2.0404 * albedo - 0.3324;
    let b = -4.7951 * albedo + 0.6417;
    let c = 2.7552 * albedo + 0.6903;
    return max(vec3f(visibility), ((visibility * a + b) * visibility + c) * visibility);
}
fn ext_physical() -> bool { return (FLAGS & 0x1F000u) != 0u; }
/// Student-t prefiltered hemispherical radiance of three.js r188 / web_pbr.blood.
fn indirect_light_radiance(lookupVec: vec3f, lookupNormal: vec3f, rough: f32) -> vec3f {
    let alpha = rough * rough;
    let t = 2.0 * alpha / (1.0 + alpha);
    let radianceVec = normalize(mix(lookupVec, lookupNormal, pow(rough, 4.0)));
    let dotRL = radianceVec.y;
    let pixelHalfWidth = 0.5 * length(vec2f(dpdx(dotRL), -dpdy(dotRL)));
    let lobeWidth2 = t * t * (1.0 - dotRL * dotRL);
    let upper = sqrt(pow(dotRL + pixelHalfWidth, 2.0) + lobeWidth2);
    let lower = sqrt(pow(dotRL - pixelHalfWidth, 2.0) + lobeWidth2);
    let w = clamp(dotRL / max(upper + lower, 2e-4) + 0.5, 0.0, 1.0);
    return mix(frame.amb.xyz * 0.45, frame.amb.xyz * 1.25, w);
}
fn env_brdf(f0: vec3f, f90: f32, dotNV: f32, rough: f32) -> vec3f {
    let fab = textureSampleLevel(blut, env_sampler, vec2f(dotNV, rough), 0.0).rg;
    return f0 * fab.x + vec3f(f90 * fab.y);
}
fn d_charlie(rough: f32, dotNH: f32) -> f32 {
    let alpha = rough * rough;
    let invAlpha = 1.0 / alpha;
    let sin2h = max(1.0 - dotNH * dotNH, 0.0078125);
    return (2.0 + invAlpha) * pow(sin2h, invAlpha * 0.5) / (2.0 * PI);
}
fn brdf_sheen(l: vec3f, v: vec3f, n: vec3f, sheenColor: vec3f, sheenRough: f32) -> vec3f {
    let h = normalize(l + v);
    let dotNL = clamp(dot(n, l), 0.0, 1.0);
    let dotNV = clamp(dot(n, v), 0.0, 1.0);
    let dotNH = clamp(dot(n, h), 0.0, 1.0);
    return sheenColor * (d_charlie(sheenRough, dotNH)
        * clamp(1.0 / (4.0 * (dotNL + dotNV - dotNL * dotNV)), 0.0, 1.0));
}
fn ibl_sheen_brdf(n: vec3f, v: vec3f, rough: f32) -> f32 {
    let dotNV = clamp(dot(n, v), 0.0, 1.0);
    let r2 = rough * rough;
    let rInv = 1.0 / (rough + 0.1);
    let a = -1.9362 + 1.0678 * rough + 0.4573 * r2 - 0.8469 * rInv;
    let b = -0.6014 + 0.5538 * rough - 0.4670 * r2 - 0.1255 * rInv;
    return clamp(exp(a * dotNV + b), 0.0, 1.0);
}
fn brdf_ggx_clearcoat(l: vec3f, v: vec3f, n: vec3f, rough: f32) -> vec3f {
    let alpha = rough * rough;
    let h = normalize(l + v);
    let dotNL = clamp(dot(n, l), 0.0, 1.0);
    let dotNV = clamp(dot(n, v), 0.0, 1.0);
    let dotNH = clamp(dot(n, h), 0.0, 1.0);
    let dotVH = clamp(dot(v, h), 0.0, 1.0);
    let f = f_schlick(vec3f(0.04), 1.0, dotVH);
    return f * (v_ggx(alpha, dotNL, dotNV) * d_ggx(alpha, dotNH));
}
fn interleaved_gradient_noise(p: vec2f) -> f32 {
    return fract(52.9829189 * fract(dot(p, vec2f(0.06711056, 0.00583715))));
}
fn vogel_disk_sample(i: i32, phi: f32) -> vec2f {
    let r = sqrt((f32(i) + 0.5) / 5.0);
    let theta = f32(i) * 2.399963229728653 + phi;
    return vec2f(cos(theta), -sin(theta)) * r;
}
fn shadow(world: vec3f, n: vec3f, l: vec3f, frag: vec2f) -> f32 {
    if frame.spar.w < 0.5 { return 1.0; }
    let sp = frame.lvp * vec4f(world, 1.0);
    let ndc = sp.xyz / sp.w;
    let uv = vec2f(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);
    if uv.x <= 0.0 || uv.x >= 1.0 || uv.y <= 0.0 || uv.y >= 1.0 || ndc.z > 1.0 { return 1.0; }
    let ndl = max(dot(n, l), 0.0);
    let bias = 2.0 * max(frame.spar.x * (1.0 - ndl), frame.spar.x * 0.25);
    let radius = frame.spar.y / vec2f(textureDimensions(smap));
    let phi = interleaved_gradient_noise(frag) * 6.28318530718;
    let reference = ndc.z - bias;
    var sum = 0.0;
    for (var i = 0; i < 5; i++) {
        sum += textureSampleCompareLevel(smap, smap_cmp,
            uv + vogel_disk_sample(i, phi) * radius, reference);
    }
    return sum * 0.2;
}
// ---- Punctual / cascade lighting and shadow atlas (LIT = 1) ----
// Port of GLSL_WEB_LIGHTS_DECL and the punctual body of GLSL_WEB_PBR_PUNCT_FS.
// Shadow matrices come in GL clip convention (z in [-1,1]) and the WebGPU depth
// of the shadow pass stores 0.5*z + 0.5; atlas rows are vertically flipped.

fn lit_pow4(x: f32) -> f32 { let y = x * x; return y * y; }
fn lit_tap(at: vec2i, hi: vec2i, reference: f32) -> f32 {
    return select(0.0, 1.0, reference <= textureLoad(smap, clamp(at, vec2i(0), hi), 0));
}
fn lit_shadow_pcf(sp: vec4f, origin: vec2f, scale: f32, bias: f32) -> f32 {
    let sc = sp.xyz / sp.w;
    if abs(sc.x) > 1.0 || abs(sc.y) > 1.0 || sc.z < 0.0 || sc.z > 1.0 { return 1.0; }
    let size = vec2f(textureDimensions(smap));
    let p = vec2f((origin.x + (sc.x * 0.5 + 0.5) * scale) * size.x,
                  (1.0 - origin.y - scale + (0.5 - sc.y * 0.5) * scale) * size.y);
    let off = vec2f(scale * max(shadow_par[0].y, 1.0));
    let reference = sc.z * 0.5 + 0.5 - bias;
    let hi = vec2i(size) - vec2i(1);
    // A full 512 slot at the default radius reads the four texels around p.
    // Point faces are smaller: a texel-wide footprint would cross faces.
    let linear = off.x == 0.5;
    let lo = select(p - off, p - vec2f(0.5), linear);
    let up = select(p + off, p + vec2f(0.5), linear);
    let s00 = lit_tap(vec2i(lo), hi, reference);
    let s10 = lit_tap(vec2i(vec2f(up.x, lo.y)), hi, reference);
    let s01 = lit_tap(vec2i(vec2f(lo.x, up.y)), hi, reference);
    let s11 = lit_tap(vec2i(up), hi, reference);
    // Bilinear comparison, as in the GL shader.
    if linear {
        let w = fract(lo);
        return mix(mix(s00, s10, w.x), mix(s01, s11, w.x), w.y);
    }
    let corners = s00 + s10 + s01 + s11;
    if off.x < 0.5 && (corners == 0.0 || corners == 4.0) { return corners * 0.25; }
    return (corners + lit_tap(vec2i(p), hi, reference)
        + lit_tap(vec2i(p - vec2f(off.x, 0.0)), hi, reference)
        + lit_tap(vec2i(p + vec2f(off.x, 0.0)), hi, reference)
        + lit_tap(vec2i(p - vec2f(0.0, off.y)), hi, reference)
        + lit_tap(vec2i(p + vec2f(0.0, off.y)), hi, reference)) / 9.0;
}
fn lit_cascade_sample(world: vec3f, c: i32) -> f32 {
    return lit_shadow_pcf(shadow_vp[c] * vec4f(world, 1.0), vec2f(f32(c) * 0.5, 0.0),
        0.5, shadow_par[0].x);
}
fn lit_get_shadow(world: vec3f) -> f32 {
    if shadow_par[1].z < 0.5 || shadow_par[0].w < 0.5 { return 1.0; }
    let depth = dot(world - frame.cp.xyz, shadow_par[4].xyz) / shadow_par[4].w;
    if shadow_par[1].z < 1.5 { return lit_cascade_sample(world, 0); }
    let split = shadow_par[1].x;
    let margin = max(0.25 * split * split, 0.005);
    let fade = smoothstep(split - margin * 0.5, split + margin * 0.5, depth);
    var s0 = 0.0;
    var s1 = 0.0;
    if fade < 1.0 { s0 = lit_cascade_sample(world, 0); }
    if fade > 0.0 { s1 = lit_cascade_sample(world, 1); }
    return clamp((mix(s0, s1, fade) - 0.03) * 1.03, 0.0, 1.0);
}
// Set when a punctual light casts shadows; the lookup costs registers even
// on lights that skip it.
override PSHADOW: u32 = 1u;
fn lit_punctual_shadow(world: vec3f, light_pos: vec3f, kind: f32, slot: f32) -> f32 {
    if kind < 0.5 { return 1.0; }
    if kind < 1.5 {
        if shadow_par[2].w < 0.5 { return 1.0; }
        let s = i32(slot + 0.5);
        if s < 0 || s > 3 { return 1.0; }
        let us = u32(s);
        let scale = max(shadow_par[2].y, 0.25);
        let origin = select(vec2f(f32(us & 1u) * 0.25, 0.5 + f32(us >> 1u) * 0.25),
            vec2f(0.0, 0.5), scale > 0.375);
        return lit_shadow_pcf(shadow_vp[2u + us] * vec4f(world, 1.0),
            origin, scale, shadow_par[2].x);
    }
    if shadow_par[3].w < 0.5 { return 1.0; }
    let d = world - light_pos;
    let ad = abs(d);
    var face = 0;
    if ad.x >= ad.y && ad.x >= ad.z { face = select(1, 0, d.x >= 0.0); }
    else if ad.y >= ad.x && ad.y >= ad.z { face = select(3, 2, d.y >= 0.0); }
    else { face = select(5, 4, d.z >= 0.0); }
    let origin = vec2f(0.5 + f32(face % 3) * (170.0 / 1024.0),
                      0.5 + f32(face / 3) * (170.0 / 1024.0));
    return lit_shadow_pcf(shadow_vp[6 + face] * vec4f(world, 1.0),
        origin, 170.0 / 1024.0, shadow_par[3].x);
}
struct LitAccum { specular: vec3f, diffuse: vec3f };
fn lit_one(world: vec3f, geometric: vec3f, view: vec3f, diffuse_contribution: vec3f,
           specular: vec3f, specular_blended: vec3f, f90: f32, rough: f32, dot_nv: f32,
           compensation: vec3f, a2: f32, kv: f32, li: u32) -> LitAccum {
    let lp = light_data[li];
    let lc4 = light_data[256u + li];
    let lv = lp.xyz - world;
    let d2 = dot(lv, lv);
    if lp.w > 0.0 && d2 >= lp.w * lp.w { return LitAccum(vec3f(0.0), vec3f(0.0)); }
    let ld4 = light_data[512u + li];
    let cone = light_data[768u + li];
    let dist = sqrt(d2);
    let l = lv / max(dist, 1e-6);
    let nl = clamp(dot(geometric, l), 0.0, 1.0);
    // Decay 2 (the physical default) is d2 itself: no pow per light.
    var att = 1.0 / max(d2, 0.01);
    if ld4.w != 2.0 { att = 1.0 / max(pow(dist, ld4.w), 0.01); }
    if lp.w > 0.0 {
        let wnd = clamp(1.0 - lit_pow4(dist / lp.w), 0.0, 1.0);
        att *= wnd * wnd;
    }
    if lc4.w > 0.5 {
        att *= smoothstep(cone.x, cone.y, dot(l, normalize(ld4.xyz)));
    }
    var irr = nl * lc4.rgb * att;
    if all(irr == vec3f(0.0)) { return LitAccum(vec3f(0.0), vec3f(0.0)); }
    if PSHADOW != 0u { irr *= lit_punctual_shadow(world, lp.xyz, cone.z, cone.w); }
    if all(irr == vec3f(0.0)) { return LitAccum(vec3f(0.0), vec3f(0.0)); }
    let h = normalize(l + view);
    let dot_nh = clamp(dot(geometric, h), 0.0, 1.0);
    let dot_vh = clamp(dot(view, h), 0.0, 1.0);
    let fresnel = exp2((-5.55473 * dot_vh - 6.98316) * dot_vh);
    let smith = 0.5 / max(nl * kv + dot_nv * sqrt(a2 + (1.0 - a2) * nl * nl), EPSILON);
    let denom = dot_nh * dot_nh * (a2 - 1.0) + 1.0;
    let ggx = RECIPROCAL_PI * a2 / max(denom * denom, 1e-12);
    let f_blended = specular_blended * (1.0 - fresnel) + vec3f(f90 * fresnel);
    let f_base = specular * (1.0 - fresnel) + vec3f(f90 * fresnel);
    return LitAccum(irr * f_blended * (smith * ggx) * compensation,
                    irr * (diffuse_contribution * RECIPROCAL_PI) * (1.0 - f_base));
}
fn lit_all(world: vec3f, geometric: vec3f, view: vec3f, frag: vec2f,
           diffuse_contribution: vec3f, specular: vec3f, specular_blended: vec3f,
           f90: f32, rough: f32, dot_nv: f32, compensation: vec3f) -> LitAccum {
    var total = LitAccum(vec3f(0.0), vec3f(0.0));
    let count = u32(frame.tpar.w + 0.5);
    if count == 0u { return total; }
    let a2 = pow(rough, 4.0);
    let kv = sqrt(a2 + (1.0 - a2) * dot_nv * dot_nv);
    if frame.tpar.z > 0.5 {
        // Tile masks built in Blood with a GL bottom-left origin.
        let gl_frag = vec2f(frag.x, frame.screen.y - frag.y);
        let tile = vec2i(floor(gl_frag / frame.tpar.z));
        let tid = u32(clamp(tile.y, 0, i32(frame.tpar.y) - 1)) * u32(frame.tpar.x)
                + u32(clamp(tile.x, 0, i32(frame.tpar.x) - 1));
        let row = 4u + tid / 64u;
        let base = (tid % 64u) * 4u;
        let words = (count + 23u) / 24u;
        for (var w = 0u; w < words; w++) {
            var bits = u32(i32(light_data[row * 256u + base + w / 4u][w & 3u]));
            loop {
                if bits == 0u { break; }
                let low = bits & (~bits + 1u);
                bits ^= low;
                let li = w * 24u + (31u - countLeadingZeros(low));
                let one = lit_one(world, geometric, view, diffuse_contribution, specular,
                    specular_blended, f90, rough, dot_nv, compensation, a2, kv, li);
                total.specular += one.specular;
                total.diffuse += one.diffuse;
            }
        }
    } else {
        for (var li = 0u; li < count; li++) {
            let one = lit_one(world, geometric, view, diffuse_contribution, specular,
                specular_blended, f90, rough, dot_nv, compensation, a2, kv, li);
            total.specular += one.specular;
            total.diffuse += one.diffuse;
        }
    }
    return total;
}
fn sample_trans(uv_gl: vec2f) -> vec3f {
    return textureSampleLevel(ts, env_sampler, vec2f(uv_gl.x, 1.0 - uv_gl.y), 0.0).rgb;
}
fn slot_uv(mat: u32, slot: u32, uv0: vec2f, uv1: vec2f) -> vec2f {
    if (FLAGS & 1024u) != 0u { return uv0; }
    let meta_ = materials[mat].uvm[slot];
    let uv = select(uv0, uv1, meta_.y > 0.5);
    let xf = materials[mat].uvx[slot];
    let c = meta_.z;
    let s = meta_.w;
    return vec2f(xf.z * c * uv.x + xf.z * s * uv.y + xf.x, -xf.w * s * uv.x + xf.w * c * uv.y + xf.y);
}

@fragment fn fs(i: V, @builtin(front_facing) front: bool) -> @location(0) vec4f {
    let m = i.material;
    // Screen-space derivatives of the position, with GL's upward y.
    let pos_dx = dpdx(i.world);
    let pos_dy = -dpdy(i.world);
    var diffuse = materials[m].bc;
    if (FLAGS & 1u) != 0u { diffuse *= textureSample(bmap, bsmp, slot_uv(m, 0u, i.uv0, i.uv1)); }
    var alpha = diffuse.a;
    if (FLAGS & 32u) != 0u { alpha *= textureSample(pmap, psmp, slot_uv(m, 5u, i.uv0, i.uv1)).a; }
    if (FLAGS & 64u) != 0u { if alpha < materials[m].ap.x { discard; } }
    if (FLAGS & 128u) != 0u { alpha = 1.0; }
    if (FLAGS & 256u) != 0u {
        if (FLAGS & 2048u) != 0u { return vec4f(max(diffuse.rgb, vec3f(0.0)), alpha); }
        return vec4f(srgb(clamp(diffuse.rgb, vec3f(0.0), vec3f(1.0))), alpha);
    }
    let face = select(-1.0, 1.0, front);
    var normal = normalize(i.normal);
    if i.flat_normal != 0u {
        normal = normalize(cross(pos_dx, pos_dy));
    } else if (FLAGS & 512u) != 0u {
        normal *= face;
    }
    let geometric = normal;
    let pp = materials[m].pp;
    if (FLAGS & 2u) != 0u {
        let nuv = slot_uv(m, 1u, i.uv0, i.uv1);
        let st0 = dpdx(nuv);
        let st1 = -dpdy(nuv);
        let q1perp = cross(pos_dy, normal);
        let q0perp = cross(normal, pos_dx);
        var t = q1perp * st0.x + q0perp * st1.x;
        var b = q1perp * st0.y + q0perp * st1.y;
        let det = max(dot(t, t), dot(b, b));
        let scale = select(inverseSqrt(det), 0.0, det == 0.0);
        t *= scale;
        b *= scale;
        if (FLAGS & 512u) != 0u {
            t *= face;
            b *= face;
        }
        var map_n = textureSample(nmap, nsmp, nuv).xyz * 2.0 - 1.0;
        map_n = vec3f(map_n.xy * vec2f(pp.z, -pp.z), map_n.z);
        normal = normalize(mat3x3f(t, b, normal) * map_n);
    }
    var orm = vec3f(1.0);
    if (FLAGS & 4u) != 0u { orm = textureSample(omap, osmp, slot_uv(m, 2u, i.uv0, i.uv1)).rgb; }
    let roughness = orm.g * pp.y;
    let metalness = orm.b * pp.x;
    let dxy = max(abs(dpdx(geometric)), abs(dpdy(geometric)));
    let geometry_roughness = max(max(dxy.x, dxy.y), dxy.z);
    let rough = min(max(roughness, 0.045) + geometry_roughness, 1.0);
    let p = phys[m];
    let diffuse_contribution = diffuse.rgb * (1.0 - metalness);
    var specular = vec3f(0.04);
    var specular_blended = mix(specular, diffuse.rgb, metalness);
    var f90 = 1.0;
    if (FLAGS & 65536u) != 0u {
        let f0_ior = (p.x0.w - 1.0) / (p.x0.w + 1.0);
        specular = min(vec3f(f0_ior * f0_ior) * x3(p), vec3f(1.0)) * p.x2.w;
        specular_blended = mix(specular, diffuse.rgb, metalness);
        f90 = mix(p.x2.w, 1.0, metalness);
    }
    var emissive = materials[m].em.rgb;
    if (FLAGS & 8u) != 0u { emissive *= textureSample(emap, esmp, slot_uv(m, 3u, i.uv0, i.uv1)).rgb; }
    var ao_texel = 1.0;
    if (FLAGS & 16u) != 0u { ao_texel = textureSample(amap, asmp, slot_uv(m, 4u, i.uv0, i.uv1)).r; }
    let view = normalize(frame.cp.xyz - i.world);
    let dot_nv = clamp(dot(normal, view), 0.0, 1.0);
    let dfg = textureSampleLevel(blut, env_sampler, vec2f(dot_nv, rough), 0.0).rg;
    let ess = dfg.x + dfg.y;
    let compensation = 1.0 + specular_blended * (1.0 / max(ess, 1e-4) - 1.0);
    let l = normalize(frame.ld.xyz);
    let dot_nl = clamp(dot(normal, l), 0.0, 1.0);
    var dir_shadow = shadow(i.world, normal, l,
        vec2f(i.pos.x, frame.screen.y - i.pos.y));
    if LIT != 0u { dir_shadow = lit_get_shadow(i.world); }
    let irradiance_direct = dot_nl * frame.lc.xyz * dir_shadow;
    var irid_fresnel = vec3f(0.0);
    var irid_f0_d = vec3f(0.0);
    var irid_f0_m = vec3f(0.0);
    var irid = 0.0;
    if (FLAGS & 16384u) != 0u {
        irid = select(0.0, clamp(p.x1.x, 0.0, 1.0), p.x2.x > 0.0);
        if (irid > 0.0) {
            let iridD = eval_iridescence(1.0, p.x1.w, dot_nv, p.x2.x, specular);
            let iridM = eval_iridescence(1.0, p.x1.w, dot_nv, p.x2.x, diffuse.rgb);
            irid_fresnel = mix(iridD, iridM, metalness);
            irid_f0_d = irid_schlick_to_f0(iridD, dot_nv);
            irid_f0_m = irid_schlick_to_f0(iridM, dot_nv);
        }
    }
    var direct_specular = irradiance_direct
        * brdf_ggx(l, view, normal, specular_blended, f90, rough, irid_fresnel, irid)
        * compensation;
    let half_dir = normalize(l + view);
    let dot_vh = clamp(dot(view, half_dir), 0.0, 1.0);
    let fresnel = f_schlick(specular, f90, dot_vh);
    var direct_diffuse = irradiance_direct * (diffuse_contribution * RECIPROCAL_PI) * (1.0 - fresnel);
    if LIT != 0u {
        let punctual = lit_all(i.world, normal, view, i.pos.xy, diffuse_contribution,
            specular, specular_blended, f90, rough, dot_nv, compensation);
        direct_specular += punctual.specular;
        direct_diffuse += punctual.diffuse;
    }
    var reflected = reflect(-view, normal);
    reflected = normalize(mix(reflected, normal, pow(rough, 4.0)));
    var irradiance: vec3f;
    var radiance: vec3f;
    if frame.ipar.x > 0.5 {
        let max_lod = frame.ipar.z;
        let env_diffuse = textureSampleLevel(icube, env_sampler, normal, max_lod).rgb;
        irradiance = PI * env_diffuse * frame.ipar.y;
        let lod = max_lod * rough * (2.0 - rough);
        radiance = textureSampleLevel(icube, env_sampler, reflected, lod).rgb * frame.ipar.y;
    } else {
        let sky = frame.amb.xyz * 1.25;
        let ground = frame.amb.xyz * 0.45;
        irradiance = mix(ground, sky, normal.y * 0.5 + 0.5) * PI;
        if ext_physical() {
            radiance = indirect_light_radiance(reflected, normal, rough);
        } else {
            radiance = mix(ground, sky, reflected.y * 0.5 + 0.5);
        }
    }
    if GI != 0u {
        let giIrr = c3d_probe_irradiance(i.world, geometric);
        if giIrr.x >= 0.0 { irradiance = giIrr; }
    }
    var sd: Scatter;
    var sm: Scatter;
    if (FLAGS & 16384u) != 0u {
        sd = irid_multiscattering(dfg, specular, f90, irid_f0_d, irid);
        sm = irid_multiscattering(dfg, diffuse.rgb, f90, irid_f0_m, irid);
    } else {
        sd = multiscattering(dfg, specular, f90);
        sm = multiscattering(dfg, diffuse.rgb, f90);
    }
    let single = mix(sd.single, sm.single, metalness);
    let multi = mix(sd.multi, sm.multi, metalness);
    var indirect_diffuse = irradiance * (diffuse_contribution * RECIPROCAL_PI) * (1.0 - single - multi);
    var indirect_specular = radiance * (single + multi);
    if (FLAGS & 16u) != 0u {
        let occlusion = (ao_texel - 1.0) * pp.w + 1.0;
        indirect_diffuse *= multi_bounce(occlusion, diffuse_contribution);
        indirect_specular *= multi_bounce(specular_occlusion(dot_nv, occlusion, rough), specular_blended);
    }
    var total_diffuse = direct_diffuse + indirect_diffuse;
    if (FLAGS & 8192u) != 0u {
        if p.x0.z > 0.0 {
            let refrDir = refract(-view, normal, 1.0 / max(p.x0.w, 1.0001));
            let thick = max(p.x2.y, 0.0);
            let ray = normalize(refrDir) * thick;
            let ndc = frame.vp * vec4f(i.world + ray, 1.0);
            let uvT = ndc.xy / max(abs(ndc.w), 1e-4) * 0.5 + 0.5;
            let bg = sample_trans(uvT);
            var att = vec3f(1.0);
            if p.x2.z > 0.0 && thick > 0.0 {
                att = exp(-(-log(max(x5(p), vec3f(1e-4))) / p.x2.z) * length(ray));
            }
            let Fenv = specular * dfg.x + vec3f(f90 * dfg.y);
            let transmitted = (vec3f(1.0) - Fenv) * diffuse.rgb * att * bg;
            total_diffuse = mix(total_diffuse, transmitted, p.x0.z);
        }
    }
    var outgoing = total_diffuse + direct_specular + indirect_specular + emissive;
    if (FLAGS & 32768u) != 0u {
        let sheenRough = clamp(p.x1.y, 0.0001, 1.0);
        let sheenAlbV = ibl_sheen_brdf(geometric, view, sheenRough);
        let sheenAlbL = ibl_sheen_brdf(geometric, l, sheenRough);
        outgoing += p.x1.x * x4(p) * (dot_nl * frame.lc.xyz * dir_shadow
            * brdf_sheen(l, view, geometric, vec3f(1.0), sheenRough)
            + irradiance * sheenAlbV * RECIPROCAL_PI);
        outgoing *= 1.0 - max(x4(p).x, max(x4(p).y, x4(p).z))
            * max(sheenAlbV, sheenAlbL);
    }
    if (FLAGS & 4096u) != 0u {
        let ccRough = min(max(p.x0.y, 0.045) + geometry_roughness, 1.0);
        let dotNLcc = clamp(dot(geometric, l), 0.0, 1.0);
        let dotNVcc = clamp(dot(geometric, view), 0.0, 1.0);
        let ccDirect = dotNLcc * frame.lc.xyz * dir_shadow
            * brdf_ggx_clearcoat(l, view, geometric, ccRough);
        var ccRadiance: vec3f;
        if frame.ipar.x > 0.5 {
            let rv = normalize(mix(reflect(-view, geometric), geometric, pow(ccRough, 4.0)));
            ccRadiance = textureSampleLevel(icube, env_sampler, rv,
                frame.ipar.z * ccRough * (2.0 - ccRough)).rgb * frame.ipar.y;
        } else if ext_physical() {
            ccRadiance = indirect_light_radiance(reflect(-view, geometric), geometric, ccRough);
        } else {
            let rv = normalize(mix(reflect(-view, geometric), geometric, pow(ccRough, 4.0)));
            ccRadiance = mix(frame.amb.xyz * 0.45, frame.amb.xyz * 1.25, rv.y * 0.5 + 0.5);
        }
        let Fcc = f_schlick(vec3f(0.04), 1.0, dotNVcc);
        let ccSpec = ccDirect + ccRadiance * env_brdf(vec3f(0.04), 1.0, dotNVcc, ccRough);
        outgoing = outgoing * (vec3f(1.0) - p.x0.x * Fcc) + ccSpec * p.x0.x;
    }
    if (FLAGS & 2048u) != 0u { return vec4f(max(outgoing, vec3f(0.0)), alpha); }
    return vec4f(srgb(clamp(outgoing, vec3f(0.0), vec3f(1.0))), alpha);
}

/// View-space normal pre-pass for SSAO/SSR (`GLSL_WEB_POST_NORMAL_FS`):
/// RGB = n * 0.5 + 0.5, A = per-material roughness.
@fragment fn fs_normal(i: V, @builtin(front_facing) front: bool) -> @location(0) vec4f {
    let flat = normalize(cross(dpdx(i.world), -dpdy(i.world)));
    var n = normalize(i.normal);
    if i.flat_normal != 0u {
        n = flat;
    }
    let vn = normalize(mat3x3f(frame.view[0].xyz, frame.view[1].xyz, frame.view[2].xyz) * n);
    let rough = clamp(materials[i.material].pp.y, 0.0, 1.0);
    if !front { return vec4f(-vn * 0.5 + 0.5, rough); }
    return vec4f(vn * 0.5 + 0.5, rough);
}

/// Placeholder replaced by gi.wgsl when probe GI is enabled.
fn c3d_probe_irradiance(_wp: vec3f, _n: vec3f) -> vec3f { return vec3f(-1.0); }
