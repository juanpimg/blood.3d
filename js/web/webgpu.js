// WebGPU bridge of the cherry3d web runtime, loaded by index.js only when a
// canvas asks for `data-backend="webgpu"`. All scene logic stays in Blood: this
// file executes the WebGPU command stream of `examples/web-runtime/wgpu*.blood`
// (one JS→wasm call per frame, no wasm→JS calls).
//
// `mount` resolves to `null` when WebGPU cannot be used, so the caller falls
// back to WebGL2 before the canvas is bound to any context.
//
// Post-processing, KHR_materials_* materials, punctual/cascade lights with
// shadow atlas, LOD, compute particles, SSR and probe GI run natively with the
// same flags, targets and shaders as WebGL2.

// Slice lengths in words (bytes for `db`), as in abi.blood and gltf_abi.blood.
const SF = 12288, SI = 16384, EV = 2048, OUT = 262144, DF = 131072, DU = 65536, DB = 67108864;
const FRAME_BYTES = 512, POST_SLOT = 256, POST_UNIFORM_FLOATS = 48;
// `out` header word with the `WG_NO_*` reasons of a frame Blood declined, and
// their names in bit order.
const CMD_FALLBACK = 4, CMD_DROPPED = 5, CMD_SCENE_ERROR = 6;
// Largest backing store edge of a canvas.
const MAX_EDGE = 8192;
const REASONS = ['post-processing', 'KHR_materials_* materials', 'canvas free of other contexts',
  'punctual lights'];
const NO_CANVAS = 4;
const OP_UPLOAD = 4, OP_UPLOAD_REF = 12, WG_FRAME = 41, WG_RECORDS = 42, WG_PASS = 43,
  WG_PIPELINE = 44, WG_BIND = 45, WG_DRAW = 46, WG_BUNDLE_BEGIN = 47, WG_BUNDLE_END = 48, WG_EXECUTE = 49,
  WG_ENV_CUBE = 50, WG_ENV_LUT = 51, WG_MATERIALS = 52, WG_MATERIAL_TEX = 53, WG_BONES = 54,
  WG_SHADOW_PASS = 55, WG_MATERIAL = 56, WG_PRIM_UNIFORM = 57, WG_PRIM_TEX = 58, WG_PRIM_DRAW = 59,
  WG_POST_TARGET = 60, WG_POST_PASS = 61, WG_POST_PIPELINE = 62, WG_POST_UNIFORM = 63,
  WG_POST_DRAW = 64, WG_POST_RESOLVE = 65, WG_MATERIAL_PHYS = 66, WG_TRANS_BIND = 67,
  WG_LIGHTS = 68, WG_LIGHT_SHADOWS = 69, WG_SHADOW_ATLAS = 70, WG_SHADOW_VIEWPORT = 71,
  WG_GPU_UPLOAD = 72, WG_GPU_SETUP = 73, WG_GPU_CULL = 74, WG_GPU_DRAW = 75, WG_HIZ_BUILD = 77,
  WG_PARTICLE_INIT = 80, WG_PARTICLE_STEP = 81, WG_PARTICLE_DRAW = 82,
  WG_SSR_UNIFORM = 83, WG_SSR_DRAW = 84, WG_GI_UPLOAD = 85;
const RECORD_BYTES = 128, MATERIAL_BYTES = 256, BONE_BYTES = 8 * 64 * 64;
const BLEND = 1, DEPTH_WRITE = 2, CULL = 4, SHADOW = 8, LINEAR = 16, NORMAL = 32,
  LIT = 64, TILED = 128, INDIRECT = 256, VARIANT_SHIFT = 8, PSHADOW = 1 << 25;
const SHADOW_ATLAS = 1024, SHADOW_SLOTS = 12, SHADOW_STRIDE = 512;
const INDIRECT_STRIDE = 32, STORE_RECORD = 64, ZERO_VP = new Uint32Array(16);
const SHADER_MESH = 0, SHADER_PBR = 1, SHADER_POST = 3, SHADER_CULL = 4, SHADER_HIZ = 5, SHADER_MESH_SHADOW = 6;
const DEPTH = 'depth24plus', HDR = 'rgba16float';
// WGSL of each shader id (`WG_SHADER_*` in wgpu.blood), fetched once per bridge.
const WGSL = ['mesh.wgsl', 'pbr.wgsl', 'prims.wgsl', 'post.wgsl', 'cull.wgsl', 'hiz.wgsl', 'mesh_shadow.wgsl'];
const loadShaders = () => Promise.all(WGSL.map(async name => {
  const url = new URL(`./wgsl/${name}`, import.meta.url);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response.text();
}));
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
async function openDevice(sources) {
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  const device = await adapter?.requestDevice().catch(() => null);
  if (!device) return null;
  device.addEventListener('uncapturederror', e => console.error('cherry3d webgpu:', e.error.message));
  const V = GPUShaderStage.VERTEX, F = GPUShaderStage.FRAGMENT;
  const layoutOf = entries => device.createBindGroupLayout({ entries: entries.map(([visibility, kind], binding) =>
    ({ binding, visibility, ...kind })) });
  const uniform = { buffer: { type: 'uniform' } }, storage = { buffer: { type: 'read-only-storage' } };
  const meshLayout = layoutOf([[V | F, uniform], [V, storage], [F, storage],
    [F, storage], [F, storage], [F, { texture: { sampleType: 'depth' } }], [V, storage]]);
  // Flat mesh variant: only frame + draws (or frame + store_records for indirect).
  const meshFlatLayout = device.createBindGroupLayout({ entries: [
    { binding: 0, visibility: V | F, ...uniform },
    { binding: 1, visibility: V, ...storage }] });
  const meshFlatIndirectLayout = device.createBindGroupLayout({ entries: [
    { binding: 0, visibility: V | F, ...uniform },
    { binding: 6, visibility: V, ...storage }] });
  const shadowLayout = layoutOf([[V, uniform], [V, storage], [V, storage]]);
  const litShadowLayout = layoutOf([[V, { buffer: { type: 'uniform', hasDynamicOffset: true,
    minBindingSize: 352 } }], [V, storage], [V, storage]]);
  const pbrEntries = [[V | F, uniform], [V, storage], [V, storage], [F, storage],
    [F, { texture: { viewDimension: 'cube' } }], [F, { texture: {} }],
    [F, { texture: { sampleType: 'depth' } }], [F, { sampler: {} }],
    [F, storage], [F, { texture: {} }], [F, storage], [F, storage], [F, storage],
    [F, { sampler: { type: 'comparison' } }]];
  const pbrLayout = layoutOf(pbrEntries);
  const pbrGiLayout = layoutOf(pbrEntries.concat([[F, storage]]));
  const materialLayout = layoutOf([0, 1, 2, 3, 4, 5].map(() => [F, { texture: {} }])
    .concat([0, 1, 2, 3, 4, 5].map(() => [F, { sampler: {} }])));
  const primLayout = layoutOf([[V | F, uniform], [F, { texture: {} }], [F, { sampler: {} }]]);
  const postLayout = layoutOf([[F, { buffer: { type: 'uniform', hasDynamicOffset: true } }],
    [F, { texture: {} }], [F, { texture: {} }], [F, { texture: {} }],
    [F, { texture: { sampleType: 'depth' } }], [F, { sampler: {} }],
    [F, { sampler: { type: 'non-filtering' } }]]);
  const depthResolveLayout = layoutOf([[F, { texture: { multisampled: true, sampleType: 'depth' } }]]);
  const cullLayout = layoutOf([
    [GPUShaderStage.COMPUTE, uniform],
    [GPUShaderStage.COMPUTE, { buffer: { type: 'storage' } }],
    [GPUShaderStage.COMPUTE, storage],
    [GPUShaderStage.COMPUTE, { buffer: { type: 'storage' } }],
    [GPUShaderStage.COMPUTE, { buffer: { type: 'storage' } }],
    [GPUShaderStage.COMPUTE, storage],
    [GPUShaderStage.COMPUTE, { texture: { sampleType: 'unfilterable-float' } }],
    [GPUShaderStage.COMPUTE, uniform],
    [GPUShaderStage.COMPUTE, { texture: { sampleType: 'unfilterable-float' } }],
    [GPUShaderStage.COMPUTE, { buffer: { type: 'storage' } }],
  ]);
  const hizLayout0 = layoutOf([
    [GPUShaderStage.COMPUTE, { texture: { sampleType: 'depth' } }],
    [GPUShaderStage.COMPUTE, { texture: { sampleType: 'unfilterable-float' } }],
    [GPUShaderStage.COMPUTE, { storageTexture: { access: 'write-only', format: 'r32float' } }],
  ]);
  const hizLayoutN = layoutOf([
    [GPUShaderStage.COMPUTE, { texture: { sampleType: 'unfilterable-float' } }],
    [GPUShaderStage.COMPUTE, { texture: { sampleType: 'unfilterable-float' } }],
    [GPUShaderStage.COMPUTE, { storageTexture: { access: 'write-only', format: 'r32float' } }],
  ]);
  const C = GPUShaderStage.COMPUTE;
  const particleLayout = layoutOf([
    [V | C, uniform], [V | C, storage],
    [C, { buffer: { type: 'storage' } }],
  ]);
  const ssrLayout = layoutOf([
    [F, uniform], [F, { texture: {} }], [F, { texture: {} }],
    [F, { texture: { sampleType: 'depth' } }],
    [F, { texture: { viewDimension: 'cube' } }], [F, { texture: {} }],
    [F, { sampler: {} }], [F, { sampler: { type: 'non-filtering' } }],
  ]);
  const pipelineLayout = (...bindGroupLayouts) => device.createPipelineLayout({ bindGroupLayouts });
  const gpu = {
    adapter, device, meshLayout, meshFlatLayout, meshFlatIndirectLayout,
    shadowLayout, litShadowLayout, pbrLayout, pbrGiLayout, materialLayout, primLayout,
    postLayout, depthResolveLayout, cullLayout, hizLayout0, hizLayoutN, particleLayout, ssrLayout,
    layouts: { mesh: pipelineLayout(meshLayout),
      meshFlat: pipelineLayout(meshFlatLayout),
      meshFlatIndirect: pipelineLayout(meshFlatIndirectLayout),
      shadow: pipelineLayout(shadowLayout),
      litShadow: pipelineLayout(litShadowLayout),
      pbr: pipelineLayout(pbrLayout, materialLayout),
      pbrGi: pipelineLayout(pbrGiLayout, materialLayout), prims: pipelineLayout(primLayout),
      post: pipelineLayout(postLayout), depthResolve: pipelineLayout(depthResolveLayout),
      cull: pipelineLayout(cullLayout), hiz0: pipelineLayout(hizLayout0),
      hizN: pipelineLayout(hizLayoutN), particles: pipelineLayout(particleLayout),
      ssr: pipelineLayout(ssrLayout) },
    owned: new Set(), buffers: [], pipelines: new Map(), textures: new Map(),
    samplers: new Map(), materialGroups: [], records: null, depth: null, bundle: null,
    cube: null, lut: null, shadow: null, materials: null, mipmaps: null,
    primPipelines: [], primCounts: [0, 0, 0], primAtlas: null, primUrl: '',
    postPipelines: new Map(), postGroups: new Map(), postTargets: new Map(),
    ssrGroups: new Map(), ssrPipelines: new Map(),
    partBuf: [null, null], partIndex: 0, partPipelines: new Map(), effects: {}, effectModules: {},
    groups: {},
  };
  gpu.shaders = sources.map(code => device.createShaderModule({ code }));
  const own = object => (gpu.owned.add(object), object);
  gpu.preparePipeline = device.createComputePipeline({
    layout: gpu.layouts.cull,
    compute: { module: gpu.shaders[SHADER_CULL], entryPoint: 'prepare' },
  });
  gpu.cullPipeline = device.createComputePipeline({
    layout: gpu.layouts.cull,
    compute: { module: gpu.shaders[SHADER_CULL], entryPoint: 'main' },
  });
  gpu.hizPipelines = [
    device.createComputePipeline({ layout: gpu.layouts.hiz0,
      compute: { module: gpu.shaders[SHADER_HIZ], entryPoint: 'main0' } }),
    device.createComputePipeline({ layout: gpu.layouts.hizN,
      compute: { module: gpu.shaders[SHADER_HIZ], entryPoint: 'mainN' } }),
  ];
  gpu.buffer = (size, usage) => own(device.createBuffer({ size, usage }));
  gpu.texture = descriptor => own(device.createTexture(descriptor));
  gpu.release = object => { if (object) { gpu.owned.delete(object); object.destroy(); } };
  gpu.frameUniform = gpu.buffer(FRAME_BYTES, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
  gpu.partUniform = gpu.buffer(96, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
  gpu.ssrUniform = gpu.buffer(256, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
  gpu.giProbes = gpu.buffer(256 * 19 * 16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
  // 1x1 defaults so SSR can run in mesh-only scenes with no HDR environment.
  gpu.cube = gpu.texture({ size: [1, 1, 6], format: 'rgba16float',
    textureBindingViewDimension: 'cube', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  gpu.lut = gpu.texture({ size: [1, 1], format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING });
  gpu.primUniform = gpu.buffer(128, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
  gpu.bones = gpu.buffer(BONE_BYTES, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
  gpu.zero = gpu.buffer(16, GPUBufferUsage.VERTEX);
  gpu.primWhite = gpu.texture({ size: [1, 1], format: 'rgba8unorm',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  device.queue.writeTexture({ texture: gpu.primWhite }, new Uint8Array([255, 255, 255, 255]),
    { bytesPerRow: 4 }, [1, 1]);
  gpu.primSampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  const primGroup = tex => device.createBindGroup({ layout: primLayout, entries: [
    { binding: 0, resource: { buffer: gpu.primUniform } },
    { binding: 1, resource: tex.createView() },
    { binding: 2, resource: gpu.primSampler }] });
  gpu.primGroup = primGroup(gpu.primWhite);
  gpu.setPrimTexture = tex => { gpu.release(gpu.primAtlas); gpu.primAtlas = tex; gpu.primGroup = primGroup(tex); };
  gpu.records = gpu.buffer(128 * RECORD_BYTES, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
  gpu.phys = gpu.buffer(32 * 96, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
  gpu.lights = gpu.buffer(256 * 4 * 4 * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
  gpu.shadowVp = gpu.buffer(SHADOW_SLOTS * 64, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
  gpu.shadowPar = gpu.buffer(8 * 16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
  gpu.shadowMatrices = gpu.buffer(SHADOW_SLOTS * SHADOW_STRIDE,
    GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
  gpu.shadowMatScratch = new Float32Array(SHADOW_SLOTS * (SHADOW_STRIDE >>> 2));
  gpu.shadowMatWords = new Uint32Array(gpu.shadowMatScratch.buffer);
  gpu.shadow = gpu.texture({ size: [1, 1], format: DEPTH,
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
  gpu.trans = gpu.texture({ size: [1, 1], format: HDR,
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT });
  gpu.cullUniform = gpu.buffer(112, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    | GPUBufferUsage.COPY_SRC);
  gpu.geoms = gpu.buffer(48, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
    | GPUBufferUsage.COPY_SRC);
  gpu.chunkGeom = gpu.buffer(32, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
    | GPUBufferUsage.COPY_SRC);
  gpu.chunkBounds = gpu.buffer(32, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
  gpu.visible = gpu.buffer(256, GPUBufferUsage.STORAGE | GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_SRC);
  gpu.indirect = gpu.buffer(160 * INDIRECT_STRIDE, GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT
    | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC);
  gpu.storeRecords = gpu.buffer(STORE_RECORD, GPUBufferUsage.STORAGE | GPUBufferUsage.VERTEX
    | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC);
  const makeHizTex = () => gpu.texture({ size: [1, 1], format: 'r32float', mipLevelCount: 1,
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING });
  gpu.hizA = makeHizTex();
  gpu.hizB = makeHizTex();
  gpu.hizUniform = gpu.buffer(80, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
  gpu.hizWords = new Uint32Array(20);
  gpu.prevVp = new Uint32Array(16);
  gpu.vpWords = new Uint32Array(16);
  gpu.indirectScratch = new Uint32Array(160 * (INDIRECT_STRIDE >>> 2));
  gpu.geomScratch = new Uint32Array(160 * 12);
  gpu.cullWords = new Uint32Array(28);
  gpu.postUniform = gpu.buffer(48 * POST_SLOT, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
  gpu.postWhite = gpu.texture({ size: [1, 1], format: HDR, usage: GPUTextureUsage.TEXTURE_BINDING });
  gpu.postDepth = gpu.texture({ size: [1, 1], format: DEPTH, usage: GPUTextureUsage.TEXTURE_BINDING });
  gpu.msDepthWhite = gpu.texture({ size: [1, 1], format: DEPTH, sampleCount: 4,
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
  const postSampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear',
    addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
  const depthSampler = device.createSampler({ magFilter: 'nearest', minFilter: 'nearest',
    addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
  gpu.postSampler = postSampler;
  gpu.depthSampler = depthSampler;
  let nextTexKey = 0;
  gpu.texKey = tex => (tex._k ||= ++nextTexKey);
  gpu.postGroup = (t0, t1, t2, td) => {
    const key = [t0 || gpu.postWhite, t1 || gpu.postWhite, t2 || gpu.postWhite, td || gpu.postDepth]
      .map(gpu.texKey).join(',');
    return gpu.postGroups.get(key) || gpu.postGroups.set(key, device.createBindGroup({
      layout: postLayout,
      entries: [
        { binding: 0, resource: { buffer: gpu.postUniform, size: POST_UNIFORM_FLOATS * 4 } },
        { binding: 1, resource: (t0 || gpu.postWhite).createView() },
        { binding: 2, resource: (t1 || gpu.postWhite).createView() },
        { binding: 3, resource: (t2 || gpu.postWhite).createView() },
        { binding: 4, resource: (td || gpu.postDepth).createView() },
        { binding: 5, resource: postSampler },
        { binding: 6, resource: depthSampler },
      ],
    })).get(key);
  };
  gpu.depthResolveGroup = tex => device.createBindGroup({ layout: depthResolveLayout,
    entries: [{ binding: 0, resource: tex.createView() }] });
  // WGSL for optional effects is fetched only when the effect is enabled.
  gpu.loadEffect = name => gpu.effects[name] ||= fetch(new URL(`./wgsl/${name}.wgsl`, import.meta.url))
    .then(r => { if (!r.ok) throw new Error(`${name}.wgsl answered ${r.status}`); return r.text(); })
    .then(code => {
      if (name === 'gi') code = sources[SHADER_PBR].replace(
        'fn c3d_probe_irradiance(_wp: vec3f, _n: vec3f) -> vec3f { return vec3f(-1.0); }', code);
      return gpu.effectModules[name] = device.createShaderModule({ code });
    });
  return gpu;
}

// `webgl` is index.js `mount`, which takes over a `core` already running.
export async function mount(canvas, wasmUrl, gltfUrl, envUrl, webgl) {
  const sources = navigator.gpu && await loadShaders().catch(e => e);
  let gpu = Array.isArray(sources) && await openDevice(sources);
  if (!gpu) {
    console.warn(`cherry3d webgpu: unavailable${sources instanceof Error ? ` (${sources.message})` : ''}; using WebGL2`);
    return null;
  }
  const format = navigator.gpu.getPreferredCanvasFormat();
  // Bound on the first frame WebGPU draws: until then the canvas is free for WebGL2.
  let context = null;
  const configure = () => context?.configure({ device: gpu.device, format, alphaMode: 'opaque',
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });

  // `sdk_codec` is the only import this backend needs; load.js installs it.
  const core = { h: [], f: 0 };
  const env = new Proxy({}, { get: (_, name) => name === 'sdk_codec' ? (...a) => core.c(...a) : () => {} });
  const url = new URL(wasmUrl, location.href);
  const module = await (await fetch(url)).arrayBuffer();
  const wasm = (await WebAssembly.instantiate(module, { env })).instance.exports;
  wasm.__wasm_call_ctors?.();
  // `[pointer, length]` of each slice, the argument list of the frame call.
  core.x = wasm;
  core.a = [SF, SI, EV, OUT, DF, DU, DB].flatMap((n, i) => [wasm.blood_alloc(i < 6 ? 4 * n : n, 16) >>> 0, n]);
  const [sf, si, ev, out, df, du] = [0, 2, 4, 6, 8, 10].map(i => core.a[i]);
  // `db` moves when a large asset makes load.js grow it.
  const state = { sf, si, ev, out, df, du, get db() { return core.a[12] >>> 0; } };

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
  const images = core.h;

  const storageBuffer = size => gpu.buffer(size, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
  const growRecords = size => {
    if (gpu.records && gpu.records.size >= size) return;
    gpu.release(gpu.records);
    gpu.records = storageBuffer(Math.max(size, 128 * RECORD_BYTES));
    gpu.groups = {};
  };
  // Light rows are 256 RGBA32F texels (4096 B): four rows of light parameters
  // followed by up to 48 rows of tile bit masks.
  const growLights = rows => {
    const size = Math.max(256 * 4 * 16, rows * 4096);
    if (gpu.lights.size >= size) return;
    gpu.release(gpu.lights);
    gpu.lights = storageBuffer(size);
    gpu.groups = {};
  };
  const ensureShadowAtlas = () => {
    if (gpu.shadow.width === SHADOW_ATLAS) return;
    gpu.release(gpu.shadow);
    gpu.shadow = gpu.texture({ size: [SHADOW_ATLAS, SHADOW_ATLAS], format: DEPTH,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
    gpu.groups = {};
  };
  // GPU-driven culling resources; buffers grow on demand and the bind group is
  // rebuilt only when one of them is replaced.
  const growCull = (slots, chunks, groups) => {
    let grown = false;
    const ensure = (obj, size, usage) => {
      if (obj.size >= size) return obj;
      gpu.release(obj);
      grown = true;
      return gpu.buffer(size, usage);
    };
    gpu.storeRecords = ensure(gpu.storeRecords, Math.max(STORE_RECORD, slots * STORE_RECORD),
      GPUBufferUsage.STORAGE | GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST
      | GPUBufferUsage.COPY_SRC);
    gpu.geoms = ensure(gpu.geoms, 160 * 48,
      GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC);
    gpu.chunkGeom = ensure(gpu.chunkGeom, Math.max(32, chunks * 32),
      GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC);
    gpu.chunkBounds = ensure(gpu.chunkBounds, Math.max(32, chunks * 32),
      GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
    gpu.visible = ensure(gpu.visible, Math.max(256, slots * 4),
      GPUBufferUsage.STORAGE | GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_SRC);
    gpu.indirect = ensure(gpu.indirect, 160 * INDIRECT_STRIDE,
      GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_DST
      | GPUBufferUsage.COPY_SRC);
    if (grown) {
      gpu.cullGroup = null;
      gpu.groups = {};
    }
    return gpu.cullGroup ||= gpu.device.createBindGroup({ layout: gpu.cullLayout, entries: [
      { binding: 0, resource: { buffer: gpu.cullUniform } },
      { binding: 1, resource: { buffer: gpu.storeRecords } },
      { binding: 2, resource: { buffer: gpu.geoms } },
      { binding: 3, resource: { buffer: gpu.visible } },
      { binding: 4, resource: { buffer: gpu.indirect } },
      { binding: 5, resource: { buffer: gpu.chunkGeom } },
      { binding: 6, resource: gpu.hizA.createView() },
      { binding: 7, resource: { buffer: gpu.hizUniform } },
      { binding: 8, resource: gpu.hizB.createView() },
      { binding: 9, resource: { buffer: gpu.chunkBounds } },
    ] });
  };
  // Temporal max-depth pyramid: two ping-pong textures so read and write mips
  // never live on the same GPUTexture inside one compute pass.
  const ensureHiz = (w, h) => {
    if (gpu.hizA.width === w && gpu.hizA.height === h) return;
    gpu.release(gpu.hizA);
    gpu.release(gpu.hizB);
    const levels = Math.floor(Math.log2(Math.max(w, h)));
    const usage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING;
    gpu.hizA = gpu.texture({ size: [w, h], format: 'r32float', mipLevelCount: levels, usage });
    gpu.hizB = gpu.texture({ size: [w, h], format: 'r32float', mipLevelCount: levels, usage });
    gpu.hizLevels = levels;
    gpu.hizGroups = null;
    gpu.cullGroup = null;
  };
  const hizGroups = () => {
    if (gpu.hizGroups && gpu.hizDepth === gpu.depth) return gpu.hizGroups;
    const view = (level, tex = level & 1 ? gpu.hizB : gpu.hizA) =>
      tex.createView({ baseMipLevel: level, mipLevelCount: 1 });
    gpu.hizDepth = gpu.depth;
    return gpu.hizGroups = Array.from({ length: gpu.hizLevels }, (_, level) => level === 0
      ? gpu.device.createBindGroup({ layout: gpu.hizLayout0, entries: [
        { binding: 0, resource: gpu.depth.createView() },
        { binding: 1, resource: view(0, gpu.hizB) },
        { binding: 2, resource: view(0, gpu.hizA) },
      ] })
      : gpu.device.createBindGroup({ layout: gpu.hizLayoutN, entries: [
        { binding: 0, resource: view(level - 1) },
        { binding: 1, resource: view(level - 1) },
        { binding: 2, resource: view(level) },
      ] }));
  };

  // Bind group 0 of a pipeline family, rebuilt when one of its resources is replaced.
  const frameGroup = kind => gpu.groups[kind] ||= (() => {
    if (kind === 'meshFlat') return gpu.device.createBindGroup({ layout: gpu.meshFlatLayout, entries: [
      { binding: 0, resource: { buffer: gpu.frameUniform } },
      { binding: 1, resource: { buffer: gpu.records } }] });
    if (kind === 'meshFlatIndirect') return gpu.device.createBindGroup({
      layout: gpu.meshFlatIndirectLayout, entries: [
        { binding: 0, resource: { buffer: gpu.frameUniform } },
        { binding: 6, resource: { buffer: gpu.storeRecords } }] });
    const b = buffer => ({ buffer });
    const lightResources = [b(gpu.lights), b(gpu.shadowVp), b(gpu.shadowPar)];
    const resources = kind === 'mesh'
      ? [b(gpu.frameUniform), b(gpu.records), ...lightResources, gpu.shadow.createView(),
        b(gpu.storeRecords)]
      : kind === 'shadow' || kind === 'litShadow'
        ? [kind === 'litShadow'
            ? { buffer: gpu.shadowMatrices, size: 352 } : b(gpu.frameUniform),
          b(gpu.records), b(gpu.bones)]
        : [b(gpu.frameUniform), b(gpu.records), b(gpu.bones), b(gpu.materials),
          gpu.cube.createView({ dimension: 'cube' }), gpu.lut.createView(), gpu.shadow.createView(),
          sampler('env', { magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' }),
          b(gpu.phys), gpu.trans.createView(), ...lightResources,
          sampler('shadowcmp', { compare: 'less-equal', magFilter: 'linear', minFilter: 'linear',
            addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' }),
          ...(kind === 'pbrGi' ? [b(gpu.giProbes)] : [])];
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
    // A KTX2 image brings its own levels, always RGBA8 here (no caps reported).
    const levels = image.levels || [image.data];
    texture = gpu.texture({ size, format: srgb ? 'rgba8unorm-srgb' : 'rgba8unorm',
      mipLevelCount: image.levels ? levels.length : 32 - Math.clz32(Math.max(...size)),
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT });
    levels.forEach((data, mipLevel) => {
      const w = Math.max(image.width >> mipLevel, 1), h = Math.max(image.height >> mipLevel, 1);
      gpu.device.queue.writeTexture({ texture, mipLevel }, data, { bytesPerRow: w * 4 }, [w, h]);
    });
    if (!image.levels) generateMipmaps(texture);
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
    const inst = !!(layout & 256), morphs = layout & 255;
    const present = [], absent = [];
    const attribute = (shaderLocation, offset, format, has) =>
      (has ? present : absent).push({ shaderLocation, offset: has ? offset : 0, format });
    attribute(0, 0, 'float32x3', true);
    attribute(1, 12, 'float32x3', true);
    attribute(2, 24, 'float32x2', morphs > 0);
    attribute(13, 64, 'float32x2', morphs > 0);
    attribute(3, 32, 'float32x4', morphs > 0);
    attribute(4, 48, 'float32x4', morphs > 0);
    for (let e = 0; e < (inst ? 3 : 4); e++) {
      attribute(5 + 2 * e, 72 + 24 * e, 'float32x3', e < morphs - 1);
      attribute(6 + 2 * e, 84 + 24 * e, 'float32x3', e < morphs - 1);
    }
    const buffers = [{ arrayStride: stride, attributes: present }];
    if (absent.length) buffers.push({ arrayStride: 0, attributes: absent });
    // Store record: 3x4 instance matrix (words 0..11), GLB draw index (word 12).
    if (inst) buffers.push({ arrayStride: 64, stepMode: 'instance', attributes: [
      { shaderLocation: 12, offset: 0, format: 'float32x4' },
      { shaderLocation: 14, offset: 16, format: 'float32x4' },
      { shaderLocation: 15, offset: 32, format: 'float32x4' },
      { shaderLocation: 11, offset: 48, format: 'float32x4' }] });
    return buffers;
  };

  const pipeline = (shader, flags, stride, layout, samples = 1, targetFormat = format,
                    withDepth = true) => {
    const indirect = (flags & INDIRECT) !== 0;
    const lit = (flags & LIT) !== 0;
    const flat = shader === SHADER_MESH && !(flags & (LIT | LINEAR | NORMAL | SHADOW));
    const gi = shader === SHADER_PBR && !(flags & SHADOW)
      && u32[(state.si >>> 2) + 11050] !== 0 && !!gpu.effectModules.gi;
    const key = `${shader},${gi ? 1 : 0},${flags},${stride},${layout},${samples},${targetFormat},${withDepth}`;
    let entry = gpu.pipelines.get(key);
    if (entry) return entry;
    const kind = shader === SHADER_MESH ? 'mesh'
      : shader === SHADER_MESH_SHADOW ? 'meshShadow'
      : (flags & SHADOW) ? (lit ? 'litShadow' : 'shadow') : (gi ? 'pbrGi' : 'pbr');
    const module = gi ? gpu.effectModules.gi : gpu.shaders[shader];
    const blend = flags & BLEND ? {
      color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' },
      alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } : undefined;
    const instanced = kind === 'mesh' || kind === 'meshShadow' ? layout === 1 : !!(layout & 256);
    const meshBuffers = [{ arrayStride: stride, attributes: [
      { shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' }] }];
    const buffers = kind === 'mesh' ? meshBuffers
      : kind === 'meshShadow' ? meshBuffers.concat([{ arrayStride: STORE_RECORD, stepMode: 'instance',
        attributes: [2, 3, 4, 5].map(n => ({ shaderLocation: n, offset: 16 * n - 32, format: 'float32x4' })) }])
      : pbrBuffers(stride, layout);
    // Mesh store records: classic and instanced paths read them as vertex
    // attributes; the indirect path indexes `store_records` by visible slot.
    if (kind === 'mesh' && instanced && !indirect) buffers.push({ arrayStride: STORE_RECORD,
      stepMode: 'instance',
      attributes: [2, 3, 4, 5].map(n => ({ shaderLocation: n, offset: 16 * n - 32, format: 'float32x4' })) });
    if (kind === 'mesh' && indirect) buffers.push({ arrayStride: 4, stepMode: 'instance',
      attributes: [{ shaderLocation: 9, offset: 0, format: 'uint32' }] });
    const target = flags & (LINEAR | NORMAL) ? HDR : targetFormat;
    const pshadow = { PSHADOW: flags & PSHADOW ? 1 : 0 };
    const constants = kind === 'pbr' || kind === 'pbrGi'
      ? { FLAGS: (flags & ~PSHADOW) >>> VARIANT_SHIFT, LIT: lit ? 1 : 0, GI: gi ? 1 : 0, ...pshadow }
      : kind === 'mesh' ? { LIT: lit ? 1 : 0, ...pshadow }
        : kind === 'litShadow' ? { LIT: lit ? 1 : 0 } : undefined;
    const fragment = kind === 'shadow' || kind === 'litShadow' || kind === 'meshShadow' ? undefined : {
      module,
      entryPoint: flat ? 'fs_flat'
        : (flags & NORMAL ? 'fs_normal' : (flags & LINEAR ? 'fs_linear' : 'fs')),
      targets: [{ format: target, blend }],
      constants,
    };
    const entryPoint = kind === 'meshShadow' ? 'vs_shadow' : kind === 'mesh'
      ? (flat ? (indirect ? 'vs_indirect_flat' : instanced ? 'vs_inst_flat' : 'vs_flat')
        : (indirect ? 'vs_indirect' : instanced ? 'vs_inst' : 'vs'))
      : kind === 'litShadow' ? (instanced ? 'vs_inst_shadow_lit' : 'vs_shadow_lit')
      : (flags & SHADOW) ? (instanced ? 'vs_inst_shadow' : 'vs_shadow')
      : (instanced ? 'vs_inst' : 'vs');
    const layoutKind = kind === 'meshShadow' ? 'litShadow' : flat ? (indirect ? 'meshFlatIndirect' : 'meshFlat') : kind;
    entry = { kind, bindKind: layoutKind, zero: kind !== 'mesh' && buffers.length > 1,
      pipeline: gpu.device.createRenderPipeline({
      layout: gpu.layouts[layoutKind],
      vertex: { module, entryPoint, buffers, constants },
      fragment,
      primitive: { cullMode: flags & CULL ? 'back' : 'none' },
      multisample: { count: samples },
      ...(withDepth ? { depthStencil: { format: DEPTH,
        depthWriteEnabled: !!(flags & DEPTH_WRITE), depthCompare: 'less-equal' } } : {}) }) };
    gpu.pipelines.set(key, entry);
    return entry;
  };

  const PRIM_ENTRY = [['vs_line', 'fs_line'], ['vs_point', 'fs_point'], ['vs_text', 'fs_text']];
  const primPipeline = (kind, hdr, samples) => {
    const key = kind * 4 + (hdr ? 2 : 0) + (samples === 4 ? 1 : 0);
    if (gpu.primPipelines[key]) return gpu.primPipelines[key];
    return gpu.primPipelines[key] = gpu.device.createRenderPipeline({
      layout: gpu.layouts.prims,
      vertex: { module: gpu.shaders[2], entryPoint: PRIM_ENTRY[kind][0],
        buffers: [{ arrayStride: 64, stepMode: 'instance', attributes:
          [2, 3, 4, 5].map((n, i) => ({ shaderLocation: n, offset: 16 * i, format: 'float32x4' })) }] },
      fragment: { module: gpu.shaders[2], entryPoint: PRIM_ENTRY[kind][1],
        targets: [{ format: hdr ? HDR : format,
          blend: { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' },
            alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      multisample: { count: hdr ? samples : 1 },
      depthStencil: { format: DEPTH, depthWriteEnabled: false, depthCompare: 'less-equal' },
    });
  };

  // WGSL fragment entry point of each `P_WG_*` program, in post.blood order.
  const POST_FS = ['fs_output', 'fs_resolve_depth', 'fs_bloom_bright', 'fs_bloom_down',
    'fs_bloom_down_wide', 'fs_bloom_up', 'fs_bloom_comp', 'fs_ssao', 'fs_ssao_apply', 'fs_fxaa',
    'fs_taa', 'fs_dof', 'fs_dof_comp', 'fs_ssr'];
  const postPipeline = (prog, targetFormat) => {
    const key = `${prog},${targetFormat}`;
    return gpu.postPipelines.get(key) || gpu.postPipelines.set(key, prog === 1
      ? gpu.device.createRenderPipeline({
        layout: gpu.layouts.depthResolve,
        vertex: { module: gpu.shaders[SHADER_POST], entryPoint: 'vs' },
        fragment: { module: gpu.shaders[SHADER_POST], entryPoint: POST_FS[prog], targets: [] },
        depthStencil: { format: DEPTH, depthWriteEnabled: true, depthCompare: 'always' },
      })
      : gpu.device.createRenderPipeline({
        layout: gpu.layouts.post,
        vertex: { module: gpu.shaders[SHADER_POST], entryPoint: 'vs' },
        fragment: { module: gpu.shaders[SHADER_POST], entryPoint: POST_FS[prog],
          targets: [{ format: targetFormat }] },
      })).get(key);
  };
  const postTarget = (id, w, h, flags) => {
    const old = gpu.postTargets.get(id);
    if (old && old.w === w && old.h === h && old.flags === flags) return old;
    if (old) {
      for (const k of ['color', 'depth', 'msColor', 'msDepth']) gpu.release(old[k]);
      gpu.postGroups.clear();
    }
    const msaa = !!(flags & 1), depth = !!(flags & 2);
    const t = { w, h, flags };
    const fb = GPUTextureUsage.RENDER_ATTACHMENT;
    const tb = GPUTextureUsage.TEXTURE_BINDING;
    t.color = gpu.texture({ size: [w, h], format: HDR, usage: fb | (msaa ? 0 : tb) });
    t.depth = depth ? gpu.texture({ size: [w, h], format: DEPTH, usage: fb | (msaa ? 0 : tb) }) : null;
    if (msaa) {
      t.msColor = gpu.texture({ size: [w, h], format: HDR, sampleCount: 4, usage: fb });
      t.msDepth = depth ? gpu.texture({ size: [w, h], format: DEPTH, sampleCount: 4,
        usage: fb | tb }) : null;
    }
    gpu.postTargets.set(id, t);
    return t;
  };

  const device = gpu.device;
  const particleWords = new Uint32Array(24);
  const particleFloats = new Float32Array(particleWords.buffer);
  const particleModule = () => {
    if (!gpu.effectModules.particles) {
      gpu.loadEffect('particles').catch(e => console.warn('cherry3d webgpu:', e));
      return null;
    }
    return gpu.effectModules.particles;
  };
  const particleCompute = () => {
    const module = particleModule();
    if (!module) return false;
    if (!gpu.partInit) {
      gpu.partInit = device.createComputePipeline({ layout: gpu.layouts.particles,
        compute: { module, entryPoint: 'init' } });
      gpu.partStep = device.createComputePipeline({ layout: gpu.layouts.particles,
        compute: { module, entryPoint: 'step' } });
    }
    return true;
  };
  const particleGroup = (src, dst) => device.createBindGroup({ layout: gpu.particleLayout,
    entries: [{ binding: 0, resource: { buffer: gpu.partUniform } },
      { binding: 1, resource: { buffer: src } },
      { binding: 2, resource: { buffer: dst } }] });
  const particleRender = (fmt, samples) => {
    const key = `${fmt},${samples}`;
    return gpu.partPipelines.get(key) || gpu.partPipelines.set(key, device.createRenderPipeline({
      layout: gpu.layouts.particles,
      vertex: { module: particleModule(), entryPoint: 'vs' },
      fragment: { module: particleModule(), entryPoint: 'fs', targets: [{
        format: fmt,
        blend: { color: { srcFactor: 'src-alpha', dstFactor: 'one' },
          alpha: { srcFactor: 'one', dstFactor: 'one' } },
      }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      multisample: { count: samples },
      depthStencil: { format: DEPTH, depthWriteEnabled: false, depthCompare: 'less-equal' },
    })).get(key);
  };
  const ssrModule = () => {
    if (!gpu.effectModules.ssr) {
      gpu.loadEffect('ssr').catch(e => console.warn('cherry3d webgpu:', e));
      return null;
    }
    return gpu.effectModules.ssr;
  };
  const ssrPipeline = fmt => {
    const module = ssrModule();
    if (!module) return null;
    return gpu.ssrPipelines.get(fmt) || gpu.ssrPipelines.set(fmt, device.createRenderPipeline({
      layout: gpu.layouts.ssr,
      vertex: { module, entryPoint: 'vs' },
      fragment: { module, entryPoint: 'fs', targets: [{ format: fmt }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
    })).get(fmt);
  };
  const ssrGroup = (scene, normal, depthTex) => {
    const key = [scene, normal, depthTex, gpu.cube, gpu.lut].map(gpu.texKey).join(',');
    return gpu.ssrGroups.get(key) || gpu.ssrGroups.set(key, device.createBindGroup({
      layout: gpu.ssrLayout,
      entries: [
        { binding: 0, resource: { buffer: gpu.ssrUniform, size: 256 } },
        { binding: 1, resource: scene.createView() },
        { binding: 2, resource: normal.createView() },
        { binding: 3, resource: depthTex.createView() },
        { binding: 4, resource: gpu.cube.createView({ dimension: 'cube' }) },
        { binding: 5, resource: gpu.lut.createView() },
        { binding: 6, resource: gpu.postSampler },
        { binding: 7, resource: gpu.depthSampler },
      ],
    })).get(key);
  };

  const run = () => {
    const { device, buffers } = gpu;
    const base = state.out >>> 2, end = u32[base + 1] >>> 0;
    let encoder = null, pass = null, list = null, postActive = false, postSamples = 1,
      passSamples = 1, passDepth = true, curProg = -1, curFmt = format;
    const particleDispatch = (init, count, group) => {
      pass?.end();
      pass = null;
      encoder ||= device.createCommandEncoder();
      const cp = encoder.beginComputePass();
      cp.setPipeline(init ? gpu.partInit : gpu.partStep);
      cp.setBindGroup(0, group);
      cp.dispatchWorkgroups(Math.ceil(count / 64));
      cp.end();
    };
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
        const usage = (a === 1 ? GPUBufferUsage.VERTEX : GPUBufferUsage.INDEX) | GPUBufferUsage.COPY_DST;
        // Instance records that move are written again every frame: reuse the buffer.
        if (!(buffers[b]?.size >= size && buffers[b].usage === usage)) {
          gpu.release(buffers[b]);
          buffers[b] = gpu.buffer(size, usage);
        }
        device.queue.writeBuffer(buffers[b], 0, memory, from, size);
        buffers[b].indexType = a === 3 ? 'uint16' : 'uint32';
        if (op === OP_UPLOAD) i += size >>> 2;
      } else if (op === WG_FRAME) {
        device.queue.writeBuffer(gpu.frameUniform, 0, memory, 4 * (base + a), 4 * b);
        gpu.vpWords.set(u32.subarray(base + a, base + a + 16));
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
      } else if (op === WG_MATERIAL_PHYS) {
        device.queue.writeBuffer(gpu.phys, 0, memory, state.du + 4 * a, b * 96);
      } else if (op === WG_TRANS_BIND) {
        // Keep the previous texel alive until dispose: earlier submits still use it.
        gpu.trans = gpu.postTargets.get(a).color;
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
      } else if (op === WG_LIGHTS) {
        growLights(b);
        device.queue.writeBuffer(gpu.lights, 0, memory, state.df + 4 * a, b * 4096);
      } else if (op === WG_LIGHT_SHADOWS) {
        device.queue.writeBuffer(gpu.shadowVp, 0, memory, state.df + 4 * a, SHADOW_SLOTS * 64);
        device.queue.writeBuffer(gpu.shadowPar, 0, memory, state.df + 4 * b, 8 * 16);
        const words = gpu.shadowMatWords, from = (state.df >>> 2) + a;
        words.fill(0);
        for (let s = 0; s < SHADOW_SLOTS; s++) {
          words.set(u32.subarray(from + s * 16, from + s * 16 + 16), s * (SHADOW_STRIDE >>> 2) + 16);
        }
        device.queue.writeBuffer(gpu.shadowMatrices, 0, words);
      } else if (op === WG_SHADOW_ATLAS) {
        ensureShadowAtlas();
        open({ colorAttachments: [], depthStencilAttachment: depthAttachment(gpu.shadow, 'store') });
      } else if (op === WG_SHADOW_VIEWPORT) {
        pass.setViewport(b, SHADOW_ATLAS - c - d, d, d, 0, 1);
        pass.setBindGroup(0, frameGroup('litShadow'), [a * SHADOW_STRIDE]);
      } else if (op === WG_SHADOW_PASS) {
        ensureShadowAtlas();
        open({ colorAttachments: [], depthStencilAttachment: depthAttachment(gpu.shadow, 'store') });
      } else if (op === WG_PASS) {
        const target = d ? gpu.postTargets.get(d) : null;
        const color = target ? (target.msColor || target.color)
          : context.getCurrentTexture().createView();
        const depthTex = target ? (target.msDepth || target.depth) : (() => {
          if (!gpu.depth || gpu.depth.width !== canvas.width || gpu.depth.height !== canvas.height) {
            gpu.release(gpu.depth);
            gpu.depth = gpu.texture({ size: [canvas.width, canvas.height], format: DEPTH,
              usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
          }
          return gpu.depth;
        })();
        curFmt = target ? HDR : format;
        postActive = !!target;
        passSamples = target?.msColor ? 4 : 1;
        passDepth = true;
        open({ colorAttachments: [{ view: color, loadOp: 'clear', storeOp: 'store',
          clearValue: [fromBits(a), fromBits(b), fromBits(c), 1] }],
        depthStencilAttachment: depthAttachment(depthTex, 'store') });
      } else if (op === WG_POST_TARGET) {
        if (a === 0) { postActive = false; postSamples = 1; }
        else {
          if (a === 1 || a === 2) postActive = true;
          if (a === 2) postSamples = d & 1 ? 4 : 1;
          postTarget(a, b, c, d);
        }
      } else if (op === WG_POST_PASS) {
        const target = a ? gpu.postTargets.get(a) : null;
        curFmt = target ? HDR : format;
        passSamples = target?.msColor ? 4 : 1;
        passDepth = !!target?.depth;
        open({ colorAttachments: [{ view: target ? (target.msColor || target.color).createView()
          : context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store',
          clearValue: [fromBits(b), fromBits(c), fromBits(d), 1] }],
        ...(target?.depth ? { depthStencilAttachment: depthAttachment(target.depth, 'discard') } : {}) });
      } else if (op === WG_POST_PIPELINE) {
        curProg = a;
      } else if (op === WG_POST_UNIFORM) {
        device.queue.writeBuffer(gpu.postUniform, a * POST_SLOT, memory, 4 * (base + i),
          POST_UNIFORM_FLOATS * 4);
        i += POST_UNIFORM_FLOATS;
      } else if (op === WG_POST_DRAW) {
        const t = [null, null, null], depthTex = [null, null, null];
        for (let k = 0; k < b; k++) {
          const unit = u32[base + i + 3 * k], id = u32[base + i + 3 * k + 1];
          const target = gpu.postTargets.get(id);
          if (u32[base + i + 3 * k + 2]) depthTex[unit] = target?.depth;
          else t[unit] = target?.color;
        }
        pass.setPipeline(postPipeline(curProg, curFmt));
        pass.setBindGroup(0, gpu.postGroup(t[0], t[1], t[2], depthTex.find(Boolean)), [a * POST_SLOT]);
        pass.draw(3);
        i += 3 * b;
      } else if (op === WG_SSR_UNIFORM) {
        device.queue.writeBuffer(gpu.ssrUniform, 0, memory, 4 * (base + i), 4 * b);
        i += b;
      } else if (op === WG_SSR_DRAW) {
        const t = [null, null, null], depthTex = [null, null, null];
        for (let k = 0; k < b; k++) {
          const unit = u32[base + i + 3 * k], id = u32[base + i + 3 * k + 1];
          const target = gpu.postTargets.get(id);
          if (u32[base + i + 3 * k + 2]) depthTex[unit] = target?.depth;
          else t[unit] = target?.color;
        }
        i += 3 * b;
        const pipe = ssrPipeline(curFmt);
        if (!pipe) continue;
        pass.setPipeline(pipe);
        pass.setBindGroup(0, ssrGroup(t[0] || gpu.postWhite, t[1] || gpu.postWhite,
          depthTex.find(Boolean) || gpu.postDepth));
        pass.draw(3);
      } else if (op === WG_POST_RESOLVE) {
        const src = gpu.postTargets.get(a), dst = gpu.postTargets.get(b);
        pass?.end();
        encoder ||= device.createCommandEncoder();
        passSamples = 1;
        pass = encoder.beginRenderPass({ colorAttachments: [{
          view: src.msColor.createView(), resolveTarget: dst.color.createView(),
          loadOp: 'load', storeOp: 'discard',
        }] });
        pass.end();
        pass = null;
        if (c && src.msDepth && dst.depth) {
          pass = encoder.beginRenderPass({ colorAttachments: [], depthStencilAttachment: {
            view: dst.depth.createView(), depthLoadOp: 'load', depthStoreOp: 'store',
          } });
          pass.setPipeline(postPipeline(1, HDR));
          pass.setBindGroup(0, gpu.depthResolveGroup(src.msDepth));
          pass.draw(3);
          pass.end();
          pass = null;
        }
      } else if (op === WG_GPU_UPLOAD) {
        if (gpu.storeRecords.size < d + b) {
          gpu.release(gpu.storeRecords);
          gpu.storeRecords = gpu.buffer(d + b, GPUBufferUsage.STORAGE | GPUBufferUsage.VERTEX
            | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC);
          gpu.cullGroup = null;
          gpu.groups = {};
        }
        device.queue.writeBuffer(gpu.storeRecords, d, memory, state.db + 4 * a, b);
      } else if (op === WG_GPU_SETUP) {
        const gcount = b, slots = c, chunks = d;
        growCull(slots, chunks, gcount);
        gpu.geomScratch.fill(0);
        for (let g = 0; g < gcount; g++) {
          const geom = u32[base + i + g * 12];
          gpu.geomScratch.set(u32.subarray(base + i + g * 12, base + i + g * 12 + 12), geom * 12);
        }
        device.queue.writeBuffer(gpu.geoms, 0, gpu.geomScratch);
        i += gcount * 12;
        device.queue.writeBuffer(gpu.chunkGeom, 0, memory, 4 * (base + i), chunks * 32);
        i += chunks * 8;
        // `chunk_bounds` is recomputed on the GPU by the `prepare` compute pass.
        gpu.cullDims = [slots, chunks, gcount];
      } else if (op === WG_GPU_CULL) {
        const gcount = b, chunks = c, dims = gpu.cullDims || [0, chunks, gcount];
        ensureHiz(canvas.width, canvas.height);
        growCull(dims[0], chunks, gcount);
        const descriptors = base + i;
        gpu.indirectScratch.fill(0);
        for (let g = 0; g < gcount; g++) {
          const geom = u32[descriptors + 4 * g];
          gpu.indirectScratch[geom * (INDIRECT_STRIDE >>> 2)] = u32[descriptors + 4 * g + 3];
        }
        device.queue.writeBuffer(gpu.indirect, 0, gpu.indirectScratch);
        const planes = descriptors + gcount * 4;
        gpu.cullWords.set(u32.subarray(planes, planes + 24), 0);
        gpu.cullWords[24] = dims[0];
        gpu.cullWords[25] = chunks;
        device.queue.writeBuffer(gpu.cullUniform, 0, gpu.cullWords);
        gpu.hizWords.set(d ? gpu.prevVp : ZERO_VP, 0);
        new Float32Array(gpu.hizWords.buffer)[17] = 0.0025;
        gpu.hizWords[18] = gpu.hizLevels || 1;
        device.queue.writeBuffer(gpu.hizUniform, 0, gpu.hizWords);
        i += gcount * 4 + 24;
        pass?.end();
        encoder ||= device.createCommandEncoder();
        const compute = encoder.beginComputePass();
        compute.setBindGroup(0, gpu.cullGroup);
        compute.setPipeline(gpu.preparePipeline);
        compute.dispatchWorkgroups(chunks);
        compute.setPipeline(gpu.cullPipeline);
        compute.dispatchWorkgroups(chunks);
        compute.end();
        pass = null;
      } else if (op === WG_GPU_DRAW) {
        const entry = pipeline(SHADER_MESH, d, 24, 1, passSamples, curFmt, passDepth);
        const target = list || pass;
        target.setPipeline(entry.pipeline);
        target.setBindGroup(0, frameGroup(entry.bindKind || entry.kind));
        const si = state.si >>> 2;
        target.setVertexBuffer(0, buffers[u32[si + 224 + a]]);
        const ib = buffers[u32[si + 256 + a]];
        target.setIndexBuffer(ib, ib.indexType || 'uint32');
        target.setVertexBuffer(1, gpu.visible, b * 4, (c - b) * 4);
        target.drawIndexedIndirect(gpu.indirect, a * INDIRECT_STRIDE);
      } else if (op === WG_HIZ_BUILD) {
        pass?.end();
        pass = null;
        ensureHiz(canvas.width, canvas.height);
        encoder ||= device.createCommandEncoder();
        for (let l = 0; l < gpu.hizLevels; l++) {
          const dw = Math.ceil(gpu.hizA.width / (2 << l));
          const dh = Math.ceil(gpu.hizA.height / (2 << l));
          const cp = encoder.beginComputePass();
          cp.setPipeline(gpu.hizPipelines[l === 0 ? 0 : 1]);
          cp.setBindGroup(0, hizGroups()[l]);
          cp.dispatchWorkgroups(Math.ceil(dw / 8), Math.ceil(dh / 8));
          cp.end();
        }
        gpu.prevVp.set(gpu.vpWords);
      } else if (op === WG_GI_UPLOAD) {
        device.queue.writeBuffer(gpu.giProbes, 0, memory, state.df + 4 * a, 256 * c * 16);
      } else if (op === WG_PARTICLE_INIT || op === WG_PARTICLE_STEP) {
        if (!particleCompute()) continue;
        const bytes = Math.max(1024, a) * 32;
        if (!gpu.partBuf[0] || gpu.partBuf[0].size < bytes) {
          for (let k = 0; k < 2; k++) {
            gpu.release(gpu.partBuf[k]);
            gpu.partBuf[k] = gpu.buffer(bytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
          }
          gpu.partIndex = 0;
          gpu.partGroups = null;
        }
        let src = gpu.partIndex, dst = 1 - gpu.partIndex;
        if (op === WG_PARTICLE_INIT) { gpu.partIndex = 1; src = 0; dst = 1; }
        particleWords.fill(0);
        particleWords[16] = b;
        particleWords[17] = op === WG_PARTICLE_INIT ? 0 : c;
        particleWords[18] = a;
        particleFloats[20] = fromBits(d);
        device.queue.writeBuffer(gpu.partUniform, 0, particleWords);
        particleDispatch(op === WG_PARTICLE_INIT, a,
          particleGroup(gpu.partBuf[src], gpu.partBuf[dst]));
        if (op === WG_PARTICLE_STEP) gpu.partIndex = dst;
      } else if (op === WG_PARTICLE_DRAW) {
        const module = particleModule();
        if (!module || !gpu.partBuf[gpu.partIndex]) continue;
        particleWords.set(u32.subarray(base + i, base + i + 16), 0);
        particleFloats[21] = fromBits(b);
        particleFloats[22] = canvas.width;
        particleFloats[23] = canvas.height;
        device.queue.writeBuffer(gpu.partUniform, 0, particleWords);
        i += 16;
        pass.setPipeline(particleRender(curFmt === HDR ? HDR : format, passSamples));
        pass.setBindGroup(0, particleGroup(gpu.partBuf[gpu.partIndex], gpu.partBuf[1 - gpu.partIndex]));
        pass.draw(6, a);
      } else if (op === WG_BUNDLE_BEGIN) {
        list = device.createRenderBundleEncoder({ colorFormats: [postActive ? HDR : format],
          depthStencilFormat: DEPTH, sampleCount: postActive ? postSamples : 1 });
      } else if (op === WG_PIPELINE) {
        const entry = pipeline(a, b, c, d, list ? postSamples : passSamples,
          list ? (postActive ? HDR : format) : curFmt, list ? true : passDepth),
          target = list || pass;
        target.setPipeline(entry.pipeline);
        // litShadow bind group 0 carries a dynamic offset set by WG_SHADOW_VIEWPORT.
        if (entry.bindKind !== 'litShadow') target.setBindGroup(0, frameGroup(entry.bindKind || entry.kind));
        if (entry.zero) target.setVertexBuffer(1, gpu.zero);
      } else if (op === WG_MATERIAL) {
        (list || pass).setBindGroup(1, gpu.materialGroups[a]);
      } else if (op === WG_PRIM_UNIFORM) {
        device.queue.writeBuffer(gpu.primUniform, 0, memory, 4 * (base + a), 4 * b);
        i += b;
      } else if (op === WG_PRIM_TEX) {
        // Atlas or sprite URL sits NUL-terminated in `db`; once decoded it is
        // bound on subsequent frames without another fetch.
        if (a) {
          const start = state.db + d;
          const url = new TextDecoder().decode(u8.subarray(start, u8.indexOf(0, start)));
          if (gpu.primUrl !== url) {
            gpu.primUrl = url;
            primLoad = (c === 0
              ? fetch(new URL(url, location.href)).then(r => r.arrayBuffer()).then(data => {
                  if (disposed || gpu.primUrl !== url || gpu.device !== device) return;
                  const tex = gpu.texture({ size: [a, b], format: 'r8unorm',
                    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
                  device.queue.writeTexture({ texture: tex }, new Uint8Array(data),
                    { bytesPerRow: a, rowsPerImage: b }, [a, b]);
                  gpu.setPrimTexture(tex);
                })
              : fetch(new URL(url, location.href)).then(r => r.blob()).then(createImageBitmap).then(bitmap => {
                  if (disposed || gpu.primUrl !== url || gpu.device !== device) return;
                  const tex = gpu.texture({ size: [bitmap.width, bitmap.height], format: 'rgba8unorm',
                    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT });
                  device.queue.copyExternalImageToTexture({ source: bitmap }, { texture: tex },
                    [bitmap.width, bitmap.height]);
                  gpu.setPrimTexture(tex);
                  bitmap.close();
                })).catch(e => console.warn('cherry3d webgpu: primitive texture failed', e));
          }
        }
      } else if (op === WG_PRIM_DRAW) {
        const slot = 1100 + a, target = list || pass;
        if (!buffers[slot] || buffers[slot].size < d) {
          gpu.release(buffers[slot]);
          buffers[slot] = gpu.buffer(d, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST);
          gpu.primCounts[a] = 0;
        }
        if (gpu.primCounts[a] !== b) {
          device.queue.writeBuffer(buffers[slot], 0, memory, state.db + c, d);
          gpu.primCounts[a] = b;
        }
        target.setPipeline(primPipeline(a, curFmt === HDR, list ? postSamples : passSamples));
        target.setBindGroup(0, gpu.primGroup);
        target.setVertexBuffer(0, buffers[slot]);
        target.draw(6, b, 0, 0);
      } else if (op === WG_BIND) {
        (list || pass).setVertexBuffer(0, buffers[a]);
        (list || pass).setIndexBuffer(buffers[b], buffers[b].indexType || 'uint32');
        if (d === 2) (list || pass).setVertexBuffer(2, buffers[c]);
        else if (d) (list || pass).setVertexBuffer(1, buffers[c]);
      } else if (op === WG_DRAW) {
        (list || pass).drawIndexed(a, b, 0, 0, c);
      } else if (op === WG_BUNDLE_END) {
        gpu.bundle = list.finish();
        list = null;
      } else if (op === WG_EXECUTE) {
        pass.executeBundles([gpu.bundle]);
      }
    }
    if (pass) pass.end();
    if (encoder) device.queue.submit([encoder.finish()]);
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
  let warned = false, reported = false, lost = false, disposed = false, next = null, switching = null,
    bridge = null, primLoad = Promise.resolve();
  // The canvas follows its CSS size, never its own backing store, up to MAX_EDGE.
  const resize = () => {
    const cw = canvas.clientWidth, ch = canvas.clientHeight;
    if (!cw || !ch) return;
    const scale = Math.min(window.devicePixelRatio || 1, MAX_EDGE / Math.max(cw, ch));
    const w = Math.round(cw * scale), h = Math.round(ch * scale);
    if (canvas.width === w && canvas.height === h) return;
    canvas.width = w; canvas.height = h;
    // Without a CSS size the layout follows the attribute: pin it.
    if (Math.abs(canvas.clientWidth - cw) > 1) canvas.style.width = `${cw}px`;
    if (Math.abs(canvas.clientHeight - ch) > 1) canvas.style.height = `${ch}px`;
    event(5, cw, ch, toBits(w), toBits(h));
  };
  const request = backend => wasm.cherry3d_sdk_set_backend(state.si, SI, backend) >>> 0;
  const frame = time => {
    if (next) return next.frame(time);
    if (lost || disposed) return 0;
    views();
    resize();
    if (u32[(state.si >>> 2) + 11050] && !gpu.effectModules.gi)
      gpu.loadEffect('gi').catch(e => console.warn('cherry3d webgpu:', e));
    wasm.cherry3d_sdk_frame(...core.a, typeof time === 'number' && isFinite(time) ? time : NaN);
    views();
    const why = u32[(state.out >>> 2) + CMD_FALLBACK];
    if (why) { fallback(why); return 0; }
    if (u32[(state.out >>> 2) + CMD_DROPPED] && !warned) {
      warned = true;
      console.warn('cherry3d webgpu: frame too large, commands dropped');
    }
    const rejected = u32[(state.out >>> 2) + CMD_SCENE_ERROR];
    if (rejected && !reported) {
      reported = true;
      console.warn(`cherry3d: mesh rejected, C3D-00${rejected}`);
    }
    if (!context) {
      context = canvas.getContext('webgpu');
      if (!context) { fallback(NO_CANVAS); return 0; }
      configure();
    }
    return run();
  };

  // A lost device takes every object with it: open a new one and let Blood
  // re-send geometry and textures through the context-restored event.
  const watch = () => gpu.device.lost.then(async info => {
    if (disposed) return;
    lost = true;
    event(6, 0, 0, 0, 0);
    let next = null;
    for (let attempt = 0; attempt < 3 && !next && !disposed; attempt++) {
      next = await openDevice(sources);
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
  wasm.cherry3d_sdk_init(...core.a, cssW(), cssH());
  if (u32[(state.si >>> 2) + 11000]) gpu.loadEffect('particles').catch(e => console.warn('cherry3d webgpu:', e));
  if (u32[(state.si >>> 2) + 8230] & 256) gpu.loadEffect('ssr').catch(e => console.warn('cherry3d webgpu:', e));
  if (u32[(state.si >>> 2) + 11050]) gpu.loadEffect('gi').catch(e => console.warn('cherry3d webgpu:', e));

  if (envUrl || gltfUrl) await (await import(new URL('load.js', url).href)).load(core, url, envUrl, gltfUrl);
  const why = request(1);
  views();
  resize();

  const at = (kind, e, b) => event(kind, e.pointerId, b, toBits(e.offsetX), toBits(e.offsetY));
  const listeners = [
    ['pointerdown', e => at(1, e, e.button)],
    ['pointermove', e => at(2, e, 0)],
    ['pointerup', e => at(3, e, e.button)],
    ['pointercancel', e => at(3, e, e.button)],
    ['wheel', e => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        event(4, 0, 0, toBits(e.deltaY), 0);
      }
    }, { passive: false }],
  ];
  let raf = 0;
  const loop = time => { raf = requestAnimationFrame(loop); frame(time / 1000); };
  // Releases everything of this backend; the wasm state stays.
  const stop = () => {
    disposed = true;
    cancelAnimationFrame(raf);
    for (const [type, fn] of listeners) canvas.removeEventListener(type, fn);
    for (const object of gpu.owned) object.destroy();
    gpu.owned.clear();
    gpu.device.destroy();
  };
  // Hands the running state to WebGL2. A canvas WebGPU already drew cannot get
  // a GL context, so it is replaced by a clone; the reasons are never silent.
  const fallback = why => {
    const reasons = REASONS.filter((_, i) => why >> i & 1);
    console.warn(`cherry3d webgpu: no ${reasons.join(', ')}; using WebGL2`);
    const paused = bridge && !raf;
    stop();
    request(0);
    let target = canvas;
    if (context) {
      context.unconfigure();
      target = canvas.cloneNode();
      canvas.replaceWith(target);
    }
    return switching = webgl(target, url, undefined, undefined, core).then(gl => {
      next = gl;
      if (paused) gl.pause();
      // `dispose` stays safe to repeat, as on the WebGPU bridge.
      const release = gl.dispose;
      let gone = false;
      const dispose = () => { if (!gone) release(); gone = true; };
      Object.assign(bridge || gl, gl, { backend: 'webgl2', canvas: target, dispose });
      target.dispatchEvent(new CustomEvent('cherry3d:fallback', { bubbles: true, detail: { reasons } }));
      return gl;
    });
  };
  if (why) return fallback(why);

  for (const [type, fn, options] of listeners) canvas.addEventListener(type, fn, options);
  raf = requestAnimationFrame(loop);
  return bridge = {
    backend: 'webgpu',
    canvas,
    get adapter() {
      const info = gpu.adapter.info || {};
      return { vendor: info.vendor || '', architecture: info.architecture || '',
        description: info.description || info.device || '', isFallback: !!info.isFallbackAdapter };
    },
    get device() { return gpu.device; },
    // Same wrapper as the WebGL2 bridge: the showcase and the SDK call
    // `exports.cherry3d_sdk_dynres(si, enabled)` with the slice length hidden.
    exports: wasm.cherry3d_sdk_dynres
      ? { ...wasm, cherry3d_sdk_dynres: (si, enabled) => wasm.cherry3d_sdk_dynres(si, SI, enabled ? 1 : 0) }
      : wasm,
    state,
    setImports() {},
    frame,
    readPixels,
    // Test helper: read back the compute culling result (visible slot indices
    // and per-geometry indirect instance counts).
    readGpuCull: async () => {
      const { device } = gpu, dims = gpu.cullDims || [0, 0, 0];
      if (!dims[0] || !gpu.cullGroup) return { counts: [], visible: [], slots: 0 };
      const ibytes = 160 * INDIRECT_STRIDE;
      const vbytes = Math.max(4, dims[0] * 4);
      const copy = device.createBuffer({ size: ibytes + vbytes,
        usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
      const encoder = device.createCommandEncoder();
      encoder.copyBufferToBuffer(gpu.indirect, 0, copy, 0, ibytes);
      encoder.copyBufferToBuffer(gpu.visible, 0, copy, ibytes, vbytes);
      device.queue.submit([encoder.finish()]);
      await copy.mapAsync(GPUMapMode.READ);
      const all = new Uint32Array(copy.getMappedRange());
      const counts = Array.from(all.subarray(0, 160 * (INDIRECT_STRIDE >>> 2))
        .filter((_, i) => i % (INDIRECT_STRIDE >>> 2) === 1));
      const visible = [];
      for (let g = 0; g < 160; g++) {
        if (!counts[g]) continue;
        // Geom descriptor `g` starts at word g*12: first is word 1.
        const gwords = new Uint32Array(gpu.geomScratch.buffer, 0, 160 * 12);
        const first = gwords[g * 12 + 1];
        for (let k = 0; k < counts[g]; k++) visible.push(all[ibytes / 4 + first + k]);
      }
      const indirect3 = Array.from(all.subarray(3 * 8, 3 * 8 + 8));
      const indirect4 = Array.from(all.subarray(4 * 8, 4 * 8 + 8));
      copy.destroy();
      const diag = async (buf, size, asInt = false) => {
        const d = device.createBuffer({ size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
        const e = device.createCommandEncoder();
        e.copyBufferToBuffer(buf, 0, d, 0, size);
        device.queue.submit([e.finish()]);
        await d.mapAsync(GPUMapMode.READ);
        const out = Array.from(asInt ? new Uint32Array(d.getMappedRange())
          : new Float32Array(d.getMappedRange()));
        d.destroy();
        return out;
      };
      return { counts, visible: visible.slice(0, counts.reduce((a, b) => a + b, 0)), slots: dims[0],
        indirect3, indirect4,
        planes: await diag(gpu.cullUniform, 112),
        geoms: await diag(gpu.geoms, 160 * 48, true),
        chunks: await diag(gpu.chunkGeom, (dims[1] || 1) * 32, true),
        rec0: await diag(gpu.storeRecords, STORE_RECORD) };
    },
    isLost: () => lost,
    whenReady: () => Promise.all([switching, primLoad, ...Object.values(gpu.effects)]),
    pause() { cancelAnimationFrame(raf); raf = 0; },
    resume() { if (!disposed) raf ||= requestAnimationFrame(loop); },
    dispose() {
      if (disposed) return;
      stop();
      context?.unconfigure();
      for (let i = 0; i < 14; i += 2) wasm.blood_free(core.a[i], i < 12 ? 4 * core.a[i + 1] : core.a[i + 1]);
    },
  };
}
