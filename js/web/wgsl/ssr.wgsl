// Hierarchical screen-space reflections with binary refinement and IBL
// fallback, port of pkg/cherry3d/host.web/gl/ssr.blood. Per-pixel roughness is
// read from the alpha channel of the view-normal G-buffer.
struct U {
  pp: vec4f,       // near, far, max_dist, global roughness fallback
  ap: vec4f,       // thickness, intensity, steps, edge fade
  dims: vec4f,     // destination width, height, 0, 0
  inv_proj: mat4x4f,
  proj: mat4x4f,
  inv_view: mat4x4f,
  bc: vec4f,       // hemisphere ambient * 3, 0.5
};
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var t_scene: texture_2d<f32>;
@group(0) @binding(2) var t_normal: texture_2d<f32>;
@group(0) @binding(3) var t_depth: texture_depth_2d;
@group(0) @binding(4) var icube: texture_cube<f32>;
@group(0) @binding(5) var blut: texture_2d<f32>;
@group(0) @binding(6) var samp: sampler;
@group(0) @binding(7) var dsamp: sampler;

struct V { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> V {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return V(vec4f(p * 2.0 - 1.0, 0.0, 1.0), p);
}
/// WebGPU scene textures are stored flipped relative to GL framebuffer UV.
fn gpu_uv(uv: vec2f) -> vec2f { return vec2f(uv.x, 1.0 - uv.y); }
fn view_pos(uv: vec2f, d: f32) -> vec3f {
  let ndc = vec4f(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  let v = u.inv_proj * ndc;
  return v.xyz / v.w;
}
fn proj_uv(p: vec3f) -> vec2f {
  let c = u.proj * vec4f(p, 1.0);
  return c.xy / c.w * 0.5 + 0.5;
}
fn edge_fade(uv: vec2f) -> f32 {
  let e = min(uv, vec2f(1.0) - uv);
  return smoothstep(0.0, u.ap.w, min(e.x, e.y));
}

@fragment fn fs(v: V) -> @location(0) vec4f {
  let uv0 = gpu_uv(v.uv);
  let scene = textureSampleLevel(t_scene, samp, uv0, 0.0).rgb;
  let d = textureSampleLevel(t_depth, dsamp, uv0, 0u);
  if (d >= 0.9999) { return vec4f(scene, 1.0); }
  let P = view_pos(v.uv, d);
  let N = normalize(textureSampleLevel(t_normal, samp, uv0, 0.0).xyz * 2.0 - 1.0);
  let V = normalize(P);
  let R = normalize(reflect(V, N));
  let rough = clamp(textureSampleLevel(t_normal, samp, uv0, 0.0).a, 0.0, 1.0);
  let max_dist = u.pp.z;
  let thickness = u.ap.x;
  let intensity = u.ap.y;
  let steps = u.ap.z;
  let stride = 0.05 + rough * 0.18;

  var hit = false;
  var hit_uv = vec2f(0.0);
  var t_prev = 0.0;
  var t = stride;
  for (var i = 0; i < 24; i++) {
    if (f32(i) >= steps) { break; }
    let cur = P + R * t;
    let uv = proj_uv(cur);
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) { break; }
    let sd = textureSampleLevel(t_depth, dsamp, gpu_uv(uv), 0u);
    if (sd < 0.9999) {
      let sp = view_pos(uv, sd);
      let diff = cur.z - sp.z;
      if (diff <= 0.0 && diff > -thickness) {
        var lo = t_prev;
        var hi = t;
        for (var j = 0; j < 6; j++) {
          let mid = (lo + hi) * 0.5;
          let mp = P + R * mid;
          let muv = proj_uv(mp);
          let md = textureSampleLevel(t_depth, dsamp, gpu_uv(muv), 0u);
          let mdiff = mp.z - view_pos(muv, md).z;
          if (mdiff <= 0.0) { hi = mid; hit_uv = muv; }
          else { lo = mid; }
        }
        hit = true;
        break;
      }
    }
    t_prev = t;
    t += stride * (1.0 + f32(i) * 0.22);
    if (t > max_dist) { break; }
  }

  let Rw = normalize((u.inv_view * vec4f(R, 0.0)).xyz);
  let mip = rough * 6.0;
  let env = textureSampleLevel(icube, samp, Rw, mip).rgb;
  let hemi = mix(u.bc.rgb * u.bc.a, u.bc.rgb, Rw.y * 0.5 + 0.5);
  let env_luma = dot(env, vec3f(0.2126, 0.7152, 0.0722));
  let ibl = mix(hemi, env, smoothstep(0.0005, 0.002, env_luma));
  let ssr = textureSampleLevel(t_scene, samp, gpu_uv(clamp(hit_uv, vec2f(0.001), vec2f(0.999))), 0.0).rgb;
  let fade = select(0.0, edge_fade(hit_uv) * (1.0 - smoothstep(0.0, max_dist, t)), hit);
  let rough_mix = 1.0 - smoothstep(0.15, 0.95, rough);
  let fres = 0.04 + 0.96 * pow(1.0 - clamp(dot(N, -V), 0.0, 1.0), 5.0);
  let refl = mix(ibl, ssr, fade);
  return vec4f(scene + refl * fres * rough_mix * intensity, 1.0);
}
