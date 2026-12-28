import { EXACT_SCENE_FIXTURE } from "./exact-scene-fixture.js";
import { sceneBytesJs, compareSceneBytes, renderExactGL2, renderExactWGPU, GL_VS, compileGL } from "./exact-render.js";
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
  q16_sample_rgba8_js,
  q16_shadow_pcf4,
  q16_ibl_sample_js,
  q16_ibl_mip,
  q16_blend_over,
  q16_ssao_factor,
  q16_bright_pass,
  q16_bloom_combine,
  q16_fxaa_cross,
  q16_reflect3,
  q16_brdf_lut_sample_js,
  q16_ibl_specular,
  q16_pbr_indirect,
  q16_pbr_combine,
  q16_agx_graded,
  q16_point_light,
  q16_normal_map,
  q16_apply_orm,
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



const GL_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp isampler2D;
uniform isampler2D uInput;
uniform int uOp;
uniform isampler2D uTex;
uniform isampler2D uShadowTex;
uniform isampler2D uCubeTex;
uniform isampler2D uDepthTex;
uniform isampler2D uBrdfTex;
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


const SHADE_OPS = ["dot3", "rsqrt", "lambert", "bary_x", "bary_y", "bary_z", "norm_x", "norm_y", "norm_z", "shade_pixel", "pbr_pixel", "sh9_pixel", "pbr_full_pixel", "grain_pixel", "vignette_pixel", "agx_pixel", "tex_pixel", "shadow_pixel", "ibl_pixel", "mip_pixel", "overlay_pixel", "ssao_pixel", "bloom_pixel", "fxaa_pixel", "reflect_pixel", "brdf_pixel", "ibl_spec_pixel", "indirect_pixel", "combine_pixel", "grade_pixel", "point_pixel", "normal_map_pixel", "orm_pixel"];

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

const PROBE_DEPTH_W = 4;
const PROBE_DEPTH_H = 4;
const PROBE_DEPTH = (() => {
  const t = new Int32Array(PROBE_DEPTH_W * PROBE_DEPTH_H);
  for (let i = 0; i < t.length; i++) t[i] = 20000 + ((i * 7919 + 1000) % 50000);
  return t;
})();

const CUBE_SIZE = 2;
const PROBE_CUBE = (() => {
  const t = new Uint8Array(6 * CUBE_SIZE * CUBE_SIZE * 4);
  for (let f = 0; f < 6; f++) {
    for (let y = 0; y < CUBE_SIZE; y++) {
      for (let x = 0; x < CUBE_SIZE; x++) {
        const i = ((f * CUBE_SIZE + y) * CUBE_SIZE + x) * 4;
        t[i] = (f * 40 + x * 20 + 5) % 256;
        t[i + 1] = (y * 100 + f * 17 + 11) % 256;
        t[i + 2] = (x * 90 + y * 30 + f * 7 + 23) % 256;
        t[i + 3] = 255;
      }
    }
  }
  return t;
})();

const PROBE_BRDF_SIZE = 4;
const PROBE_BRDF = (() => {
  const t = new Int32Array(PROBE_BRDF_SIZE * PROBE_BRDF_SIZE * 2);
  for (let i = 0; i < PROBE_BRDF_SIZE * PROBE_BRDF_SIZE; i++) {
    t[i * 2] = (i * 3571 + 1000) % 65537;
    t[i * 2 + 1] = (i * 1237 + 500) % 32769;
  }
  return t;
})();

const SHADOW_W = 4;
const SHADOW_H = 4;
const PROBE_SHADOW = (() => {
  const t = new Int32Array(SHADOW_W * SHADOW_H);
  for (let i = 0; i < t.length; i++) t[i] = 10000 + ((i * 9173 + 3000) % 50000);
  return t;
})();

const PROBE_TEX_W = 4;
const PROBE_TEX_H = 4;
const PROBE_TEX = (() => {
  const t = new Uint8Array(PROBE_TEX_W * PROBE_TEX_H * 4);
  for (let i = 0; i < PROBE_TEX_W * PROBE_TEX_H; i++) {
    t[i * 4] = (i * 17 + 5) % 256;
    t[i * 4 + 1] = (i * 53 + 11) % 256;
    t[i * 4 + 2] = (i * 97 + 23) % 256;
    t[i * 4 + 3] = 255;
  }
  return t;
})();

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
  if (op === "tex_pixel") {
    const c = q16_sample_rgba8_js(PROBE_TEX, PROBE_TEX_W, PROBE_TEX_H, v[0], v[1]);
    return [
      srgb_encode_q16_u8_dither(c[0], 0),
      srgb_encode_q16_u8_dither(c[1], 0),
      srgb_encode_q16_u8_dither(c[2], 0),
      q16_to_u8_linear(c[3]),
    ];
  }
  if (op === "shadow_pixel") {
    return packI32(q16_shadow_pcf4(PROBE_SHADOW, SHADOW_W, SHADOW_H, v[0], v[1], v[2], v[3]));
  }
  if (op === "ibl_pixel") {
    const c = q16_ibl_sample_js(PROBE_CUBE, CUBE_SIZE, [v[0], v[1], v[2]]);
    return [
      srgb_encode_q16_u8_dither(c[0], 0),
      srgb_encode_q16_u8_dither(c[1], 0),
      srgb_encode_q16_u8_dither(c[2], 0),
      q16_to_u8_linear(c[3]),
    ];
  }
  if (op === "mip_pixel") return packI32(q16_ibl_mip(v[0], 5));
  if (op === "overlay_pixel") {
    const b = q16_blend_over([v[0], v[1], v[2], v[3]], [v[4], v[5], v[6], v[7]], v[7]);
    return [
      srgb_encode_q16_u8_dither(b[0], 0),
      srgb_encode_q16_u8_dither(b[1], 0),
      srgb_encode_q16_u8_dither(b[2], 0),
      q16_to_u8_linear(b[3]),
    ];
  }
  if (op === "ssao_pixel") {
    return packI32(q16_ssao_factor(PROBE_DEPTH, PROBE_DEPTH_W, PROBE_DEPTH_H,
      v[0] & 3, v[1] & 3, v[2] & 3, v[3]));
  }
  if (op === "bloom_pixel") {
    const bp = q16_bright_pass([v[0], v[1], v[2]], v[3]);
    const bc = q16_bloom_combine(bp, [v[4], v[5], v[6]], v[7]);
    return [
      srgb_encode_q16_u8_dither(bc[0], 0),
      srgb_encode_q16_u8_dither(bc[1], 0),
      srgb_encode_q16_u8_dither(bc[2], 0),
      q16_to_u8_linear(65536),
    ];
  }
  if (op === "fxaa_pixel") {
    const c = q16_fxaa_cross([v[0], v[1], v[2]], [v[3], v[4], v[5]], [v[6], v[7], v[8]],
      [v[9], v[10], v[11]], [v[12], v[13], v[14]], v[15]);
    return [
      srgb_encode_q16_u8_dither(c[0], 0),
      srgb_encode_q16_u8_dither(c[1], 0),
      srgb_encode_q16_u8_dither(c[2], 0),
      q16_to_u8_linear(65536),
    ];
  }
  if (op === "reflect_pixel") {
    const r = q16_reflect3([v[0], v[1], v[2]], [v[4], v[5], v[6]]);
    const sel = ((v[3] % 3) + 3) % 3;
    return packI32(r[sel]);
  }
  if (op === "brdf_pixel") {
    const ab = q16_brdf_lut_sample_js(PROBE_BRDF, PROBE_BRDF_SIZE, v[0], v[1]);
    const sel = ((v[2] % 2) + 2) % 2;
    return packI32(ab[sel]);
  }
  if (op === "ibl_spec_pixel") {
    const o = q16_ibl_specular([v[0], v[1], v[2]], [v[8], v[9], v[10]], [v[12], v[13]]);
    const sel = ((v[3] % 3) + 3) % 3;
    return packI32(o[sel]);
  }
  if (op === "indirect_pixel") {
    const o = q16_pbr_indirect([v[0], v[1], v[2]], v[3], [v[4], v[5], v[6]],
      [v[8], v[9], v[10]], v[11], SH_COEFFS, [v[12], v[13], v[14]]);
    const sel = ((v[15] % 3) + 3) % 3;
    return packI32(o[sel]);
  }
  if (op === "combine_pixel") {
    const o = q16_pbr_combine([v[0], v[1], v[2]], [v[4], v[5], v[6]], [v[8], v[9], v[10]],
      [v[12], v[13], v[14]], v[3]);
    const sel = ((v[11] % 3) + 3) % 3;
    return packI32(o[sel]);
  }
  if (op === "grade_pixel") {
    const o = q16_agx_graded([v[0], v[1], v[2]], v[8], [v[9], v[10], v[11]]);
    const sel = ((v[3] % 3) + 3) % 3;
    return packI32(o[sel]);
  }
  if (op === "point_pixel") {
    const o = q16_point_light([v[0], v[1], v[2]], [v[4], v[5], v[6]],
      [v[8], v[9], v[10]], v[11], v[12]);
    const sel = ((v[3] % 6) + 6) % 6;
    return packI32(o[sel]);
  }
  if (op === "normal_map_pixel") {
    const o = q16_normal_map([v[0], v[1], v[2]], [v[4], v[5], v[6]], [v[8], v[9], v[10]],
      [v[12], v[13], v[14], v[15]], v[3]);
    const sel = ((v[11] % 3) + 3) % 3;
    return packI32(o[sel]);
  }
  if (op === "orm_pixel") {
    const o = q16_apply_orm(v[0], v[1], [v[8], v[9], v[10], v[11]]);
    const sel = ((v[2] % 2) + 2) % 2;
    return packI32(o[sel]);
  }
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
uniform isampler2D uTex;
uniform isampler2D uShadowTex;
uniform isampler2D uCubeTex;
uniform isampler2D uDepthTex;
uniform isampler2D uBrdfTex;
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
  if (uOp == 16) {
    ivec4 c = q16_sample_rgba8(uTex, 4, 4, A.x, A.y);
    int b0 = srgb_encode_q16_u8_dither_impl(c.x, 0);
    int b1 = srgb_encode_q16_u8_dither_impl(c.y, 0);
    int b2 = srgb_encode_q16_u8_dither_impl(c.z, 0);
    int b3 = q16_to_u8_linear_impl(c.w);
    fragColor = vec4(float(b0), float(b1), float(b2), float(b3)) / 255.0;
    return;
  }
  if (uOp == 17) {
    int r = q16_shadow_pcf4(uShadowTex, 4, 4, A.x, A.y, A.z, A.w);
    uint ur = uint(r);
    int b0 = int(ur & 255u); int b1 = int((ur >> 8u) & 255u);
    int b2 = int((ur >> 16u) & 255u); int b3 = int((ur >> 24u) & 255u);
    fragColor = vec4(float(b0), float(b1), float(b2), float(b3)) / 255.0;
    return;
  }
  if (uOp == 18) {
    ivec4 c = q16_ibl_sample(uCubeTex, 2, ivec3(A.x, A.y, A.z));
    int b0 = srgb_encode_q16_u8_dither_impl(c.x, 0);
    int b1 = srgb_encode_q16_u8_dither_impl(c.y, 0);
    int b2 = srgb_encode_q16_u8_dither_impl(c.z, 0);
    int b3 = q16_to_u8_linear_impl(c.w);
    fragColor = vec4(float(b0), float(b1), float(b2), float(b3)) / 255.0;
    return;
  }
  if (uOp == 19) {
    int r = q16_ibl_mip(A.x, 5);
    uint ur = uint(r);
    int b0 = int(ur & 255u); int b1 = int((ur >> 8u) & 255u);
    int b2 = int((ur >> 16u) & 255u); int b3 = int((ur >> 24u) & 255u);
    fragColor = vec4(float(b0), float(b1), float(b2), float(b3)) / 255.0;
    return;
  }
  if (uOp == 20) {
    ivec4 b = q16_blend_over(A, B, B.w);
    int b0 = srgb_encode_q16_u8_dither_impl(b.x, 0);
    int b1 = srgb_encode_q16_u8_dither_impl(b.y, 0);
    int b2 = srgb_encode_q16_u8_dither_impl(b.z, 0);
    int b3 = q16_to_u8_linear_impl(b.w);
    fragColor = vec4(float(b0), float(b1), float(b2), float(b3)) / 255.0;
    return;
  }
  if (uOp == 21) {
    int r = q16_ssao_factor(uDepthTex, 4, 4, A.x & 3, A.y & 3, A.z & 3, A.w);
    uint ur = uint(r);
    int b0 = int(ur & 255u); int b1 = int((ur >> 8u) & 255u);
    int b2 = int((ur >> 16u) & 255u); int b3 = int((ur >> 24u) & 255u);
    fragColor = vec4(float(b0), float(b1), float(b2), float(b3)) / 255.0;
    return;
  }
  if (uOp == 22) {
    ivec3 bp = q16_bright_pass(ivec3(A.x, A.y, A.z), A.w);
    ivec3 bc = q16_bloom_combine(bp, ivec3(B.x, B.y, B.z), B.w);
    int b0 = srgb_encode_q16_u8_dither_impl(bc.x, 0);
    int b1 = srgb_encode_q16_u8_dither_impl(bc.y, 0);
    int b2 = srgb_encode_q16_u8_dither_impl(bc.z, 0);
    int b3 = q16_to_u8_linear_impl(65536);
    fragColor = vec4(float(b0), float(b1), float(b2), float(b3)) / 255.0;
    return;
  }
  if (uOp == 23) {
    ivec3 c = q16_fxaa_cross(
      ivec3(A.x, A.y, A.z),
      ivec3(A.w, B.x, B.y),
      ivec3(B.z, B.w, C.x),
      ivec3(C.y, C.z, C.w),
      ivec3(D.x, D.y, D.z), D.w);
    int b0 = srgb_encode_q16_u8_dither_impl(c.x, 0);
    int b1 = srgb_encode_q16_u8_dither_impl(c.y, 0);
    int b2 = srgb_encode_q16_u8_dither_impl(c.z, 0);
    int b3 = q16_to_u8_linear_impl(65536);
    fragColor = vec4(float(b0), float(b1), float(b2), float(b3)) / 255.0;
    return;
  }
  if (uOp == 24) {
    ivec3 rv = q16_reflect3(ivec3(A.x, A.y, A.z), ivec3(B.x, B.y, B.z));
    int sel = ((A.w % 3) + 3) % 3;
    int val = sel == 0 ? rv.x : (sel == 1 ? rv.y : rv.z);
    uint ur = uint(val);
    int b0 = int(ur & 255u); int b1 = int((ur >> 8u) & 255u);
    int b2 = int((ur >> 16u) & 255u); int b3 = int((ur >> 24u) & 255u);
    fragColor = vec4(float(b0), float(b1), float(b2), float(b3)) / 255.0;
    return;
  }
  if (uOp == 25) {
    ivec2 ab = q16_brdf_lut_sample(uBrdfTex, 4, A.x, A.y);
    int sel = ((A.z % 2) + 2) % 2;
    int val = sel == 0 ? ab.x : ab.y;
    uint ur = uint(val);
    int b0 = int(ur & 255u); int b1 = int((ur >> 8u) & 255u);
    int b2 = int((ur >> 16u) & 255u); int b3 = int((ur >> 24u) & 255u);
    fragColor = vec4(float(b0), float(b1), float(b2), float(b3)) / 255.0;
    return;
  }
  if (uOp == 26) {
    ivec3 o = q16_ibl_specular(ivec3(A.x, A.y, A.z), ivec3(C.x, C.y, C.z), ivec2(D.x, D.y));
    int sel = ((A.w % 3) + 3) % 3;
    int val = sel == 0 ? o.x : (sel == 1 ? o.y : o.z);
    uint ur = uint(val);
    int b0 = int(ur & 255u); int b1 = int((ur >> 8u) & 255u);
    int b2 = int((ur >> 16u) & 255u); int b3 = int((ur >> 24u) & 255u);
    fragColor = vec4(float(b0), float(b1), float(b2), float(b3)) / 255.0;
    return;
  }
  if (uOp == 27) {
    ivec3 o = q16_pbr_indirect(ivec3(A.x, A.y, A.z), A.w, ivec3(B.x, B.y, B.z),
      ivec3(C.x, C.y, C.z), C.w, ivec3(D.x, D.y, D.z));
    int sel = ((D.w % 3) + 3) % 3;
    int val = sel == 0 ? o.x : (sel == 1 ? o.y : o.z);
    uint ur = uint(val);
    int b0 = int(ur & 255u); int b1 = int((ur >> 8u) & 255u);
    int b2 = int((ur >> 16u) & 255u); int b3 = int((ur >> 24u) & 255u);
    fragColor = vec4(float(b0), float(b1), float(b2), float(b3)) / 255.0;
    return;
  }
  if (uOp == 28) {
    ivec3 o = q16_pbr_combine(ivec3(A.x, A.y, A.z), ivec3(B.x, B.y, B.z),
      ivec3(C.x, C.y, C.z), ivec3(D.x, D.y, D.z), A.w);
    int sel = ((C.w % 3) + 3) % 3;
    int val = sel == 0 ? o.x : (sel == 1 ? o.y : o.z);
    uint ur = uint(val);
    int b0 = int(ur & 255u); int b1 = int((ur >> 8u) & 255u);
    int b2 = int((ur >> 16u) & 255u); int b3 = int((ur >> 24u) & 255u);
    fragColor = vec4(float(b0), float(b1), float(b2), float(b3)) / 255.0;
    return;
  }
  if (uOp == 29) {
    ivec3 o = q16_agx_graded(ivec3(A.x, A.y, A.z), C.x, ivec3(C.y, C.z, C.w));
    int sel = ((A.w % 3) + 3) % 3;
    int val = sel == 0 ? o.x : (sel == 1 ? o.y : o.z);
    uint ur = uint(val);
    int b0 = int(ur & 255u); int b1 = int((ur >> 8u) & 255u);
    int b2 = int((ur >> 16u) & 255u); int b3 = int((ur >> 24u) & 255u);
    fragColor = vec4(float(b0), float(b1), float(b2), float(b3)) / 255.0;
    return;
  }
  if (uOp == 30) {
    ivec3 wp = ivec3(A.x, A.y, A.z);
    ivec3 lp = ivec3(B.x, B.y, B.z);
    ivec3 col = ivec3(C.x, C.y, C.z);
    int sel = ((A.w % 6) + 6) % 6;
    int val = 0;
    if (sel < 3) {
      ivec3 d = q16_point_light_dir(wp, lp);
      val = sel == 0 ? d.x : (sel == 1 ? d.y : d.z);
    } else {
      ivec3 rd = q16_point_light_radiance(wp, lp, col, C.w, D.x);
      val = sel == 3 ? rd.x : (sel == 4 ? rd.y : rd.z);
    }
    uint ur = uint(val);
    int b0 = int(ur & 255u); int b1 = int((ur >> 8u) & 255u);
    int b2 = int((ur >> 16u) & 255u); int b3 = int((ur >> 24u) & 255u);
    fragColor = vec4(float(b0), float(b1), float(b2), float(b3)) / 255.0;
    return;
  }
  if (uOp == 31) {
    ivec3 o = q16_normal_map(ivec3(A.x, A.y, A.z), ivec3(B.x, B.y, B.z),
      ivec3(C.x, C.y, C.z), D, A.w);
    int sel = ((C.w % 3) + 3) % 3;
    int val = sel == 0 ? o.x : (sel == 1 ? o.y : o.z);
    uint ur = uint(val);
    int b0 = int(ur & 255u); int b1 = int((ur >> 8u) & 255u);
    int b2 = int((ur >> 16u) & 255u); int b3 = int((ur >> 24u) & 255u);
    fragColor = vec4(float(b0), float(b1), float(b2), float(b3)) / 255.0;
    return;
  }
  if (uOp == 32) {
    ivec2 o = q16_apply_orm(A.x, A.y, C);
    int sel = ((A.z % 2) + 2) % 2;
    int val = sel == 0 ? o.x : o.y;
    uint ur = uint(val);
    int b0 = int(ur & 255u); int b1 = int((ur >> 8u) & 255u);
    int b2 = int((ur >> 16u) & 255u); int b3 = int((ur >> 24u) & 255u);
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
  const texData = new Int32Array(PROBE_TEX.length);
  for (let i = 0; i < PROBE_TEX.length; i++) texData[i] = PROBE_TEX[i];
  const probeTex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE8);
  gl.bindTexture(gl.TEXTURE_2D, probeTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32I, PROBE_TEX_W, PROBE_TEX_H, 0, gl.RGBA_INTEGER, gl.INT, texData);
  gl.uniform1i(gl.getUniformLocation(prog, "uTex"), 8);
  const shadowTex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE9);
  gl.bindTexture(gl.TEXTURE_2D, shadowTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32I, SHADOW_W, SHADOW_H, 0, gl.RED_INTEGER, gl.INT, PROBE_SHADOW);
  gl.uniform1i(gl.getUniformLocation(prog, "uShadowTex"), 9);
  const cubeData = new Int32Array(6 * CUBE_SIZE * CUBE_SIZE * 4);
  for (let f = 0; f < 6; f++) {
    for (let y = 0; y < CUBE_SIZE; y++) {
      for (let x = 0; x < CUBE_SIZE; x++) {
        const src = ((f * CUBE_SIZE + y) * CUBE_SIZE + x) * 4;
        const dst = ((y * (6 * CUBE_SIZE) + f * CUBE_SIZE + x)) * 4;
        for (let c = 0; c < 4; c++) cubeData[dst + c] = PROBE_CUBE[src + c];
      }
    }
  }
  const cubeTex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE10);
  gl.bindTexture(gl.TEXTURE_2D, cubeTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32I, 6 * CUBE_SIZE, CUBE_SIZE, 0, gl.RGBA_INTEGER, gl.INT, cubeData);
  gl.uniform1i(gl.getUniformLocation(prog, "uCubeTex"), 10);
  const depthTex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE11);
  gl.bindTexture(gl.TEXTURE_2D, depthTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32I, PROBE_DEPTH_W, PROBE_DEPTH_H, 0, gl.RED_INTEGER, gl.INT, PROBE_DEPTH);
  gl.uniform1i(gl.getUniformLocation(prog, "uDepthTex"), 11);
  const brdfData = new Int32Array(PROBE_BRDF_SIZE * PROBE_BRDF_SIZE * 4);
  for (let i = 0; i < PROBE_BRDF_SIZE * PROBE_BRDF_SIZE; i++) {
    brdfData[i * 4] = PROBE_BRDF[i * 2];
    brdfData[i * 4 + 1] = PROBE_BRDF[i * 2 + 1];
  }
  const brdfTex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE12);
  gl.bindTexture(gl.TEXTURE_2D, brdfTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32I, PROBE_BRDF_SIZE, PROBE_BRDF_SIZE, 0, gl.RGBA_INTEGER, gl.INT, brdfData);
  gl.uniform1i(gl.getUniformLocation(prog, "uBrdfTex"), 12);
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
@group(0) @binding(6) var<storage, read> stex: array<u32>;
@group(0) @binding(7) var<storage, read> sshadow: array<i32>;
@group(0) @binding(8) var<storage, read> scube: array<u32>;
@group(0) @binding(9) var<storage, read> sdepth: array<i32>;
@group(0) @binding(10) var<storage, read> sbrdf: array<vec4<i32>>;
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
  if (uop == 16u) {
    let tw = 4i; let th = 4i;
    let fx = q16_wrap(A.x) * tw - 32768;
    let fy = q16_wrap(A.y) * th - 32768;
    let ix = q16_floor16(fx);
    let iy = q16_floor16(fy);
    let fux = fx - ix * 65536;
    let fvy = fy - iy * 65536;
    let x0 = ((ix % tw) + tw) % tw;
    let x1 = (x0 + 1) % tw;
    let y0 = ((iy % th) + th) % th;
    let y1 = (y0 + 1) % th;
    let p00 = stex[u32(y0 * tw + x0)];
    let p10 = stex[u32(y0 * tw + x1)];
    let p01 = stex[u32(y1 * tw + x0)];
    let p11 = stex[u32(y1 * tw + x1)];
    let t00 = vec4<i32>(q16_from_u8(i32(p00 & 255u)), q16_from_u8(i32((p00 >> 8u) & 255u)), q16_from_u8(i32((p00 >> 16u) & 255u)), q16_from_u8(i32((p00 >> 24u) & 255u)));
    let t10 = vec4<i32>(q16_from_u8(i32(p10 & 255u)), q16_from_u8(i32((p10 >> 8u) & 255u)), q16_from_u8(i32((p10 >> 16u) & 255u)), q16_from_u8(i32((p10 >> 24u) & 255u)));
    let t01 = vec4<i32>(q16_from_u8(i32(p01 & 255u)), q16_from_u8(i32((p01 >> 8u) & 255u)), q16_from_u8(i32((p01 >> 16u) & 255u)), q16_from_u8(i32((p01 >> 24u) & 255u)));
    let t11 = vec4<i32>(q16_from_u8(i32(p11 & 255u)), q16_from_u8(i32((p11 >> 8u) & 255u)), q16_from_u8(i32((p11 >> 16u) & 255u)), q16_from_u8(i32((p11 >> 24u) & 255u)));
    let c = q16_bilinear4(t00, t10, t01, t11, fux, fvy);
    let e0 = srgb_encode_q16_u8_dither_impl(c.x, 0);
    let e1 = srgb_encode_q16_u8_dither_impl(c.y, 0);
    let e2 = srgb_encode_q16_u8_dither_impl(c.z, 0);
    let e3 = q16_to_u8_linear_impl(c.w);
    outp[idx] = bitcast<u32>(e0) | (bitcast<u32>(e1) << 8u) | (bitcast<u32>(e2) << 16u) | (bitcast<u32>(e3) << 24u);
    return;
  }
  if (uop == 17u) {
    let sw = 4i; let sh = 4i;
    let fx = q16_wrap(A.x) * sw - 32768;
    let fy = q16_wrap(A.y) * sh - 32768;
    let ix = q16_floor16(fx);
    let iy = q16_floor16(fy);
    let x0 = select(select(ix, sw - 1, ix > sw - 1), 0, ix < 0);
    let x1 = select(select(ix + 1, sw - 1, ix + 1 > sw - 1), 0, ix + 1 < 0);
    let y0 = select(select(iy, sh - 1, iy > sh - 1), 0, iy < 0);
    let y1 = select(select(iy + 1, sh - 1, iy + 1 > sh - 1), 0, iy + 1 < 0);
    let recv = q16_sub_sat(A.z, A.w);
    var ssum = 0i;
    ssum += q16_shadow_tap(sshadow[u32(y0 * sw + x0)], recv);
    ssum += q16_shadow_tap(sshadow[u32(y0 * sw + x1)], recv);
    ssum += q16_shadow_tap(sshadow[u32(y1 * sw + x0)], recv);
    ssum += q16_shadow_tap(sshadow[u32(y1 * sw + x1)], recv);
    let ur = bitcast<u32>(ssum);
    let e0 = i32(ur & 255u); let e1 = i32((ur >> 8u) & 255u);
    let e2 = i32((ur >> 16u) & 255u); let e3 = i32((ur >> 24u) & 255u);
    outp[idx] = bitcast<u32>(e0) | (bitcast<u32>(e1) << 8u) | (bitcast<u32>(e2) << 16u) | (bitcast<u32>(e3) << 24u);
    return;
  }
  if (uop == 18u) {
    let fuv = q16_cube_face_uv(vec3<i32>(A.x, A.y, A.z));
    let face = fuv.x; let sz = 2i;
    let fx = q16_clamp(fuv.y, 0, 65536) * sz - 32768;
    let fy = q16_clamp(fuv.z, 0, 65536) * sz - 32768;
    let ix = q16_floor16(fx);
    let iy = q16_floor16(fy);
    let fux = fx - ix * 65536;
    let fvy = fy - iy * 65536;
    let x0 = select(select(ix, sz - 1, ix > sz - 1), 0, ix < 0);
    let x1 = select(select(ix + 1, sz - 1, ix + 1 > sz - 1), 0, ix + 1 < 0);
    let y0 = select(select(iy, sz - 1, iy > sz - 1), 0, iy < 0);
    let y1 = select(select(iy + 1, sz - 1, iy + 1 > sz - 1), 0, iy + 1 < 0);
    let p00 = scube[u32((face * sz + y0) * sz + x0)];
    let p10 = scube[u32((face * sz + y0) * sz + x1)];
    let p01 = scube[u32((face * sz + y1) * sz + x0)];
    let p11 = scube[u32((face * sz + y1) * sz + x1)];
    let t00 = vec4<i32>(q16_from_u8(i32(p00 & 255u)), q16_from_u8(i32((p00 >> 8u) & 255u)), q16_from_u8(i32((p00 >> 16u) & 255u)), q16_from_u8(i32((p00 >> 24u) & 255u)));
    let t10 = vec4<i32>(q16_from_u8(i32(p10 & 255u)), q16_from_u8(i32((p10 >> 8u) & 255u)), q16_from_u8(i32((p10 >> 16u) & 255u)), q16_from_u8(i32((p10 >> 24u) & 255u)));
    let t01 = vec4<i32>(q16_from_u8(i32(p01 & 255u)), q16_from_u8(i32((p01 >> 8u) & 255u)), q16_from_u8(i32((p01 >> 16u) & 255u)), q16_from_u8(i32((p01 >> 24u) & 255u)));
    let t11 = vec4<i32>(q16_from_u8(i32(p11 & 255u)), q16_from_u8(i32((p11 >> 8u) & 255u)), q16_from_u8(i32((p11 >> 16u) & 255u)), q16_from_u8(i32((p11 >> 24u) & 255u)));
    let c = q16_bilinear4(t00, t10, t01, t11, fux, fvy);
    let e0 = srgb_encode_q16_u8_dither_impl(c.x, 0);
    let e1 = srgb_encode_q16_u8_dither_impl(c.y, 0);
    let e2 = srgb_encode_q16_u8_dither_impl(c.z, 0);
    let e3 = q16_to_u8_linear_impl(c.w);
    outp[idx] = bitcast<u32>(e0) | (bitcast<u32>(e1) << 8u) | (bitcast<u32>(e2) << 16u) | (bitcast<u32>(e3) << 24u);
    return;
  }
  if (uop == 19u) {
    let r = q16_ibl_mip(A.x, 5);
    let ur = bitcast<u32>(r);
    let e0 = i32(ur & 255u); let e1 = i32((ur >> 8u) & 255u);
    let e2 = i32((ur >> 16u) & 255u); let e3 = i32((ur >> 24u) & 255u);
    outp[idx] = bitcast<u32>(e0) | (bitcast<u32>(e1) << 8u) | (bitcast<u32>(e2) << 16u) | (bitcast<u32>(e3) << 24u);
    return;
  }
  if (uop == 20u) {
    let b = q16_blend_over(A, B, B.w);
    let e0 = srgb_encode_q16_u8_dither_impl(b.x, 0);
    let e1 = srgb_encode_q16_u8_dither_impl(b.y, 0);
    let e2 = srgb_encode_q16_u8_dither_impl(b.z, 0);
    let e3 = q16_to_u8_linear_impl(b.w);
    outp[idx] = bitcast<u32>(e0) | (bitcast<u32>(e1) << 8u) | (bitcast<u32>(e2) << 16u) | (bitcast<u32>(e3) << 24u);
    return;
  }
  if (uop == 21u) {
    let dw = 4i; let dh = 4i;
    let x = A.x & 3; let y = A.y & 3;
    let rad = A.z & 3; let r = select(rad, 1, rad == 0);
    let cxp = select(select(x, dw - 1, x > dw - 1), 0, x < 0);
    let cyp = select(select(y, dh - 1, y > dh - 1), 0, y < 0);
    let center = sdepth[u32(cyp * dw + cxp)];
    let nx = array<i32, 8>(x - r, x + r, x, x, x - r, x + r, x - r, x + r);
    let ny = array<i32, 8>(y, y, y - r, y + r, y - r, y - r, y + r, y + r);
    var occ = 0i;
    for (var k = 0; k < 8; k++) {
      let ax = select(select(nx[k], dw - 1, nx[k] > dw - 1), 0, nx[k] < 0);
      let ay = select(select(ny[k], dh - 1, ny[k] > dh - 1), 0, ny[k] < 0);
      let d = sdepth[u32(ay * dw + ax)];
      if (d + A.w < center) { occ += 1; }
    }
    let ao = q16_clamp(65536 - occ * 8192, 0, 65536);
    let ur = bitcast<u32>(ao);
    let e0 = i32(ur & 255u); let e1 = i32((ur >> 8u) & 255u);
    let e2 = i32((ur >> 16u) & 255u); let e3 = i32((ur >> 24u) & 255u);
    outp[idx] = bitcast<u32>(e0) | (bitcast<u32>(e1) << 8u) | (bitcast<u32>(e2) << 16u) | (bitcast<u32>(e3) << 24u);
    return;
  }
  if (uop == 22u) {
    let bp = q16_bright_pass(vec3<i32>(A.x, A.y, A.z), A.w);
    let bc = q16_bloom_combine(bp, vec3<i32>(B.x, B.y, B.z), B.w);
    let e0 = srgb_encode_q16_u8_dither_impl(bc.x, 0);
    let e1 = srgb_encode_q16_u8_dither_impl(bc.y, 0);
    let e2 = srgb_encode_q16_u8_dither_impl(bc.z, 0);
    let e3 = q16_to_u8_linear_impl(65536);
    outp[idx] = bitcast<u32>(e0) | (bitcast<u32>(e1) << 8u) | (bitcast<u32>(e2) << 16u) | (bitcast<u32>(e3) << 24u);
    return;
  }
  if (uop == 23u) {
    let c = q16_fxaa_cross(
      vec3<i32>(A.x, A.y, A.z),
      vec3<i32>(A.w, B.x, B.y),
      vec3<i32>(B.z, B.w, C.x),
      vec3<i32>(C.y, C.z, C.w),
      vec3<i32>(D.x, D.y, D.z), D.w);
    let e0 = srgb_encode_q16_u8_dither_impl(c.x, 0);
    let e1 = srgb_encode_q16_u8_dither_impl(c.y, 0);
    let e2 = srgb_encode_q16_u8_dither_impl(c.z, 0);
    let e3 = q16_to_u8_linear_impl(65536);
    outp[idx] = bitcast<u32>(e0) | (bitcast<u32>(e1) << 8u) | (bitcast<u32>(e2) << 16u) | (bitcast<u32>(e3) << 24u);
    return;
  }
  if (uop == 24u) {
    let rv = q16_reflect3(vec3<i32>(A.x, A.y, A.z), vec3<i32>(B.x, B.y, B.z));
    let sel = ((A.w % 3) + 3) % 3;
    let val = select(select(rv.z, rv.y, sel == 1), rv.x, sel == 0);
    let ur = bitcast<u32>(val);
    let e0 = i32(ur & 255u); let e1 = i32((ur >> 8u) & 255u);
    let e2 = i32((ur >> 16u) & 255u); let e3 = i32((ur >> 24u) & 255u);
    outp[idx] = bitcast<u32>(e0) | (bitcast<u32>(e1) << 8u) | (bitcast<u32>(e2) << 16u) | (bitcast<u32>(e3) << 24u);
    return;
  }
  if (uop == 25u) {
    let c = q16_brdf_lut_index(4, A.x, A.y);
    let p = sbrdf[u32(c.y * 4 + c.x)];
    let sel = ((A.z % 2) + 2) % 2;
    let val = select(p.x, p.y, sel == 1);
    let ur = bitcast<u32>(val);
    let e0 = i32(ur & 255u); let e1 = i32((ur >> 8u) & 255u);
    let e2 = i32((ur >> 16u) & 255u); let e3 = i32((ur >> 24u) & 255u);
    outp[idx] = bitcast<u32>(e0) | (bitcast<u32>(e1) << 8u) | (bitcast<u32>(e2) << 16u) | (bitcast<u32>(e3) << 24u);
    return;
  }
  if (uop == 26u) {
    let o = q16_ibl_specular(vec3<i32>(A.x, A.y, A.z), vec3<i32>(C.x, C.y, C.z), vec2<i32>(D.x, D.y));
    let sel = ((A.w % 3) + 3) % 3;
    let val = select(select(o.z, o.y, sel == 1), o.x, sel == 0);
    let ur = bitcast<u32>(val);
    let e0 = i32(ur & 255u); let e1 = i32((ur >> 8u) & 255u);
    let e2 = i32((ur >> 16u) & 255u); let e3 = i32((ur >> 24u) & 255u);
    outp[idx] = bitcast<u32>(e0) | (bitcast<u32>(e1) << 8u) | (bitcast<u32>(e2) << 16u) | (bitcast<u32>(e3) << 24u);
    return;
  }
  if (uop == 27u) {
    let o = q16_pbr_indirect(vec3<i32>(A.x, A.y, A.z), A.w, vec3<i32>(B.x, B.y, B.z),
      vec3<i32>(C.x, C.y, C.z), C.w, vec3<i32>(D.x, D.y, D.z));
    let sel = ((D.w % 3) + 3) % 3;
    let val = select(select(o.z, o.y, sel == 1), o.x, sel == 0);
    let ur = bitcast<u32>(val);
    let e0 = i32(ur & 255u); let e1 = i32((ur >> 8u) & 255u);
    let e2 = i32((ur >> 16u) & 255u); let e3 = i32((ur >> 24u) & 255u);
    outp[idx] = bitcast<u32>(e0) | (bitcast<u32>(e1) << 8u) | (bitcast<u32>(e2) << 16u) | (bitcast<u32>(e3) << 24u);
    return;
  }
  if (uop == 28u) {
    let o = q16_pbr_combine(vec3<i32>(A.x, A.y, A.z), vec3<i32>(B.x, B.y, B.z),
      vec3<i32>(C.x, C.y, C.z), vec3<i32>(D.x, D.y, D.z), A.w);
    let sel = ((C.w % 3) + 3) % 3;
    let val = select(select(o.z, o.y, sel == 1), o.x, sel == 0);
    let ur = bitcast<u32>(val);
    let e0 = i32(ur & 255u); let e1 = i32((ur >> 8u) & 255u);
    let e2 = i32((ur >> 16u) & 255u); let e3 = i32((ur >> 24u) & 255u);
    outp[idx] = bitcast<u32>(e0) | (bitcast<u32>(e1) << 8u) | (bitcast<u32>(e2) << 16u) | (bitcast<u32>(e3) << 24u);
    return;
  }
  if (uop == 29u) {
    let o = q16_agx_graded(vec3<i32>(A.x, A.y, A.z), C.x, vec3<i32>(C.y, C.z, C.w));
    let sel = ((A.w % 3) + 3) % 3;
    let val = select(select(o.z, o.y, sel == 1), o.x, sel == 0);
    let ur = bitcast<u32>(val);
    let e0 = i32(ur & 255u); let e1 = i32((ur >> 8u) & 255u);
    let e2 = i32((ur >> 16u) & 255u); let e3 = i32((ur >> 24u) & 255u);
    outp[idx] = bitcast<u32>(e0) | (bitcast<u32>(e1) << 8u) | (bitcast<u32>(e2) << 16u) | (bitcast<u32>(e3) << 24u);
    return;
  }
  if (uop == 30u) {
    let wp = vec3<i32>(A.x, A.y, A.z);
    let lp = vec3<i32>(B.x, B.y, B.z);
    let col = vec3<i32>(C.x, C.y, C.z);
    let sel = ((A.w % 6) + 6) % 6;
    var val = 0i;
    if (sel < 3) {
      let d = q16_point_light_dir(wp, lp);
      val = select(select(d.z, d.y, sel == 1), d.x, sel == 0);
    } else {
      let rd = q16_point_light_radiance(wp, lp, col, C.w, D.x);
      val = select(select(rd.z, rd.y, sel == 4), rd.x, sel == 3);
    }
    let ur = bitcast<u32>(val);
    let e0 = i32(ur & 255u); let e1 = i32((ur >> 8u) & 255u);
    let e2 = i32((ur >> 16u) & 255u); let e3 = i32((ur >> 24u) & 255u);
    outp[idx] = bitcast<u32>(e0) | (bitcast<u32>(e1) << 8u) | (bitcast<u32>(e2) << 16u) | (bitcast<u32>(e3) << 24u);
    return;
  }
  if (uop == 31u) {
    let o = q16_normal_map(vec3<i32>(A.x, A.y, A.z), vec3<i32>(B.x, B.y, B.z),
      vec3<i32>(C.x, C.y, C.z), D, A.w);
    let sel = ((C.w % 3) + 3) % 3;
    let val = select(select(o.z, o.y, sel == 1), o.x, sel == 0);
    let ur = bitcast<u32>(val);
    let e0 = i32(ur & 255u); let e1 = i32((ur >> 8u) & 255u);
    let e2 = i32((ur >> 16u) & 255u); let e3 = i32((ur >> 24u) & 255u);
    outp[idx] = bitcast<u32>(e0) | (bitcast<u32>(e1) << 8u) | (bitcast<u32>(e2) << 16u) | (bitcast<u32>(e3) << 24u);
    return;
  }
  if (uop == 32u) {
    let o = q16_apply_orm(A.x, A.y, C);
    let sel = ((A.z % 2) + 2) % 2;
    let val = select(o.x, o.y, sel == 1);
    let ur = bitcast<u32>(val);
    let e0 = i32(ur & 255u); let e1 = i32((ur >> 8u) & 255u);
    let e2 = i32((ur >> 16u) & 255u); let e3 = i32((ur >> 24u) & 255u);
    outp[idx] = bitcast<u32>(e0) | (bitcast<u32>(e1) << 8u) | (bitcast<u32>(e2) << 16u) | (bitcast<u32>(e3) << 24u);
    return;
  }
  outp[idx] = bitcast<u32>(r);
}`;

async function runShadeWGPU(vectors) {
  if (!navigator.gpu) return { ok: false, error: "no navigator.gpu" };
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) return { ok: false, error: "no adapter" };
  const device = await adapter.requestDevice({
    requiredLimits: { maxStorageBuffersPerShaderStage: Math.min(16, adapter.limits.maxStorageBuffersPerShaderStage) },
  });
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
  const texPacked = new Uint32Array(PROBE_TEX_W * PROBE_TEX_H);
  for (let i = 0; i < PROBE_TEX_W * PROBE_TEX_H; i++) {
    texPacked[i] = (PROBE_TEX[i * 4] | (PROBE_TEX[i * 4 + 1] << 8)
      | (PROBE_TEX[i * 4 + 2] << 16) | (PROBE_TEX[i * 4 + 3] << 24)) >>> 0;
  }
  const texBuf = device.createBuffer({ size: texPacked.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(texBuf, 0, texPacked);
  const shadowBuf = device.createBuffer({ size: PROBE_SHADOW.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(shadowBuf, 0, PROBE_SHADOW);
  const cubePacked = new Uint32Array(6 * CUBE_SIZE * CUBE_SIZE);
  for (let i = 0; i < cubePacked.length; i++) {
    cubePacked[i] = (PROBE_CUBE[i * 4] | (PROBE_CUBE[i * 4 + 1] << 8)
      | (PROBE_CUBE[i * 4 + 2] << 16) | (PROBE_CUBE[i * 4 + 3] << 24)) >>> 0;
  }
  const cubeBuf = device.createBuffer({ size: cubePacked.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(cubeBuf, 0, cubePacked);
  const depthBuf = device.createBuffer({ size: PROBE_DEPTH.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(depthBuf, 0, PROBE_DEPTH);
  const brdfPacked = new Int32Array(PROBE_BRDF_SIZE * PROBE_BRDF_SIZE * 4);
  for (let i = 0; i < PROBE_BRDF_SIZE * PROBE_BRDF_SIZE; i++) {
    brdfPacked[i * 4] = PROBE_BRDF[i * 2];
    brdfPacked[i * 4 + 1] = PROBE_BRDF[i * 2 + 1];
  }
  const brdfBuf = device.createBuffer({ size: brdfPacked.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(brdfBuf, 0, brdfPacked);
  const bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: inBuf } },
      { binding: 1, resource: { buffer: outBuf } },
      { binding: 2, resource: { buffer: lutBuf } },
      { binding: 3, resource: { buffer: opBuf } },
      { binding: 4, resource: { buffer: agxBuf } },
      { binding: 5, resource: { buffer: pow22Buf } },
      { binding: 6, resource: { buffer: texBuf } },
      { binding: 7, resource: { buffer: shadowBuf } },
      { binding: 8, resource: { buffer: cubeBuf } },
      { binding: 9, resource: { buffer: depthBuf } },
      { binding: 10, resource: { buffer: brdfBuf } },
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
    const r = await renderExactGL2(fx);
    out.scene.backends.webgl2 = r.ok ? { ok: true, ...compareSceneBytes(fx.expected, r.bytes) } : r;
  } catch (e) {
    out.scene.backends.webgl2 = { ok: false, error: String(e) };
  }
  try {
    const r = await renderExactWGPU(fx);
    out.scene.backends.webgpu = r.ok ? { ok: true, ...compareSceneBytes(fx.expected, r.bytes) } : r;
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
