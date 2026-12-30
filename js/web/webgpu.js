// WebGPU bridge of the cherry3d web runtime, loaded by index.js only when a
// canvas asks for `data-backend="webgpu"`. All scene logic stays in Blood: this
// file executes the WebGPU command stream of `examples/web-runtime/wgpu.blood`
// (one JS→wasm call per frame, no wasm→JS calls).
//
// `mount` resolves to `null` when WebGPU cannot be used, so the caller falls
// back to WebGL2 before the canvas is bound to any context.

const SF = 12288, SI = 16384, EV = 2048, OUT = 16384, DF = 131072, DU = 65536, DB = 25165824;
const OP_UPLOAD = 4, WG_SHADER = 40, WG_FRAME = 41, WG_RECORDS = 42, WG_PASS = 43,
  WG_PIPELINE = 44, WG_BIND = 45, WG_DRAW = 46;
const RECORD_BYTES = 128, FRAME_BYTES = 112;
const BLEND = 1, DEPTH_WRITE = 2, CULL = 4;

export async function mount(canvas, wasmUrl, gltfUrl) {
  if (gltfUrl || !navigator.gpu) return null;
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  const device = await adapter?.requestDevice().catch(() => null);
  const context = device && canvas.getContext('webgpu');
  if (!context) return null;
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: 'opaque',
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
  device.addEventListener('uncapturederror', e => console.error('cherry3d webgpu:', e.error.message));

  const env = new Proxy({}, { get: () => () => {} });
  const bytes = await (await fetch(new URL(wasmUrl, location.href))).arrayBuffer();
  const wasm = (await WebAssembly.instantiate(bytes, { env })).instance.exports;
  wasm.__wasm_call_ctors?.();
  const alloc = n => wasm.blood_alloc(n, 16) >>> 0;
  const state = { sf: alloc(SF * 4), si: alloc(SI * 4), ev: alloc(EV * 4), out: alloc(OUT * 4),
    df: alloc(DF * 4), du: alloc(DU * 4), db: alloc(DB) };
  const sizes = { sf: SF * 4, si: SI * 4, ev: EV * 4, out: OUT * 4, df: DF * 4, du: DU * 4, db: DB };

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

  // Device resources, all created on demand by the command stream.
  const shaders = [], buffers = [], pipelines = new Map();
  const layout = device.createBindGroupLayout({ entries: [
    { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
    { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
  ] });
  const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] });
  const frameUniform = device.createBuffer({ size: FRAME_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  let records = null, group = null, depth = null;

  const growRecords = size => {
    if (records && records.size >= size) return;
    records?.destroy();
    records = device.createBuffer({ size: Math.max(size, 128 * RECORD_BYTES),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    group = device.createBindGroup({ layout, entries: [
      { binding: 0, resource: { buffer: frameUniform } }, { binding: 1, resource: { buffer: records } }] });
  };

  const pipeline = (shader, flags, stride) => {
    const key = `${shader},${flags},${stride}`;
    let p = pipelines.get(key);
    if (p) return p;
    const blend = flags & BLEND ? {
      color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' },
      alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } : undefined;
    p = device.createRenderPipeline({ layout: pipelineLayout,
      vertex: { module: shaders[shader], entryPoint: 'vs', buffers: [{ arrayStride: stride, attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' }] }] },
      fragment: { module: shaders[shader], entryPoint: 'fs', targets: [{ format, blend }] },
      primitive: { cullMode: flags & CULL ? 'back' : 'none' },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: !!(flags & DEPTH_WRITE), depthCompare: 'less-equal' } });
    pipelines.set(key, p);
    return p;
  };

  const run = () => {
    const base = state.out >>> 2, end = u32[base + 1] >>> 0;
    let encoder = null, pass = null;
    for (let i = 8; i < end;) {
      const at = base + i, op = u32[at], a = u32[at + 1], b = u32[at + 2], c = u32[at + 3], d = u32[at + 4];
      i += 5;
      if (op === OP_UPLOAD) {
        buffers[b]?.destroy();
        buffers[b] = device.createBuffer({ size: (c + 3) & ~3,
          usage: (a === 1 ? GPUBufferUsage.VERTEX : GPUBufferUsage.INDEX) | GPUBufferUsage.COPY_DST });
        device.queue.writeBuffer(buffers[b], 0, memory, 4 * (base + d), (c + 3) & ~3);
        i += (c + 3) >>> 2;
      } else if (op === WG_SHADER) {
        shaders[a] = device.createShaderModule({ code: decoder.decode(u8.subarray(state.db + b, state.db + b + c)) });
      } else if (op === WG_FRAME) {
        device.queue.writeBuffer(frameUniform, 0, memory, 4 * (base + a), 4 * b);
        i += b;
      } else if (op === WG_RECORDS) {
        growRecords(b * RECORD_BYTES);
        if (b) device.queue.writeBuffer(records, 0, memory, 4 * (base + a), b * RECORD_BYTES);
      } else if (op === WG_PASS) {
        if (!depth || depth.width !== canvas.width || depth.height !== canvas.height) {
          depth?.destroy();
          depth = device.createTexture({ size: [canvas.width, canvas.height], format: 'depth24plus',
            usage: GPUTextureUsage.RENDER_ATTACHMENT });
        }
        encoder = device.createCommandEncoder();
        pass = encoder.beginRenderPass({
          colorAttachments: [{ view: context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store',
            clearValue: [fromBits(a), fromBits(b), fromBits(c), 1] }],
          depthStencilAttachment: { view: depth.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' } });
      } else if (op === WG_PIPELINE) {
        pass.setPipeline(pipeline(a, b, c));
        pass.setBindGroup(0, group);
      } else if (op === WG_BIND) {
        pass.setVertexBuffer(0, buffers[a]);
        pass.setIndexBuffer(buffers[b], 'uint32');
      } else if (op === WG_DRAW) {
        pass.drawIndexed(a, b, 0, 0, c);
      }
    }
    if (pass) { pass.end(); device.queue.submit([encoder.finish()]); }
    return end;
  };

  // Diagnostics: tightly packed RGBA of the frame just submitted. Must be called
  // in the same task as `frame`, while the canvas texture is still current.
  const readPixels = () => {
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
    const base = state.ev >>> 2, n = u32[base], o = base + 8 + 8 * n;
    if (8 + 8 * n + 8 > EV) return;
    u32[o] = kind; u32[o + 1] = a >>> 0; u32[o + 2] = b >>> 0; u32[o + 3] = x; u32[o + 4] = y;
    u32[base] = n + 1;
  };
  let ratio = 0;
  const resize = () => {
    const dpr = window.devicePixelRatio || 1, w = Math.round(cssW() * dpr), h = Math.round(cssH() * dpr);
    if (canvas.width === w && canvas.height === h && ratio === dpr) return;
    ratio = dpr; canvas.width = w; canvas.height = h;
    event(5, cssW(), cssH(), toBits(w), toBits(h));
  };
  const slices = [state.sf, SF, state.si, SI, state.ev, EV, state.out, OUT];
  const frame = time => {
    views();
    resize();
    wasm.cherry3d_sdk_frame(...slices, state.df, DF, state.du, DU, state.db, DB,
      typeof time === 'number' && isFinite(time) ? time : NaN);
    views();
    return run();
  };

  views();
  wasm.cherry3d_sdk_init(...slices, state.df, DF, state.du, DU, state.db, DB, cssW(), cssH());
  views();
  if (wasm.cherry3d_sdk_set_backend(state.si, SI, state.db, DB, 1) !== 1) return null;
  resize();

  const at = (kind, e, a, b) => event(kind, a, b, toBits(e.offsetX), toBits(e.offsetY));
  const listeners = [
    ['pointerdown', e => at(1, e, e.pointerId, e.button)],
    ['pointermove', e => at(2, e, e.pointerId, 0)],
    ['pointerup', e => at(3, e, e.pointerId, e.button)],
    ['pointercancel', e => at(3, e, e.pointerId, e.button)],
    ['wheel', e => event(4, 0, 0, toBits(e.deltaY), 0), { passive: true }],
  ];
  for (const [type, fn, options] of listeners) canvas.addEventListener(type, fn, options);

  let raf = 0;
  const loop = time => { raf = requestAnimationFrame(loop); frame(time / 1000); };
  raf = requestAnimationFrame(loop);
  const info = adapter.info || {};
  return {
    backend: 'webgpu',
    adapter: { vendor: info.vendor || '', architecture: info.architecture || '',
      description: info.description || info.device || '', isFallback: !!info.isFallbackAdapter },
    get device() { return device; },
    exports: wasm,
    state,
    setImports() {},
    frame,
    readPixels,
    isLost: () => false,
    whenReady: () => Promise.resolve(),
    pause() { cancelAnimationFrame(raf); raf = 0; },
    resume() { raf ||= requestAnimationFrame(loop); },
    dispose() {
      cancelAnimationFrame(raf);
      for (const [type, fn] of listeners) canvas.removeEventListener(type, fn);
      for (const key in state) wasm.blood_free(state[key], sizes[key]);
      device.destroy();
    },
  };
}
