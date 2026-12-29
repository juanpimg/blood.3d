// Minimal WebGL2 bridge for the cherry3d Blood wasm runtime.
// Only browser-mandated work lives here: fetch/instantiate wasm, createImageBitmap
// for glTF images, GL command execution, raw DOM events, rAF and context recovery.

const SF_LEN = 12288, SI_LEN = 16384, EV_LEN = 2048, CMD_LEN = 16384;
const DF_LEN = 131072, DU_LEN = 65536, DB_LEN = 8388608;
const U_NAMES = ['view_proj', 'model', 'normal_matrix', 'base_color',
  'light_dir', 'light_color', 'ambient', 'camera_pos', 'pbr_params',
  'alpha_params', 'emissive', 'map_flags', 'map_flags2', 'uv_params',
  'morph_weights', 'skin_flag', 'base_map', 'normal_map', 'orm_map',
  'emissive_map', 'ao_map', 'alpha_map', 'bones[0]'];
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

export async function mount(canvas, wasmUrl, gltfUrl) {
  const fb = new Float32Array(4), ub = new Uint32Array(fb.buffer);
  const fbits = v => { fb[0] = v; return ub[0]; };
  const dec = new TextDecoder();
  let mem = null, U8, F32, O32, EV32, gl = null, cur = null, progs = new Map();
  let bufs = [], vaos, texs, decoded = [], dbPtr = 0, dfOff = 0;
  let lastBind = -1, stateKey = -1, lost = false, raf = 0, dpr = 0;
  const views = e => {
    if (mem === e.memory.buffer) return;
    mem = e.memory.buffer;
    U8 = new Uint8Array(mem); F32 = new Float32Array(mem);
    O32 = new Uint32Array(mem); EV32 = new Uint32Array(mem);
  };

  function makeProg(vs, fs, legacy) {
    const sh = (t, s) => {
      const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o);
      if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o));
      return o;
    };
    const v = sh(gl.VERTEX_SHADER, vs), f = sh(gl.FRAGMENT_SHADER, fs);
    const p = gl.createProgram(); gl.attachShader(p, v); gl.attachShader(p, f);
    if (legacy) { gl.bindAttribLocation(p, 0, 'position'); gl.bindAttribLocation(p, 1, 'normal'); }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    gl.deleteShader(v); gl.deleteShader(f);
    const loc = U_NAMES.map(n => gl.getUniformLocation(p, n));
    gl.useProgram(p);
    for (let i = 0; i < 6; i++) if (loc[16 + i]) gl.uniform1i(loc[16 + i], i);
    return { p, loc };
  }

  function initGL() {
    gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: true, preserveDrawingBuffer: true });
    if (!gl) throw new Error('webgl2 unavailable');
    progs = new Map(); cur = null; bufs = []; vaos = new Map(); texs = new Map();
    lastBind = -1; stateKey = -1;
    progs.set(0, makeProg(VS, FS, true));
    cur = progs.get(0); gl.useProgram(cur.p);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
  }

  function textureFor(id, srgb) {
    const k = id * 2 + srgb;
    let t = texs.get(k);
    if (t) return t;
    t = gl.createTexture(); texs.set(k, t);
    gl.bindTexture(gl.TEXTURE_2D, t);
    const img = decoded[id - 1];
    if (img) {
      const d = new Uint8Array(img.d.buffer, img.d.byteOffset, img.d.byteLength);
      gl.texImage2D(gl.TEXTURE_2D, 0, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, img.w, img.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, d);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    return t;
  }

  function step(op, a, b, c, d, base, src, extra) {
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
    } else if (op === 3) {
      cur = progs.get(a) || progs.get(0);
      gl.useProgram(cur.p);
    } else if (op === 4) {
      const t = a === 1 ? gl.ARRAY_BUFFER : gl.ELEMENT_ARRAY_BUFFER;
      const buf = bufs[b] || (bufs[b] = gl.createBuffer());
      gl.bindVertexArray(null);
      gl.bindBuffer(t, buf);
      gl.bufferData(t, src || U8, gl.STATIC_DRAW, (src ? 0 : (base + d) * 4), c);
    } else if (op === 12) {
      const t = a === 1 ? gl.ARRAY_BUFFER : gl.ELEMENT_ARRAY_BUFFER;
      const buf = bufs[b] || (bufs[b] = gl.createBuffer());
      gl.bindVertexArray(null);
      gl.bindBuffer(t, buf);
      gl.bufferData(t, U8.subarray(dbPtr + d, dbPtr + d + c), gl.STATIC_DRAW);
    } else if (op === 5) {
      const k = (((a * 1024 + b) * 256 + c) * 16 + d);
      if (k !== lastBind) {
        lastBind = k;
        let v = vaos.get(k);
        if (!v) {
          v = gl.createVertexArray(); vaos.set(k, v);
          gl.bindVertexArray(v);
          gl.bindBuffer(gl.ARRAY_BUFFER, bufs[a]);
          const p = (l, n, o) => { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, c, o); };
          p(0, 3, 0); p(1, 3, 12);
          if (d > 0) {
            p(2, 2, 24); p(3, 4, 32); p(4, 4, 48);
            for (let m = 0; m < d - 1; m++) { p(5 + m * 2, 3, 64 + m * 24); p(6 + m * 2, 3, 76 + m * 24); }
          }
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bufs[b]);
        } else gl.bindVertexArray(v);
      }
    } else if (op === 6) gl.uniformMatrix4fv(cur.loc[a], false, F32, base + b, 16);
    else if (op === 7) gl.uniform4fv(cur.loc[a], F32, base + b, 4);
    else if (op === 8) gl.uniform3fv(cur.loc[a], F32, base + b, 3);
    else if (op === 9) { ub[0] = b; gl.uniform1f(cur.loc[a], fb[0]); }
    else if (op === 10) gl.drawElements(gl.TRIANGLES, a, gl.UNSIGNED_INT, b * 4);
    else if (op === 11) gl.uniformMatrix3fv(cur.loc[a], false, F32, base + b, 9);
    else if (op === 13) {
      const vs = dec.decode(U8.subarray(dbPtr + b, dbPtr + b + c));
      const fs = dec.decode(U8.subarray(dbPtr + d, dbPtr + d + extra));
      progs.set(a, makeProg(vs, fs, false));
    } else if (op === 14) {
      gl.activeTexture(gl.TEXTURE0 + a);
      gl.bindTexture(gl.TEXTURE_2D, textureFor(b, c));
    } else if (op === 15) {
      gl.uniformMatrix4fv(cur.loc[a], false, F32, dfOff + d, b * 16);
    }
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
  const sf = ex.blood_alloc(SF_LEN * 4, 16);
  const si = ex.blood_alloc(SI_LEN * 4, 16);
  const ev = ex.blood_alloc(EV_LEN * 4, 16);
  const out = ex.blood_alloc(CMD_LEN * 4, 16);
  const df = ex.blood_alloc(DF_LEN * 4, 16);
  const du = ex.blood_alloc(DU_LEN * 4, 16);
  const db = ex.blood_alloc(DB_LEN, 16);
  dbPtr = db >>> 0; dfOff = (df >>> 0) >>> 2;
  views(ex);
  initGL();
  const cssW = () => Math.max(1, canvas.clientWidth || canvas.width);
  const cssH = () => Math.max(1, canvas.clientHeight || canvas.height);
  ex.cherry3d_sdk_init(sf, SF_LEN, si, SI_LEN, ev, EV_LEN, out, CMD_LEN,
    df, DF_LEN, du, DU_LEN, db, DB_LEN, cssW(), cssH());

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

  async function loadGltf(url) {
    const ab = await (await fetch(url)).arrayBuffer();
    const bytes = new Uint8Array(ab);
    const p = ex.blood_alloc(bytes.length, 16) >>> 0;
    views(ex); U8.set(bytes, p);
    const code = ex.cherry3d_sdk_load_glb(sf, SF_LEN, si, SI_LEN, df, DF_LEN,
      du, DU_LEN, db, DB_LEN, p, bytes.length) >>> 0;
    ex.blood_free(p, bytes.length);
    if (code) throw new Error(`cherry3d: invalid GLB (C3D-00${code})`);
    views(ex);
    const sb = si >>> 2, n = O32[sb + 8198];
    for (let i = 0; i < n; i++) {
      const o = sb + 12288 + i * 4, kind = O32[o], off = O32[o + 1], len = O32[o + 2];
      try {
        const blob = new Blob([U8.slice(dbPtr + off, dbPtr + off + len)],
          { type: kind === 0 ? 'image/png' : 'image/jpeg' });
        const bmp = await createImageBitmap(blob);
        const c = new OffscreenCanvas(bmp.width, bmp.height), x = c.getContext('2d');
        x.drawImage(bmp, 0, 0);
        const id = x.getImageData(0, 0, bmp.width, bmp.height);
        bmp.close();
        decoded[i] = { w: id.width, h: id.height, d: id.data };
      } catch (e) { decoded[i] = null; }
    }
  }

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

  if (gltfUrl) await loadGltf(gltfUrl);

  function frame(t) {
    views(ex);
    if (lost) return 0;
    syncSize();
    const ts = typeof t === 'number' && isFinite(t) ? t : NaN;
    ex.cherry3d_sdk_frame(sf, SF_LEN, si, SI_LEN, ev, EV_LEN, out, CMD_LEN,
      df, DF_LEN, du, DU_LEN, ts);
    views(ex);
    const ob = out >>> 2, words = O32[ob + 1] >>> 0;
    let p = 8;
    while (p < words) {
      const op = O32[ob + p], a = O32[ob + p + 1], b = O32[ob + p + 2],
        c = O32[ob + p + 3], d = O32[ob + p + 4];
      p += 5;
      if (op === 13) { const extra = O32[ob + p]; p += 1; step(op, a, b, c, d, ob, undefined, extra); }
      else step(op, a, b, c, d, ob);
      if (op === 6) p += 16;
      else if (op === 11) p += 12;
      else if (op === 7 || op === 8) p += 4;
      else if (op === 4) p += (c + 3) >> 2;
    }
    return words;
  }
  function tick(ts) { raf = requestAnimationFrame(tick); frame(ts / 1000); }
  raf = requestAnimationFrame(tick);
  return {
    exports: ex,
    state: { sf, si, ev, out, df, du, db },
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
        for (const t of texs.values()) gl.deleteTexture(t);
        for (const pr of progs.values()) gl.deleteProgram(pr.p);
      }
      ex.blood_free(sf, SF_LEN * 4); ex.blood_free(si, SI_LEN * 4);
      ex.blood_free(ev, EV_LEN * 4); ex.blood_free(out, CMD_LEN * 4);
      ex.blood_free(df, DF_LEN * 4); ex.blood_free(du, DU_LEN * 4);
      ex.blood_free(db, DB_LEN);
    },
  };
}

if (typeof document !== 'undefined') {
  for (const c of document.querySelectorAll('canvas[data-cherry3d][data-wasm]')) {
    mount(c, new URL(c.dataset.wasm, location.href),
      c.dataset.gltf ? new URL(c.dataset.gltf, location.href) : undefined).catch(console.error);
  }
}
