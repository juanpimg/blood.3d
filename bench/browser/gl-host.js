export function createGlHost(canvas, getExports) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: true });
  if (!gl) return null;
  const sessions = [];
  const progs = [];
  const programCache = new Map();
  const bufferCache = new Map();
  const textureCache = new Map();
  const textureByHandle = new Map();
  const depthTargets = new Map();
  const textures = [];
  const stashes = [];
  const variantProgs = [null, null, null];
  let instancedProg = null;
  const instancedProgram = () => instancedProg;
  const INSTANCED_VS = `#version 300 es
layout(location = 0) in vec3 position;
layout(location = 1) in vec3 normal;
layout(location = 7) in vec2 uv;
layout(location = 2) in vec4 m_col0;
layout(location = 3) in vec4 m_col1;
layout(location = 4) in vec4 m_col2;
layout(location = 5) in vec4 m_col3;
uniform mat4 view_proj;
out vec3 v_normal;
out vec2 v_uv;
void main() {
    mat4 model = mat4(m_col0, m_col1, m_col2, m_col3);
    v_normal = mat3(model) * normal;
    v_uv = uv;
    gl_Position = view_proj * model * vec4(position, 1.0);
}`;
  const VERT_PER_NODE = `#version 300 es
layout(location = 0) in vec3 position;
layout(location = 1) in vec3 normal;
layout(location = 7) in vec2 uv;
uniform mat4 view_proj;
uniform mat4 model;
out vec3 v_normal;
out vec2 v_uv;
void main() {
    v_normal = mat3(model) * normal;
    v_uv = uv;
    gl_Position = view_proj * model * vec4(position, 1.0);
}`;
  const VERT_NO_MAT3 = `#version 300 es
layout(location = 0) in vec3 position;
layout(location = 1) in vec3 normal;
layout(location = 7) in vec2 uv;
layout(location = 2) in vec4 m_col0;
layout(location = 3) in vec4 m_col1;
layout(location = 4) in vec4 m_col2;
layout(location = 5) in vec4 m_col3;
uniform mat4 view_proj;
out vec3 v_normal;
out vec2 v_uv;
void main() {
    mat4 model = mat4(m_col0, m_col1, m_col2, m_col3);
    v_normal = normal;
    v_uv = uv;
    gl_Position = view_proj * model * vec4(position, 1.0);
}`;
  const FRAG_ALBEDO = `#version 300 es
precision highp float;
in vec3 v_normal;
in vec2 v_uv;
uniform vec3 base_color;
out vec4 out_color;
void main() {
    out_color = vec4(base_color, 1.0);
}`;
  const INSTANCED_FS = `#version 300 es
precision highp float;
in vec3 v_normal;
in vec2 v_uv;
uniform vec3 base_color;
uniform sampler2D base_map;
uniform int use_map;
out vec4 out_color;
void main() {
    vec3 n = normalize(v_normal);
    float ndl = max(dot(n, normalize(vec3(0.25, 0.45, 0.85))), 0.0);
    vec3 albedo = (use_map == 1) ? texture(base_map, v_uv).rgb : vec3(1.0);
    out_color = vec4(clamp(base_color * albedo * (0.12 + ndl), 0.0, 1.0), 1.0);
}`;
  const arrays = [];
  const indices = [];
  const drawCalls = [];
  // Explicit Blood (0-based logical id) -> JS (1-based handle) maps, per kind.
  // `GpuCommand` tapes carry logical ids from Blood's GpuResources, so nothing
  // may index `progs[id - 1]` with an unmapped id of 0.
  const resourceMaps = {
    program: new Map(),
    array: new Map(),
    index: new Map(),
    instance: new Map(),
    texture: new Map(),
    depth: new Map(),
  };
  const mapKinds = ['program', 'array', 'index', 'instance', 'texture', 'depth'];
  // One VAO per attribute layout: vertexAttribDivisor is VAO state, so an
  // instanced draw can never leak divisor=1 into a following non-instanced draw.
  const vaoCache = new Map();
  const bufIds = new WeakMap();
  let nextBufId = 1;
  const bufKey = (b) => {
    if (!b) return 0;
    if (!bufIds.has(b)) bufIds.set(b, nextBufId++);
    return bufIds.get(b);
  };
  let depthState = null;
  const view = (ptr, len) => new Uint8Array(memory().buffer, ptr >>> 0, len >>> 0);
  const decoder = new TextDecoder();
  const locCache = new Map();
  const uniformLoc = (prog, ptr, len) => {
    const name = decoder.decode(view(ptr, len));
    let m = locCache.get(prog);
    if (!m) { m = new Map(); locCache.set(prog, m); }
    if (!m.has(name)) m.set(name, gl.getUniformLocation(prog, name));
    return m.get(name);
  };
  const viewF32 = (ptr, len) => new Float32Array(memory().buffer, ptr >>> 0, (len >>> 0) / 4);
  let mem = null;
  const memory = () => mem;
  function compile(type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      throw new Error('shader: ' + gl.getShaderInfoLog(sh));
    }
    return sh;
  }
  const compileProgram = (vsSrc, fsSrc) => {
    const vs = compile(gl.VERTEX_SHADER, vsSrc);
    const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
    const p = gl.createProgram();
    gl.attachShader(p, vs); gl.attachShader(p, fs);
    gl.bindAttribLocation(p, 0, 'position');
    gl.bindAttribLocation(p, 1, 'normal');
    gl.bindAttribLocation(p, 2, 'm_col0');
    gl.bindAttribLocation(p, 3, 'm_col1');
    gl.bindAttribLocation(p, 4, 'm_col2');
    gl.bindAttribLocation(p, 5, 'm_col3');
    gl.linkProgram(p);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  };
  // Caches one VAO per (vertex, index, instance, stride) layout. Divisors and
  // attribute enables live in the VAO, never in shared global state.
  const bindLayout = (vbuf, ibuf, instbuf, stride) => {
    const key = `${bufKey(vbuf)}:${bufKey(ibuf)}:${bufKey(instbuf)}:${stride >>> 0}`;
    let vao = vaoCache.get(key);
    if (!vao) {
      vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbuf);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
      gl.vertexAttribDivisor(0, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
      gl.vertexAttribDivisor(1, 0);
      if (stride >= 32) {
        gl.enableVertexAttribArray(7);
        gl.vertexAttribPointer(7, 2, gl.FLOAT, false, stride, 24);
        gl.vertexAttribDivisor(7, 0);
      } else {
        gl.disableVertexAttribArray(7);
      }
      if (instbuf) gl.bindBuffer(gl.ARRAY_BUFFER, instbuf);
      for (let i = 2; i <= 5; i++) {
        if (instbuf) {
          gl.enableVertexAttribArray(i);
          gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 64, (i - 2) * 16);
          gl.vertexAttribDivisor(i, 1);
        } else {
          gl.disableVertexAttribArray(i);
          gl.vertexAttribDivisor(i, 0);
        }
      }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibuf);
      gl.bindVertexArray(null);
      vaoCache.set(key, vao);
    }
    gl.bindVertexArray(vao);
  };
  return {
    setMemory(m) { mem = m; },
    gl_create_session(w, h) {
      canvas.width = w >>> 0;
      canvas.height = h >>> 0;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      drawCalls.push(0);
      sessions.push(true);
      return sessions.length;
    },
    gl_resize(session, w, h) {
      canvas.width = w >>> 0;
      canvas.height = h >>> 0;
      gl.viewport(0, 0, canvas.width, canvas.height);
    },
    gl_create_program(session, id, vsPtr, vsLen, fsPtr, fsLen) {
      const logical = id >>> 0;
      const dec = new TextDecoder();
      const hit = programCache.get(logical);
      const p = hit || (() => {
        const vsSrc = dec.decode(view(vsPtr, vsLen)).trimStart();
        const fsSrc = dec.decode(view(fsPtr, fsLen)).trimStart();
        const vs = compile(gl.VERTEX_SHADER, vsSrc);
        const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
        const prog = gl.createProgram();
        gl.attachShader(prog, vs);
        gl.attachShader(prog, fs);
        gl.bindAttribLocation(prog, 0, 'position');
        gl.bindAttribLocation(prog, 1, 'normal');
        gl.bindAttribLocation(prog, 2, 'm_col0');
        gl.bindAttribLocation(prog, 3, 'm_col1');
        gl.bindAttribLocation(prog, 4, 'm_col2');
        gl.bindAttribLocation(prog, 5, 'm_col3');
        gl.bindAttribLocation(prog, 7, 'uv');
        gl.linkProgram(prog);
        gl.deleteShader(vs);
        gl.deleteShader(fs);
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
          throw new Error('link: ' + gl.getProgramInfoLog(prog));
        }
        programCache.set(logical, prog);
        return prog;
      })();
      progs.push(p);
      resourceMaps.program.set(logical, progs.length);
      return progs.length;
    },
    gl_create_array_buffer(session, id, ptr, len) {
      const logical = id >>> 0;
      const hit = bufferCache.get('a' + logical);
      const b = hit || (() => {
        gl.bindVertexArray(null);
        const buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, view(ptr, len), gl.STATIC_DRAW);
        bufferCache.set('a' + logical, buf);
        return buf;
      })();
      arrays.push(b);
      resourceMaps.array.set(logical, arrays.length);
      return arrays.length;
    },
    gl_create_index_buffer(session, id, ptr, len) {
      const logical = id >>> 0;
      const hit = bufferCache.get('i' + logical);
      const b = hit || (() => {
        gl.bindVertexArray(null);
        const buf = gl.createBuffer();
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buf);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, view(ptr, len), gl.STATIC_DRAW);
        bufferCache.set('i' + logical, buf);
        return buf;
      })();
      indices.push(b);
      resourceMaps.index.set(logical, indices.length);
      return indices.length;
    },
    gl_set_mat4(session, prog, namePtr, nameLen, ptr) {
      const p = progs[(prog >>> 0) - 1];
      gl.useProgram(p);
      const loc = gl.getUniformLocation(p, decoder.decode(view(namePtr, nameLen)));
      gl.uniformMatrix4fv(loc, false, viewF32(ptr, 64));
    },
    gl_set_vec3(session, prog, namePtr, nameLen, ptr) {
      const p = progs[(prog >>> 0) - 1];
      gl.useProgram(p);
      const loc = gl.getUniformLocation(p, decoder.decode(view(namePtr, nameLen)));
      gl.uniform3fv(loc, viewF32(ptr, 12));
    },
    gl_set_vec4(session, prog, namePtr, nameLen, ptr) {
      const p = progs[(prog >>> 0) - 1];
      gl.useProgram(p);
      const loc = gl.getUniformLocation(p, decoder.decode(view(namePtr, nameLen)));
      gl.uniform4fv(loc, viewF32(ptr, 16));
    },
    gl_set_float(session, prog, namePtr, nameLen, v) {
      const p = progs[(prog >>> 0) - 1];
      gl.useProgram(p);
      const loc = gl.getUniformLocation(p, decoder.decode(view(namePtr, nameLen)));
      gl.uniform1f(loc, v);
    },
    gl_begin_frame(session, r, g, b, a) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(r, g, b, a);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      drawCalls[(session >>> 0) - 1] = 0;
    },
    // One 1-px readback is required: in SwiftShader, gl.finish() alone lets
    // the driver defer the draw and makes frame timings falsely zero.
    gl_end_frame(session) {
      gl.finish();
      const px = new Uint8Array(4);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    },
    gl_bind_draw(session, prog, array, index, indexType, stride) {
      const p = progs[(prog >>> 0) - 1];
      gl.useProgram(p);
      bindLayout(arrays[(array >>> 0) - 1], indices[(index >>> 0) - 1], null, stride >>> 0);
    },
    gl_draw_elements(session, count, offsetBytes) {
      gl.drawElements(gl.TRIANGLES, count >>> 0, gl.UNSIGNED_INT, offsetBytes >>> 0);
      drawCalls[(session >>> 0) - 1]++;
    },
    gl_create_instance_buffer(session, id, ptr, len) {
      const logical = id >>> 0;
      const hit = bufferCache.get('n' + logical);
      const b = hit || (() => {
        gl.bindVertexArray(null);
        const buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, view(ptr, len), gl.STATIC_DRAW);
        bufferCache.set('n' + logical, buf);
        return buf;
      })();
      arrays.push(b);
      resourceMaps.instance.set(logical, arrays.length);
      return arrays.length;
    },
    gl_bind_instanced(session, prog, array, index, instances, indexType, stride) {
      const p = progs[(prog >>> 0) - 1];
      gl.useProgram(p);
      bindLayout(arrays[(array >>> 0) - 1], indices[(index >>> 0) - 1],
        arrays[(instances >>> 0) - 1], stride >>> 0);
    },
    gl_draw_elements_instanced(session, count, offsetBytes, instances) {
      gl.drawElementsInstanced(gl.TRIANGLES, count >>> 0, gl.UNSIGNED_INT,
        offsetBytes >>> 0, instances >>> 0);
      drawCalls[(session >>> 0) - 1]++;
    },
    gl_set_vec2(session, prog, namePtr, nameLen, ptr) {
      const p = progs[(prog >>> 0) - 1];
      gl.useProgram(p);
      const loc = gl.getUniformLocation(p, decoder.decode(view(namePtr, nameLen)));
      gl.uniform2fv(loc, viewF32(ptr, 8));
    },
    gl_create_texture(session, id, w, h, ptr, len) {
      const logical = id >>> 0;
      const key = 't' + logical;
      const mapped = resourceMaps.texture.get(logical);
      if (mapped) return mapped;
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w >>> 0, h >>> 0, 0,
        gl.RGBA, gl.UNSIGNED_BYTE, view(ptr, len));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
      textureCache.set(key, t);
      textures.push(t);
      const handle = textures.length;
      textureByHandle.set(handle, t);
      resourceMaps.texture.set(logical, handle);
      return handle;
    },
    gl_bind_texture(session, prog, namePtr, nameLen, texture, unit) {
      const p = progs[(prog >>> 0) - 1];
      gl.useProgram(p);
      const loc = gl.getUniformLocation(p, decoder.decode(view(namePtr, nameLen)));
      gl.activeTexture(gl.TEXTURE0 + (unit >>> 0));
      gl.bindTexture(gl.TEXTURE_2D,
        textureByHandle.get(texture >>> 0) || textures[(texture >>> 0) - 1]);
      gl.uniform1i(loc, unit >>> 0);
    },
    gl_create_depth_target(session, id, size) {
      const key = 'd' + (id >>> 0);
      if (depthTargets.has(key)) return 1;
      const s = size >>> 0;
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, s, s, 0,
        gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, tex, 0);
      gl.drawBuffers([gl.NONE]);
      gl.readBuffer(gl.NONE);
      const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (!ok) return 0;
      depthTargets.set(key, { fbo, tex, size: s });
      resourceMaps.depth.set(id >>> 0, 1);
      return 1;
    },
    gl_begin_depth_pass(session, target) {
      const t = depthTargets.get('d' + (target >>> 0));
      if (!t) return;
      depthState = {
        depthMask: gl.getParameter(gl.DEPTH_WRITEMASK),
        depthTest: gl.isEnabled(gl.DEPTH_TEST),
        depthFunc: gl.getParameter(gl.DEPTH_FUNC),
        cullEnabled: gl.isEnabled(gl.CULL_FACE),
        cullMode: gl.getParameter(gl.CULL_FACE_MODE),
        blendEnabled: gl.isEnabled(gl.BLEND),
        blendSrc: gl.getParameter(gl.BLEND_SRC_RGB),
        blendDst: gl.getParameter(gl.BLEND_DST_RGB),
        activeTexture: gl.getParameter(gl.ACTIVE_TEXTURE),
        viewport: gl.getParameter(gl.VIEWPORT),
      };
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
      gl.viewport(0, 0, t.size, t.size);
      gl.clearDepth(1.0);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.enable(gl.CULL_FACE);
      gl.activeTexture(gl.TEXTURE0);
    },
    gl_end_depth_pass(session, target) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      if (depthState) {
        const s = depthState;
        depthState = null;
        gl.depthMask(s.depthMask);
        if (s.depthTest) gl.enable(gl.DEPTH_TEST); else gl.disable(gl.DEPTH_TEST);
        gl.depthFunc(s.depthFunc);
        if (s.cullEnabled) gl.enable(gl.CULL_FACE); else gl.disable(gl.CULL_FACE);
        gl.cullFace(s.cullMode);
        if (s.blendEnabled) gl.enable(gl.BLEND); else gl.disable(gl.BLEND);
        gl.blendFunc(s.blendSrc, s.blendDst);
        gl.activeTexture(s.activeTexture);
      }
    },
    gl_bind_depth_texture(session, prog, namePtr, nameLen, target) {
      const p = progs[(prog >>> 0) - 1];
      const t = depthTargets.get('d' + (target >>> 0));
      gl.useProgram(p);
      const loc = gl.getUniformLocation(p, decoder.decode(view(namePtr, nameLen)));
      gl.activeTexture(gl.TEXTURE0 + 1);
      gl.bindTexture(gl.TEXTURE_2D, t.tex);
      gl.uniform1i(loc, 1);
    },
    gl_stash_instanced(session, count, vpPtr, vpLen, colorPtr, colorLen, vbuf, ibuf, instbuf, instPtr, instLen, indexCount) {
      stashes.push({
        prog: null,
        vp: new Float32Array(viewF32(vpPtr, vpLen * 4)),
        color: new Float32Array(viewF32(colorPtr, colorLen * 4)),
        vbuf: arrays[(vbuf >>> 0) - 1],
        texture: null,
        ibuf: indices[(ibuf >>> 0) - 1],
        instbuf: arrays[(instbuf >>> 0) - 1],
        mats: (() => {
          const src = viewF32(instPtr, instLen * 4);
          return new Float32Array(src);
        })(),
        count: count >>> 0,
        indexCount: indexCount >>> 0,
      });
      return stashes.length;
    },
    gl_draw_stashed(session, stash) {
      const s = stashes[(stash >>> 0) - 1];
      if (!instancedProg) instancedProg = compileProgram(INSTANCED_VS, INSTANCED_FS);
      const p = instancedProg;
      gl.useProgram(p);
      gl.uniformMatrix4fv(gl.getUniformLocation(p, 'view_proj'), false, s.vp);
      gl.uniform3fv(gl.getUniformLocation(p, 'base_color'), s.color);
      bindLayout(s.vbuf, s.ibuf, s.instbuf, 32);
      gl.uniform1i(gl.getUniformLocation(p, 'use_map'), s.texture ? 1 : 0);
      if (s.texture) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, s.texture);
        gl.uniform1i(gl.getUniformLocation(p, 'base_map'), 0);
      }
      gl.drawElementsInstanced(gl.TRIANGLES, s.indexCount, gl.UNSIGNED_INT, 0, s.count);
      drawCalls[(session >>> 0) - 1]++;
      return drawCalls[(session >>> 0) - 1] | 0;
    },
    gl_variant_bench(session, stash, variant, frames) {
      const s = stashes[(stash >>> 0) - 1];
      const v = variant >>> 0;
      if (!variantProgs[v]) {
        if (v === 1) variantProgs[v] = compileProgram(INSTANCED_VS, FRAG_ALBEDO);
        else if (v === 2) variantProgs[v] = compileProgram(VERT_NO_MAT3, INSTANCED_FS);
        else if (v === 3) variantProgs[v] = compileProgram(INSTANCED_VS, INSTANCED_FS);
        else if (v === 4) variantProgs[v] = compileProgram(VERT_PER_NODE, INSTANCED_FS);
        else variantProgs[v] = compileProgram(INSTANCED_VS, INSTANCED_FS);
      }
      const p = variantProgs[v];
      const times = [];
      for (let f = 0; f < (frames >>> 0); f++) {
        const t0 = performance.now();
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.clearColor(0.05, 0.06, 0.09, 1.0);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.useProgram(p);
        gl.uniformMatrix4fv(gl.getUniformLocation(p, 'view_proj'), false, s.vp);
        gl.uniform3fv(gl.getUniformLocation(p, 'base_color'), s.color);
        bindLayout(s.vbuf, s.ibuf, v === 4 ? null : s.instbuf, 24);
        if (v === 4) {
          const loc = gl.getUniformLocation(p, 'model');
          for (let k = 0; k < s.count; k++) {
            gl.uniformMatrix4fv(loc, false, s.mats.subarray(k * 16, k * 16 + 16));
            gl.drawElements(gl.TRIANGLES, s.indexCount, gl.UNSIGNED_INT, 0);
          }
        } else if (v !== 3) {
          gl.drawElementsInstanced(gl.TRIANGLES, s.indexCount, gl.UNSIGNED_INT, 0, s.count);
        }
        gl.finish();
        const px = new Uint8Array(4);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        times.push(performance.now() - t0);
      }
      times.sort((a, b) => a - b);
      return times[Math.floor(times.length / 2)];
    },
    gl_count_lit_pixels(session) {
      const n = canvas.width * canvas.height * 4;
      const px = new Uint8Array(n);
      gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, px);
      let lit = 0;
      for (let i = 0; i < px.length; i += 4) {
        if (Math.abs(px[i] - 13) > 6 || Math.abs(px[i + 1] - 15) > 6 || Math.abs(px[i + 2] - 23) > 6) lit++;
      }
      return lit;
    },
    gl_stash_texture(session, stash, width, height, rgba) {
      const s = stashes[(stash >>> 0) - 1];
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width >>> 0, height >>> 0, 0,
        gl.RGBA, gl.UNSIGNED_BYTE, rgba);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
      s.texture = t;
      return 1;
    },
    gl_draw_calls(session) { return drawCalls[(session >>> 0) - 1] | 0; },
    gl_read_pixels(session) {
      const n = canvas.width * canvas.height * 4;
      const ptr = getExports().blood_alloc(n, 4) >>> 0;
      if (!ptr) return 0;
      gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE,
        new Uint8Array(memory().buffer, ptr, n));
      return ptr;
    },
    gl_map_resource(session, kind, id) {
      const name = mapKinds[kind >>> 0];
      return name ? (resourceMaps[name].get(id >>> 0) || 0) >>> 0 : 0;
    },
    gl_destroy_session(session) {
      gl.bindVertexArray(null);
      for (const vao of vaoCache.values()) gl.deleteVertexArray(vao);
      vaoCache.clear();
      for (const p of progs) gl.deleteProgram(p);
      for (const b of arrays) gl.deleteBuffer(b);
      for (const b of indices) gl.deleteBuffer(b);
      for (const t of textures) if (t) gl.deleteTexture(t);
      for (const d of depthTargets.values()) {
        if (d.fbo) gl.deleteFramebuffer(d.fbo);
        if (d.tex) gl.deleteTexture(d.tex);
      }
      progs.length = 0; arrays.length = 0; indices.length = 0; textures.length = 0;
      stashes.length = 0; drawCalls.length = 0;
      programCache.clear(); bufferCache.clear(); textureCache.clear(); depthTargets.clear();
      locCache.clear();
      for (const m of Object.values(resourceMaps)) m.clear();
      textureByHandle.clear();
      depthState = null;
      if (instancedProg) gl.deleteProgram(instancedProg);
      instancedProg = null;
      for (const p of variantProgs) if (p) gl.deleteProgram(p);
      variantProgs.length = 0;
    },
  };
}
