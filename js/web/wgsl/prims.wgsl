// WGSL port of `pkg/cherry3d/host.web/gl/prim.blood`: pixel-width lines,
// points/sprites and SDF text. One instanced 6-vertex synthetic quad per batch,
// 64 bytes per instance at locations 2..5.

struct PrimFrame {
    vp: mat4x4f,
    cp: vec4f,
    bc: vec4f,
    ap: vec4f,
};
@group(0) @binding(0) var<uniform> pf: PrimFrame;
@group(0) @binding(1) var bmap: texture_2d<f32>;
@group(0) @binding(2) var bsmp: sampler;

struct In {
    @location(2) a0: vec4f,
    @location(3) a1: vec4f,
    @location(4) a2: vec4f,
    @location(5) a3: vec4f,
};
struct LineV {
    @builtin(position) pos: vec4f,
    @location(0) color: vec4f,
    @location(1) info: vec4f,
    @location(2) dash: vec4f,
};
struct PointV {
    @builtin(position) pos: vec4f,
    @location(0) color: vec4f,
    @location(1) uv: vec4f,
    @location(2) info: vec4f,
};
struct TextV {
    @builtin(position) pos: vec4f,
    @location(0) color: vec4f,
    @location(1) uv: vec4f,
};

fn quad(id: u32) -> vec2f {
    return vec2f(f32(id == 1u || id == 2u || id == 4u),
                 f32(id == 2u || id == 4u || id == 5u));
}

@vertex fn vs_line(in: In, @builtin(vertex_index) id: u32) -> LineV {
    let q = quad(id);
    let c0 = pf.vp * vec4f(in.a0.xyz, 1.0);
    let c1 = pf.vp * vec4f(in.a1.xyz, 1.0);
    let hv = pf.cp.xy * 0.5;
    let s0 = c0.xy / max(c0.w, 1e-5) * hv;
    let s1 = c1.xy / max(c1.w, 1e-5) * hv;
    var d = s1 - s0;
    let len = length(d);
    d = select(vec2f(1.0, 0.0), d / len, len > 1e-4);
    let n = vec2f(-d.y, d.x);
    let hw = max(in.a0.w, 1.0) * 0.5;
    let ext = select(0.0, hw, in.a3.z > 0.5);
    let along = mix(-ext, len + ext, q.x);
    let side = (q.y * 2.0 - 1.0) * hw;
    let p = s0 + d * along + n * side;
    let c = mix(c0, c1, q.x);
    var o: LineV;
    o.pos = vec4f(p / hv * c.w, c.z, c.w);
    o.color = in.a2;
    o.info = vec4f(along, side, len, hw);
    o.dash = in.a3;
    return o;
}

@fragment fn fs_line(i: LineV) -> @location(0) vec4f {
    let along = i.info.x; let side = i.info.y; let len = i.info.z; let hw = i.info.w;
    var alpha = i.color.a * pf.bc.a;
    if i.dash.x > 0.0 {
        let phase = max(along, 0.0) % i.dash.x;
        if phase > i.dash.y { discard; }
    }
    if i.dash.z > 0.5 {
        let dx = max(max(-along, along - len), 0.0);
        let dist = length(vec2f(dx, side));
        alpha *= 1.0 - smoothstep(hw - 0.5, hw + 0.5, dist);
    }
    if alpha <= 0.0 { discard; }
    return vec4f(i.color.rgb * pf.bc.rgb, alpha);
}

@vertex fn vs_point(in: In, @builtin(vertex_index) id: u32) -> PointV {
    let q = quad(id);
    let c = pf.vp * vec4f(in.a0.xyz, 1.0);
    let hv = pf.cp.xy * 0.5;
    let s = c.xy / max(c.w, 1e-5) * hv;
    var sx = in.a0.w; var sy = select(in.a0.w, in.a1.x, in.a1.x > 0.0);
    if in.a1.y > 0.5 {
        let k = pf.cp.z / max(c.w, 1e-5);
        sx *= k; sy *= k;
    }
    let t = q * 2.0 - 1.0;
    let cs = cos(in.a1.z); let sn = sin(in.a1.z);
    let off = vec2f(t.x * cs - t.y * sn, t.x * sn + t.y * cs) * vec2f(sx, sy) * 0.5;
    let p = s + off;
    var o: PointV;
    o.pos = vec4f(p / hv * c.w, c.z, c.w);
    o.color = in.a2;
    o.uv = vec4f(mix(in.a3.xy, in.a3.zw, q), in.a1.w, 0.0);
    o.info = vec4f(t, 0.0, 0.0);
    return o;
}

@fragment fn fs_point(i: PointV) -> @location(0) vec4f {
    let t = select(textureSample(bmap, bsmp, i.uv.xy), vec4f(1.0), i.uv.z > 1.5);
    var a = t.a * i.color.a * pf.bc.a;
    if i.uv.z % 2.0 > 0.5 {
        a *= 1.0 - smoothstep(0.9, 1.0, length(i.info.xy));
    }
    if a <= 0.0 { discard; }
    return vec4f(t.rgb * i.color.rgb * pf.bc.rgb, a);
}

@vertex fn vs_text(in: In, @builtin(vertex_index) id: u32) -> TextV {
    let q = quad(id);
    let c = pf.vp * vec4f(in.a0.xyz, 1.0);
    let hv = pf.cp.xy * 0.5;
    let s = c.xy / max(c.w, 1e-5) * hv + in.a1.xy;
    var sz = in.a0.w;
    if in.a1.w < 0.0 { sz *= pf.cp.z / max(c.w, 1e-5); }
    let t = q * 2.0 - 1.0;
    let p = s + t * 0.5 * vec2f(abs(in.a1.z), abs(in.a1.w)) * sz;
    var o: TextV;
    o.pos = vec4f(p / hv * c.w, c.z, c.w);
    o.color = in.a2;
    o.uv = vec4f(mix(in.a3.xy, in.a3.zw, q), 0.0, 0.0);
    return o;
}

@fragment fn fs_text(i: TextV) -> @location(0) vec4f {
    let d = textureSample(bmap, bsmp, i.uv.xy).r;
    let aa = max((abs(dpdx(d)) + abs(dpdy(d))) * pf.ap.y, 0.0005);
    let alpha = smoothstep(pf.ap.x - aa, pf.ap.x + aa, d) * i.color.a * pf.bc.a;
    if alpha <= 0.001 { discard; }
    return vec4f(i.color.rgb * pf.bc.rgb, alpha);
}
