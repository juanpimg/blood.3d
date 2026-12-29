// cherry.3d GPU Path Tracer (WebGPU compute) - minimal prototype
// Traces primary rays against a unit sphere with Lambertian shading + sky.
// Deterministic: PCG seeded by (pixel, sample, frame). No wall clock, no system RNG.

struct Params {
  width: u32,
  height: u32,
  spp: u32,
  frame: u32,
  seed: u32,
};

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read_write> output: array<u32>;

fn pcg(n: u32) -> u32 {
  var x = n * 747796405u + 2891336453u;
  let w = (x >> ((x >> 28u) + 4u)) ^ x;
  return w * 277803737u;
}

fn rand(seed: ptr<function, u32>) -> f32 {
  *seed = pcg(*seed);
  return f32(*seed) / 4294967296.0;
}

fn hit_sphere(center: vec3<f32>, r: f32, ro: vec3<f32>, rd: vec3<f32>) -> f32 {
  let oc = ro - center;
  let b = dot(oc, rd);
  let c = dot(oc, oc) - r * r;
  let disc = b * b - c;
  if (disc < 0.0) { return -1.0; }
  let sq = sqrt(disc);
  var t = -b - sq;
  if (t < 0.001) { t = -b + sq; }
  if (t < 0.001) { return -1.0; }
  return t;
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x >= params.width || gid.y >= params.height) { return; }
  let px = gid.x;
  let py = gid.y;
  var seed = params.seed + px + py * params.width + params.frame * params.width * params.height;
  var col = vec3<f32>(0.0);
  for (var s = 0u; s < params.spp; s = s + 1u) {
    let u = (f32(px) + rand(&seed)) / f32(params.width);
    let v = (f32(py) + rand(&seed)) / f32(params.height);
    let ro = vec3<f32>(0.0, 0.0, 3.0);
    let rd = normalize(vec3<f32>(u * 2.0 - 1.0, v * 2.0 - 1.0, -1.0));
    let t = hit_sphere(vec3<f32>(0.0, 0.0, 0.0), 1.0, ro, rd);
    if (t > 0.0) {
      let hit = ro + rd * t;
      let n = normalize(hit);
      let light = normalize(vec3<f32>(1.0, 1.0, 1.0));
      let diff = max(dot(n, light), 0.0);
      col += vec3<f32>(0.8, 0.3, 0.2) * diff + vec3<f32>(0.1);
    } else {
      col += vec3<f32>(0.5, 0.7, 1.0) * (0.5 + 0.5 * rd.y);
    }
  }
  col /= f32(params.spp);
  col = pow(col, vec3<f32>(1.0 / 2.2));
  let r = u32(clamp(col.x * 255.0, 0.0, 255.0));
  let g = u32(clamp(col.y * 255.0, 0.0, 255.0));
  let b = u32(clamp(col.z * 255.0, 0.0, 255.0));
  let idx = (py * params.width + px) * 4u;
  output[idx] = r;
  output[idx + 1u] = g;
  output[idx + 2u] = b;
  output[idx + 3u] = 255u;
}
