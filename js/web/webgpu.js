// WebGPU bridge of the cherry3d web runtime, loaded by index.js only when a
// canvas asks for `data-backend="webgpu"`. All scene logic stays in Blood: this
// file executes the WebGPU command stream of `examples/web-runtime/wgpu.blood`
// (one JS→wasm call per frame, no wasm→JS calls).
//
// `mount` resolves to `null` when WebGPU cannot be used, so the caller falls
// back to WebGL2 before the canvas is bound to any context.

const SF = 174080, SI = 46720, EV = 2048, OUT = 1048576, DF = 131072, DU = 65536, DB = 25165824;
const OP_UPLOAD = 4, WG_SHADER = 40, WG_FRAME = 41, WG_RECORDS = 42, WG_PASS = 43,
  WG_PIPELINE = 44, WG_BIND = 45, WG_DRAW = 46, WG_BUNDLE_BEGIN = 47, WG_BUNDLE_END = 48, WG_EXECUTE = 49;
const RECORD_BYTES = 128, FRAME_BYTES = 112;
const BLEND = 1, DEPTH_WRITE = 2, CULL = 4;

// One device and every object created on it, filled on demand by the command
// stream. Returns `null` without an adapter or device.
async function openDevice() {
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  const device = await adapter?.requestDevice().catch(() => null);
  if (!device) return null;
  device.addEventListener('uncapturederror', e => console.error('cherry3d webgpu:', e.error.message));
  const layout = device.createBindGroupLayout({ entries: [
    { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
    { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
  ] });
  return {
    adapter, device, layout,
    pipelineLayout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
    frameUniform: device.createBuffer({ size: FRAME_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }),
    shaders: [], buffers: [], pipelines: new Map(), records: null, group: null, depth: null, bundle: null,
  };
}

export async function mount(canvas, wasmUrl, gltfUrl) {
  if (gltfUrl || !navigator.gpu) return null;
  let gpu = await openDevice();
  const context = gpu && canvas.getContext('webgpu');
  if (!context) return null;
  const format = navigator.gpu.getPreferredCanvasFormat();
  const configure = () => context.configure({ device: gpu.device, format, alphaMode: 'opaque',
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
  configure();

  const env = new Proxy({}, { get: () => () => {} });
  const bytes = await (await fetch(new URL(wasmUrl, location.href))).arrayBuffer();
  const wasm = (await WebAssembly.instantiate(bytes, { env })).instance.exports;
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

  const growRecords = size => {
    if (gpu.records && gpu.records.size >= size) return;
    gpu.records?.destroy();
    gpu.records = gpu.device.createBuffer({ size: Math.max(size, 128 * RECORD_BYTES),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    gpu.group = gpu.device.createBindGroup({ layout: gpu.layout, entries: [
      { binding: 0, resource: { buffer: gpu.frameUniform } }, { binding: 1, resource: { buffer: gpu.records } }] });
  };

  const pipeline = (shader, flags, stride) => {
    const key = `${shader},${flags},${stride}`;
    let p = gpu.pipelines.get(key);
    if (p) return p;
    const blend = flags & BLEND ? {
      color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' },
      alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } : undefined;
    const module = gpu.shaders[shader];
    p = gpu.device.createRenderPipeline({ layout: gpu.pipelineLayout,
      vertex: { module, entryPoint: 'vs', buffers: [{ arrayStride: stride, attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' }] }] },
      fragment: { module, entryPoint: 'fs', targets: [{ format, blend }] },
      primitive: { cullMode: flags & CULL ? 'back' : 'none' },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: !!(flags & DEPTH_WRITE), depthCompare: 'less-equal' } });
    gpu.pipelines.set(key, p);
    return p;
  };

  const run = () => {
    const { device, buffers } = gpu;
    const base = state.out >>> 2, end = u32[base + 1] >>> 0;
    let encoder = null, pass = null, list = null;
    for (let i = 8; i < end;) {
      const at = base + i, op = u32[at], a = u32[at + 1], b = u32[at + 2], c = u32[at + 3], d = u32[at + 4];
      i += 5;
      if (op === OP_UPLOAD) {
        const size = (c + 3) & ~3;
        buffers[b]?.destroy();
        buffers[b] = device.createBuffer({ size,
          usage: (a === 1 ? GPUBufferUsage.VERTEX : GPUBufferUsage.INDEX) | GPUBufferUsage.COPY_DST });
        device.queue.writeBuffer(buffers[b], 0, memory, 4 * (base + d), size);
        i += size >>> 2;
      } else if (op === WG_SHADER) {
        gpu.shaders[a] = device.createShaderModule({ code: decoder.decode(u8.subarray(state.db + b, state.db + b + c)) });
      } else if (op === WG_FRAME) {
        device.queue.writeBuffer(gpu.frameUniform, 0, memory, 4 * (base + a), 4 * b);
        i += b;
      } else if (op === WG_RECORDS) {
        growRecords(b * RECORD_BYTES);
        if (b) device.queue.writeBuffer(gpu.records, 0, memory, 4 * (base + a), b * RECORD_BYTES);
      } else if (op === WG_PASS) {
        if (!gpu.depth || gpu.depth.width !== canvas.width || gpu.depth.height !== canvas.height) {
          gpu.depth?.destroy();
          gpu.depth = device.createTexture({ size: [canvas.width, canvas.height], format: 'depth24plus',
            usage: GPUTextureUsage.RENDER_ATTACHMENT });
        }
        encoder = device.createCommandEncoder();
        pass = encoder.beginRenderPass({
          colorAttachments: [{ view: context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store',
            clearValue: [fromBits(a), fromBits(b), fromBits(c), 1] }],
          depthStencilAttachment: { view: gpu.depth.createView(), depthClearValue: 1,
            depthLoadOp: 'clear', depthStoreOp: 'discard' } });
      } else if (op === WG_BUNDLE_BEGIN) {
        list = device.createRenderBundleEncoder({ colorFormats: [format], depthStencilFormat: 'depth24plus' });
      } else if (op === WG_PIPELINE) {
        list.setPipeline(pipeline(a, b, c));
        list.setBindGroup(0, gpu.group);
      } else if (op === WG_BIND) {
        list.setVertexBuffer(0, buffers[a]);
        list.setIndexBuffer(buffers[b], 'uint32');
      } else if (op === WG_DRAW) {
        list.drawIndexed(a, b, 0, 0, c);
      } else if (op === WG_BUNDLE_END) {
        gpu.bundle = list.finish();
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
  // re-send shaders and geometry through the context-restored event.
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
      for (const b of gpu.buffers) b?.destroy();
      gpu.records?.destroy();
      gpu.frameUniform.destroy();
      gpu.depth?.destroy();
      context.unconfigure();
      gpu.device.destroy();
      for (const key in state) wasm.blood_free(state[key], sizes[key]);
    },
  };
}
