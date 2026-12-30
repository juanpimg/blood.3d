// WebGPU bridge of the cherry3d web runtime, loaded by index.js only when a
// canvas asks for `data-backend="webgpu"`. All scene logic stays in Blood: this
// file executes the WebGPU command stream of `examples/web-runtime/wgpu*.blood`
// (one JS→wasm call per frame, no wasm→JS calls).
//
// `mount` resolves to `null` when WebGPU cannot be used, so the caller falls
// back to WebGL2 before the canvas is bound to any context.
//
// Not drawn by this backend yet: post-processing and the instanced primitives
// (lines, points, sprites, text); their state is ignored.

// Slice lengths in words (bytes for `db`), as in abi.blood and gltf_abi.blood.
const SF = 174080, SI = 46720, EV = 2048, OUT = 1048576, DF = 131072, DU = 65536, DB = 25165824;
// `si` offsets of the glTF image table.
const I_IMAGE_COUNT = 8198, I_IMAGE_BASE = 12288;
const OP_UPLOAD = 4, OP_UPLOAD_REF = 12, WG_SHADER = 40, WG_FRAME = 41, WG_RECORDS = 42, WG_PASS = 43,
  WG_PIPELINE = 44, WG_BIND = 45, WG_DRAW = 46, WG_BUNDLE_BEGIN = 47, WG_BUNDLE_END = 48, WG_EXECUTE = 49,
  WG_ENV_CUBE = 50, WG_ENV_LUT = 51, WG_MATERIALS = 52, WG_MATERIAL_TEX = 53, WG_BONES = 54,
  WG_SHADOW_PASS = 55, WG_MATERIAL = 56;
const RECORD_BYTES = 128, FRAME_BYTES = 256, MATERIAL_BYTES = 256, BONE_BYTES = 8 * 64 * 64;
const BLEND = 1, DEPTH_WRITE = 2, CULL = 4, SHADOW = 8, VARIANT_SHIFT = 8;
const SHADER_MESH = 0, DEPTH = 'depth24plus';
const WRAP = ['repeat', 'clamp-to-edge', 'mirror-repeat'];
// glTF minification codes: 0 lin/mip-lin, 1 near, 2 lin, 3 near/mip-near, 4 lin/mip-near, 5 near/mip-lin.
const MIN = ['linear', 'nearest', 'linear', 'nearest', 'linear', 'nearest'];
const MIP = ['linear', 'nearest', 'nearest', 'nearest', 'nearest', 'linear'];
// The WebGPU counterpart of `gl.generateMipmap`.
const MIPMAP_WGSL = `
@group(0) @binding(0) var t: texture_2d<f32>;
@group(0) @binding(1) var s: sampler;
struct V { @builtin(position) p: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> V {
  let xy = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return V(vec4f(xy * 2.0 - 1.0, 0.0, 1.0), vec2f(xy.x, 1.0 - xy.y));
}
@fragment fn fs(v: V) -> @location(0) vec4f { return textureSample(t, s, v.uv); }`;

// One device and every object created on it, filled on demand by the command
// stream. `owned` holds what `dispose` must destroy. `null` without WebGPU.
async function openDevice() {
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  const device = await adapter?.requestDevice().catch(() => null);
  if (!device) return null;
  device.addEventListener('uncapturederror', e => console.error('cherry3d webgpu:', e.error.message));
  const V = GPUShaderStage.VERTEX, F = GPUShaderStage.FRAGMENT;
  const layoutOf = entries => device.createBindGroupLayout({ entries: entries.map(([visibility, kind], binding) =>
    ({ binding, visibility, ...kind })) });
  const uniform = { buffer: { type: 'uniform' } }, storage = { buffer: { type: 'read-only-storage' } };
  const meshLayout = layoutOf([[V | F, uniform], [V, storage]]);
  const shadowLayout = layoutOf([[V, uniform], [V, storage], [V, storage]]);
  const pbrLayout = layoutOf([[V | F, uniform], [V, storage], [V, storage], [F, storage],
    [F, { texture: { viewDimension: 'cube' } }], [F, { texture: {} }],
    [F, { texture: { sampleType: 'depth' } }], [F, { sampler: {} }]]);
  const materialLayout = layoutOf([0, 1, 2, 3, 4, 5].map(() => [F, { texture: {} }])
    .concat([0, 1, 2, 3, 4, 5].map(() => [F, { sampler: {} }])));
  const pipelineLayout = (...bindGroupLayouts) => device.createPipelineLayout({ bindGroupLayouts });
  const gpu = {
    adapter, device, meshLayout, shadowLayout, pbrLayout, materialLayout,
    layouts: { mesh: pipelineLayout(meshLayout), shadow: pipelineLayout(shadowLayout),
      pbr: pipelineLayout(pbrLayout, materialLayout) },
    owned: new Set(), shaders: [], buffers: [], pipelines: new Map(), textures: new Map(),
    samplers: new Map(), materialGroups: [], records: null, depth: null, bundle: null,
    cube: null, lut: null, shadow: null, materials: null, mipmaps: null,
    groups: {},
  };
  const own = object => (gpu.owned.add(object), object);
  gpu.buffer = (size, usage) => own(device.createBuffer({ size, usage }));
  gpu.texture = descriptor => own(device.createTexture(descriptor));
  gpu.release = object => { if (object) { gpu.owned.delete(object); object.destroy(); } };
  gpu.frameUniform = gpu.buffer(FRAME_BYTES, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
  gpu.bones = gpu.buffer(BONE_BYTES, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
  gpu.zero = gpu.buffer(16, GPUBufferUsage.VERTEX);
  return gpu;
}

export async function mount(canvas, wasmUrl, gltfUrl, envUrl) {
  if (!navigator.gpu) return null;
  let gpu = await openDevice();
  const context = gpu && canvas.getContext('webgpu');
  if (!context) return null;
  const format = navigator.gpu.getPreferredCanvasFormat();
  const configure = () => context.configure({ device: gpu.device, format, alphaMode: 'opaque',
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
  configure();

  const env = new Proxy({}, { get: () => () => {} });
  const load = async url => new Uint8Array(await (await fetch(new URL(url, location.href))).arrayBuffer());
  const wasm = (await WebAssembly.instantiate(await load(wasmUrl), { env })).instance.exports;
  wasm.__wasm_call_ctors?.();
  const sizes = { sf: SF * 4, si: SI * 4, ev: EV * 4, out: OUT * 4, df: DF * 4, du: DU * 4, db: DB };
  const state = {};
  for (const key in sizes) state[key] = wasm.blood_alloc(sizes[key], 16) >>> 0;

  // Views are rebuilt whenever wasm memory grows.
  let memory = null, u8, u32;
  const views = () => {
    if (memory === wasm.memory.buffer) return;
    memory = wasm.memory.buffer;
    u8 = new Uint8Array(memory);
    u32 = new Uint32Array(memory);
  };
  const bits = new Float32Array(1), word = new Uint32Array(bits.buffer);
  const toBits = v => (bits[0] = v, word[0]);
  const fromBits = v => (word[0] = v, bits[0]);
  const decoder = new TextDecoder();
  const cssW = () => Math.max(1, canvas.clientWidth || canvas.width);
  const cssH = () => Math.max(1, canvas.clientHeight || canvas.height);
  const images = [];

  const storageBuffer = size => gpu.buffer(size, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
  const growRecords = size => {
    if (gpu.records && gpu.records.size >= size) return;
    gpu.release(gpu.records);
    gpu.records = storageBuffer(Math.max(size, 128 * RECORD_BYTES));
    gpu.groups = {};
  };

  // Bind group 0 of a pipeline family, rebuilt when one of its resources is replaced.
  const frameGroup = kind => gpu.groups[kind] ||= (() => {
    const b = buffer => ({ buffer });
    const resources = kind === 'mesh' ? [b(gpu.frameUniform), b(gpu.records)]
      : kind === 'shadow' ? [b(gpu.frameUniform), b(gpu.records), b(gpu.bones)]
      : [b(gpu.frameUniform), b(gpu.records), b(gpu.bones), b(gpu.materials),
        gpu.cube.createView({ dimension: 'cube' }), gpu.lut.createView(), gpu.shadow.createView(),
        sampler('env', { magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' })];
    return gpu.device.createBindGroup({ layout: gpu[`${kind}Layout`],
      entries: resources.map((resource, binding) => ({ binding, resource })) });
  })();

  const sampler = (key, descriptor) => {
    let s = gpu.samplers.get(key);
    if (!s) gpu.samplers.set(key, s = gpu.device.createSampler(descriptor));
    return s;
  };
  const materialSampler = code => {
    const min = code >> 5 & 7, mag = code >> 4 & 1 ? 'nearest' : 'linear';
    const mipped = min !== 1 && min !== 2;
    const linear = mag === 'linear' && MIN[min] === 'linear' && MIP[min] === 'linear' && mipped;
    return sampler(code, { addressModeU: WRAP[code & 3] || 'repeat', addressModeV: WRAP[code >> 2 & 3] || 'repeat',
      magFilter: mag, minFilter: MIN[min] || 'linear', mipmapFilter: MIP[min] || 'linear',
      // 0.25 keeps the GL min/mag switch while never leaving level 0.
      lodMaxClamp: mipped ? 32 : 0.25,
      maxAnisotropy: linear ? Math.max(1, Math.min(+(canvas.dataset.aniso || 1), 16)) : 1 });
  };

  const generateMipmaps = texture => {
    const { device } = gpu, shader = gpu.mipmaps ||= { module: device.createShaderModule({ code: MIPMAP_WGSL }) };
    const pipeline = shader[texture.format] ||= device.createRenderPipeline({ layout: 'auto',
      vertex: { module: shader.module, entryPoint: 'vs' },
      fragment: { module: shader.module, entryPoint: 'fs', targets: [{ format: texture.format }] } });
    const encoder = device.createCommandEncoder();
    const level = l => texture.createView({ baseMipLevel: l, mipLevelCount: 1 });
    for (let l = 1; l < texture.mipLevelCount; l++) {
      const pass = encoder.beginRenderPass({ colorAttachments: [{ view: level(l), loadOp: 'clear', storeOp: 'store' }] });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [
        { binding: 0, resource: level(l - 1) },
        { binding: 1, resource: sampler('env', { magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' }) }] }));
      pass.draw(3);
      pass.end();
    }
    device.queue.submit([encoder.finish()]);
  };

  // Image `id` (1-based, 0 or undecodable = white) as sRGB or linear data.
  const imageTexture = (id, srgb) => {
    const key = id * 2 + srgb;
    let texture = gpu.textures.get(key);
    if (texture) return texture;
    const image = images[id - 1] || { width: 1, height: 1, data: new Uint8Array([255, 255, 255, 255]) };
    const size = [image.width, image.height];
    texture = gpu.texture({ size, format: srgb ? 'rgba8unorm-srgb' : 'rgba8unorm',
      mipLevelCount: 32 - Math.clz32(Math.max(...size)),
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT });
    gpu.device.queue.writeTexture({ texture }, image.data, { bytesPerRow: image.width * 4 }, size);
    generateMipmaps(texture);
    gpu.textures.set(key, texture);
    return texture;
  };

  // RGBA16F cube (`faces` 6) or 2D texture from tightly packed f32 mips in `db`.
  const floatTexture = (offset, edge, levels, faces) => {
    const texture = gpu.texture({ size: [edge, edge, faces], format: 'rgba16float', mipLevelCount: levels,
      textureBindingViewDimension: faces === 6 ? 'cube' : '2d',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    let at = state.db + offset;
    for (let mipLevel = 0; mipLevel < levels; mipLevel++) {
      const e = Math.max(edge >> mipLevel, 1), count = e * e * 4;
      for (let face = 0; face < faces; face++) {
        gpu.device.queue.writeTexture({ texture, mipLevel, origin: [0, 0, face] },
          new Float16Array(new Float32Array(memory, at, count)), { bytesPerRow: e * 8 }, [e, e]);
        at += count * 4;
      }
    }
    return texture;
  };

  // Vertex buffers of the PBR layout `morphs + 1`; absent attributes read a
  // constant zero through a stride-0 buffer in slot 1.
  const pbrBuffers = (stride, layout) => {
    const present = [], absent = [];
    const attribute = (shaderLocation, offset, format, has) =>
      (has ? present : absent).push({ shaderLocation, offset: has ? offset : 0, format });
    attribute(0, 0, 'float32x3', true);
    attribute(1, 12, 'float32x3', true);
    attribute(2, 24, 'float32x2', layout > 0);
    attribute(13, 64, 'float32x2', layout > 0);
    attribute(3, 32, 'float32x4', layout > 0);
    attribute(4, 48, 'float32x4', layout > 0);
    for (let e = 0; e < 4; e++) {
      attribute(5 + 2 * e, 72 + 24 * e, 'float32x3', e < layout - 1);
      attribute(6 + 2 * e, 84 + 24 * e, 'float32x3', e < layout - 1);
    }
    const buffers = [{ arrayStride: stride, attributes: present }];
    if (absent.length) buffers.push({ arrayStride: 0, attributes: absent });
    return buffers;
  };

  const pipeline = (shader, flags, stride, layout) => {
    const key = `${shader},${flags},${stride},${layout}`;
    let entry = gpu.pipelines.get(key);
    if (entry) return entry;
    const kind = shader === SHADER_MESH ? 'mesh' : flags & SHADOW ? 'shadow' : 'pbr';
    const module = gpu.shaders[shader];
    const blend = flags & BLEND ? {
      color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' },
      alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } : undefined;
    const buffers = kind === 'mesh' ? [{ arrayStride: stride, attributes: [
      { shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' }] }]
      : pbrBuffers(stride, layout);
    const fragment = kind === 'shadow' ? undefined : { module, entryPoint: 'fs', targets: [{ format, blend }],
      constants: kind === 'pbr' ? { FLAGS: flags >>> VARIANT_SHIFT } : undefined };
    entry = { kind, zero: buffers.length > 1, pipeline: gpu.device.createRenderPipeline({
      layout: gpu.layouts[kind],
      vertex: { module, entryPoint: kind === 'shadow' ? 'vs_shadow' : 'vs', buffers },
      fragment,
      primitive: { cullMode: flags & CULL ? 'back' : 'none' },
      depthStencil: { format: DEPTH, depthWriteEnabled: !!(flags & DEPTH_WRITE), depthCompare: 'less-equal' } }) };
    gpu.pipelines.set(key, entry);
    return entry;
  };

  const run = () => {
    const { device, buffers } = gpu;
    const base = state.out >>> 2, end = u32[base + 1] >>> 0;
    let encoder = null, pass = null, list = null;
    const open = descriptor => {
      pass?.end();
      encoder ||= device.createCommandEncoder();
      pass = encoder.beginRenderPass(descriptor);
    };
    const depthAttachment = (texture, store) => ({ view: texture.createView(), depthClearValue: 1,
      depthLoadOp: 'clear', depthStoreOp: store });
    for (let i = 8; i < end;) {
      const at = base + i, op = u32[at], a = u32[at + 1], b = u32[at + 2], c = u32[at + 3], d = u32[at + 4];
      i += 5;
      if (op === OP_UPLOAD || op === OP_UPLOAD_REF) {
        // Inline payload (`d` = word in `out`) or a range of `db` (`d` = byte).
        const size = (c + 3) & ~3, from = op === OP_UPLOAD ? 4 * (base + d) : state.db + d;
        gpu.release(buffers[b]);
        buffers[b] = gpu.buffer(size, (a === 1 ? GPUBufferUsage.VERTEX : GPUBufferUsage.INDEX) | GPUBufferUsage.COPY_DST);
        device.queue.writeBuffer(buffers[b], 0, memory, from, size);
        if (op === OP_UPLOAD) i += size >>> 2;
      } else if (op === WG_SHADER) {
        gpu.shaders[a] = device.createShaderModule({ code: decoder.decode(u8.subarray(state.db + b, state.db + b + c)) });
      } else if (op === WG_FRAME) {
        device.queue.writeBuffer(gpu.frameUniform, 0, memory, 4 * (base + a), 4 * b);
        i += b;
      } else if (op === WG_RECORDS) {
        growRecords(b * RECORD_BYTES);
        if (b) device.queue.writeBuffer(gpu.records, 0, memory, 4 * (base + a), b * RECORD_BYTES);
      } else if (op === WG_ENV_CUBE) {
        gpu.release(gpu.cube);
        gpu.cube = floatTexture(a, b, c, 6);
        gpu.groups = {};
      } else if (op === WG_ENV_LUT) {
        gpu.release(gpu.lut);
        gpu.lut = floatTexture(a, b, 1, 1);
        gpu.groups = {};
      } else if (op === WG_MATERIALS) {
        gpu.release(gpu.materials);
        gpu.materials = storageBuffer(Math.max(1, b) * MATERIAL_BYTES);
        device.queue.writeBuffer(gpu.materials, 0, memory, state.df + 4 * a, b * MATERIAL_BYTES);
        // Without an environment the shader never samples the cube: bind a texel.
        gpu.cube ||= gpu.texture({ size: [1, 1, 6], format: 'rgba16float', textureBindingViewDimension: 'cube',
          usage: GPUTextureUsage.TEXTURE_BINDING });
        gpu.groups = {};
      } else if (op === WG_MATERIAL_TEX) {
        const slot = base + i, textures = [], samplers = [];
        for (let s = 0; s < 6; s++) {
          textures.push(imageTexture(u32[slot + s], u32[slot + 6 + s]).createView());
          samplers.push(materialSampler(u32[slot + 12 + s]));
        }
        gpu.materialGroups[a] = device.createBindGroup({ layout: gpu.materialLayout,
          entries: textures.concat(samplers).map((resource, binding) => ({ binding, resource })) });
        i += 18;
      } else if (op === WG_BONES) {
        if (c) device.queue.writeBuffer(gpu.bones, b * 64, memory, state.df + 4 * a, c * 64);
      } else if (op === WG_SHADOW_PASS) {
        if (!gpu.shadow) {
          gpu.shadow = gpu.texture({ size: [a, a], format: DEPTH,
            usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
          gpu.groups = {};
        }
        open({ colorAttachments: [], depthStencilAttachment: depthAttachment(gpu.shadow, 'store') });
      } else if (op === WG_PASS) {
        if (!gpu.depth || gpu.depth.width !== canvas.width || gpu.depth.height !== canvas.height) {
          gpu.release(gpu.depth);
          gpu.depth = gpu.texture({ size: [canvas.width, canvas.height], format: DEPTH,
            usage: GPUTextureUsage.RENDER_ATTACHMENT });
        }
        open({ colorAttachments: [{ view: context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store',
          clearValue: [fromBits(a), fromBits(b), fromBits(c), 1] }],
        depthStencilAttachment: depthAttachment(gpu.depth, 'discard') });
      } else if (op === WG_BUNDLE_BEGIN) {
        list = device.createRenderBundleEncoder({ colorFormats: [format], depthStencilFormat: DEPTH });
      } else if (op === WG_PIPELINE) {
        const entry = pipeline(a, b, c, d), target = list || pass;
        target.setPipeline(entry.pipeline);
        target.setBindGroup(0, frameGroup(entry.kind));
        if (entry.zero) target.setVertexBuffer(1, gpu.zero);
      } else if (op === WG_MATERIAL) {
        (list || pass).setBindGroup(1, gpu.materialGroups[a]);
      } else if (op === WG_BIND) {
        (list || pass).setVertexBuffer(0, buffers[a]);
        (list || pass).setIndexBuffer(buffers[b], 'uint32');
      } else if (op === WG_DRAW) {
        (list || pass).drawIndexed(a, b, 0, 0, c);
      } else if (op === WG_BUNDLE_END) {
        gpu.bundle = list.finish();
        list = null;
      } else if (op === WG_EXECUTE) {
        pass.executeBundles([gpu.bundle]);
      }
    }
    if (pass) { pass.end(); device.queue.submit([encoder.finish()]); }
    return end;
  };

  // Diagnostics: tightly packed RGBA of the frame just submitted. Must be called
  // in the same task as `frame`, while the canvas texture is still current.
  const readPixels = () => {
    const { device } = gpu;
    const w = canvas.width, h = canvas.height, row = (w * 4 + 255) & ~255;
    const buffer = device.createBuffer({ size: row * h, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    const encoder = device.createCommandEncoder();
    encoder.copyTextureToBuffer({ texture: context.getCurrentTexture() }, { buffer, bytesPerRow: row }, [w, h]);
    device.queue.submit([encoder.finish()]);
    return buffer.mapAsync(GPUMapMode.READ).then(() => {
      const src = new Uint8Array(buffer.getMappedRange()), out = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++) out.set(src.subarray(y * row, y * row + w * 4), y * w * 4);
      if (format.startsWith('bgra'))
        for (let i = 0; i < out.length; i += 4) { const r = out[i]; out[i] = out[i + 2]; out[i + 2] = r; }
      buffer.destroy();
      return out;
    });
  };

  const event = (kind, a, b, x, y) => {
    views();
    const base = state.ev >>> 2, n = u32[base], o = base + 8 + 8 * n;
    if (8 + 8 * n + 8 > EV) return;
    u32[o] = kind; u32[o + 1] = a >>> 0; u32[o + 2] = b >>> 0; u32[o + 3] = x; u32[o + 4] = y;
    u32[base] = n + 1;
  };
  let ratio = 0, lost = false, disposed = false;
  const resize = () => {
    const dpr = window.devicePixelRatio || 1, w = Math.round(cssW() * dpr), h = Math.round(cssH() * dpr);
    if (canvas.width === w && canvas.height === h && ratio === dpr) return;
    ratio = dpr; canvas.width = w; canvas.height = h;
    event(5, cssW(), cssH(), toBits(w), toBits(h));
  };
  const slices = [state.sf, SF, state.si, SI, state.ev, EV, state.out, OUT];
  const frame = time => {
    if (lost || disposed) return 0;
    views();
    resize();
    wasm.cherry3d_sdk_frame(...slices, state.df, DF, state.du, DU, state.db, DB,
      typeof time === 'number' && isFinite(time) ? time : NaN);
    views();
    return run();
  };

  // A lost device takes every object with it: open a new one and let Blood
  // re-send shaders, geometry and textures through the context-restored event.
  const watch = () => gpu.device.lost.then(async info => {
    if (disposed) return;
    lost = true;
    event(6, 0, 0, 0, 0);
    let next = null;
    for (let attempt = 0; attempt < 3 && !next && !disposed; attempt++) {
      next = await openDevice();
      if (!next) await new Promise(r => setTimeout(r, 500));
    }
    if (disposed) return next?.device.destroy();
    if (!next) return console.error('cherry3d webgpu: device lost and not recovered:', info.message);
    gpu = next;
    configure();
    watch();
    event(7, cssW(), cssH(), toBits(canvas.width), toBits(canvas.height));
    lost = false;
  });
  watch();

  views();
  wasm.cherry3d_sdk_init(...slices, state.df, DF, state.du, DU, state.db, DB, cssW(), cssH());
  views();
  if (wasm.cherry3d_sdk_set_backend(state.si, SI, state.db, DB, 1) !== 1) return null;
  resize();

  // Copies `bytes` into wasm memory for one loader call; returns its code.
  const withBytes = (bytes, call) => {
    const at = wasm.blood_alloc(bytes.length, 16) >>> 0;
    views();
    u8.set(bytes, at);
    const code = call(at, bytes.length) >>> 0;
    wasm.blood_free(at, bytes.length);
    views();
    return code;
  };
  if (envUrl) {
    const code = withBytes(await load(envUrl), (at, n) =>
      wasm.cherry3d_sdk_load_env(state.si, SI, state.db, DB, at, n));
    if (code) throw new Error(`cherry3d: invalid HDR environment (C3D-00${code})`);
  }
  if (gltfUrl) {
    const code = withBytes(await load(gltfUrl), (at, n) =>
      wasm.cherry3d_sdk_load_glb(state.sf, SF, state.si, SI, state.df, DF, state.du, DU, state.db, DB, at, n));
    if (code) throw new Error(`cherry3d: invalid GLB (C3D-00${code})`);
    const si = state.si >>> 2, count = u32[si + I_IMAGE_COUNT];
    for (let i = 0; i < count; i++) {
      views();
      const entry = si + I_IMAGE_BASE + 4 * i;
      const [kind, offset, length] = [u32[entry], u32[entry + 1], u32[entry + 2]];
      // Decoded through a 2D canvas, exactly like the WebGL2 bridge.
      try {
        const blob = new Blob([u8.slice(state.db + offset, state.db + offset + length)],
          { type: kind === 0 ? 'image/png' : 'image/jpeg' });
        const bitmap = await createImageBitmap(blob);
        const surface = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
        surface.drawImage(bitmap, 0, 0);
        images[i] = surface.getImageData(0, 0, bitmap.width, bitmap.height);
        bitmap.close();
      } catch { images[i] = null; }
    }
  }

  const at = (kind, e, b) => event(kind, e.pointerId, b, toBits(e.offsetX), toBits(e.offsetY));
  const listeners = [
    ['pointerdown', e => at(1, e, e.button)],
    ['pointermove', e => at(2, e, 0)],
    ['pointerup', e => at(3, e, e.button)],
    ['pointercancel', e => at(3, e, e.button)],
    ['wheel', e => event(4, 0, 0, toBits(e.deltaY), 0), { passive: true }],
  ];
  for (const [type, fn, options] of listeners) canvas.addEventListener(type, fn, options);

  let raf = 0;
  const loop = time => { raf = requestAnimationFrame(loop); frame(time / 1000); };
  raf = requestAnimationFrame(loop);
  return {
    backend: 'webgpu',
    get adapter() {
      const info = gpu.adapter.info || {};
      return { vendor: info.vendor || '', architecture: info.architecture || '',
        description: info.description || info.device || '', isFallback: !!info.isFallbackAdapter };
    },
    get device() { return gpu.device; },
    exports: wasm,
    state,
    setImports() {},
    frame,
    readPixels,
    isLost: () => lost,
    whenReady: () => Promise.resolve(),
    pause() { cancelAnimationFrame(raf); raf = 0; },
    resume() { if (!disposed) raf ||= requestAnimationFrame(loop); },
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(raf);
      for (const [type, fn] of listeners) canvas.removeEventListener(type, fn);
      for (const object of gpu.owned) object.destroy();
      gpu.owned.clear();
      context.unconfigure();
      gpu.device.destroy();
      for (const key in state) wasm.blood_free(state[key], sizes[key]);
    },
  };
}
