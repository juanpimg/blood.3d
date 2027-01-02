// SH9 irradiance probe grid for the WebGPU PBR pipeline, spliced into pbr.wgsl
// when probe GI is enabled. Mirrors pkg/cherry3d/host.web/gl/probe_gi.blood:
// 8x8x8 probes, 9 SH coefficients per probe, visibility-weighted trilinear
// interpolation with light-leak suppression.
@group(0) @binding(14) var<storage, read> gi_probes: array<vec4f>;

fn c3d_probe_irradiance(wp: vec3f, n: vec3f) -> vec3f {
  let gmin = frame.gi0.yzw;
  let gmax = frame.gi1.xyz;
  let strength = frame.gi0.x;
  let cell = clamp((wp - gmin) / max(gmax - gmin, vec3f(0.001)), vec3f(0.0), vec3f(6.9999));
  let base = vec3i(floor(cell));
  let f = fract(cell);
  var sh: array<vec3f, 9>;
  for (var b = 0; b < 9; b++) { sh[b] = vec3f(0.0); }
  var wsum = 0.0;
  for (var dz = 0; dz < 2; dz++) {
    for (var dy = 0; dy < 2; dy++) {
      for (var dx = 0; dx < 2; dx++) {
        let q = base + vec3i(dx, dy, dz);
        let w = mix(vec3f(1.0) - f, f, vec3f(f32(dx), f32(dy), f32(dz)));
        let probe = (q.z * 8 + q.y) * 8 + q.x;
        let row = probe / 28;
        let col = (probe % 28) * 9;
        let idx = row * 256 + col;
        let vis = gi_probes[idx].a;
        let wt = w.x * w.y * w.z * vis;
        wsum += wt;
        for (var b = 0; b < 9; b++) { sh[b] += gi_probes[idx + b].rgb * wt; }
      }
    }
  }
  if (wsum < 0.001) { return vec3f(-1.0); }
  for (var b = 0; b < 9; b++) { sh[b] /= wsum; }
  let x = n.x; let y = n.y; let z = n.z;
  let t_xy = 0.858086 * x * y;
  let t_yz = 0.858086 * y * z;
  let t_zz = 0.743125 * z * z - 0.247708;
  let t_xz = 0.858086 * x * z;
  let t_xx_yy = 0.429043 * (x * x - y * y);
  let irr = sh[0] * 0.886227
      + (sh[1] * y + sh[2] * z + sh[3] * x) * 1.023328
      + sh[4] * t_xy + sh[5] * t_yz + sh[6] * t_zz + sh[7] * t_xz + sh[8] * t_xx_yy;
  return max(irr, vec3f(0.0)) * strength;
}
