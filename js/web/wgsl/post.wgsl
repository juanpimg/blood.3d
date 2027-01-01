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
fn ao_lin(d: f32) -> f32 {
    let den = u.pp.y - (d * 2.0 - 1.0) * (u.pp.y - u.pp.x);
    return select(0.0, u.pp.x * u.pp.y / den, u.pp.y > u.pp.x + 1e-5 && den > 1e-6);
}
@fragment fn fs_ssao(v: V) -> @location(0) vec4f {
    let fc = gl_fc(v.pos);
    let uv = (vec2f(fc) + 0.5) / u.ap.zw;
    let d = sample_depth(uv);
    if (d >= 0.99999) { return vec4f(1.0); }
    let p = view_pos(uv, d);
    let n = normalize(load_gl(t0, fc).rgb * 2.0 - 1.0);
    let ign = fract(52.9829189 * fract(0.06711056 * f32(fc.x) + 0.00583715 * f32(fc.y)));
    let baseAngle = 6.2831853 * ign;
    let up = select(vec3f(0.0, 0.0, 1.0), vec3f(1.0, 0.0, 0.0), abs(n.z) < 0.99);
    let tanX = normalize(cross(up, n));
    let tanY = cross(n, tanX);
    let radius = u.pp.z;
    let m00 = u.m1[0][0];
    let m11 = u.m1[1][1];
    let near = u.pp.x;
    let far = u.pp.y;
    let kA = 2.0 * far - near;
    let kB = 2.0 * (far - near);
    let kNF = near * far;
    var occ = 0.0;
    for (var s = 0; s < 8; s++) {
        let ang = baseAngle + f32(s) * (6.2831853 / 8.0);
        let dir = tanX * cos(ang) + tanY * sin(ang);
        var horizon = 0.0;
        for (var i = 0; i < 6; i++) {
            let uu = (f32(i) + 0.25 + fract(ign + f32(s) * 0.61803399)) / 6.0;
            let dist = radius * uu * uu;
            let sp = p + dir * dist;
            let invw = -1.0 / sp.z;
            let suv = vec2f(m00 * sp.x, m11 * sp.y) * invw * 0.5 + 0.5;
            if (suv.x < 0.0 || suv.x > 1.0 || suv.y < 0.0 || suv.y > 1.0) { continue; }
            let sd = sample_depth(suv);
            if (sd >= 0.99999) { continue; }
            let sceneDist = kNF / (kA - kB * sd);
            let delta = (-sp.z) - sceneDist;
            if (delta > u.ap.x) {
                let rayLen = sqrt(dist * dist + delta * delta);
                let range = clamp((radius * 1.4 - rayLen) / (radius * 0.4), 0.0, 1.0);
                let elev = floor(16.0 * 3.0 * (delta / max(dist, 1e-4)) * range + 0.5) / 16.0;
                horizon += elev;
            }
        }
        // smooth slice visibility
        occ += horizon * horizon / (1.0 + horizon * horizon);
    }
    let facing = 0.35 + 0.65 * clamp(n.z, 0.0, 1.0);
    var farOcc = 0.0;
    for (var s = 0; s < 4; s++) {
        let ang = baseAngle + f32(s) * 1.5707963;
        let suv = clamp(uv + vec2f(cos(ang), sin(ang)) * (4.0 / u.ap.zw), vec2f(0.0), vec2f(1.0));
        let sd = sample_depth(suv);
        if (sd < 0.99999 && ((-p.z) - kNF / (kA - kB * sd)) > 0.2) { farOcc += 1.0; }
    }
    let ao = clamp(1.0 - ((occ / 8.0) * facing + 0.12 * farOcc) * u.pp.w, 0.0, 1.0);
    return vec4f(ao, ao, ao, 1.0);
}

@fragment fn fs_ssao_apply(v: V) -> @location(0) vec4f {
    let o = gl_fc(v.pos);
    let res = vec2f(textureDimensions(t1));
    let uv = (vec2f(o) + 0.5) / res;
    let delta = 1.5 / res;
    let zc = ao_lin(load_depth(o));
    var sum = 0.0;
    var wsum = 0.0;
    for (var j = -1; j <= 1; j++) {
        for (var i = -1; i <= 1; i++) {
            let q = uv + vec2f(f32(i), f32(j)) * delta;
            let dz = abs(zc - ao_lin(sample_depth(q))) / max(u.pp.z, 0.01);
            let wd = exp(-dz * dz * 3.0);
            let ws = f32(select(1, 2, i == 0) * select(1, 2, j == 0));
            let w = ws * (0.35 + 0.65 * wd);
            sum += sample_gl(t1, q).r * w;
            wsum += w;
        }
    }
    let ao = select(sample_gl(t1, uv).r, sum / wsum, wsum > 0.0);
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

fn to_ycocg(c: vec3f) -> vec3f {
    return vec3f(0.25 * c.r + 0.5 * c.g + 0.25 * c.b,
                 0.5 * c.r - 0.5 * c.b,
                 -0.25 * c.r + 0.5 * c.g - 0.25 * c.b);
}
fn from_ycocg(y: vec3f) -> vec3f {
    return vec3f(y.x + y.y - y.z, y.x + y.z, y.x - y.y - y.z);
}
fn taa_lin(d: f32) -> f32 {
    return u.pp.z * u.pp.w / (u.pp.w - (d * 2.0 - 1.0) * (u.pp.w - u.pp.z));
}
fn catmull_rom(uv: vec2f, res: vec2f) -> vec3f {
    let pos = uv * res - 0.5;
    let f = fract(pos);
    let f2 = f * f;
    let f3 = f2 * f;
    let w0 = -0.5 * f3 + f2 - 0.5 * f;
    let w1 =  1.5 * f3 - 2.5 * f2 + 1.0;
    let w2 = -1.5 * f3 + 2.0 * f2 + 0.5 * f;
    let w3 =  0.5 * f3 - 0.5 * f2;
    let g0 = w0 + w1;
    let g1 = w2 + w3;
    let t0 = w1 / max(g0, vec2f(1e-5));
    let t1 = w3 / max(g1, vec2f(1e-5));
    let base = floor(pos);
    let q0 = base - 0.5 + t0;
    let q1 = base + 0.5 + t1;
    let a = sample_gl(t2, q0 / res).rgb;
    let b = sample_gl(t2, vec2f(q1.x, q0.y) / res).rgb;
    let c = sample_gl(t2, vec2f(q0.x, q1.y) / res).rgb;
    let d = sample_gl(t2, q1 / res).rgb;
    return a * g0.x * g0.y + b * g1.x * g0.y
         + c * g0.x * g1.y + d * g1.x * g1.y;
}
@fragment fn fs_taa(v: V) -> @location(0) vec4f {
    let o = gl_fc(v.pos);
    let size = vec2i(textureDimensions(t0));
    let hi = size - vec2i(1);
    let res = vec2f(size);
    let uv = (vec2f(o) + 0.5) / res;
    let cur = load_gl(t0, o).rgb;
    let z = load_depth(o);
    var hist: vec3f;
    var reject = false;
    if (u.pp.y > 0.5) {
        hist = load_gl(t2, o).rgb;
    } else {
        let ndc = vec4f(uv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0);
        var wp = u.m0 * ndc;
        wp /= wp.w;
        let pc = u.m1 * wp;
        let puv = pc.xy / pc.w * 0.5 + 0.5;
        if (puv.x < 0.0 || puv.x > 1.0 || puv.y < 0.0 || puv.y > 1.0 || pc.w <= 0.0) {
            return vec4f(cur, z);
        }
        hist = catmull_rom(puv, res);
        let prevZ = clamp(pc.z / pc.w * 0.5 + 0.5, 0.0, 1.0);
        let histZ = clamp(sample_gl(t2, puv).a, 0.0, 1.0);
        let dz = abs(taa_lin(histZ) - taa_lin(prevZ));
        reject = dz > max(0.05, 0.02 * taa_lin(prevZ));
    }
    var m1 = vec3f(0.0);
    var m2 = vec3f(0.0);
    for (var dy = -1; dy <= 1; dy++) {
        for (var dx = -1; dx <= 1; dx++) {
            let s = to_ycocg(load_gl(t0, clamp(o + vec2i(dx, dy), vec2i(0), hi)).rgb);
            m1 += s;
            m2 += s * s;
        }
    }
    let mu = m1 / 9.0;
    let sigma = sqrt(max(m2 / 9.0 - mu * mu, vec3f(0.0)));
    // Static cameras converge to the running mean of all jittered samples;
    // moving cameras keep the YCoCg variance clip for disocclusion rejection.
    let a = select(clamp(u.pp.x, 0.0, 1.0), 1.0, reject);
    if (u.pp.y <= 0.5) {
        let hy = clamp(to_ycocg(hist), mu - 1.25 * sigma, mu + 1.25 * sigma);
        hist = from_ycocg(hy);
    }
    return vec4f(mix(hist, cur, a), z);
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
