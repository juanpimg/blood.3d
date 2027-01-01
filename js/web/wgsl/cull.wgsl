// Compute frustum culling of the mesh store for drawIndexedIndirect.
// One workgroup of 64 threads processes one store chunk: all slots in a chunk
// belong to the same geometry, so one atomic counter per geometry compacts the
// visible slot indices into `visible[group.first + n]`.
// The AABB test is the exact WGSL port of cherry3d.render.Frustum.test_aabb
// applied to the 8 local-box corners transformed by the instance model matrix.

struct Cull {
    planes: array<vec4f, 6>,
    slot_count: u32,
    chunks: u32,
    pad0: u32,
    pad1: u32,
};
struct Geom {
    index_count: u32,
    first: u32,
    last: u32,
    pad: u32,
    local_min: vec4f,
    local_max: vec4f,
};
struct Indirect {
    index_count: u32,
    instance_count: atomic<u32>,
    first_index: u32,
    base_vertex: u32,
    first_instance: u32,
    pad: array<u32, 3>,
};

@group(0) @binding(0) var<uniform> cull: Cull;
@group(0) @binding(1) var<storage, read_write> records: array<vec4f>;
@group(0) @binding(2) var<storage, read> geoms: array<Geom>;
@group(0) @binding(3) var<storage, read_write> visible: array<u32>;
@group(0) @binding(4) var<storage, read_write> indirect: array<Indirect>;
struct Chunk {
    start: u32,
    count: u32,
    geom: u32,
    pad: u32,
    shown_lo: u32,
    shown_hi: u32,
    pad0: u32,
    pad1: u32,
};
@group(0) @binding(5) var<storage, read> chunks: array<Chunk>;
@group(0) @binding(9) var<storage, read_write> chunk_bounds: array<vec4f>;

// Per-chunk preparation on the GPU: recompute the normal matrix stored in
// bytes 48..96 of each 112-byte record and the world AABB of the chunk from
// the 8 transformed corners of every instance. This replaces the CPU gather
// (`store_plan`, `store_bounds`, `store_normal`) for GPU-driven frames.
var<workgroup> wg_min: array<vec3f, 64>;
var<workgroup> wg_max: array<vec3f, 64>;

fn normal_cols(base: u32) -> mat3x3f {
    let a0 = records[base];
    let a1 = records[base + 1u];
    let a2 = records[base + 2u];
    let c0 = vec3f(a0.x, a0.y, a0.z);
    let c1 = vec3f(a0.w, a1.x, a1.y);
    let c2 = vec3f(a1.z, a1.w, a2.x);
    let n0 = cross(c1, c2);
    let det = dot(c0, n0);
    if abs(det) < 1.0e-12 {
        return mat3x3f(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0), vec3f(0.0, 0.0, 1.0));
    }
    return mat3x3f(n0 / det, cross(c2, c0) / det, cross(c0, c1) / det);
}

@compute @workgroup_size(64)
fn prepare(@builtin(workgroup_id) wg: vec3u, @builtin(local_invocation_index) li: u32) {
    if wg.x >= cull.chunks { return; }
    let ci = chunks[wg.x];
    let g = geoms[ci.geom];
    var mn = vec3f(1.0e+30);
    var mx = vec3f(-1.0e+30);
    if li < ci.count {
        let slot = ci.start + li;
        let base = slot * 7u;
        let m = model_of(slot);
        let n = normal_cols(base);
        records[base + 3u] = vec4f(n[0], 0.0);
        records[base + 4u] = vec4f(n[1], 0.0);
        records[base + 5u] = vec4f(n[2], 0.0);
        let mn0 = g.local_min.xyz;
        let mx0 = g.local_max.xyz;
        for (var k = 0u; k < 8u; k++) {
            let corner = vec3f(select(mn0.x, mx0.x, (k & 1u) != 0u),
                               select(mn0.y, mx0.y, (k & 2u) != 0u),
                               select(mn0.z, mx0.z, (k & 4u) != 0u));
            let w = (m * vec4f(corner, 1.0)).xyz;
            mn = min(mn, w);
            mx = max(mx, w);
        }
    }
    wg_min[li] = mn;
    wg_max[li] = mx;
    workgroupBarrier();
    for (var stride = 32u; stride > 0u; stride >>= 1u) {
        if li < stride {
            wg_min[li] = min(wg_min[li], wg_min[li + stride]);
            wg_max[li] = max(wg_max[li], wg_max[li + stride]);
        }
        workgroupBarrier();
    }
    if li == 0u {
        chunk_bounds[wg.x * 2u] = vec4f(wg_min[0], 0.0);
        chunk_bounds[wg.x * 2u + 1u] = vec4f(wg_max[0], 0.0);
    }
}
@group(0) @binding(6) var hiz_a: texture_2d<f32>;
struct HizParams { prev_vp: mat4x4f, params: vec4f };
@group(0) @binding(7) var<uniform> hiz_params: HizParams;
@group(0) @binding(8) var hiz_b: texture_2d<f32>;

// Conservative temporal Hi-Z test against the previous frame's depth pyramid.
// `prev_vp` maps the box back into the frame that produced `hiz`, so static
// scenes keep the exact same visible set with or without occlusion culling.
fn occluded(mn: vec3f, mx: vec3f) -> bool {
    if hiz_params.params.x < 0.5 { return false; }
    var minx = 1.0e+30;
    var miny = 1.0e+30;
    var maxx = -1.0e+30;
    var maxy = -1.0e+30;
    var minz = 1.0e+30;
    for (var k = 0u; k < 8u; k++) {
        let c = vec3f(select(mn.x, mx.x, (k & 1u) != 0u),
                      select(mn.y, mx.y, (k & 2u) != 0u),
                      select(mn.z, mx.z, (k & 4u) != 0u));
        let p = hiz_params.prev_vp * vec4f(c, 1.0);
        if p.w <= 1.0e-4 { return false; }
        let n = p.xyz / p.w;
        minx = min(minx, n.x); maxx = max(maxx, n.x);
        miny = min(miny, n.y); maxy = max(maxy, n.y);
        minz = min(minz, n.z);
    }
    let size = vec2f(textureDimensions(hiz_a, 0));
    let x0 = clamp((minx * 0.5 + 0.5) * size.x, 0.0, size.x - 1.0);
    let x1 = clamp((maxx * 0.5 + 0.5) * size.x, 0.0, size.x - 1.0);
    let y0 = clamp((0.5 - maxy * 0.5) * size.y, 0.0, size.y - 1.0);
    let y1 = clamp((0.5 - miny * 0.5) * size.y, 0.0, size.y - 1.0);
    let span = max(x1 - x0, y1 - y0);
    let level = u32(clamp(ceil(log2(max(span, 1.0))), 0.0, hiz_params.params.z - 1.0));
    let scale = 1.0 / f32(1u << level);
    let c0f = floor(vec2f(x0, y0) * scale);
    let c1f = floor(vec2f(x1, y1) * scale);
    var nearest = 1.0e+30;
    if (level & 1u) == 0u {
        let lim = vec2i(textureDimensions(hiz_a, level)) - vec2i(1);
        let a = clamp(vec2i(c0f), vec2i(0), lim);
        let b = clamp(vec2i(c1f), vec2i(0), lim);
        for (var y = a.y; y <= b.y; y++) {
            for (var x = a.x; x <= b.x; x++) {
                nearest = min(nearest, textureLoad(hiz_a, vec2i(x, y), level).r);
            }
        }
    } else {
        let lim = vec2i(textureDimensions(hiz_b, level)) - vec2i(1);
        let a = clamp(vec2i(c0f), vec2i(0), lim);
        let b = clamp(vec2i(c1f), vec2i(0), lim);
        for (var y = a.y; y <= b.y; y++) {
            for (var x = a.x; x <= b.x; x++) {
                nearest = min(nearest, textureLoad(hiz_b, vec2i(x, y), level).r);
            }
        }
    }
    return nearest < minz - hiz_params.params.y - 0.001 * f32(level);
}

fn model_of(i: u32) -> mat4x4f {
    let base = i * 7u;
    let a0 = records[base];
    let a1 = records[base + 1u];
    let a2 = records[base + 2u];
    return mat4x4f(vec4f(a0.xyz, 0.0), vec4f(a0.w, a1.xy, 0.0),
                   vec4f(a1.zw, a2.x, 0.0), vec4f(a2.yzw, 1.0));
}

fn shown_bit(ci: Chunk, i: u32) -> bool {
    if i >= 64u { return false; }
    let word = select(ci.shown_lo, ci.shown_hi, i >= 32u);
    let bit = i & 31u;
    return (word & (1u << bit)) != 0u;
}

fn inside_planes(mn: vec3f, mx: vec3f) -> u32 {
    // 0 = outside, 1 = fully inside, 2 = cut by a plane.
    var cut = false;
    for (var p = 0u; p < 6u; p++) {
        let pl = cull.planes[p];
        let px = select(mn.x, mx.x, pl.x >= 0.0);
        let py = select(mn.y, mx.y, pl.y >= 0.0);
        let pz = select(mn.z, mx.z, pl.z >= 0.0);
        if dot(pl.xyz, vec3f(px, py, pz)) + pl.w < -1.0e-4 { return 0u; }
        let nx = select(mx.x, mn.x, pl.x >= 0.0);
        let ny = select(mx.y, mn.y, pl.y >= 0.0);
        let nz = select(mx.z, mn.z, pl.z >= 0.0);
        if dot(pl.xyz, vec3f(nx, ny, nz)) + pl.w < 0.0 { cut = true; }
    }
    return select(1u, 2u, cut);
}

var<workgroup> chunk: Chunk;
var<workgroup> mode: u32;

@compute @workgroup_size(64)
fn main(@builtin(workgroup_id) wg: vec3u, @builtin(local_invocation_index) li: u32) {
    if wg.x >= cull.chunks { return; }
    if li == 0u {
        chunk = chunks[wg.x];
        let b0 = chunk_bounds[wg.x * 2u];
        let b1 = chunk_bounds[wg.x * 2u + 1u];
        mode = inside_planes(b0.xyz, b1.xyz);
    }
    workgroupBarrier();
    let ci = chunk;
    if mode == 0u || li >= ci.count { return; }
    let slot = ci.start + li;
    if slot >= cull.slot_count || !shown_bit(ci, li) { return; }
    let geom = ci.geom;
    let g = geoms[geom];
    if slot < g.first || slot >= g.last { return; }
    if mode == 1u {
        let b0 = chunk_bounds[wg.x * 2u];
        let b1 = chunk_bounds[wg.x * 2u + 1u];
        if occluded(b0.xyz, b1.xyz) { return; }
    } else {
        // Chunk straddles a plane: test this instance's exact world bounds.
        let m = model_of(slot);
        let mn0 = g.local_min.xyz;
        let mx0 = g.local_max.xyz;
        var mn = vec3f(1.0e+30);
        var mx = vec3f(-1.0e+30);
        for (var k = 0u; k < 8u; k++) {
            let corner = vec3f(select(mn0.x, mx0.x, (k & 1u) != 0u),
                               select(mn0.y, mx0.y, (k & 2u) != 0u),
                               select(mn0.z, mx0.z, (k & 4u) != 0u));
            let w = (m * vec4f(corner, 1.0)).xyz;
            mn = min(mn, w);
            mx = max(mx, w);
        }
        if inside_planes(mn, mx) == 0u || occluded(mn, mx) { return; }
    }
    let n = atomicAdd(&indirect[geom].instance_count, 1u);
    visible[g.first + n] = slot;
}
