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
@group(0) @binding(6) var dsmp: sampler;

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
    return textureSampleLevel(tex, smp, gl_uv(uv), 0.0);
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
fn sample_depth(uv_gl: vec2f) -> f32 {
    let size = vec2i(textureDimensions(td));
    let at = clamp(vec2i(floor(uv_gl * vec2f(size))), vec2i(0), size - vec2i(1));
    return textureLoad(td, vec2i(at.x, size.y - 1 - at.y), 0);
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
// Screen-space ambient occlusion (GLSL_WEB_POST_SSAO and SSAO_APPLY)

fn view_pos(uv_gl: vec2f, d: f32) -> vec3f {
    let ndc = vec4f(uv_gl * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
    let p = u.m0 * ndc;
    return p.xyz / p.w;
}
const KERNEL = array<vec3f, 96>(
    vec3f(0.00000000, -0.10149916, 0.06089950),
    vec3f(-0.12015108, 0.08010072, 0.09612086),
    vec3f(0.12034836, -0.18720856, 0.14441803),
    vec3f(-0.26801675, -0.03970619, 0.28588453),
    vec3f(0.22897620, 0.50883600, 0.03663619),
    vec3f(-0.29063958, -0.64586573, 0.27901400),
    vec3f(0.08587753, 0.01272260, 0.05038149),
    vec3f(-0.08131390, 0.07227903, 0.05947531),
    vec3f(0.01833995, -0.13585149, 0.12324448),
    vec3f(-0.22800395, -0.15763236, 0.04864084),
    vec3f(0.32568231, 0.21229662, 0.14590568),
    vec3f(-0.34653885, -0.39017708, 0.26614184),
    vec3f(0.38255212, -0.03778293, 0.69369451),
    vec3f(-0.01164789, 0.05867083, 0.08200112),
    vec3f(0.11339719, -0.06239845, 0.01555161),
    vec3f(-0.18229613, 0.03600911, 0.06222374),
    vec3f(0.01864367, 0.25410627, 0.15511531),
    vec3f(-0.15970604, -0.31096202, 0.26283051),
    vec3f(0.31523324, -0.10378049, 0.51558147),
    vec3f(-0.66436740, 0.46528087, 0.15461641),
    vec3f(0.04090490, -0.08241580, 0.04712245),
    vec3f(-0.04356535, 0.00860550, 0.13011518),
    vec3f(0.12858231, 0.11136474, 0.12027392),
    vec3f(-0.19415508, -0.09735411, 0.22940169),
    vec3f(0.26961615, 0.37280258, 0.01150362),
    vec3f(-0.20057294, 0.59429019, 0.13350135),
    vec3f(0.46832742, -0.66438367, 0.27793103),
    vec3f(-0.06745294, -0.03701121, 0.07290913),
    vec3f(0.06448775, 0.05277305, 0.11909967),
    vec3f(-0.01827868, -0.22024681, 0.01403803),
    vec3f(0.32188587, -0.02967178, 0.08514954),
    vec3f(-0.38582461, 0.23109527, 0.17842521),
    vec3f(0.02498215, -0.42438806, 0.51802978),
    vec3f(-0.42791479, 0.12397202, 0.77412638),
    vec3f(0.06012360, 0.09081851, 0.00995930),
    vec3f(-0.09314366, -0.11679205, 0.03732226),
    vec3f(0.10847288, -0.09046846, 0.18821250),
    vec3f(-0.09187985, 0.18149107, 0.28897526),
    vec3f(0.29112390, -0.25302621, 0.33090308),
    vec3f(-0.69176206, -0.01012180, 0.10494287),
    vec3f(0.19374748, 0.81134747, 0.40671471),
    vec3f(-0.05013283, -0.06661871, 0.07700403),
    vec3f(0.10694669, 0.03420282, 0.11863953),
    vec3f(-0.10540899, 0.15561354, 0.16474871),
    vec3f(0.16187996, -0.32960175, 0.06694359),
    vec3f(-0.12127488, -0.20761461, 0.47604434),
    vec3f(0.55918373, 0.31232399, 0.35047322),
    vec3f(-0.65510581, -0.43729498, 0.55516829),
    vec3f(0.00962119, 0.00633494, 0.09934199),
    vec3f(-0.05801442, 0.10401825, 0.00228488),
    vec3f(0.14064342, -0.09065515, 0.05116460),
    vec3f(-0.21225435, 0.09183962, 0.13454904),
    vec3f(0.11525021, 0.31871663, 0.20652838),
    vec3f(-0.06966995, -0.42386855, 0.36384436),
    vec3f(0.72430406, -0.24375299, 0.04807233),
    vec3f(-0.08657258, 0.04240988, 0.02836810),
    vec3f(0.03079959, -0.10255666, 0.06420395),
    vec3f(-0.07300194, -0.01602237, 0.17027297),
    vec3f(0.16048973, 0.13507670, 0.19113629),
    vec3f(-0.30032619, -0.28614957, 0.05427071),
    vec3f(0.47891193, 0.16397314, 0.30241692),
    vec3f(-0.02583275, 0.68377059, 0.41001742),
    vec3f(0.06657026, -0.06023402, 0.04782751),
    vec3f(-0.09593926, -0.02045501, 0.08732605),
    vec3f(0.00647728, 0.18936053, 0.05637826),
    vec3f(-0.16541441, -0.22345109, 0.11474424),
    vec3f(0.30540177, 0.00731228, 0.31746977),
    vec3f(-0.36495968, 0.33744630, 0.36576725),
    vec3f(0.20719591, -0.33705071, 0.73010962),
    vec3f(-0.06474397, 0.06479726, 0.04861841),
    vec3f(0.08549366, 0.10063652, 0.04198611),
    vec3f(-0.13794022, -0.12880613, 0.09245506),
    vec3f(0.05596702, -0.05404771, 0.30883843),
    vec3f(-0.14266336, 0.21074050, 0.38744886),
    vec3f(0.47813170, -0.43306840, 0.01791245),
    vec3f(-0.80375058, 0.11398552, 0.29545047),
    vec3f(0.04383664, 0.08451271, 0.04758204),
    vec3f(-0.02202613, -0.07209965, 0.12566224),
    vec3f(0.15891023, 0.05506960, 0.14702263),
    vec3f(-0.23120316, 0.24460414, 0.01605099),
    vec3f(0.03698561, -0.46951934, 0.12498176),
    vec3f(-0.40273133, -0.31035050, 0.44294480),
    vec3f(0.54981533, 0.32483806, 0.63148520),
    vec3f(-0.05519528, -0.06321917, 0.07097856),
    vec3f(0.14181467, -0.04446472, 0.04494850),
    vec3f(-0.06151612, 0.20178576, 0.10880524),
    vec3f(0.26495535, -0.17511452, 0.16125283),
    vec3f(-0.38112514, 0.05707805, 0.33670538),
    vec3f(0.11770006, 0.45544969, 0.52381960),
    vec3f(-0.28404688, -0.87804137, 0.13777768),
    vec3f(0.09763362, -0.03485703, 0.04776670),
    vec3f(-0.10282436, 0.07814893, 0.10228380),
    vec3f(0.10247391, -0.15728080, 0.16825509),
    vec3f(-0.01864687, -0.01145926, 0.37552318),
    vec3f(0.44062130, 0.29487710, 0.08506158),
    vec3f(-0.61882143, -0.30726073, 0.24931402),
);
@fragment fn fs_ssao(v: V) -> @location(0) vec4f {
    let fc = gl_fc(v.pos);
    let uv = (vec2f(fc) + 0.5) / u.ap.zw;
    let d = sample_depth(uv);
    if (d >= 0.99999) { return vec4f(1.0); }
    let p = view_pos(uv, d);
    let n = normalize(load_gl(t0, fc).rgb * 2.0 - 1.0);
    let cell = vec2i(i32(fc.x) & 3, i32(fc.y) & 3);
    let h0 = u32(cell.x) * 374761393u + u32(cell.y) * 668265263u;
    let h1 = (h0 ^ (h0 >> 13u)) * 1274126177u;
    let h2 = h1 ^ (h1 >> 16u);
    let rnd = f32(h2 & 0xFFFFFFu) / 16777216.0 * 2.0 - 1.0;
    let random = vec3f(rnd);
    let t = normalize(random - n * dot(random, n));
    let b = cross(n, t);
    let radius = u.pp.z;
    let m00 = u.m1[0][0];
    let m11 = u.m1[1][1];
    let near = u.pp.x;
    let far = u.pp.y;
    let kA = 2.0 * far - near;
    let kB = 2.0 * (far - near);
    let kNF = near * far;
    var occ = 0.0;
    for (var i = 0; i < 96; i++) {
        let d0 = KERNEL[i];
        let dir = t * d0.x + b * d0.y + n * d0.z;
        let sp = p + dir * radius;
        let invw = -1.0 / sp.z;
        let suv = vec2f(m00 * sp.x, m11 * sp.y) * invw * 0.5 + 0.5;
        if (suv.x < 0.0 || suv.x > 1.0 || suv.y < 0.0 || suv.y > 1.0) { continue; }
        let sd = sample_depth(suv);
        if (sd >= 0.99999) { continue; }
        let sceneDist = kNF / (kA - kB * sd);
        let diff = (-sp.z) - sceneDist;
        if (diff > u.ap.x && diff < u.ap.y) { occ += 1.0; }
    }
    let ao = clamp(1.0 - (occ / 96.0) * u.pp.w, 0.0, 1.0);
    return vec4f(ao, ao, ao, 1.0);
}

@fragment fn fs_ssao_apply(v: V) -> @location(0) vec4f {
    let o = gl_fc(v.pos);
    let res = vec2f(textureDimensions(t1));
    let uv = (vec2f(o) + 0.5) / res;
    let delta = 1.5 / res;
    var sum = 0.0;
    for (var j = -1; j <= 1; j++) {
        for (var i = -1; i <= 1; i++) {
            sum += sample_gl(t1, uv + vec2f(f32(i), f32(j)) * delta).r
                 * f32(select(1, 2, i != 0) * select(1, 2, j != 0));
        }
    }
    let ao = sum / 25.0;
    return vec4f(load_gl(t0, o).rgb * ao, 1.0);
}

// ---------------------------------------------------------------------------
// Depth of field (GLSL_WEB_POST_DOF and DOF_COMP)

fn dof_lin(z: f32) -> f32 {
    let n = u.pp.x;
    let f = u.pp.y;
    let zn = z * 2.0 - 1.0;
    let v = n * f / (f - zn * (f - n));
    return clamp((v - n) / (f - n), 0.0, 1.0);
}
@fragment fn fs_dof(v: V) -> @location(0) vec4f {
    let fullRes = u.ap.yz;
    let centerUv = (vec2f(gl_fc(v.pos)) + 0.5) * 2.0 / fullRes;
    let center = sample_gl(t0, centerUv).rgb;
    let d = dof_lin(sample_depth(centerUv));
    let coc = clamp(abs(d - u.pp.z) * u.pp.w, 0.0, u.ap.x);
    let r = i32(coc + 0.5) / 2;
    if (r <= 0) { return vec4f(center, 1.0); }
    let stepUv = 2.0 / fullRes;
    var acc = vec3f(0.0);
    var cnt = 0.0;
    for (var gy = -4; gy <= 4; gy++) {
        for (var gx = -4; gx <= 4; gx++) {
            let r2 = f32(gx * gx + gy * gy);
            if (r2 <= f32(r * r) + 0.25) {
                acc += sample_gl(t0, clamp(centerUv + vec2f(f32(gx), f32(gy)) * stepUv,
                    vec2f(0.0), vec2f(1.0))).rgb;
                cnt += 1.0;
            }
        }
    }
    return vec4f(acc / max(cnt, 1.0), 1.0);
}
@fragment fn fs_dof_comp(v: V) -> @location(0) vec4f {
    let o = gl_fc(v.pos);
    let fullRes = u.ap.yz;
    let sharp = load_gl(t0, o).rgb;
    let d = dof_lin(load_depth(o));
    let coc = clamp(abs(d - u.pp.z) * u.pp.w, 0.0, u.ap.x);
    let r = i32(coc);
    let blurred = sample_gl(t1, (vec2f(o) + 1.0) / fullRes).rgb;
    return vec4f(select(sharp, blurred, r > 0), 1.0);
}

// ---------------------------------------------------------------------------
// Temporal antialiasing (GLSL_WEB_POST_TAA)

@fragment fn fs_taa(v: V) -> @location(0) vec4f {
    let o = gl_fc(v.pos);
    let size = vec2i(textureDimensions(t0));
    let hi = size - vec2i(1);
    let uv = (vec2f(o) + 0.5) / vec2f(size);
    let cur = load_gl(t0, o).rgb;
    let z = load_depth(o);
    let ndc = vec4f(uv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0);
    var wp = u.m0 * ndc;
    wp /= wp.w;
    let pc = u.m1 * wp;
    let puv = pc.xy / pc.w * 0.5 + 0.5;
    if (puv.x < 0.0 || puv.x > 1.0 || puv.y < 0.0 || puv.y > 1.0 || pc.w <= 0.0) {
        return vec4f(cur, 1.0);
    }
    var hist = select(sample_gl(t2, puv).rgb, load_gl(t2, o).rgb, u.pp.y > 0.5);
    var lo = cur;
    var hiC = cur;
    for (var dy = -1; dy <= 1; dy++) {
        for (var dx = -1; dx <= 1; dx++) {
            let s = load2(t0, clamp(o + vec2i(dx, dy), vec2i(0), hi), size).rgb;
            lo = min(lo, s);
            hiC = max(hiC, s);
        }
    }
    hist = clamp(hist, lo, hiC);
    let a = clamp(u.pp.x, 0.0, 1.0);
    return vec4f(cur * a + hist * (1.0 - a), 1.0);
}

// ---------------------------------------------------------------------------
// FXAA 3.11 (GLSL_WEB_POST_FXAA)

const EDGE_STEPS = array<f32, 6>(1.0, 1.5, 2.0, 2.0, 2.0, 4.0);
const EDGE_GUESS: f32 = 8.0;
const CONTRAST_THRESHOLD: f32 = 0.0312;
const RELATIVE_THRESHOLD: f32 = 0.063;
struct Lum {
    m: f32, n: f32, e: f32, s: f32, w: f32,
    ne: f32, nw: f32, se: f32, sw: f32, highest: f32, lowest: f32, contrast: f32,
};
fn fxaa_lum(uv: vec2f) -> f32 {
    return dot(sample_gl(t0, uv).rgb, vec3f(0.3, 0.59, 0.11));
}
fn fxaa_neighborhood(uv: vec2f) -> Lum {
    let tx = u.pp.xy;
    var l: Lum;
    l.m = fxaa_lum(uv);
    l.n = fxaa_lum(uv + vec2f(0.0, tx.y));
    l.e = fxaa_lum(uv + vec2f(tx.x, 0.0));
    l.s = fxaa_lum(uv - vec2f(0.0, tx.y));
    l.w = fxaa_lum(uv - vec2f(tx.x, 0.0));
    l.ne = fxaa_lum(uv + vec2f(tx.x, tx.y));
    l.nw = fxaa_lum(uv + vec2f(-tx.x, tx.y));
    l.se = fxaa_lum(uv + vec2f(tx.x, -tx.y));
    l.sw = fxaa_lum(uv + vec2f(-tx.x, -tx.y));
    l.highest = max(max(max(max(l.n, l.e), l.s), l.w), l.m);
    l.lowest = min(min(min(min(l.n, l.e), l.s), l.w), l.m);
    l.contrast = l.highest - l.lowest;
    return l;
}
fn fxaa_pixel_blend(l: Lum) -> f32 {
    var f = 2.0 * (l.n + l.e + l.s + l.w);
    f += l.ne + l.nw + l.se + l.sw;
    f *= 1.0 / 12.0;
    f = abs(f - l.m);
    f = clamp(f / l.contrast, 0.0, 1.0);
    let b = smoothstep(0.0, 1.0, f);
    return b * b;
}
@fragment fn fs_fxaa(v: V) -> @location(0) vec4f {
    // gl_FragCoord.xy is the pixel centre: i + 0.5.
    let fc = vec2f(gl_fc(v.pos)) + 0.5;
    let uv = fc / vec2f(textureDimensions(t0));
    let texSize = u.pp.xy;
    let l = fxaa_neighborhood(uv);
    if (l.contrast < max(CONTRAST_THRESHOLD, RELATIVE_THRESHOLD * l.highest)) {
        return sample_gl(t0, uv);
    }
    let horizontal = abs(l.n + l.s - 2.0 * l.m) * 2.0
        + abs(l.ne + l.se - 2.0 * l.e) + abs(l.nw + l.sw - 2.0 * l.w);
    let vertical = abs(l.e + l.w - 2.0 * l.m) * 2.0
        + abs(l.ne + l.nw - 2.0 * l.n) + abs(l.se + l.sw - 2.0 * l.s);
    let isHorizontal = horizontal >= vertical;
    let pL = select(l.e, l.n, isHorizontal);
    let nL = select(l.w, l.s, isHorizontal);
    let pGrad = abs(pL - l.m);
    let nGrad = abs(nL - l.m);
    var pixelStep = select(texSize.x, texSize.y, isHorizontal);
    var oppositeLum: f32;
    var gradient: f32;
    if (pGrad < nGrad) {
        pixelStep = -pixelStep;
        oppositeLum = nL;
        gradient = nGrad;
    } else {
        oppositeLum = pL;
        gradient = pGrad;
    }
    var uvEdge = uv;
    var edgeStep: vec2f;
    if (isHorizontal) {
        uvEdge.y += pixelStep * 0.5;
        edgeStep = vec2f(texSize.x, 0.0);
    } else {
        uvEdge.x += pixelStep * 0.5;
        edgeStep = vec2f(0.0, texSize.y);
    }
    let edgeLum = (l.m + oppositeLum) * 0.5;
    let gradThresh = gradient * 0.25;
    var puv = uvEdge + edgeStep * EDGE_STEPS[0];
    var pDelta = fxaa_lum(puv) - edgeLum;
    var pEnd = abs(pDelta) >= gradThresh;
    for (var i = 1; i < 6 && !pEnd; i++) {
        puv += edgeStep * EDGE_STEPS[i];
        pDelta = fxaa_lum(puv) - edgeLum;
        pEnd = abs(pDelta) >= gradThresh;
    }
    if (!pEnd) { puv += edgeStep * EDGE_GUESS; }
    var nuv = uvEdge - edgeStep * EDGE_STEPS[0];
    var nDelta = fxaa_lum(nuv) - edgeLum;
    var nEnd = abs(nDelta) >= gradThresh;
    for (var i = 1; i < 6 && !nEnd; i++) {
        nuv -= edgeStep * EDGE_STEPS[i];
        nDelta = fxaa_lum(nuv) - edgeLum;
        nEnd = abs(nDelta) >= gradThresh;
    }
    if (!nEnd) { nuv -= edgeStep * EDGE_GUESS; }
    var pDist: f32;
    var nDist: f32;
    if (isHorizontal) { pDist = puv.x - uv.x; nDist = uv.x - nuv.x; }
    else { pDist = puv.y - uv.y; nDist = uv.y - nuv.y; }
    var shortest: f32;
    var deltaSign: bool;
    if (pDist <= nDist) {
        shortest = pDist;
        deltaSign = pDelta >= 0.0;
    } else {
        shortest = nDist;
        deltaSign = nDelta >= 0.0;
    }
    var edgeBlend = 0.0;
    if (deltaSign != (l.m - edgeLum >= 0.0)) {
        edgeBlend = 0.5 - shortest / (pDist + nDist);
    }
    let finalBlend = max(fxaa_pixel_blend(l), edgeBlend);
    var fuv = uv;
    if (isHorizontal) { fuv.y += pixelStep * finalBlend; }
    else { fuv.x += pixelStep * finalBlend; }
    return sample_gl(t0, fuv);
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
