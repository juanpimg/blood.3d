// Max-depth pyramid of the previous frame's depth buffer. Two textures
// ping-pong so a compute pass never binds the same texture as readable and
// writable. Level 0 reads the depth attachment, upper levels read r32float mips.

@group(0) @binding(0) var depth: texture_depth_2d;
@group(0) @binding(1) var prev: texture_2d<f32>;
@group(0) @binding(2) var dst: texture_storage_2d<r32float, write>;

fn max4(a: f32, b: f32, c: f32, d: f32) -> f32 { return max(max(a, b), max(c, d)); }
@compute @workgroup_size(8, 8)
fn main0(@builtin(global_invocation_id) gid: vec3u) {
    let size = vec2i(textureDimensions(dst));
    let base = vec2i(gid.xy) * 2;
    if base.x >= size.x || base.y >= size.y { return; }
    let lim = vec2i(textureDimensions(depth)) - vec2i(1);
    let a = clamp(base, vec2i(0), lim);
    let b = clamp(base + vec2i(1, 0), vec2i(0), lim);
    let c = clamp(base + vec2i(0, 1), vec2i(0), lim);
    let d = clamp(base + vec2i(1, 1), vec2i(0), lim);
    textureStore(dst, vec2i(gid.xy), vec4f(max4(
        textureLoad(depth, a, 0), textureLoad(depth, b, 0),
        textureLoad(depth, c, 0), textureLoad(depth, d, 0)), 0.0, 0.0, 0.0));
}

@compute @workgroup_size(8, 8)
fn mainN(@builtin(global_invocation_id) gid: vec3u) {
    let size = vec2i(textureDimensions(dst));
    let base = vec2i(gid.xy) * 2;
    if base.x >= size.x || base.y >= size.y { return; }
    let lim = vec2i(textureDimensions(prev)) - vec2i(1);
    let a = clamp(base, vec2i(0), lim);
    let b = clamp(base + vec2i(1, 0), vec2i(0), lim);
    let c = clamp(base + vec2i(0, 1), vec2i(0), lim);
    let d = clamp(base + vec2i(1, 1), vec2i(0), lim);
    textureStore(dst, vec2i(gid.xy), vec4f(max4(
        textureLoad(prev, a, 0).r, textureLoad(prev, b, 0).r,
        textureLoad(prev, c, 0).r, textureLoad(prev, d, 0).r), 0.0, 0.0, 0.0));
}
