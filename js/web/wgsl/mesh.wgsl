// WGSL of the web runtime's flat-colour meshes (ambient + one directional
// light), matching the WebGL2 program of the JS bridge output for output.
//
// Per-draw data lives in one read-only storage array indexed by
// `instance_index`; its 128-byte element is the runtime's 32-word draw record
// (model, normal matrix, colour, mesh id, blend flag, geometry id), so the
// records are uploaded verbatim.
struct Frame { vp: mat4x4f, light_dir: vec4f, light_color: vec4f, ambient: vec4f, view: mat4x4f };
struct Draw { model: mat4x4f, n: array<f32, 9>, color: array<f32, 4>, mesh: u32, blend: u32, geom: u32 };
@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var<storage, read> draws: array<Draw>;
struct V {
    @builtin(position) pos: vec4f,
    @location(0) normal: vec3f,
    @location(1) @interpolate(flat) color: vec4f,
};
@vertex fn vs(@location(0) position: vec3f, @location(1) normal: vec3f,
              @builtin(instance_index) i: u32) -> V {
    let m = draws[i].model;
    let n = mat3x3f(
        draws[i].n[0], draws[i].n[1], draws[i].n[2],
        draws[i].n[3], draws[i].n[4], draws[i].n[5],
        draws[i].n[6], draws[i].n[7], draws[i].n[8]);
    var o: V;
    o.normal = n * normal;
    o.color = vec4f(draws[i].color[0], draws[i].color[1], draws[i].color[2], draws[i].color[3]);
    o.pos = frame.vp * (m * vec4f(position, 1.0));
    return o;
}
// One record of the mesh store: the affine model matrix packed in three vec4,
// the three columns of the normal matrix and the colour.
@vertex fn vs_inst(@location(0) position: vec3f, @location(1) normal: vec3f,
                   @location(2) a0: vec4f, @location(3) a1: vec4f, @location(4) a2: vec4f,
                   @location(5) a3: vec4f, @location(6) a4: vec4f, @location(7) a5: vec4f,
                   @location(8) a6: vec4f) -> V {
    let m = mat4x4f(vec4f(a0.xyz, 0.0), vec4f(a0.w, a1.xy, 0.0),
                    vec4f(a1.zw, a2.x, 0.0), vec4f(a2.yzw, 1.0));
    var o: V;
    o.normal = mat3x3f(a3.xyz, a4.xyz, a5.xyz) * normal;
    o.color = a6;
    o.pos = frame.vp * (m * vec4f(position, 1.0));
    return o;
}
fn lit_rgb(v: V) -> vec3f {
    let n = normalize(v.normal);
    let d = max(dot(n, normalize(frame.light_dir.xyz)), 0.0);
    return v.color.rgb * (frame.ambient.rgb + frame.light_color.rgb * d);
}
@fragment fn fs(v: V) -> @location(0) vec4f {
    return vec4f(clamp(lit_rgb(v), vec3f(0.0), vec3f(1.0)), v.color.a);
}
/// Linear HDR colour of the simple scene, used as input of the post chain.
@fragment fn fs_linear(v: V) -> @location(0) vec4f {
    return vec4f(max(lit_rgb(v), vec3f(0.0)), v.color.a);
}
/// View-space normal pre-pass for SSAO (RGB = n * 0.5 + 0.5).
@fragment fn fs_normal(v: V, @builtin(front_facing) front: bool) -> @location(0) vec4f {
    var n = normalize(mat3x3f(frame.view[0].xyz, frame.view[1].xyz, frame.view[2].xyz)
                    * normalize(v.normal));
    if !front { n = -n; }
    return vec4f(n * 0.5 + 0.5, 1.0);
}
