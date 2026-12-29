// Constantes compartidas por la batería cherry3d vs three.js r188.
// Los shaders se copian literalmente de pkg/cherry3d/host.web/gl/*.blood y de
// bench/browser/gl-host.js para que ambos motores ejecuten el mismo GLSL ES 3.00.

export const W = 640, H = 360;
export const CLEAR = [0.05, 0.06, 0.09];
export const LIGHT_DIR = [0.25, 0.45, 0.85];
export const LIGHT_COLOR = [1.0, 1.0, 1.0];
export const AMBIENT = [0.10, 0.11, 0.14];
export const ALBEDOS = [[0.85, 0.35, 0.12], [0.20, 0.55, 0.75], [0.35, 0.70, 0.30]];

export const VERT_ONE_MAT = `#version 300 es
layout(location = 0) in vec3 position;
layout(location = 1) in vec3 normal;
uniform mat4 model_view_proj;
uniform vec3 base_color;
uniform vec3 light_dir;
uniform vec3 light_color;
uniform vec3 ambient;
out vec3 v_lit;
void main() {
    vec3 n = normalize(normal);
    float ndl = max(dot(n, normalize(light_dir)), 0.0);
    v_lit = base_color * (ambient + light_color * ndl);
    gl_Position = model_view_proj * vec4(position, 1.0);
}`;

export const VERT_SRC = `#version 300 es
layout(location = 0) in vec3 position;
layout(location = 1) in vec3 normal;
uniform mat4 model_view_proj;
uniform mat4 model;
uniform vec3 base_color;
uniform vec3 light_dir;
uniform vec3 light_color;
uniform vec3 ambient;
out vec3 v_lit;
void main() {
    vec3 n = normalize(mat3(model) * normal);
    float ndl = max(dot(n, normalize(light_dir)), 0.0);
    v_lit = base_color * (ambient + light_color * ndl);
    gl_Position = model_view_proj * vec4(position, 1.0);
}`;

export const FRAG_SRC = `#version 300 es
precision highp float;
in vec3 v_lit;
out vec4 out_color;
void main() {
    out_color = vec4(clamp(v_lit, 0.0, 1.0), 1.0);
}`;

export const VERT_INSTANCED = `#version 300 es
layout(location = 0) in vec3 position;
layout(location = 1) in vec3 normal;
layout(location = 2) in vec4 m_col0;
layout(location = 3) in vec4 m_col1;
layout(location = 4) in vec4 m_col2;
layout(location = 5) in vec4 m_col3;
uniform mat4 view_proj;
uniform vec3 base_color;
uniform vec3 light_dir;
uniform vec3 light_color;
uniform vec3 ambient;
out vec3 v_lit;
void main() {
    mat4 model = mat4(m_col0, m_col1, m_col2, m_col3);
    vec3 n = normalize(mat3(model) * normal);
    float ndl = max(dot(n, normalize(light_dir)), 0.0);
    v_lit = base_color * (ambient + light_color * ndl);
    gl_Position = view_proj * model * vec4(position, 1.0);
}`;

export const FRAG_INSTANCED = `#version 300 es
precision highp float;
in vec3 v_lit;
out vec4 out_color;
void main() {
    out_color = vec4(clamp(v_lit, 0.0, 1.0), 1.0);
}`;

// Cámara de la rejilla: escala con el número de columnas para que los `count`
// cubos queden encuadrados y la carga de fragmentos sea comparable.
export function gridCamera(cols, step = 1.6) {
  const span = Math.max(1, cols - 1) * step + 3.0;
  return { eye: [span * 0.62, span * 0.52, span * 0.88], target: [0, 0, 0],
           fov: 0.9, near: 0.1, far: span * 8, span };
}

export function cameraVp(cam, w = W, h = H) {
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const norm = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
  const z = norm(sub(cam.eye, cam.target));
  const x = norm(cross([0, 1, 0], z));
  const y = cross(z, x);
  const view = [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0,
                -dot(x, cam.eye), -dot(y, cam.eye), -dot(z, cam.eye), 1];
  const f = 1 / Math.tan(cam.fov / 2);
  const proj = [f / (w / h), 0, 0, 0, 0, f, 0, 0, 0, 0,
                cam.far / (cam.near - cam.far), -1, 0, 0,
                (cam.near * cam.far) / (cam.near - cam.far), 0];
  const out = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += proj[k * 4 + r] * view[c * 4 + k];
    out[c * 4 + r] = s;
  }
  return new Float32Array(out);
}

// Luz ortográfica de la escena de sombras (idéntica a web-shadow/main.blood).
export function shadowLightVp(cols, step = 1.6) {
  const eye = LIGHT_DIR.map((v) => v / Math.hypot(...LIGHT_DIR) * 60);
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const norm = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
  const z = norm(sub(eye, [0, 0, 0]));
  const x = norm(cross([0, 1, 0], z));
  const y = cross(z, x);
  const view = [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0,
                -dot(x, eye), -dot(y, eye), -dot(z, eye), 1];
  const span = (cols - 1) * step * 0.5 + 4.0;
  const proj = [1 / span, 0, 0, 0, 0, 1 / span, 0, 0, 0, 0,
                -1 / 159, -1, 0, 0, -1 / 159, 160 / 159];
  const out = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += proj[k * 4 + r] * view[c * 4 + k];
    out[c * 4 + r] = s;
  }
  return new Float32Array(out);
}

export function syncGl(gl) {
  gl.finish();
  const px = new Uint8Array(4);
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
}

export function readFrame(gl, w = W, h = H) {
  const px = new Uint8Array(w * h * 4);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
  return px;
}

export function comparePixels(a, b) {
  if (!a || !b || a.length !== b.length) return { comparable: false };
  let equal = 0, sum = 0, max = 0;
  for (let i = 0; i < a.length; i += 4) {
    let pxEqual = true;
    for (let c = 0; c < 3; c++) {
      const d = Math.abs(a[i + c] - b[i + c]);
      sum += d;
      if (d > max) max = d;
      if (d !== 0) pxEqual = false;
    }
    if (pxEqual) equal++;
  }
  const total = a.length / 4;
  return { comparable: true, exact_pixels: equal, total_pixels: total,
           exact_ratio: +(equal / total).toFixed(6),
           mean_abs_channel_diff: +(sum / (total * 3)).toFixed(4),
           max_channel_diff: max };
}

export function stats(samples) {
  const s = [...samples].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  const median = s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  return { n: s.length, min: +s[0].toFixed(4), median: +median.toFixed(4),
           max: +s[s.length - 1].toFixed(4), samples: samples.map((v) => +v.toFixed(4)) };
}

import { createGlHost } from './gl-host.js';

// Instancia un módulo wasm con el host WebGL2 de cherry3d y sincronización
// manual: una sincronización por lote, exactamente igual que en three.js.
// Acepta un WebAssembly.Module ya compilado (equivalente al parseo/compilación
// de los módulos ES de three.js, hecha una vez al cargar la página).
export async function instantiateBlood(canvas, wasm) {
  let instanceRef = null;
  const t0 = performance.now();
  const host = createGlHost(canvas, () => instanceRef.exports);
  if (!host) throw new Error('WebGL2 no disponible para cherry3d');
  const gl = canvas.getContext('webgl2');
  host.gl_end_frame = () => {};
  const sync = () => syncGl(gl);
  const t1 = performance.now();
  let instance;
  if (wasm instanceof WebAssembly.Module) {
    instance = await WebAssembly.instantiate(wasm, { env: host });
  } else {
    instance = (await WebAssembly.instantiate(wasm.slice(0), { env: host })).instance;
  }
  const t2 = performance.now();
  instanceRef = instance;
  host.setMemory(instance.exports.memory);
  if (instance.exports.__wasm_call_ctors) instance.exports.__wasm_call_ctors();
  const session = host.gl_create_session(W, H);
  if (!session) throw new Error('no se pudo crear la sesión WebGL2');
  const t3 = performance.now();
  const startupMs = t3 - t0;
  return { host, gl, instance, e: instance.exports, session, sync, startupMs,
           contextMs: t1 - t0, wasmMs: t2 - t1, sessionMs: t3 - t2 };
}

export function allocFloats(e, arr) {
  const ptr = e.blood_alloc(arr.length * 4, 4) >>> 0;
  if (!ptr) throw new Error('blood_alloc failed');
  new Float32Array(e.memory.buffer, ptr, arr.length).set(arr);
  return ptr;
}

export function allocBytes(e, arr) {
  const ptr = e.blood_alloc(arr.length, 4) >>> 0;
  if (!ptr) throw new Error('blood_alloc failed');
  new Uint8Array(e.memory.buffer, ptr, arr.length).set(arr);
  return ptr;
}
