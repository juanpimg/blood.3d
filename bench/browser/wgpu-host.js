// Real WebGPU host for the `blood3d.host.web.wgpu.Wgpu` extern service.
//
// One `wgpu_*` import of the wasm module maps to one method of the object
// returned by `createWgpuHost(canvas)`. The host owns the WebGPU device, the
// offscreen colour/depth targets and the resource caches; Blood owns the ids.
//
// WebGPU is asynchronous where WebGL2 is synchronous, so the split is:
// - wasm calls begin_frame / bind / draw / end_frame (synchronous encoding +
//   submit) and may call begin_readback / read_pixels / last_error;
// - the page yields to the JS event loop and calls `await host.wgpu_sync(id)`
//   (onSubmittedWorkDone, validation error scope, timestamp resolve) and
//   `await host.wgpu_readback_ready(id)` before the wasm readback calls.
// No timing or pixel figure is ever fabricated: without an adapter every
// `wgpu_*` method returns 0 and `host.error` carries the reason.

const DEC = new TextDecoder('utf-8', { fatal: false });
const ENC = new TextEncoder();

function hashBytes(bytes) {
  let a = 0x811c9dc5, b = 0x9e3779b9;
  for (let i = 0; i < bytes.length; i++) {
    const c = bytes[i];
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ (c + (i & 255)), 0x85ebca6b) ^ (b >>> 13);
  }
  return bytes.length + ':' + (a >>> 0) + ':' + (b >>> 0);
}

function vertexLayout(stride, instanced) {
  const attributes = stride === 32
    ? [
      { shaderLocation: 0, offset: 0, format: 'float32x3' },
      { shaderLocation: 1, offset: 12, format: 'float32x3' },
      { shaderLocation: 2, offset: 24, format: 'float32x2' },
    ]
    : stride === 24
      ? [
        { shaderLocation: 0, offset: 0, format: 'float32x3' },
        { shaderLocation: 1, offset: 12, format: 'float32x3' },
      ]
      : stride === 12
        ? [{ shaderLocation: 0, offset: 0, format: 'float32x3' }]
        : null;
  if (!attributes) return null;
  const buffers = [{ arrayStride: stride, attributes }];
  if (instanced) {
    buffers.push({
      arrayStride: 64,
      stepMode: 'instance',
      attributes: [
        { shaderLocation: 3, offset: 0, format: 'float32x4' },
        { shaderLocation: 4, offset: 16, format: 'float32x4' },
        { shaderLocation: 5, offset: 32, format: 'float32x4' },
        { shaderLocation: 6, offset: 48, format: 'float32x4' },
      ],
    });
  }
  return buffers;
}

function adapterStrings(adapter) {
  const info = (adapter && adapter.info) || {};
  return {
    vendor: info.vendor || '',
    architecture: info.architecture || '',
    description: info.description || info.device || '',
  };
}

export async function createWgpuHost(canvas, options = {}) {
  let mem = null;
  const host = {
    ready: false,
    adapter: null,
    device: null,
    format: null,
    hasTimestamp: false,
    error: null,
    sessions: [],
  };
  const fail = (s, msg) => {
    const text = String(msg);
    host.error = text;
    if (s) s.lastError = text;
    return 0;
  };
  const S = (x) => host.sessions[(x >>> 0) - 1] || null;
  const A = (s, h) => s ? s.buffers[(h >>> 0) - 1] || null : null;
  const P = (s, h) => s ? s.pipelines[(h >>> 0) - 1] || null : null;
  const SH = (s, h) => s ? s.shaders[(h >>> 0) - 1] || null : null;
  const BG = (s, h) => s ? s.bindGroups[(h >>> 0) - 1] || null : null;
  const V = (p, l) => new Uint8Array(mem.buffer, p >>> 0, l >>> 0);
  const setMemory = (m) => { mem = m; };

  if (!navigator.gpu) {
    host.error = 'no navigator.gpu';
  } else {
    try {
      const adapter = await navigator.gpu.requestAdapter();
      if (!adapter) {
        host.error = 'requestAdapter() returned null';
      } else {
        const wantTs = options.timestamp !== false && adapter.features.has('timestamp-query');
        const requiredFeatures = wantTs ? ['timestamp-query'] : [];
        const device = await adapter.requestDevice({ requiredFeatures });
        device.lost.then((info) => {
          host.error = 'device lost: ' + (info && info.message ? info.message : String(info.reason));
          host.ready = false;
        });
        device.addEventListener('uncapturederror', (ev) => {
          const msg = ev && ev.error ? ev.error.message : 'uncaptured GPU error';
          host.error = 'validation: ' + msg;
          for (const s of host.sessions) s.lastError = host.error;
        });
        host.adapter = adapter;
        host.device = device;
        host.format = navigator.gpu.getPreferredCanvasFormat();
        host.hasTimestamp = wantTs;
        host.ready = true;
      }
    } catch (e) {
      host.error = String(e);
    }
  }
  if (!host.ready) return host;

  const device = host.device;
  const format = host.format;

  function newSession(w, h) {
    const width = w >>> 0, height = h >>> 0;
    const bytesPerRow = Math.ceil((width * 4) / 256) * 256;
    const color = device.createTexture({
      size: [width, height],
      format,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
    });
    const depth = device.createTexture({
      size: [width, height],
      format: 'depth24plus',
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    });
    const readbackBuf = device.createBuffer({
      size: bytesPerRow * height,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    const s = {
      width, height, bytesPerRow,
      color, depth, readbackBuf,
      shaders: [], buffers: [], pipelines: [], bindGroups: [],
      shaderByKey: new Map(), bufferByKey: new Map(), pipelineByKey: new Map(),
      bindByKey: new Map(),
      querySet: null, queryResolve: null, queryRead: null,
      enc: null, pass: null, state: null,
      drawCalls: 0, frameTimeNs: 0, timerSource: 0, lastError: '',
      cpuStart: 0, wantReadback: false, readbackCopied: false,
      readbackPending: false, readbackReady: false, readbackPromise: null,
      timestampBusy: false,
    };
    if (host.hasTimestamp) {
      s.querySet = device.createQuerySet({ type: 'timestamp', count: 2 });
      s.queryResolve = device.createBuffer({
        size: 16, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
      });
      s.queryRead = device.createBuffer({
        size: 16, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
    }
    return s;
  }

  host.setMemory = setMemory;

  host.wgpu_create_session = function (w, h) {
    try {
      // The offscreen colour target is the authoritative render target: it is
      // copied to the canvas only for display and read back for verification.
      // Copying into a headless WebGPU canvas texture loses the device on some
      // Linux Vulkan drivers, so presentation is intentionally not enabled.
      canvas.width = w >>> 0;
      canvas.height = h >>> 0;
      const s = newSession(w, h);
      host.sessions.push(s);
      return host.sessions.length;
    } catch (e) {
      return fail(null, 'create_session: ' + e);
    }
  };

  host.wgpu_destroy_session = function (x) {
    const s = S(x);
    if (!s) return;
    if (s.readbackBuf) s.readbackBuf.destroy();
    if (s.queryResolve) s.queryResolve.destroy();
    if (s.queryRead) s.queryRead.destroy();
    if (s.color) s.color.destroy();
    if (s.depth) s.depth.destroy();
    for (const b of s.buffers) if (b) b.destroy();
    s.shaders.length = 0;
    s.buffers.length = 0;
    s.pipelines.length = 0;
    s.bindGroups.length = 0;
    for (const m of [s.shaderByKey, s.bufferByKey, s.pipelineByKey, s.bindByKey]) m.clear();
    s.enc = null; s.pass = null; s.state = null;
  };

  host.wgpu_device_info = function (outPtr, outLen) {
    const len = outLen >>> 0;
    if (len < 24) return 0;
    const strings = adapterStrings(host.adapter);
    const v = ENC.encode(strings.vendor);
    const a = ENC.encode(strings.architecture);
    const d = ENC.encode(strings.description);
    const total = 24 + v.length + a.length + d.length;
    if (len < total) return 0;
    try {
      const out = V(outPtr, len);
      new DataView(out.buffer, out.byteOffset, total).setUint32(0, 1, true);
      new DataView(out.buffer, out.byteOffset, total).setUint32(4, host.hasTimestamp ? 1 : 0, true);
      new DataView(out.buffer, out.byteOffset, total).setUint32(8, host.adapter.isFallbackAdapter ? 1 : 0, true);
      new DataView(out.buffer, out.byteOffset, total).setUint32(12, v.length, true);
      new DataView(out.buffer, out.byteOffset, total).setUint32(16, a.length, true);
      new DataView(out.buffer, out.byteOffset, total).setUint32(20, d.length, true);
      out.set(v, 24);
      out.set(a, 24 + v.length);
      out.set(d, 24 + v.length + a.length);
      return total;
    } catch (e) {
      return 0;
    }
  };

  host.wgpu_create_shader = function (x, id, ptr, len) {
    const s = S(x);
    if (!s) return 0;
    try {
      const code = DEC.decode(V(ptr, len));
      const ck = (id >>> 0) + '\0' + hashBytes(ENC.encode(code));
      const hit = s.shaderByKey.get(ck);
      if (hit) return hit;
      const module = device.createShaderModule({ code });
      module.getCompilationInfo().then((info) => {
        for (const m of info.messages) {
          if (m.type === 'error') fail(s, 'WGSL ' + m.lineNum + ':' + m.linePos + ' ' + m.message);
        }
      }).catch(() => {});
      s.shaders.push(module);
      const handle = s.shaders.length;
      s.shaderByKey.set(ck, handle);
      return handle;
    } catch (e) {
      return fail(s, 'create_shader: ' + e);
    }
  };

  host.wgpu_create_pipeline = function (x, id, shader, stride, instanced) {
    const s = S(x);
    if (!s) return 0;
    try {
      const module = SH(s, shader);
      const buffers = vertexLayout(stride >>> 0, (instanced >>> 0) !== 0);
      if (!module || !buffers) return fail(s, 'create_pipeline: bad shader or vertex layout');
      const ck = [id >>> 0, shader >>> 0, stride >>> 0, instanced >>> 0].join(':');
      const hit = s.pipelineByKey.get(ck);
      if (hit) return hit;
      const pipeline = device.createRenderPipeline({
        layout: 'auto',
        vertex: { module, entryPoint: 'vs', buffers },
        fragment: { module, entryPoint: 'fs', targets: [{ format }] },
        primitive: { topology: 'triangle-list', cullMode: 'none' },
        depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' },
      });
      s.pipelines.push(pipeline);
      const handle = s.pipelines.length;
      s.pipelineByKey.set(ck, handle);
      return handle;
    } catch (e) {
      return fail(s, 'create_pipeline: ' + e);
    }
  };

  host.wgpu_create_buffer = function (x, id, usage, ptr, len) {
    const s = S(x);
    if (!s) return 0;
    try {
      const data = V(ptr, len).slice();
      const u = usage >>> 0;
      const ck = (id >>> 0) + ':' + u + ':' + hashBytes(data);
      const hit = s.bufferByKey.get(ck);
      if (hit) return hit;
      const flags = GPUBufferUsage.COPY_DST
        | ((u & 1) ? GPUBufferUsage.VERTEX : 0)
        | ((u & 2) ? GPUBufferUsage.INDEX : 0)
        | ((u & 4) ? GPUBufferUsage.UNIFORM : 0)
        | ((u & 8) ? GPUBufferUsage.VERTEX : 0);
      if (!flags) return fail(s, 'create_buffer: empty usage');
      // WebGPU requires buffer size to be a multiple of 4.
      const size = Math.ceil(data.length / 4) * 4;
      const buffer = device.createBuffer({ size: Math.max(size, 4), usage: flags });
      if (data.length) device.queue.writeBuffer(buffer, 0, data);
      s.buffers.push(buffer);
      const handle = s.buffers.length;
      s.bufferByKey.set(ck, handle);
      return handle;
    } catch (e) {
      return fail(s, 'create_buffer: ' + e);
    }
  };

  host.wgpu_write_buffer = function (x, buffer, offset, ptr, len) {
    const s = S(x);
    if (!s) return 0;
    try {
      const b = A(s, buffer);
      if (!b) return fail(s, 'write_buffer: unknown handle');
      const data = V(ptr, len);
      device.queue.writeBuffer(b, offset >>> 0, data);
      return 1;
    } catch (e) {
      return fail(s, 'write_buffer: ' + e);
    }
  };

  host.wgpu_bind_uniform = function (x, pipeline, buffer) {
    const s = S(x);
    if (!s) return 0;
    try {
      const p = P(s, pipeline), b = A(s, buffer);
      if (!p || !b) return fail(s, 'bind_uniform: unknown handle');
      const ck = (pipeline >>> 0) + ':' + (buffer >>> 0);
      const hit = s.bindByKey.get(ck);
      if (hit) return hit;
      const layout = p.getBindGroupLayout(0);
      const bg = device.createBindGroup({ layout, entries: [{ binding: 0, resource: { buffer: b } }] });
      s.bindGroups.push(bg);
      const handle = s.bindGroups.length;
      s.bindByKey.set(ck, handle);
      return handle;
    } catch (e) {
      return fail(s, 'bind_uniform: ' + e);
    }
  };

  host.wgpu_begin_frame = function (x, r, g, b, a) {
    const s = S(x);
    if (!s) return 0;
    try {
      device.pushErrorScope('validation');
      s.cpuStart = performance.now();
      s.drawCalls = 0;
      s.lastError = '';
      const enc = device.createCommandEncoder();
      if (s.querySet) enc.writeTimestamp(s.querySet, 0);
      const pass = enc.beginRenderPass({
        colorAttachments: [{
          view: s.color.createView(),
          clearValue: { r, g, b, a },
          loadOp: 'clear',
          storeOp: 'store',
        }],
        depthStencilAttachment: {
          view: s.depth.createView(),
          depthClearValue: 1.0,
          depthLoadOp: 'clear',
          depthStoreOp: 'store',
        },
      });
      s.enc = enc;
      s.pass = pass;
      s.state = null;
      return 1;
    } catch (e) {
      return fail(s, 'begin_frame: ' + e);
    }
  };

  host.wgpu_bind = function (x, pipeline, vertex, index, instances, bindGroup) {
    const s = S(x);
    if (!s || !s.pass) return;
    s.state = {
      pipeline: P(s, pipeline),
      vertex: A(s, vertex),
      index: A(s, index),
      instance: instances ? A(s, instances) : null,
      bindGroup: bindGroup ? BG(s, bindGroup) : null,
    };
  };

  host.wgpu_draw = function (x, indexCount, indexStart, instanceCount) {
    const s = S(x);
    if (!s || !s.pass || !s.state) return;
    const st = s.state;
    if (!st.pipeline || !st.vertex || !st.index) {
      fail(s, 'draw: missing pipeline or geometry');
      return;
    }
    try {
      s.pass.setPipeline(st.pipeline);
      if (st.bindGroup) s.pass.setBindGroup(0, st.bindGroup);
      s.pass.setVertexBuffer(0, st.vertex);
      if (st.instance) s.pass.setVertexBuffer(1, st.instance);
      s.pass.setIndexBuffer(st.index, 'uint32');
      s.pass.drawIndexed(indexCount >>> 0, (instanceCount >>> 0) || 1, indexStart >>> 0, 0, 0);
      s.drawCalls++;
    } catch (e) {
      fail(s, 'draw: ' + e);
    }
  };

  host.wgpu_end_frame = function (x) {
    const s = S(x);
    if (!s || !s.enc || !s.pass) return 0;
    try {
      const enc = s.enc;
      s.pass.end();
      s.pass = null;
      if (s.querySet) {
        enc.writeTimestamp(s.querySet, 1);
        enc.resolveQuerySet(s.querySet, 0, 2, s.queryResolve, 0);
        enc.copyBufferToBuffer(s.queryResolve, 0, s.queryRead, 0, 16);
      }
      if (s.wantReadback) {
        enc.copyTextureToBuffer(
          { texture: s.color },
          { buffer: s.readbackBuf, bytesPerRow: s.bytesPerRow },
          [s.width, s.height]);
        s.wantReadback = false;
        s.readbackCopied = true;
      }
      device.queue.submit([enc.finish()]);
      s.enc = null;
      return 1;
    } catch (e) {
      return fail(s, 'end_frame: ' + e);
    }
  };

  // Async host helpers: called from the page between wasm frames.

  host.wgpu_sync = async function (x) {
    const s = S(x);
    if (!s) return false;
    try {
      await device.queue.onSubmittedWorkDone();
      const err = await device.popErrorScope();
      if (err) s.lastError = 'validation: ' + err.message;
      const wallNs = Math.round((performance.now() - s.cpuStart) * 1e6);
      if (s.querySet && !s.timestampBusy) {
        s.timestampBusy = true;
        await s.queryRead.mapAsync(GPUMapMode.READ);
        const ts = new BigUint64Array(s.queryRead.getMappedRange());
        const diff = ts[1] > ts[0] ? Number(ts[1] - ts[0]) : 0;
        s.queryRead.unmap();
        s.frameTimeNs = diff;
        s.timerSource = 1;
        s.timestampBusy = false;
      } else {
        s.frameTimeNs = wallNs;
        s.timerSource = 2;
      }
      if (s.readbackCopied && s.readbackPending) {
        s.readbackCopied = false;
        s.readbackPromise = s.readbackBuf.mapAsync(GPUMapMode.READ).then(() => {
          s.readbackReady = true;
        }).catch((e) => {
          fail(s, 'readback mapAsync: ' + e);
        });
      }
      return !s.lastError;
    } catch (e) {
      fail(s, 'sync: ' + e);
      return false;
    }
  };

  host.wgpu_readback_ready = async function (x) {
    const s = S(x);
    if (!s) return false;
    if (s.readbackPromise) await s.readbackPromise;
    return s.readbackReady;
  };

  host.wgpu_gpu_ms = function (x) {
    const s = S(x);
    return s ? s.frameTimeNs / 1e6 : null;
  };

  host.wgpu_begin_readback = function (x) {
    const s = S(x);
    if (!s || s.readbackPending) return 0;
    s.wantReadback = true;
    s.readbackPending = true;
    return 1;
  };

  host.wgpu_read_pixels = function (x, ptr, len) {
    const s = S(x);
    if (!s || !s.readbackReady || !mem) return 0;
    try {
      const src = new Uint8Array(s.readbackBuf.getMappedRange());
      const n = Math.min(len >>> 0, src.length);
      V(ptr, n).set(src.subarray(0, n));
      s.readbackBuf.unmap();
      s.readbackReady = false;
      s.readbackPending = false;
      return n;
    } catch (e) {
      return fail(s, 'read_pixels: ' + e);
    }
  };

  host.wgpu_frame_time_ns = function (x) {
    const s = S(x);
    return BigInt(s ? s.frameTimeNs : 0);
  };

  host.wgpu_timer_source = function (x) {
    const s = S(x);
    return s ? s.timerSource : 0;
  };

  host.wgpu_last_error = function (ptr, len) {
    const s = host.sessions[host.sessions.length - 1] || null;
    const text = (s && s.lastError) || host.error || '';
    if (!text) return 0;
    const bytes = ENC.encode(text);
    const n = Math.min(len >>> 0, bytes.length);
    if (n === 0 || !mem) return 0;
    V(ptr, n).set(bytes.subarray(0, n));
    return n;
  };

  host.wgpu_draw_calls = function (x) {
    const s = S(x);
    return s ? s.drawCalls : 0;
  };

  return host;
}
