import { EXACT_SCENE_FIXTURE } from "./exact-scene-fixture.js";
import {
  EXACT_Q16_ONE,
  EXACT_SRGB_ENC_LUT,
  EXACT_GLSL,
  EXACT_WGSL,
  probeOps,
  probeExpected,
  encode_rgba8_plane_js,
  q16_dot3,
  q16_bary3,
  q16_rsqrt,
  q16_normalize3,
  q16_lambert,
  shadeEncodePixelJs,
  pbrEncodePixelJs,
  sh9EncodePixelJs,
  pbrFullEncodePixelJs,
  grainEncodePixelJs,
  vignetteEncodePixelJs,
  agxEncodePixelJs,
  EXACT_AGX_CURVE_LUT,
  EXACT_POW22_LUT,
  q16_pbr_direct,
  q16_sh9_eval,
  q16_film_grain,
  q16_vignette,
  q16_agx_apply,
  q16_mul,
  q16_add_sat,
  bayer4_nudge,
  srgb_encode_q16_u8_dither,
  q16_to_u8_linear,
  SH_COEFFS,
} from "./exact-tables.js";

const OPS = probeOps();

// Deterministic vectors: edge values + an LCG sequence (no Math.random).
function makeVectors(n) {
  const edges = [
    0, 1, 205, 206, 32768, 65536, 65535, -1, -65536, 2147483647,
    -2147483648, 2, -2, 12345, 50000, 100000, -205, -206, 255, 256,
  ];
  const out = [];
  const push = (v) => out.push([v[0] | 0, v[1] | 0, v[2] | 0, v[3] | 0]);
  for (let i = 0; i < 16; i++) {
    push([
      edges[i % edges.length],
      edges[(i * 7 + 3) % edges.length],
      edges[(i * 5 + 1) % edges.length],
      edges[(i * 3 + 2) % edges.length],
    ]);
  }
  let state = 0x9e3779b9;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) | 0;
    return state;
  };
  while (out.length < n) {
    const a = next();
    const b = next();
    const c = next() % 200000;
    const d = (next() % 260) - 130;
    push([a, b, c, d]);
  }
  return out;
}

function compareOp(op, vectors, got) {
  let mismatches = 0;
  let first = null;
  for (let i = 0; i < vectors.length; i++) {
    const exp = probeExpected(op, vectors[i]);
    const g = got[i];
    for (let k = 0; k < 4; k++) {
      if (g[k] !== exp[k]) {
        mismatches++;
        if (!first) first = { index: i, input: vectors[i], expected: exp, got: [...g] };
        break;
      }
    }
  }
  return { mismatches, first };
}

const GL_VS = `#version 300 es
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const GL_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp isampler2D;
uniform isampler2D uInput;
uniform int uOp;
out vec4 fragColor;
${EXACT_GLSL}
void main() {
  ivec2 c = ivec2(int(gl_FragCoord.x), 0);
  ivec4 v = texelFetch(uInput, c, 0);
  int a = v.x; int b = v.y; int c3 = v.z; int d = v.w;
  int b0 = 0; int b1 = 0; int b2 = 0; int b3 = 0;
  if (uOp == 0) {
    b0 = srgb_encode_q16_u8_dither_impl(a, d);
    b1 = srgb_encode_q16_u8_dither_impl(b, d);
    b2 = srgb_encode_q16_u8_dither_impl(c3, d);
    b3 = q16_to_u8_linear_impl(65536);
  } else if (uOp == 1) {
    b0 = q16_to_u8_linear_impl(a);
  } else if (uOp == 2) {
    b0 = srgb_encode_q16_u8_impl(a);
  } else if (uOp == 3) {
    b0 = srgb_encode_q16_u8_dither_impl(a, b);
  } else if (uOp == 4) {
    b0 = srgb_encode_q16_u8_lut(a);
  } else if (uOp == 5) {
    uint r = uint(q16_mul(a, b));
    b0 = int(r & 255u); b1 = int((r >> 8u) & 255u); b2 = int((r >> 16u) & 255u); b3 = int((r >> 24u) & 255u);
  } else if (uOp == 6) {
    uint r = uint(q16_add_sat(a, b));
    b0 = int(r & 255u); b1 = int((r >> 8u) & 255u); b2 = int((r >> 16u) & 255u); b3 = int((r >> 24u) & 255u);
  } else if (uOp == 7) {
    uint r = uint(q16_sub_sat(a, b));
    b0 = int(r & 255u); b1 = int((r >> 8u) & 255u); b2 = int((r >> 16u) & 255u); b3 = int((r >> 24u) & 255u);
  }
  fragColor = vec4(float(b0), float(b1), float(b2), float(b3)) / 255.0;
}`;

function compileGL(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    throw new Error("shader compile failed: " + log);
  }
  return sh;
}

async function runGL2(vectors) {
  const n = vectors.length;
  const canvas = document.createElement("canvas");
  canvas.width = n;
  canvas.height = 1;
  document.body.appendChild(canvas);
  const gl = canvas.getContext("webgl2", { antialias: false, preserveDrawingBuffer: true });
  if (!gl) return { ok: false, error: "no webgl2" };
  const prog = gl.createProgram();
  gl.attachShader(prog, compileGL(gl, gl.VERTEX_SHADER, GL_VS));
  gl.attachShader(prog, compileGL(gl, gl.FRAGMENT_SHADER, GL_FS));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    return { ok: false, error: "link failed: " + gl.getProgramInfoLog(prog) };
  }
  gl.useProgram(prog);

  const input = new Int32Array(n * 4);
  for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) input[i * 4 + k] = vectors[i][k];
  const inTex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, inTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32I, n, 1, 0, gl.RGBA_INTEGER, gl.INT, input);

  const lutData = new Int32Array(EXACT_SRGB_ENC_LUT.length);
  for (let i = 0; i < lutData.length; i++) lutData[i] = EXACT_SRGB_ENC_LUT[i];
  const lutTex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, lutTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32I, lutData.length, 1, 0, gl.RED_INTEGER, gl.INT, lutData);

  const outTex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE2);
  gl.bindTexture(gl.TEXTURE_2D, outTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, n, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, outTex, 0);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
    return { ok: false, error: "fbo incomplete" };
  }

  gl.uniform1i(gl.getUniformLocation(prog, "uInput"), 0);
  gl.uniform1i(gl.getUniformLocation(prog, "exact_lut"), 1);
  const opLoc = gl.getUniformLocation(prog, "uOp");
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.viewport(0, 0, n, 1);

  const results = {};
  const out = new Uint8Array(n * 4);
  for (let op = 0; op < OPS.length; op++) {
    gl.uniform1i(opLoc, op);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.readPixels(0, 0, n, 1, gl.RGBA, gl.UNSIGNED_BYTE, out);
    const got = [];
    for (let i = 0; i < n; i++) got.push([out[i * 4], out[i * 4 + 1], out[i * 4 + 2], out[i * 4 + 3]]);
    results[OPS[op]] = compareOp(OPS[op], vectors, got);
  }
  canvas.remove();
  return { ok: true, results };
}

const WGSL_MAIN = `
@group(0) @binding(0) var<storage, read> inp: array<vec4<i32>>;
@group(0) @binding(1) var<storage, read_write> outp: array<u32>;
@group(0) @binding(3) var<uniform> uop: u32;
${EXACT_WGSL}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  if (idx >= arrayLength(&inp)) { return; }
  let v = inp[idx];
  let a = v.x; let b = v.y; let c3 = v.z; let d = v.w;
  var b0 = 0i; var b1 = 0i; var b2 = 0i; var b3 = 0i;
  if (uop == 0u) {
    b0 = srgb_encode_q16_u8_dither_impl(a, d);
    b1 = srgb_encode_q16_u8_dither_impl(b, d);
    b2 = srgb_encode_q16_u8_dither_impl(c3, d);
    b3 = q16_to_u8_linear_impl(65536);
  } else if (uop == 1u) {
    b0 = q16_to_u8_linear_impl(a);
  } else if (uop == 2u) {
    b0 = srgb_encode_q16_u8_impl(a);
  } else if (uop == 3u) {
    b0 = srgb_encode_q16_u8_dither_impl(a, b);
  } else if (uop == 4u) {
    b0 = srgb_encode_q16_u8_lut(a);
  } else if (uop == 5u) {
    let r = bitcast<u32>(q16_mul(a, b));
    b0 = i32(r & 255u); b1 = i32((r >> 8u) & 255u); b2 = i32((r >> 16u) & 255u); b3 = i32((r >> 24u) & 255u);
  } else if (uop == 6u) {
    let r = bitcast<u32>(q16_add_sat(a, b));
    b0 = i32(r & 255u); b1 = i32((r >> 8u) & 255u); b2 = i32((r >> 16u) & 255u); b3 = i32((r >> 24u) & 255u);
  } else if (uop == 7u) {
    let r = bitcast<u32>(q16_sub_sat(a, b));
    b0 = i32(r & 255u); b1 = i32((r >> 8u) & 255u); b2 = i32((r >> 16u) & 255u); b3 = i32((r >> 24u) & 255u);
  }
  outp[idx] = bitcast<u32>(b0) | (bitcast<u32>(b1) << 8u) | (bitcast<u32>(b2) << 16u) | (bitcast<u32>(b3) << 24u);
}`;

async function runWGPU(vectors) {
  if (!navigator.gpu) return { ok: false, error: "no navigator.gpu" };
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) return { ok: false, error: "no adapter" };
  const device = await adapter.requestDevice();
  const n = vectors.length;
  const module = device.createShaderModule({ code: WGSL_MAIN });
  const info = await module.getCompilationInfo();
  for (const m of info.messages) {
    if (m.type === "error") return { ok: false, error: "wgsl compile: " + m.message };
  }
  const pipeline = await device.createComputePipelineAsync({
    layout: "auto",
    compute: { module, entryPoint: "main" },
  });

  const input = new Int32Array(n * 4);
  for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) input[i * 4 + k] = vectors[i][k];
  const inBuf = device.createBuffer({
    size: input.byteLength,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(inBuf, 0, input);

  const outBuf = device.createBuffer({
    size: n * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
  });
  const readBuf = device.createBuffer({
    size: n * 4,
    usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  });
  const lutData = new Int32Array(EXACT_SRGB_ENC_LUT);
  const lutBuf = device.createBuffer({
    size: lutData.byteLength,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(lutBuf, 0, lutData);

  const opBuf = device.createBuffer({
    size: 16,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });

  const bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: inBuf } },
      { binding: 1, resource: { buffer: outBuf } },
      { binding: 2, resource: { buffer: lutBuf } },
      { binding: 3, resource: { buffer: opBuf } },
    ],
  });

  const results = {};
  const groups = Math.ceil(n / 64);
  for (let op = 0; op < OPS.length; op++) {
    device.queue.writeBuffer(opBuf, 0, new Uint32Array([op, 0, 0, 0]));
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindGroup);
    pass.dispatchWorkgroups(groups);
    pass.end();
    encoder.copyBufferToBuffer(outBuf, 0, readBuf, 0, n * 4);
    device.queue.submit([encoder.finish()]);
    await readBuf.mapAsync(GPUMapMode.READ);
    const u32 = new Uint32Array(readBuf.getMappedRange().slice(0));
    readBuf.unmap();
    const got = [];
    for (let i = 0; i < n; i++) {
      const w = u32[i];
      got.push([w & 255, (w >>> 8) & 255, (w >>> 16) & 255, (w >>> 24) & 255]);
    }
    results[OPS[op]] = compareOp(OPS[op], vectors, got);
  }
  return { ok: true, results };
}


function makePlane(w, h) {
  const hdr = new Int32Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      hdr[idx * 4] = ((idx * 257) % 70000) - 2000;
      hdr[idx * 4 + 1] = ((idx * 997) % 66000) - 100;
      hdr[idx * 4 + 2] = (idx * 131) % 65537;
      hdr[idx * 4 + 3] = ((idx * 511) % 70000) - 1000;
    }
  }
  return hdr;
}

function compareBytes(exp, got) {
  let mismatches = 0;
  let first = null;
  for (let i = 0; i < exp.length; i++) {
    if (exp[i] !== got[i]) {
      mismatches++;
      if (!first) first = { byte: i, expected: exp[i], got: got[i] };
    }
  }
  return { mismatches, first };
}

const GL_PLANE_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp isampler2D;
uniform isampler2D uInput;
out vec4 fragColor;
${EXACT_GLSL}
void main() {
  ivec2 c = ivec2(int(gl_FragCoord.x), int(gl_FragCoord.y));
  ivec4 v = texelFetch(uInput, c, 0);
  int dn = bayer4_nudge(c.x, c.y);
  int r = srgb_encode_q16_u8_dither_impl(v.x, dn);
  int g = srgb_encode_q16_u8_dither_impl(v.y, dn);
  int b = srgb_encode_q16_u8_dither_impl(v.z, dn);
  int a = q16_to_u8_linear_impl(v.w);
  fragColor = vec4(float(r), float(g), float(b), float(a)) / 255.0;
}`;

async function runPlaneGL2(hdr, w, h) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  document.body.appendChild(canvas);
  const gl = canvas.getContext("webgl2", { antialias: false, preserveDrawingBuffer: true });
  if (!gl) return { ok: false, error: "no webgl2" };
  const prog = gl.createProgram();
  gl.attachShader(prog, compileGL(gl, gl.VERTEX_SHADER, GL_VS));
  gl.attachShader(prog, compileGL(gl, gl.FRAGMENT_SHADER, GL_PLANE_FS));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    return { ok: false, error: "link failed: " + gl.getProgramInfoLog(prog) };
  }
  gl.useProgram(prog);
  const inTex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, inTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32I, w, h, 0, gl.RGBA_INTEGER, gl.INT, hdr);
  const lutData = new Int32Array(EXACT_SRGB_ENC_LUT);
  const lutTex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, lutTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32I, lutData.length, 1, 0, gl.RED_INTEGER, gl.INT, lutData);
  const outTex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE2);
  gl.bindTexture(gl.TEXTURE_2D, outTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, outTex, 0);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
    return { ok: false, error: "fbo incomplete" };
  }
  gl.uniform1i(gl.getUniformLocation(prog, "uInput"), 0);
  gl.uniform1i(gl.getUniformLocation(prog, "exact_lut"), 1);
  gl.bindVertexArray(gl.createVertexArray());
  gl.viewport(0, 0, w, h);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  const out = new Uint8Array(w * h * 4);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, out);
  canvas.remove();
  return compareBytes(encode_rgba8_plane_js(hdr, w, h, true), out);
}

const WGSL_PLANE_MAIN = `
@group(0) @binding(0) var<storage, read> inp: array<vec4<i32>>;
@group(0) @binding(1) var<storage, read_write> outp: array<u32>;
@group(0) @binding(3) var<uniform> dims: vec2<u32>;
${EXACT_WGSL}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  if (idx >= arrayLength(&inp)) { return; }
  let w = dims.x;
  let x = i32(idx % w);
  let y = i32(idx / w);
  let v = inp[idx];
  let dn = bayer4_nudge(x, y);
  let r = srgb_encode_q16_u8_dither_impl(v.x, dn);
  let g = srgb_encode_q16_u8_dither_impl(v.y, dn);
  let b = srgb_encode_q16_u8_dither_impl(v.z, dn);
  let a = q16_to_u8_linear_impl(v.w);
  outp[idx] = bitcast<u32>(r) | (bitcast<u32>(g) << 8u) | (bitcast<u32>(b) << 16u) | (bitcast<u32>(a) << 24u);
}`;

async function runPlaneWGPU(hdr, w, h) {
  if (!navigator.gpu) return { ok: false, error: "no navigator.gpu" };
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) return { ok: false, error: "no adapter" };
  const device = await adapter.requestDevice();
  const n = w * h;
  const module = device.createShaderModule({ code: WGSL_PLANE_MAIN });
  const info = await module.getCompilationInfo();
  for (const m of info.messages) {
    if (m.type === "error") return { ok: false, error: "wgsl compile: " + m.message };
  }
  const pipeline = await device.createComputePipelineAsync({
    layout: "auto",
    compute: { module, entryPoint: "main" },
  });
  const inBuf = device.createBuffer({ size: hdr.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(inBuf, 0, hdr);
  const outBuf = device.createBuffer({ size: n * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
  const readBuf = device.createBuffer({ size: n * 4, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
  const lutData = new Int32Array(EXACT_SRGB_ENC_LUT);
  const lutBuf = device.createBuffer({ size: lutData.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(lutBuf, 0, lutData);
  const dimsBuf = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(dimsBuf, 0, new Uint32Array([w, h, 0, 0]));
  const bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: inBuf } },
      { binding: 1, resource: { buffer: outBuf } },
      { binding: 2, resource: { buffer: lutBuf } },
      { binding: 3, resource: { buffer: dimsBuf } },
    ],
  });
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginComputePass();
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, bindGroup);
  pass.dispatchWorkgroups(Math.ceil(n / 64));
  pass.end();
  encoder.copyBufferToBuffer(outBuf, 0, readBuf, 0, n * 4);
  device.queue.submit([encoder.finish()]);
  await readBuf.mapAsync(GPUMapMode.READ);
  const u32 = new Uint32Array(readBuf.getMappedRange().slice(0));
  readBuf.unmap();
  const got = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const v = u32[i];
    got[i * 4] = v & 255;
    got[i * 4 + 1] = (v >>> 8) & 255;
    got[i * 4 + 2] = (v >>> 16) & 255;
    got[i * 4 + 3] = (v >>> 24) & 255;
  }
  return compareBytes(encode_rgba8_plane_js(hdr, w, h, true), got);
}


const SHADE_OPS = ["dot3", "rsqrt", "lambert", "bary_x", "bary_y", "bary_z", "norm_x", "norm_y", "norm_z", "shade_pixel", "pbr_pixel", "sh9_pixel", "pbr_full_pixel", "grain_pixel", "vignette_pixel", "agx_pixel"];

function packI32(v) {
  const r = v >>> 0;
  return [r & 255, (r >>> 8) & 255, (r >>> 16) & 255, (r >>> 24) & 255];
}

function makeShadeVectors(n) {
  const edges = [0, 65536, 32768, -65536, 131072, -131072, 1, -1, 46341, 23170, 92682, 98304, -32768, 16384, -16384, 65535];
  const out = [];
  for (let i = 0; i < 16; i++) {
    const v = [];
    for (let k = 0; k < 16; k++) v.push(edges[(i * 5 + k * 3 + 1) % edges.length] | 0);
    out.push(v);
  }
  let state = 0x1234567;
  const next = () => { state = (Math.imul(state, 1664525) + 1013904223) | 0; return state; };
  while (out.length < n) {
    const v = [];
    for (let k = 0; k < 16; k++) v.push(((next() % 131072) - 65536) | 0);
    v[3] = next() % 65537;
    v[7] = next() % 65537;
    out.push(v);
  }
  for (let i = 1; i <= 4; i++) out[n - i][0] = -1;
  for (const v of out) {
    v[4] = Math.abs(v[4]) % 64;
    v[5] = Math.abs(v[5]) % 64;
    v[6] = (Math.abs(v[6]) % 63) + 1;
    v[7] = (Math.abs(v[7]) % 63) + 1;
  }
  return out;
}

function shadeExpected(op, v) {
  const a = [v[0], v[1], v[2]];
  const b = [v[4], v[5], v[6]];
  if (op === "dot3") return packI32(q16_dot3(a, b));
  if (op === "rsqrt") return packI32(q16_rsqrt(v[0]));
  if (op === "lambert") return packI32(q16_lambert(a, b));
  if (op.startsWith("bary_")) {
    const r = q16_bary3(v[0], v[1], v[2], [v[4], v[5], v[6]], [v[8], v[9], v[10]], [v[12], v[13], v[14]]);
    return packI32(op === "bary_x" ? r[0] : op === "bary_y" ? r[1] : r[2]);
  }
  if (op.startsWith("norm_")) {
    const r = q16_normalize3(a);
    return packI32(op === "norm_x" ? r[0] : op === "norm_y" ? r[1] : r[2]);
  }
  if (op === "shade_pixel") return shadeEncodePixelJs(v);
  if (op === "pbr_pixel") return pbrEncodePixelJs(v);
  if (op === "sh9_pixel") return sh9EncodePixelJs(v);
  if (op === "pbr_full_pixel") return pbrFullEncodePixelJs(v);
  if (op === "grain_pixel") return grainEncodePixelJs(v);
  if (op === "vignette_pixel") return vignetteEncodePixelJs(v);
  if (op === "agx_pixel") return agxEncodePixelJs(v);
  return [0, 0, 0, 0];
}

function compareShade(op, vectors, got) {
  let mismatches = 0;
  let first = null;
  for (let i = 0; i < vectors.length; i++) {
    const exp = shadeExpected(op, vectors[i]);
    const g = got[i];
    for (let k = 0; k < 4; k++) {
      if (g[k] !== exp[k]) {
        mismatches++;
        if (!first) first = { index: i, op, expected: exp, got: [...g] };
        break;
      }
    }
  }
  return { mismatches, first };
}

const GL_SHADE_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp isampler2D;
uniform isampler2D uIn0;
uniform isampler2D uIn1;
uniform isampler2D uIn2;
uniform isampler2D uIn3;
uniform int uOp;
out vec4 fragColor;
${EXACT_GLSL}
void main() {
  ivec2 c = ivec2(int(gl_FragCoord.x), 0);
  ivec4 A = texelFetch(uIn0, c, 0);
  ivec4 B = texelFetch(uIn1, c, 0);
  ivec4 C = texelFetch(uIn2, c, 0);
  ivec4 D = texelFetch(uIn3, c, 0);
  int r = 0;
  if (uOp == 0) { r = q16_dot3(ivec3(A.x, A.y, A.z), ivec3(B.x, B.y, B.z)); }
  else if (uOp == 1) { r = q16_rsqrt(A.x); }
  else if (uOp == 2) { r = q16_lambert(ivec3(A.x, A.y, A.z), ivec3(B.x, B.y, B.z)); }
  else if (uOp >= 3 && uOp <= 5) {
    ivec3 v = q16_bary3(A.x, A.y, A.z, ivec3(B.x, B.y, B.z), ivec3(C.x, C.y, C.z), ivec3(D.x, D.y, D.z));
    r = uOp == 3 ? v.x : (uOp == 4 ? v.y : v.z);
  } else if (uOp >= 6 && uOp <= 8) {
    ivec3 v = q16_normalize3(ivec3(A.x, A.y, A.z));
    r = uOp == 6 ? v.x : (uOp == 7 ? v.y : v.z);
  }
  if (uOp == 9) {
    ivec4 c = exact_shade_pixel(
      ivec3(A.y, A.z, A.w),
      ivec3(B.x, B.y, B.z), ivec3(B.w, C.x, C.y), ivec3(C.z, C.w, D.x),
      ivec3(D.y, D.z, D.w), A.x);
    int b0 = srgb_encode_q16_u8_dither_impl(c.x, 0);
    int b1 = srgb_encode_q16_u8_dither_impl(c.y, 0);
    int b2 = srgb_encode_q16_u8_dither_impl(c.z, 0);
    int b3 = q16_to_u8_linear_impl(c.w);
    fragColor = vec4(float(b0), float(b1), float(b2), float(b3)) / 255.0;
    return;
  }
  if (uOp >= 10 && uOp <= 12) {
    ivec3 c;
    if (uOp == 10) {
      c = q16_pbr_direct(ivec3(A.x, A.y, A.z), ivec3(B.x, B.y, B.z), ivec3(C.x, C.y, C.z),
                         ivec3(D.x, D.y, D.z), ivec3(65536, 65536, 65536), A.w, B.w);
    } else if (uOp == 11) {
      c = q16_sh9_eval_fixed(ivec3(A.x, A.y, A.z));
    } else {
      c = exact_shade_pbr_pixel(ivec3(A.x, A.y, A.z), ivec3(B.x, B.y, B.z),
                                ivec3(C.x, C.y, C.z), ivec3(D.x, D.y, D.z),
                                A.w, B.w, C.w);
    }
    int b0 = srgb_encode_q16_u8_dither_impl(c.x, 0);
    int b1 = srgb_encode_q16_u8_dither_impl(c.y, 0);
    int b2 = srgb_encode_q16_u8_dither_impl(c.z, 0);
    int b3 = q16_to_u8_linear_impl(65536);
    fragColor = vec4(float(b0), float(b1), float(b2), float(b3)) / 255.0;
    return;
  }
  if (uOp >= 13 && uOp <= 15) {
    ivec3 c;
    if (uOp == 13) {
      c = q16_film_grain(A.x, A.y, A.z, uint(B.x), uint(B.y), uint(B.z), A.w);
    } else if (uOp == 14) {
      c = q16_vignette(A.x, A.y, A.z, uint(B.x), uint(B.y), uint(B.z), uint(B.w), A.w);
    } else {
      c = q16_agx_apply(ivec3(A.x, A.y, A.z));
    }
    int b0 = srgb_encode_q16_u8_dither_impl(c.x, 0);
    int b1 = srgb_encode_q16_u8_dither_impl(c.y, 0);
    int b2 = srgb_encode_q16_u8_dither_impl(c.z, 0);
    int b3 = q16_to_u8_linear_impl(65536);
    fragColor = vec4(float(b0), float(b1), float(b2), float(b3)) / 255.0;
    return;
  }
  uint ur = uint(r);
  int b0 = int(ur & 255u); int b1 = int((ur >> 8u) & 255u);
  int b2 = int((ur >> 16u) & 255u); int b3 = int((ur >> 24u) & 255u);
  fragColor = vec4(float(b0), float(b1), float(b2), float(b3)) / 255.0;
}`;

async function runShadeGL2(vectors) {
  const n = vectors.length;
  const canvas = document.createElement("canvas");
  canvas.width = n; canvas.height = 1;
  document.body.appendChild(canvas);
  const gl = canvas.getContext("webgl2", { antialias: false, preserveDrawingBuffer: true });
  if (!gl) return { ok: false, error: "no webgl2" };
  const prog = gl.createProgram();
  gl.attachShader(prog, compileGL(gl, gl.VERTEX_SHADER, GL_VS));
  gl.attachShader(prog, compileGL(gl, gl.FRAGMENT_SHADER, GL_SHADE_FS));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    return { ok: false, error: "link failed: " + gl.getProgramInfoLog(prog) };
  }
  gl.useProgram(prog);
  const names = ["uIn0", "uIn1", "uIn2", "uIn3"];
  for (let t = 0; t < 4; t++) {
    const data = new Int32Array(n * 4);
    for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) data[i * 4 + k] = vectors[i][t * 4 + k];
    const tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + t);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32I, n, 1, 0, gl.RGBA_INTEGER, gl.INT, data);
    gl.uniform1i(gl.getUniformLocation(prog, names[t]), t);
  }
  const lutData = new Int32Array(EXACT_SRGB_ENC_LUT);
  const lutTex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE4);
  gl.bindTexture(gl.TEXTURE_2D, lutTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32I, lutData.length, 1, 0, gl.RED_INTEGER, gl.INT, lutData);
  gl.uniform1i(gl.getUniformLocation(prog, "exact_lut"), 4);
  const extraLuts = [EXACT_AGX_CURVE_LUT, EXACT_POW22_LUT];
  const extraNames = ["exact_agx_lut", "exact_pow22_lut"];
  for (let li = 0; li < 2; li++) {
    const ld = new Int32Array(extraLuts[li]);
    const lt = gl.createTexture();
    gl.activeTexture(gl.TEXTURE6 + li);
    gl.bindTexture(gl.TEXTURE_2D, lt);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32I, ld.length, 1, 0, gl.RED_INTEGER, gl.INT, ld);
    gl.uniform1i(gl.getUniformLocation(prog, extraNames[li]), 6 + li);
  }
  const outTex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE5);
  gl.bindTexture(gl.TEXTURE_2D, outTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, n, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, outTex, 0);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
    return { ok: false, error: "fbo incomplete" };
  }
  const opLoc = gl.getUniformLocation(prog, "uOp");
  gl.bindVertexArray(gl.createVertexArray());
  gl.viewport(0, 0, n, 1);
  const results = {};
  const out = new Uint8Array(n * 4);
  for (let op = 0; op < SHADE_OPS.length; op++) {
    gl.uniform1i(opLoc, op);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.readPixels(0, 0, n, 1, gl.RGBA, gl.UNSIGNED_BYTE, out);
    const got = [];
    for (let i = 0; i < n; i++) got.push([out[i * 4], out[i * 4 + 1], out[i * 4 + 2], out[i * 4 + 3]]);
    results[SHADE_OPS[op]] = compareShade(SHADE_OPS[op], vectors, got);
  }
  canvas.remove();
  return { ok: true, results };
}

const WGSL_SHADE_MAIN = `
@group(0) @binding(0) var<storage, read> inp: array<vec4<i32>>;
@group(0) @binding(1) var<storage, read_write> outp: array<u32>;
@group(0) @binding(3) var<uniform> uop: u32;
${EXACT_WGSL}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  if (idx >= arrayLength(&inp) / 4u) { return; }
  let A = inp[idx * 4u];
  let B = inp[idx * 4u + 1u];
  let C = inp[idx * 4u + 2u];
  let D = inp[idx * 4u + 3u];
  var r = 0i;
  if (uop == 0u) { r = q16_dot3(vec3<i32>(A.x, A.y, A.z), vec3<i32>(B.x, B.y, B.z)); }
  else if (uop == 1u) { r = q16_rsqrt(A.x); }
  else if (uop == 2u) { r = q16_lambert(vec3<i32>(A.x, A.y, A.z), vec3<i32>(B.x, B.y, B.z)); }
  else if (uop >= 3u && uop <= 5u) {
    let v = q16_bary3(A.x, A.y, A.z, vec3<i32>(B.x, B.y, B.z), vec3<i32>(C.x, C.y, C.z), vec3<i32>(D.x, D.y, D.z));
    r = select(select(v.z, v.y, uop == 4u), v.x, uop == 3u);
  } else if (uop >= 6u && uop <= 8u) {
    let v = q16_normalize3(vec3<i32>(A.x, A.y, A.z));
    r = select(select(v.z, v.y, uop == 7u), v.x, uop == 6u);
  }
  if (uop == 9u) {
    let c = exact_shade_pixel(
      vec3<i32>(A.y, A.z, A.w),
      vec3<i32>(B.x, B.y, B.z), vec3<i32>(B.w, C.x, C.y), vec3<i32>(C.z, C.w, D.x),
      vec3<i32>(D.y, D.z, D.w), A.x);
    let e0 = srgb_encode_q16_u8_dither_impl(c.x, 0);
    let e1 = srgb_encode_q16_u8_dither_impl(c.y, 0);
    let e2 = srgb_encode_q16_u8_dither_impl(c.z, 0);
    let e3 = q16_to_u8_linear_impl(c.w);
    outp[idx] = bitcast<u32>(e0) | (bitcast<u32>(e1) << 8u) | (bitcast<u32>(e2) << 16u) | (bitcast<u32>(e3) << 24u);
    return;
  }
  if (uop >= 10u && uop <= 12u) {
    var c = vec3<i32>(0);
    if (uop == 10u) {
      c = q16_pbr_direct(vec3<i32>(A.x, A.y, A.z), vec3<i32>(B.x, B.y, B.z), vec3<i32>(C.x, C.y, C.z),
                         vec3<i32>(D.x, D.y, D.z), vec3<i32>(65536, 65536, 65536), A.w, B.w);
    } else if (uop == 11u) {
      c = q16_sh9_eval_fixed(vec3<i32>(A.x, A.y, A.z));
    } else {
      c = exact_shade_pbr_pixel(vec3<i32>(A.x, A.y, A.z), vec3<i32>(B.x, B.y, B.z),
                                vec3<i32>(C.x, C.y, C.z), vec3<i32>(D.x, D.y, D.z),
                                A.w, B.w, C.w);
    }
    let e0 = srgb_encode_q16_u8_dither_impl(c.x, 0);
    let e1 = srgb_encode_q16_u8_dither_impl(c.y, 0);
    let e2 = srgb_encode_q16_u8_dither_impl(c.z, 0);
    let e3 = q16_to_u8_linear_impl(65536);
    outp[idx] = bitcast<u32>(e0) | (bitcast<u32>(e1) << 8u) | (bitcast<u32>(e2) << 16u) | (bitcast<u32>(e3) << 24u);
    return;
  }
  if (uop >= 13u && uop <= 15u) {
    var c = vec3<i32>(0);
    if (uop == 13u) {
      c = q16_film_grain(A.x, A.y, A.z, bitcast<u32>(B.x), bitcast<u32>(B.y), bitcast<u32>(B.z), A.w);
    } else if (uop == 14u) {
      c = q16_vignette(A.x, A.y, A.z, bitcast<u32>(B.x), bitcast<u32>(B.y), bitcast<u32>(B.z), bitcast<u32>(B.w), A.w);
    } else {
      c = q16_agx_apply(vec3<i32>(A.x, A.y, A.z));
    }
    let e0 = srgb_encode_q16_u8_dither_impl(c.x, 0);
    let e1 = srgb_encode_q16_u8_dither_impl(c.y, 0);
    let e2 = srgb_encode_q16_u8_dither_impl(c.z, 0);
    let e3 = q16_to_u8_linear_impl(65536);
    outp[idx] = bitcast<u32>(e0) | (bitcast<u32>(e1) << 8u) | (bitcast<u32>(e2) << 16u) | (bitcast<u32>(e3) << 24u);
    return;
  }
  outp[idx] = bitcast<u32>(r);
}`;

async function runShadeWGPU(vectors) {
  if (!navigator.gpu) return { ok: false, error: "no navigator.gpu" };
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) return { ok: false, error: "no adapter" };
  const device = await adapter.requestDevice();
  const n = vectors.length;
  const module = device.createShaderModule({ code: WGSL_SHADE_MAIN });
  const info = await module.getCompilationInfo();
  for (const m of info.messages) {
    if (m.type === "error") return { ok: false, error: "wgsl compile: " + m.message };
  }
  const pipeline = await device.createComputePipelineAsync({
    layout: "auto",
    compute: { module, entryPoint: "main" },
  });
  const input = new Int32Array(n * 16);
  for (let i = 0; i < n; i++) for (let k = 0; k < 16; k++) input[i * 16 + k] = vectors[i][k];
  const inBuf = device.createBuffer({ size: input.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(inBuf, 0, input);
  const outBuf = device.createBuffer({ size: n * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
  const readBuf = device.createBuffer({ size: n * 4, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
  const lutData = new Int32Array(EXACT_SRGB_ENC_LUT);
  const lutBuf = device.createBuffer({ size: lutData.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(lutBuf, 0, lutData);
  const agxData = new Int32Array(EXACT_AGX_CURVE_LUT);
  const agxBuf = device.createBuffer({ size: agxData.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(agxBuf, 0, agxData);
  const pow22Data = new Int32Array(EXACT_POW22_LUT);
  const pow22Buf = device.createBuffer({ size: pow22Data.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(pow22Buf, 0, pow22Data);
  const opBuf = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: inBuf } },
      { binding: 1, resource: { buffer: outBuf } },
      { binding: 2, resource: { buffer: lutBuf } },
      { binding: 3, resource: { buffer: opBuf } },
      { binding: 4, resource: { buffer: agxBuf } },
      { binding: 5, resource: { buffer: pow22Buf } },
    ],
  });
  const results = {};
  for (let op = 0; op < SHADE_OPS.length; op++) {
    device.queue.writeBuffer(opBuf, 0, new Uint32Array([op, 0, 0, 0]));
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindGroup);
    pass.dispatchWorkgroups(Math.ceil(n / 64));
    pass.end();
    encoder.copyBufferToBuffer(outBuf, 0, readBuf, 0, n * 4);
    device.queue.submit([encoder.finish()]);
    await readBuf.mapAsync(GPUMapMode.READ);
    const u32 = new Uint32Array(readBuf.getMappedRange().slice(0));
    readBuf.unmap();
    const got = [];
    for (let i = 0; i < n; i++) {
      const w = u32[i];
      got.push([w & 255, (w >>> 8) & 255, (w >>> 16) & 255, (w >>> 24) & 255]);
    }
    results[SHADE_OPS[op]] = compareShade(SHADE_OPS[op], vectors, got);
  }
  return { ok: true, results };
}


// ---------------------------------------------------------------------------
// End-to-end multi-pixel scene probe: real captured visibility + shade table
// from `tools/blood3d exact-fixture`, shaded + post-processed + encoded.
// ---------------------------------------------------------------------------

function sceneBytesJs(fx) {
  const W = fx.width, H = fx.height;
  const out = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const tri = fx.tri[i];
      let col;
      let alpha = 65536;
      if (tri < 0) {
        col = [fx.background[0], fx.background[1], fx.background[2]];
        alpha = fx.background[3];
      } else {
        const t = tri;
        const n0 = [fx.normals[t * 9], fx.normals[t * 9 + 1], fx.normals[t * 9 + 2]];
        const n1 = [fx.normals[t * 9 + 3], fx.normals[t * 9 + 4], fx.normals[t * 9 + 5]];
        const n2 = [fx.normals[t * 9 + 6], fx.normals[t * 9 + 7], fx.normals[t * 9 + 8]];
        const nn = q16_normalize3(q16_bary3(fx.bary[i * 3], fx.bary[i * 3 + 1], fx.bary[i * 3 + 2], n0, n1, n2));
        const base = [fx.bases[t * 3], fx.bases[t * 3 + 1], fx.bases[t * 3 + 2]];
        const direct = q16_pbr_direct(base, nn, fx.light_dir, fx.view_dir, fx.light_color,
          fx.metallic[t], fx.roughness[t]);
        const amb = q16_sh9_eval(nn, SH_COEFFS);
        const sh = fx.shadow[i];
        col = [
          q16_add_sat(q16_mul(direct[0], sh), q16_mul(base[0], amb[0])),
          q16_add_sat(q16_mul(direct[1], sh), q16_mul(base[1], amb[1])),
          q16_add_sat(q16_mul(direct[2], sh), q16_mul(base[2], amb[2])),
        ];
      }
      let pc = q16_film_grain(col[0], col[1], col[2], x, y, fx.grain_seed, fx.grain_strength);
      pc = q16_vignette(pc[0], pc[1], pc[2], x, y, W, H, fx.vignette_strength);
      if (fx.use_agx) pc = q16_agx_apply(pc);
      const dn = fx.dither ? bayer4_nudge(x, y) : 0;
      out[i * 4] = srgb_encode_q16_u8_dither(pc[0], dn);
      out[i * 4 + 1] = srgb_encode_q16_u8_dither(pc[1], dn);
      out[i * 4 + 2] = srgb_encode_q16_u8_dither(pc[2], dn);
      out[i * 4 + 3] = q16_to_u8_linear(alpha);
    }
  }
  return out;
}

function compareSceneBytes(exp, got) {
  let mismatches = 0;
  let first = null;
  for (let i = 0; i < exp.length; i++) {
    if (exp[i] !== got[i]) {
      mismatches++;
      if (!first) first = { byte: i, expected: exp[i], got: got[i] };
    }
  }
  return { mismatches, first };
}

const GL_SCENE_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp isampler2D;
uniform isampler2D uVis;
uniform isampler2D uNorm;
uniform isampler2D uMat0;
uniform isampler2D uMat1;
uniform isampler2D uShadow;
uniform ivec3 uLightDir;
uniform ivec3 uViewDir;
uniform ivec3 uLightColor;
uniform ivec4 uBg;
uniform int uW;
uniform int uH;
uniform uint uGrainSeed;
uniform int uGrainStrength;
uniform int uVignetteStrength;
uniform int uUseAgx;
uniform int uDither;
out vec4 fragColor;
${EXACT_GLSL}
void main() {
  ivec2 c = ivec2(int(gl_FragCoord.x), int(gl_FragCoord.y));
  ivec4 vis = texelFetch(uVis, c, 0);
  ivec3 col;
  int alpha = 65536;
  if (vis.x < 0) {
    col = ivec3(uBg.x, uBg.y, uBg.z);
    alpha = uBg.w;
  } else {
    int t = vis.x;
    ivec3 n0 = texelFetch(uNorm, ivec2(t * 3, 0), 0).xyz;
    ivec3 n1 = texelFetch(uNorm, ivec2(t * 3 + 1, 0), 0).xyz;
    ivec3 n2 = texelFetch(uNorm, ivec2(t * 3 + 2, 0), 0).xyz;
    ivec4 m0 = texelFetch(uMat0, ivec2(t, 0), 0);
    ivec3 base = ivec3(m0.x, m0.y, m0.z);
    int metal = m0.w;
    int rough = texelFetch(uMat1, ivec2(t, 0), 0).x;
    int sh = texelFetch(uShadow, c, 0).x;
    ivec3 nn = q16_normalize3(q16_bary3(vis.y, vis.z, vis.w, n0, n1, n2));
    ivec3 direct = q16_pbr_direct(base, nn, uLightDir, uViewDir, uLightColor, metal, rough);
    ivec3 amb = q16_sh9_eval_fixed(nn);
    col = ivec3(
      q16_add_sat(q16_mul(direct.x, sh), q16_mul(base.x, amb.x)),
      q16_add_sat(q16_mul(direct.y, sh), q16_mul(base.y, amb.y)),
      q16_add_sat(q16_mul(direct.z, sh), q16_mul(base.z, amb.z)));
  }
  ivec3 pc = q16_film_grain(col.x, col.y, col.z, uint(c.x), uint(c.y), uGrainSeed, uGrainStrength);
  pc = q16_vignette(pc.x, pc.y, pc.z, uint(c.x), uint(c.y), uint(uW), uint(uH), uVignetteStrength);
  if (uUseAgx == 1) pc = q16_agx_apply(pc);
  int dn = uDither == 1 ? bayer4_nudge(c.x, c.y) : 0;
  int r = srgb_encode_q16_u8_dither_impl(pc.x, dn);
  int g = srgb_encode_q16_u8_dither_impl(pc.y, dn);
  int b = srgb_encode_q16_u8_dither_impl(pc.z, dn);
  int a = q16_to_u8_linear_impl(alpha);
  fragColor = vec4(float(r), float(g), float(b), float(a)) / 255.0;
}`;

function makeIntTex(gl, unit, data, w, h, internal, format) {
  const tex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, gl.INT, data);
  return tex;
}

async function runSceneGL2(fx) {
  const W = fx.width, H = fx.height;
  const T = fx.normals.length / 9;
  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  document.body.appendChild(canvas);
  const gl = canvas.getContext("webgl2", { antialias: false, preserveDrawingBuffer: true });
  if (!gl) return { ok: false, error: "no webgl2" };
  const prog = gl.createProgram();
  gl.attachShader(prog, compileGL(gl, gl.VERTEX_SHADER, GL_VS));
  gl.attachShader(prog, compileGL(gl, gl.FRAGMENT_SHADER, GL_SCENE_FS));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    return { ok: false, error: "link failed: " + gl.getProgramInfoLog(prog) };
  }
  gl.useProgram(prog);

  const visData = new Int32Array(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    visData[i * 4] = fx.tri[i];
    visData[i * 4 + 1] = fx.bary[i * 3];
    visData[i * 4 + 2] = fx.bary[i * 3 + 1];
    visData[i * 4 + 3] = fx.bary[i * 3 + 2];
  }
  const normData = new Int32Array(T * 3 * 4);
  for (let t = 0; t < T; t++) {
    for (let v = 0; v < 3; v++) {
      const o = (t * 3 + v) * 4;
      normData[o] = fx.normals[t * 9 + v * 3];
      normData[o + 1] = fx.normals[t * 9 + v * 3 + 1];
      normData[o + 2] = fx.normals[t * 9 + v * 3 + 2];
    }
  }
  const mat0 = new Int32Array(T * 4);
  const mat1 = new Int32Array(T * 4);
  for (let t = 0; t < T; t++) {
    mat0[t * 4] = fx.bases[t * 3];
    mat0[t * 4 + 1] = fx.bases[t * 3 + 1];
    mat0[t * 4 + 2] = fx.bases[t * 3 + 2];
    mat0[t * 4 + 3] = fx.metallic[t];
    mat1[t * 4] = fx.roughness[t];
  }
  const shData = new Int32Array(W * H * 4);
  for (let i = 0; i < W * H; i++) shData[i * 4] = fx.shadow[i];

  makeIntTex(gl, 0, visData, W, H, gl.RGBA32I, gl.RGBA_INTEGER);
  makeIntTex(gl, 1, normData, T * 3, 1, gl.RGBA32I, gl.RGBA_INTEGER);
  makeIntTex(gl, 2, mat0, T, 1, gl.RGBA32I, gl.RGBA_INTEGER);
  makeIntTex(gl, 3, mat1, T, 1, gl.RGBA32I, gl.RGBA_INTEGER);
  makeIntTex(gl, 4, shData, W, H, gl.RGBA32I, gl.RGBA_INTEGER);
  makeIntTex(gl, 5, new Int32Array(EXACT_SRGB_ENC_LUT), 257, 1, gl.R32I, gl.RED_INTEGER);
  makeIntTex(gl, 6, new Int32Array(EXACT_AGX_CURVE_LUT), 257, 1, gl.R32I, gl.RED_INTEGER);
  makeIntTex(gl, 7, new Int32Array(EXACT_POW22_LUT), 257, 1, gl.R32I, gl.RED_INTEGER);

  gl.uniform1i(gl.getUniformLocation(prog, "uVis"), 0);
  gl.uniform1i(gl.getUniformLocation(prog, "uNorm"), 1);
  gl.uniform1i(gl.getUniformLocation(prog, "uMat0"), 2);
  gl.uniform1i(gl.getUniformLocation(prog, "uMat1"), 3);
  gl.uniform1i(gl.getUniformLocation(prog, "uShadow"), 4);
  gl.uniform1i(gl.getUniformLocation(prog, "exact_lut"), 5);
  gl.uniform1i(gl.getUniformLocation(prog, "exact_agx_lut"), 6);
  gl.uniform1i(gl.getUniformLocation(prog, "exact_pow22_lut"), 7);
  gl.uniform3i(gl.getUniformLocation(prog, "uLightDir"), fx.light_dir[0], fx.light_dir[1], fx.light_dir[2]);
  gl.uniform3i(gl.getUniformLocation(prog, "uViewDir"), fx.view_dir[0], fx.view_dir[1], fx.view_dir[2]);
  gl.uniform3i(gl.getUniformLocation(prog, "uLightColor"), fx.light_color[0], fx.light_color[1], fx.light_color[2]);
  gl.uniform4i(gl.getUniformLocation(prog, "uBg"), fx.background[0], fx.background[1], fx.background[2], fx.background[3]);
  gl.uniform1i(gl.getUniformLocation(prog, "uW"), W);
  gl.uniform1i(gl.getUniformLocation(prog, "uH"), H);
  gl.uniform1ui(gl.getUniformLocation(prog, "uGrainSeed"), fx.grain_seed >>> 0);
  gl.uniform1i(gl.getUniformLocation(prog, "uGrainStrength"), fx.grain_strength);
  gl.uniform1i(gl.getUniformLocation(prog, "uVignetteStrength"), fx.vignette_strength);
  gl.uniform1i(gl.getUniformLocation(prog, "uUseAgx"), fx.use_agx ? 1 : 0);
  gl.uniform1i(gl.getUniformLocation(prog, "uDither"), fx.dither ? 1 : 0);

  const outTex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE8);
  gl.bindTexture(gl.TEXTURE_2D, outTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, outTex, 0);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
    return { ok: false, error: "fbo incomplete" };
  }
  gl.bindVertexArray(gl.createVertexArray());
  gl.viewport(0, 0, W, H);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  const out = new Uint8Array(W * H * 4);
  gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, out);
  canvas.remove();
  return compareSceneBytes(fx.expected, out);
}

const WGSL_SCENE_MAIN = `
@group(0) @binding(0) var<storage, read> svis: array<vec4<i32>>;
@group(0) @binding(1) var<storage, read> snormals: array<vec4<i32>>;
@group(0) @binding(3) var<storage, read> smat0: array<vec4<i32>>;
@group(0) @binding(6) var<storage, read> smat1: array<vec4<i32>>;
@group(0) @binding(7) var<storage, read> sshadow: array<i32>;
@group(0) @binding(8) var<storage, read_write> sout: array<u32>;
@group(0) @binding(9) var<uniform> sparams: array<vec4<i32>, 6>;
${EXACT_WGSL}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  if (idx >= arrayLength(&svis)) { return; }
  let w = u32(sparams[4].x);
  let x = idx % w;
  let y = idx / w;
  let vis = svis[idx];
  var col = vec3<i32>(sparams[3].x, sparams[3].y, sparams[3].z);
  var alpha = 65536i;
  if (vis.x < 0) {
    alpha = sparams[3].w;
  } else {
    let t = u32(vis.x);
    let n0 = vec3<i32>(snormals[t * 3u].x, snormals[t * 3u].y, snormals[t * 3u].z);
    let n1 = vec3<i32>(snormals[t * 3u + 1u].x, snormals[t * 3u + 1u].y, snormals[t * 3u + 1u].z);
    let n2 = vec3<i32>(snormals[t * 3u + 2u].x, snormals[t * 3u + 2u].y, snormals[t * 3u + 2u].z);
    let nn = q16_normalize3(q16_bary3(vis.y, vis.z, vis.w, n0, n1, n2));
    let m0 = smat0[t];
    let base = vec3<i32>(m0.x, m0.y, m0.z);
    let metal = m0.w;
    let rough = smat1[t].x;
    let sh = sshadow[idx];
    let light = vec3<i32>(sparams[0].x, sparams[0].y, sparams[0].z);
    let view = vec3<i32>(sparams[1].x, sparams[1].y, sparams[1].z);
    let lcol = vec3<i32>(sparams[2].x, sparams[2].y, sparams[2].z);
    let direct = q16_pbr_direct(base, nn, light, view, lcol, metal, rough);
    let amb = q16_sh9_eval_fixed(nn);
    col = vec3<i32>(
      q16_add_sat(q16_mul(direct.x, sh), q16_mul(base.x, amb.x)),
      q16_add_sat(q16_mul(direct.y, sh), q16_mul(base.y, amb.y)),
      q16_add_sat(q16_mul(direct.z, sh), q16_mul(base.z, amb.z)));
  }
  let g0 = q16_film_grain(col.x, col.y, col.z, x, y, bitcast<u32>(sparams[4].z), sparams[4].w);
  let v0 = q16_vignette(g0.x, g0.y, g0.z, x, y, w, u32(sparams[4].y), sparams[5].x);
  var pc = v0;
  if (sparams[5].y == 1) { pc = q16_agx_apply(pc); }
  let dn = select(0, bayer4_nudge(i32(x), i32(y)), sparams[5].z == 1);
  let r = srgb_encode_q16_u8_dither_impl(pc.x, dn);
  let g = srgb_encode_q16_u8_dither_impl(pc.y, dn);
  let b = srgb_encode_q16_u8_dither_impl(pc.z, dn);
  let a = q16_to_u8_linear_impl(alpha);
  sout[idx] = bitcast<u32>(r) | (bitcast<u32>(g) << 8u) | (bitcast<u32>(b) << 16u) | (bitcast<u32>(a) << 24u);
}`;

async function runSceneWGPU(fx) {
  if (!navigator.gpu) return { ok: false, error: "no navigator.gpu" };
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) return { ok: false, error: "no adapter" };
  const lim = adapter.limits.maxStorageBuffersPerShaderStage;
  const device = await adapter.requestDevice({
    requiredLimits: { maxStorageBuffersPerShaderStage: Math.min(16, lim) },
  });
  const W = fx.width, H = fx.height;
  const N = W * H;
  const T = fx.normals.length / 9;
  const module = device.createShaderModule({ code: WGSL_SCENE_MAIN });
  const info = await module.getCompilationInfo();
  for (const m of info.messages) {
    if (m.type === "error") return { ok: false, error: "wgsl compile: " + m.message };
  }
  const pipeline = await device.createComputePipelineAsync({
    layout: "auto",
    compute: { module, entryPoint: "main" },
  });
  const mk = (arr) => {
    const buf = device.createBuffer({ size: arr.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(buf, 0, arr);
    return buf;
  };
  const visData = new Int32Array(N * 4);
  for (let i = 0; i < N; i++) {
    visData[i * 4] = fx.tri[i];
    visData[i * 4 + 1] = fx.bary[i * 3];
    visData[i * 4 + 2] = fx.bary[i * 3 + 1];
    visData[i * 4 + 3] = fx.bary[i * 3 + 2];
  }
  const normData = new Int32Array(T * 3 * 4);
  for (let t = 0; t < T; t++) {
    for (let v = 0; v < 3; v++) {
      const o = (t * 3 + v) * 4;
      normData[o] = fx.normals[t * 9 + v * 3];
      normData[o + 1] = fx.normals[t * 9 + v * 3 + 1];
      normData[o + 2] = fx.normals[t * 9 + v * 3 + 2];
    }
  }
  const mat0 = new Int32Array(T * 4);
  const mat1 = new Int32Array(T * 4);
  for (let t = 0; t < T; t++) {
    mat0[t * 4] = fx.bases[t * 3];
    mat0[t * 4 + 1] = fx.bases[t * 3 + 1];
    mat0[t * 4 + 2] = fx.bases[t * 3 + 2];
    mat0[t * 4 + 3] = fx.metallic[t];
    mat1[t * 4] = fx.roughness[t];
  }
  const shData = new Int32Array(N);
  for (let i = 0; i < N; i++) shData[i] = fx.shadow[i];
  const params = new Int32Array(24);
  params[0] = fx.light_dir[0]; params[1] = fx.light_dir[1]; params[2] = fx.light_dir[2];
  params[4] = fx.view_dir[0]; params[5] = fx.view_dir[1]; params[6] = fx.view_dir[2];
  params[8] = fx.light_color[0]; params[9] = fx.light_color[1]; params[10] = fx.light_color[2];
  params[12] = fx.background[0]; params[13] = fx.background[1]; params[14] = fx.background[2]; params[15] = fx.background[3];
  params[16] = W; params[17] = H; params[18] = fx.grain_seed; params[19] = fx.grain_strength;
  params[20] = fx.vignette_strength; params[21] = fx.use_agx ? 1 : 0; params[22] = fx.dither ? 1 : 0;

  const inVis = mk(visData);
  const inNorm = mk(normData);
  const inMat0 = mk(mat0);
  const inMat1 = mk(mat1);
  const inShadow = mk(shData);
  const inLut = mk(new Int32Array(EXACT_SRGB_ENC_LUT));
  const inAgx = mk(new Int32Array(EXACT_AGX_CURVE_LUT));
  const inPow = mk(new Int32Array(EXACT_POW22_LUT));
  const inParams = device.createBuffer({ size: params.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(inParams, 0, params);
  const outBuf = device.createBuffer({ size: N * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
  const readBuf = device.createBuffer({ size: N * 4, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });

  const bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: inVis } },
      { binding: 1, resource: { buffer: inNorm } },
      { binding: 2, resource: { buffer: inLut } },
      { binding: 3, resource: { buffer: inMat0 } },
      { binding: 4, resource: { buffer: inAgx } },
      { binding: 5, resource: { buffer: inPow } },
      { binding: 6, resource: { buffer: inMat1 } },
      { binding: 7, resource: { buffer: inShadow } },
      { binding: 8, resource: { buffer: outBuf } },
      { binding: 9, resource: { buffer: inParams } },
    ],
  });
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginComputePass();
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, bindGroup);
  pass.dispatchWorkgroups(Math.ceil(N / 64));
  pass.end();
  encoder.copyBufferToBuffer(outBuf, 0, readBuf, 0, N * 4);
  device.queue.submit([encoder.finish()]);
  await readBuf.mapAsync(GPUMapMode.READ);
  const u32 = new Uint32Array(readBuf.getMappedRange().slice(0));
  readBuf.unmap();
  const got = new Uint8Array(N * 4);
  for (let i = 0; i < N; i++) {
    const w = u32[i];
    got[i * 4] = w & 255;
    got[i * 4 + 1] = (w >>> 8) & 255;
    got[i * 4 + 2] = (w >>> 16) & 255;
    got[i * 4 + 3] = (w >>> 24) & 255;
  }
  return compareSceneBytes(fx.expected, got);
}

async function main() {
  const vectors = makeVectors(64);
  const out = { q16One: EXACT_Q16_ONE, vectorCount: vectors.length, ops: OPS, backends: {} };
  try {
    out.backends.webgl2 = await runGL2(vectors);
  } catch (e) {
    out.backends.webgl2 = { ok: false, error: String(e) };
  }
  try {
    out.backends.webgpu = await runWGPU(vectors);
  } catch (e) {
    out.backends.webgpu = { ok: false, error: String(e) };
  }
  const pw = 16;
  const ph = 16;
  const plane = makePlane(pw, ph);
  out.plane = { width: pw, height: ph, backends: {} };
  try {
    out.plane.backends.webgl2 = { ok: true, ...(await runPlaneGL2(plane, pw, ph)) };
  } catch (e) {
    out.plane.backends.webgl2 = { ok: false, error: String(e) };
  }
  try {
    out.plane.backends.webgpu = { ok: true, ...(await runPlaneWGPU(plane, pw, ph)) };
  } catch (e) {
    out.plane.backends.webgpu = { ok: false, error: String(e) };
  }
  let total = 0;
  for (const name of Object.keys(out.backends)) {
    const b = out.backends[name];
    if (!b.ok) continue;
    for (const op of OPS) total += b.results[op].mismatches;
  }
  let planeOk = true;
  for (const name of Object.keys(out.plane.backends)) {
    const b = out.plane.backends[name];
    if (!b.ok) planeOk = false;
    else total += b.mismatches;
  }
  const sv = makeShadeVectors(64);
  out.shade = { vectorCount: sv.length, ops: SHADE_OPS, backends: {} };
  try {
    out.shade.backends.webgl2 = await runShadeGL2(sv);
  } catch (e) {
    out.shade.backends.webgl2 = { ok: false, error: String(e) };
  }
  try {
    out.shade.backends.webgpu = await runShadeWGPU(sv);
  } catch (e) {
    out.shade.backends.webgpu = { ok: false, error: String(e) };
  }
  let shadeOk = true;
  for (const name of Object.keys(out.shade.backends)) {
    const b = out.shade.backends[name];
    if (!b.ok) { shadeOk = false; continue; }
    for (const op of SHADE_OPS) total += b.results[op].mismatches;
  }
  const fx = EXACT_SCENE_FIXTURE;
  const jsBytes = sceneBytesJs(fx);
  out.scene = {
    width: fx.width, height: fx.height,
    cpu_vs_blood: compareSceneBytes(fx.expected, jsBytes),
    backends: {},
  };
  try {
    out.scene.backends.webgl2 = { ok: true, ...(await runSceneGL2(fx)) };
  } catch (e) {
    out.scene.backends.webgl2 = { ok: false, error: String(e) };
  }
  try {
    out.scene.backends.webgpu = { ok: true, ...(await runSceneWGPU(fx)) };
  } catch (e) {
    out.scene.backends.webgpu = { ok: false, error: String(e) };
  }
  let sceneOk = out.scene.cpu_vs_blood.mismatches === 0;
  for (const name of Object.keys(out.scene.backends)) {
    const b = out.scene.backends[name];
    if (!b.ok) sceneOk = false;
    else total += b.mismatches;
  }
  out.mismatches = total;
  out.ok = total === 0 && planeOk && shadeOk && sceneOk && out.backends.webgl2.ok && out.backends.webgpu.ok;
  window.__exactProbeResult = out;
  const pre = document.getElementById("out");
  if (pre) pre.textContent = JSON.stringify(out, null, 2);
  return out;
}

main();
