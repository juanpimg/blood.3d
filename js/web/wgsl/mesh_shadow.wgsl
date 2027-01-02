// Depth-only vertex shader for the mesh store's instanced casters in the
// simple-scene shadow atlas. Binding 0 is the 512-byte shadow matrix slot:
// the light view-projection starts at offset 64 (after `vp`).
struct ShadowFrame { vp: mat4x4f, lvp: mat4x4f };
@group(0) @binding(0) var<uniform> shadow: ShadowFrame;
@group(0) @binding(1) var<storage, read> records: array<vec4f>;
@group(0) @binding(2) var<storage, read> bones: array<mat4x4f>;
@vertex fn vs_shadow(@location(0) position: vec3f, @location(1) normal: vec3f,
                     @location(2) a0: vec4f, @location(3) a1: vec4f, @location(4) a2: vec4f,
                     @location(5) a6: vec4f) -> @builtin(position) vec4f {
    let a = a0.xyz;
    let b = vec3f(a0.w, a1.xy);
    let c = vec3f(a1.zw, a2.x);
    let m = mat4x4f(vec4f(a, 0.0), vec4f(a0.w, a1.xy, 0.0),
                    vec4f(a1.zw, a2.x, 0.0), vec4f(a2.yzw, 1.0));
    let p = shadow.lvp * (m * vec4f(position, 1.0));
    // GL shadow matrices use [-1, 1] clip z; WebGPU depth is [0, 1].
    return vec4f(p.x, p.y, 0.5 * p.z + 0.5 * p.w, p.w);
}
