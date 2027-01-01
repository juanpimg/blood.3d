// Deterministic WebGPU compute particles: seed-only initial state and one
// fixed-timestep integration step per frame, matching the WebGL2 transform
// feedback simulation in pkg/cherry3d/host.web/gl/particles.blood.
struct Params {
  vp: mat4x4f,
  seed: u32,
  step: u32,
  count: u32,
  pad: u32,
  dt: f32,
  size: f32,
  width: f32,
  height: f32,
};
@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var<storage, read> src: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> dst: array<vec4f>;

fn c3d_hash(x0: u32) -> u32 {
  var x = x0;
  x ^= x >> 16u;
  x *= 0x7feb352du;
  x ^= x >> 15u;
  x *= 0x846ca68bu;
  x ^= x >> 16u;
  return x;
}
fn c3d_rnd(seed: u32, id: u32, step: u32, salt: u32) -> f32 {
  let h = c3d_hash(seed ^ (id * 747796405u + step * 2891336453u + salt * 277803737u));
  return f32(h) * (1.0 / 4294967295.0);
}

@compute @workgroup_size(64)
fn init(@builtin(global_invocation_id) gid: vec3u) {
  let id = gid.x;
  if (id >= p.count) { return; }
  let a = c3d_rnd(p.seed, id, 0u, 1u) * 6.28318530718;
  let b = c3d_rnd(p.seed, id, 0u, 2u) * 2.0 - 1.0;
  let r = 0.25 + 0.75 * c3d_rnd(p.seed, id, 0u, 3u);
  let s = sqrt(max(0.0, 1.0 - b * b));
  let pos = vec3f(s * cos(a), b, s * sin(a)) * r;
  let vel = vec3f(c3d_rnd(p.seed, id, 0u, 4u) - 0.5,
                  c3d_rnd(p.seed, id, 0u, 5u) - 0.5,
                  c3d_rnd(p.seed, id, 0u, 6u) - 0.5) * 0.4;
  dst[id * 2u] = vec4f(pos, 0.2 + 0.8 * c3d_rnd(p.seed, id, 0u, 7u));
  dst[id * 2u + 1u] = vec4f(vel, c3d_rnd(p.seed, id, 0u, 8u));
}

@compute @workgroup_size(64)
fn step(@builtin(global_invocation_id) gid: vec3u) {
  let id = gid.x;
  if (id >= p.count) { return; }
  var pos_life = src[id * 2u];
  var vel_seed = src[id * 2u + 1u];
  var pos = pos_life.xyz;
  var life = pos_life.w;
  var vel = vel_seed.xyz;
  let k = vel_seed.w;
  let t = f32(p.step) * p.dt;
  let swirl = vec3f(-pos.z, 0.15 * sin(t * 0.7 + k * 6.28318530718), pos.x);
  let jitter = vec3f(c3d_rnd(p.seed, id, p.step, 11u) - 0.5,
                     c3d_rnd(p.seed, id, p.step, 12u) - 0.5,
                     c3d_rnd(p.seed, id, p.step, 13u) - 0.5) * 0.25;
  vel = (vel + (swirl * 0.8 + jitter) * p.dt) * 0.999;
  pos += vel * p.dt;
  life -= p.dt * (0.25 + 0.5 * k);
  if (life <= 0.0) {
    let a = c3d_rnd(p.seed, id, p.step, 21u) * 6.28318530718;
    let b = c3d_rnd(p.seed, id, p.step, 22u) * 2.0 - 1.0;
    let r = 0.25 + 0.75 * c3d_rnd(p.seed, id, p.step, 23u);
    let s = sqrt(max(0.0, 1.0 - b * b));
    pos = vec3f(s * cos(a), b, s * sin(a)) * r;
    vel = vec3f(c3d_rnd(p.seed, id, p.step, 24u) - 0.5,
                c3d_rnd(p.seed, id, p.step, 25u) - 0.5,
                c3d_rnd(p.seed, id, p.step, 26u) - 0.5) * 0.4;
    life = 0.5 + 0.5 * c3d_rnd(p.seed, id, p.step, 27u);
  }
  dst[id * 2u] = vec4f(pos, life);
  dst[id * 2u + 1u] = vec4f(vel, k);
}

struct V {
  @builtin(position) clip: vec4f,
  @location(0) uv: vec2f,
  @location(1) color: vec4f,
};

@vertex
fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) id: u32) -> V {
  let corner = array<vec2f, 6>(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0),
    vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0));
  let pos_life = src[id * 2u];
  let vel_seed = src[id * 2u + 1u];
  let clip = p.vp * vec4f(pos_life.xyz, 1.0);
  let px = clamp(p.size / max(clip.w, 0.001), 1.0, 32.0);
  let ndc = corner[vi] * vec2f(px * 2.0 / max(p.width, 1.0), px * 2.0 / max(p.height, 1.0));
  let k = vel_seed.w;
  let col = mix(vec3f(0.15, 0.55, 1.0), vec3f(1.0, 0.45, 0.12), k);
  return V(vec4f(clip.xy + ndc * clip.w, clip.z, clip.w), corner[vi],
    vec4f(col, clamp(pos_life.w, 0.0, 1.0)));
}

@fragment
fn fs(v: V) -> @location(0) vec4f {
  let r2 = dot(v.uv, v.uv);
  if (r2 > 1.0) { discard; }
  let a = (1.0 - r2) * v.color.a;
  return vec4f(v.color.rgb * a, a);
}
