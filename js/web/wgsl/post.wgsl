// Post-processing shaders of the WebGPU web runtime, translated from the GLSL
// sources in `pkg/cherry3d/host.web/gl/post.blood` so both backends evaluate the
// same formulas in the same order. All sampling is expressed in GL's
// bottom-left framebuffer coordinates (`gl_FragCoord`, `v_uv`): `gl_fc` flips
// the WGSL top-left fragment position, `load2` flips the row of a texture and
// `sample_gl` flips v for a linear sample. Every framebuffer texture is stored
// top-down in WebGPU, so the chain stays consistent and the final canvas image
// is upright and matches WebGL2.

struct U {
    pp: vec4f,
    ap: vec4f,
    size: vec4f,
    m0: mat4x4f,
    m1: mat4x4f,
};
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var t0: texture_2d<f32>;
@group(0) @binding(2) var t1: texture_2d<f32>;
@group(0) @binding(3) var t2: texture_2d<f32>;
@group(0) @binding(4) var td: texture_depth_2d;
@group(0) @binding(5) var smp: sampler;

struct V {
    @builtin(position) pos: vec4f,
    @location(0) uv: vec2f,
};
@vertex fn vs(@builtin(vertex_index) i: u32) -> V {
    let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
    return V(vec4f(p * 2.0 - 1.0, 0.0, 1.0), p);
}

fn gl_fc(pos: vec4f) -> vec2i {
    return vec2i(i32(pos.x), i32(u.size.y) - 1 - i32(pos.y));
}
fn gl_uv(uv: vec2f) -> vec2f {
    return vec2f(uv.x, 1.0 - uv.y);
}
fn sample_gl(tex: texture_2d<f32>, uv: vec2f) -> vec4f {
    return textureSample(tex, smp, gl_uv(uv));
}
fn load2(tex: texture_2d<f32>, ij: vec2i, size: vec2i) -> vec4f {
    return textureLoad(tex, vec2i(ij.x, size.y - 1 - ij.y), 0);
}
fn load_gl(tex: texture_2d<f32>, ij: vec2i) -> vec4f {
    return load2(tex, ij, vec2i(textureDimensions(tex)));
}
fn load_depth(ij: vec2i) -> f32 {
    let size = vec2i(textureDimensions(td));
    return textureLoad(td, vec2i(ij.x, size.y - 1 - ij.y), 0);
}

fn srgb(c: vec3f) -> vec3f {
    return select(1.055 * pow(max(c, vec3f(0.0)), vec3f(0.4166666667)) - 0.055,
                  c * 12.92, c <= vec3f(0.0031308));
}
fn aces(x: vec3f) -> vec3f {
    return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
}
fn agx_contrast(x: vec3f) -> vec3f {
    let x2 = x * x;
    let x4 = x2 * x2;
    return clamp(15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4
               - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232,
               vec3f(0.0), vec3f(1.0));
}
fn agx(c0: vec3f) -> vec3f {
    let c = max(c0, vec3f(0.0));
    let e = vec3f(
        0.842479062253094 * c.x + 0.0784335999999992 * c.y + 0.0792237451477643 * c.z,
        0.0423282422610123 * c.x + 0.878468636469772 * c.y + 0.0791661274605434 * c.z,
        0.0423756549057051 * c.x + 0.0784336 * c.y + 0.879142973793104 * c.z);
    let t = agx_contrast((clamp(log2(max(e, vec3f(1e-10))), vec3f(-12.47393), vec3f(4.026069))
                          + vec3f(12.47393)) / 16.5);
    let o = vec3f(
         1.19687900512017 * t.x - 0.0980208811401368 * t.y - 0.0990297440797205 * t.z,
        -0.0528968517574562 * t.x + 1.15190312990417 * t.y - 0.0989611768448433 * t.z,
        -0.0529716355144438 * t.x - 0.0980434501171241 * t.y + 1.15107367264116 * t.z);
    return pow(clamp(o, vec3f(0.0), vec3f(1.0)), vec3f(2.2));
}

// ---------------------------------------------------------------------------
// Bloom pyramid (GLSL_WEB_POST_BLOOM_*)

fn bloom_bright(c: vec3f) -> vec3f {
    let l = dot(c, vec3f(0.2126, 0.7152, 0.0722));
    return select(vec3f(0.0), c * ((l - u.pp.x) / l), l > u.pp.x);
}
@fragment fn fs_bloom_bright(v: V) -> @location(0) vec4f {
    let q = gl_fc(v.pos) * 2;
    let hi = vec2i(textureDimensions(t0)) - vec2i(1);
    let a = bloom_bright(load2(t0, clamp(q, vec2i(0), hi), hi + vec2i(1)).rgb);
    let b = bloom_bright(load2(t0, clamp(q + vec2i(1, 0), vec2i(0), hi), hi + vec2i(1)).rgb);
    let c = bloom_bright(load2(t0, clamp(q + vec2i(0, 1), vec2i(0), hi), hi + vec2i(1)).rgb);
    let d = bloom_bright(load2(t0, clamp(q + vec2i(1, 1), vec2i(0), hi), hi + vec2i(1)).rgb);
    return vec4f(((a + b) + (c + d)) * 0.25, 1.0);
}

@fragment fn fs_bloom_down(v: V) -> @location(0) vec4f {
    let q = gl_fc(v.pos);
    let srcSize = vec2f(textureDimensions(t0));
    let center = (vec2f(q) * 2.0 + 1.0) / srcSize;
    let W = array<f32, 5>(0.05448868, 0.24420134, 0.40261995, 0.24420134, 0.05448868);
    var acc = vec3f(0.0);
    for (var dy = -2; dy <= 2; dy++) {
        for (var dx = -2; dx <= 2; dx++) {
            acc += sample_gl(t0, center + vec2f(f32(dx), f32(dy)) / srcSize).rgb
                 * (W[dx + 2] * W[dy + 2]);
        }
    }
    return vec4f(acc, 1.0);
}

@fragment fn fs_bloom_down_wide(v: V) -> @location(0) vec4f {
    let q = gl_fc(v.pos);
    let inv = 1.0 / vec2f(textureDimensions(t0));
    let center = (vec2f(q) + 0.5) * inv;
    let dir = select(vec2f(0.0, 1.0), vec2f(1.0, 0.0), u.pp.x > 0.5) * inv;
    let W = array<f32, 25>(
        0.00934425, 0.01286107, 0.01721656, 0.02241568, 0.02838531, 0.03496002,
        0.04187800, 0.04879064, 0.05528703, 0.06093213, 0.06531391, 0.06809282,
        0.06904515, 0.06809282, 0.06531391, 0.06093213, 0.05528703, 0.04879064,
        0.04187800, 0.03496002, 0.02838531, 0.02241568, 0.01721656, 0.01286107,
        0.00934425);
    var acc = vec3f(0.0);
    for (var i = -12; i <= 12; i++) {
        acc += sample_gl(t0, center + f32(i) * dir).rgb * W[i + 12];
    }
    return vec4f(acc, 1.0);
}

fn bloom_fc(tex: texture_2d<f32>, ij: vec2i) -> vec3f {
    let size = vec2i(textureDimensions(tex));
    return load2(tex, clamp(ij, vec2i(0), size - vec2i(1)), size).rgb;
}
@fragment fn fs_bloom_up(v: V) -> @location(0) vec4f {
    let o = gl_fc(v.pos);
    let ss = vec2f(textureDimensions(t0));
    let ds = vec2f(textureDimensions(t1));
    let sx = (vec2f(o) + 0.5) * ss / ds - 0.5;
    let i0 = vec2i(floor(sx));
    let f = sx - vec2f(i0);
    let a = mix(bloom_fc(t0, i0), bloom_fc(t0, i0 + vec2i(1, 0)), f.x);
    let b = mix(bloom_fc(t0, i0 + vec2i(0, 1)), bloom_fc(t0, i0 + vec2i(1, 1)), f.x);
    let base = load_gl(t1, o).rgb;
    return vec4f(base + (a + (b - a) * f.y), 1.0);
}
@fragment fn fs_bloom_comp(v: V) -> @location(0) vec4f {
    let o = gl_fc(v.pos);
    let ss = vec2f(textureDimensions(t1));
    let ds = vec2f(textureDimensions(t0));
    let sx = (vec2f(o) + 0.5) * ss / ds - 0.5;
    let i0 = vec2i(floor(sx));
    let f = sx - vec2f(i0);
    let a = mix(bloom_fc(t1, i0), bloom_fc(t1, i0 + vec2i(1, 0)), f.x);
    let b = mix(bloom_fc(t1, i0 + vec2i(0, 1)), bloom_fc(t1, i0 + vec2i(1, 1)), f.x);
    let base = load_gl(t0, o).rgb;
    return vec4f(base + (a + (b - a) * f.y) * u.pp.x * 1.8, 1.0);
}

/// Final output pass: exposure, neutral/ACES/AgX tone mapping and exact sRGB.
@fragment fn fs_output(v: V) -> @location(0) vec4f {
    let c0 = sample_gl(t0, v.uv).rgb * u.pp.x;
    let tm = i32(u.pp.y + 0.5);
    var c = clamp(c0, vec3f(0.0), vec3f(1.0));
    if tm == 1 { c = aces(c0); }
    else if tm == 2 { c = agx(c0); }
    return vec4f(srgb(c), 1.0);
}

// Resolves the 4x MSAA depth buffer into the single-sample depth texture of
// T_SCENE: WebGPU resolves colour attachments but not depth. The average of the
// four samples is deterministic and stays close to the GL blit.
@group(0) @binding(0) var msdepth: texture_depth_multisampled_2d;
@fragment fn fs_resolve_depth(v: V) -> @builtin(frag_depth) f32 {
    let size = vec2i(textureDimensions(msdepth));
    let at = vec2i(i32(v.pos.x), size.y - 1 - i32(v.pos.y));
    return (textureLoad(msdepth, at, 0) + textureLoad(msdepth, at, 1)
          + textureLoad(msdepth, at, 2) + textureLoad(msdepth, at, 3)) * 0.25;
}
