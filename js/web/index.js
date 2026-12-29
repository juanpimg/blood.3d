// Minimal WebGL2 bridge for the cherry3d Blood wasm runtime.
// Only browser-mandated work lives here: fetch/instantiate wasm, GL command
// execution, raw DOM events into wasm memory, rAF and context recovery.

const SF_LEN = 12288, SI_LEN = 8192, EV_LEN = 2048, CMD_LEN = 16384;
const U_NAMES = ['view_proj', 'model', 'normal_matrix', 'base_color',
  'light_dir', 'light_color', 'ambient'];
const VS = `#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
uniform mat4 view_proj, model;
uniform mat3 normal_matrix;
out vec3 v_normal;
void main(){vec4 w=model*vec4(position,1.0);v_normal=normalize(normal_matrix*normal);gl_Position=view_proj*w;}`;
const FS = `#version 300 es
precision highp float;
in vec3 v_normal;
uniform vec4 base_color;
uniform vec3 light_dir, light_color, ambient;
out vec4 out_color;
void main(){vec3 n=normalize(v_normal);float d=max(dot(n,normalize(light_dir)),0.0);
out_color=vec4(clamp(base_color.rgb*(ambient+light_color*d),0.0,1.0),base_color.a);}`;

export async function mount(canvas, wasmUrl) {
  const fb = new Float32Array(4), ub = new Uint32Array(fb.buffer);
  const fbits = v => { fb[0] = v; return ub[0]; };
  let mem = null, U8, F32, O32, EV32, gl = null, prog = null, loc = [], bufs = [], vaos;
  let lastBind = -1, stateKey = -1, lost = false, raf = 0, dpr = 0;
  const views = e => {
    if (mem === e.memory.buffer) return;
    mem = e.memory.buffer;
    U8 = new Uint8Array(mem); F32 = new Float32Array(mem);
    O32 = new Uint32Array(mem); EV32 = new Uint32Array(mem);
  };

  function initGL() {
    gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: true, preserveDrawingBuffer: true });
    if (!gl) throw new Error('webgl2 unavailable');
    const sh = (t, s) => {
      const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o);
      if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o));
      return o;
    };
    const v = sh(gl.VERTEX_SHADER, VS), f = sh(gl.FRAGMENT_SHADER, FS);
    prog = gl.createProgram(); gl.attachShader(prog, v); gl.attachShader(prog, f);
    gl.bindAttribLocation(prog, 0, 'position'); gl.bindAttribLocation(prog, 1, 'normal');
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.deleteShader(v); gl.deleteShader(f);
    loc = U_NAMES.map(n => gl.getUniformLocation(prog, n));
    bufs = []; vaos = new Map(); lastBind = -1; stateKey = -1;
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
  }

  function step(op, a, b, c, d, base, src) {
    if (op === 1) {
      ub[0] = a; ub[1] = b; ub[2] = c; ub[3] = d;
      gl.clearColor(fb[0], fb[1], fb[2], fb[3]);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    } else if (op === 2) {
      const k = a | (b << 1) | (c << 2) | (d << 3);
      if (k !== stateKey) {
        stateKey = k;
        a ? gl.enable(gl.BLEND) : gl.disable(gl.BLEND);
        gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(b !== 0);
        c ? gl.enable(gl.CULL_FACE) : gl.disable(gl.CULL_FACE);
        d ? gl.enable(gl.DEPTH_TEST) : gl.disable(gl.DEPTH_TEST);
      }
    } else if (op === 3) gl.useProgram(prog);
    else if (op === 4) {
      const t = a === 1 ? gl.ARRAY_BUFFER : gl.ELEMENT_ARRAY_BUFFER;
      const buf = bufs[b] || (bufs[b] = gl.createBuffer());
      gl.bindVertexArray(null);
      gl.bindBuffer(t, buf);
      gl.bufferData(t, src || U8, gl.STATIC_DRAW, (src ? 0 : (base + d) * 4), c);
    } else if (op === 5) {
      const k = a * 64 + b;
      if (k !== lastBind) {
        lastBind = k;
        let v = vaos.get(k);
        if (!v) {
          v = gl.createVertexArray(); vaos.set(k, v);
          gl.bindVertexArray(v);
          gl.bindBuffer(gl.ARRAY_BUFFER, bufs[a]);
          gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, c, 0);
          gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, c, 12);
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bufs[b]);
        } else gl.bindVertexArray(v);
      }
    } else if (op === 6) gl.uniformMatrix4fv(loc[a], false, F32, base + b, 16);
    else if (op === 7) gl.uniform4fv(loc[a], F32, base + b, 4);
    else if (op === 8) gl.uniform3fv(loc[a], F32, base + b, 3);
    else if (op === 10) gl.drawElements(gl.TRIANGLES, a, gl.UNSIGNED_INT, b * 4);
    else if (op === 11) gl.uniformMatrix3fv(loc[a], false, F32, base + b, 9);
  }

  const imports = {
    sdk_gl_clear: (r, g, b, a) => step(1, fbits(r), fbits(g), fbits(b), fbits(a), 0),
    sdk_gl_state: (a, b, c, d) => step(2, a, b, c, d, 0),
    sdk_gl_program: () => {},
    sdk_gl_upload: (kind, slot, len, ptr) => {
      views(ex);
      step(4, kind, slot, len, 0, 0, new Uint8Array(mem, ptr >>> 0, len >>> 0));
    },
    sdk_gl_bind: (a, b, c) => step(5, a, b, c, 0, 0),
    sdk_gl_uniform_mat4: (l, ptr) => step(6, l, ptr >>> 2, 0, 0, 0),
    sdk_gl_uniform_mat3: (l, ptr) => step(11, l, ptr >>> 2, 0, 0, 0),
    sdk_gl_uniform_vec4: (l, ptr) => step(7, l, ptr >>> 2, 0, 0, 0),
    sdk_gl_uniform_vec3: (l, ptr) => step(8, l, ptr >>> 2, 0, 0, 0),
    sdk_gl_draw: (a, b) => step(10, a, b, 0, 0, 0),
  };

  const { instance } = await WebAssembly.instantiate(
    await (await fetch(wasmUrl)).arrayBuffer(), { env: imports });
  const ex = instance.exports;
  ex.__wasm_call_ctors?.();
  views(ex);
  const sf = ex.blood_alloc(SF_LEN * 4, 16);
  const si = ex.blood_alloc(SI_LEN * 4, 16);
  const ev = ex.blood_alloc(EV_LEN * 4, 16);
  const out = ex.blood_alloc(CMD_LEN * 4, 16);
  views(ex);
  initGL();
  const cssW = () => Math.max(1, canvas.clientWidth || canvas.width);
  const cssH = () => Math.max(1, canvas.clientHeight || canvas.height);
  ex.cherry3d_sdk_init(sf, SF_LEN, si, SI_LEN, ev, EV_LEN, out, CMD_LEN, cssW(), cssH());

  const push = (kind, a, b, c, d) => {
    const eb = ev >>> 2, n = EV32[eb], o = eb + 8 + n * 8;
    if (o + 8 > eb + EV_LEN) return;
    EV32[o] = kind; EV32[o + 1] = a >>> 0; EV32[o + 2] = b >>> 0;
    EV32[o + 3] = c; EV32[o + 4] = d; EV32[eb] = n + 1;
  };
  const syncSize = () => {
    const ratio = window.devicePixelRatio || 1, w = Math.round(cssW() * ratio), h = Math.round(cssH() * ratio);
    if (canvas.width === w && canvas.height === h && dpr === ratio) return;
    dpr = ratio; canvas.width = w; canvas.height = h;
    push(5, cssW(), cssH(), fbits(w), fbits(h));
  };
  syncSize();

  const onDown = e => push(1, e.pointerId, e.button, fbits(e.offsetX), fbits(e.offsetY));
  const onMove = e => push(2, e.pointerId, 0, fbits(e.offsetX), fbits(e.offsetY));
  const onUp = e => push(3, e.pointerId, e.button, fbits(e.offsetX), fbits(e.offsetY));
  const onWheel = e => push(4, 0, 0, fbits(e.deltaY), 0);
  const onLost = e => { e.preventDefault(); lost = true; push(6, 0, 0, 0, 0); };
  const onRestored = () => { initGL(); lost = false; push(7, cssW(), cssH(), fbits(canvas.width), fbits(canvas.height)); };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('wheel', onWheel, { passive: true });
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);

  function frame() {
    views(ex);
    if (lost) return 0;
    syncSize();
    ex.cherry3d_sdk_frame(sf, SF_LEN, si, SI_LEN, ev, EV_LEN, out, CMD_LEN);
    views(ex);
    const ob = out >>> 2, words = O32[ob + 1] >>> 0;
    let p = 8;
    while (p < words) {
      const op = O32[ob + p], a = O32[ob + p + 1], b = O32[ob + p + 2],
        c = O32[ob + p + 3], d = O32[ob + p + 4];
      p += 5;
      step(op, a, b, c, d, ob);
      if (op === 6) p += 16;
      else if (op === 11) p += 12;
      else if (op === 7 || op === 8) p += 4;
      else if (op === 4) p += (c + 3) >> 2;
    }
    return words;
  }
  function tick() { raf = requestAnimationFrame(tick); frame(); }
  raf = requestAnimationFrame(tick);
  return {
    exports: ex,
    state: { sf, si, ev, out },
    setImports: on => ex.cherry3d_sdk_set_imports(si, SI_LEN, on ? 1 : 0),
    frame,
    isLost: () => lost,
    pause() { cancelAnimationFrame(raf); raf = 0; },
    resume() { if (!raf) raf = requestAnimationFrame(tick); },
    dispose() {
      cancelAnimationFrame(raf);
      for (const [name, fn] of [['pointerdown', onDown], ['pointermove', onMove],
        ['pointerup', onUp], ['pointercancel', onUp], ['wheel', onWheel],
        ['webglcontextlost', onLost], ['webglcontextrestored', onRestored]]) canvas.removeEventListener(name, fn);
      if (gl && !gl.isContextLost()) {
        for (const v of vaos.values()) gl.deleteVertexArray(v);
        for (const b of bufs) if (b) gl.deleteBuffer(b);
        if (prog) gl.deleteProgram(prog);
      }
      ex.blood_free(sf, SF_LEN * 4); ex.blood_free(si, SI_LEN * 4);
      ex.blood_free(ev, EV_LEN * 4); ex.blood_free(out, CMD_LEN * 4);
    },
  };
}

if (typeof document !== 'undefined') {
  for (const c of document.querySelectorAll('canvas[data-cherry3d][data-wasm]')) {
    mount(c, new URL(c.dataset.wasm, location.href)).catch(console.error);
  }
}
