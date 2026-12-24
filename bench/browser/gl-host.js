// WebGL2 host for blood.3d.
//
// Implements every `gl_*` import the wasm module declares, one function per
// call, with no logic of its own: the decisions live in Blood, this file only
// talks to the driver. Handles are integer ids into flat arrays.

export function createGlHost(canvas, getExports) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: true });
  if (!gl) return null;

  const sessions = [];
  const progs = [];
  // Blood owns the identity: every create call carries the id it assigned
  // (`PipelineKey`, `GpuResources`). The host only stores and looks up by that
  // id, so there is no content hashing and no recompile heuristic here.
  const programCache = new Map();
  const bufferCache = new Map();
  const textureCache = new Map();
  const depthTargets = new Map();
  const textures = [];
  // Per-frame parameters stashed once at load time, so the frame loop only
  // issues a draw. This is the host-side cache of the decoded scene.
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
void main() {
    mat4 model = mat4(m_col0, m_col1, m_col2, m_col3);
    v_normal = mat3(model) * normal;
    gl_Position = view_proj * model * vec4(position, 1.0);
}`;
  const VERT_PER_NODE = `#version 300 es
layout(location = 0) in vec3 position;
layout(location = 1) in vec3 normal;
uniform mat4 view_proj;
uniform mat4 model;
out vec3 v_normal;
void main() {
    v_normal = mat3(model) * normal;
    gl_Position = view_proj * model * vec4(position, 1.0);
}`;
  const VERT_NO_MAT3 = `#version 300 es
layout(location = 0) in vec3 position;
layout(location = 1) in vec3 normal;
layout(location = 2) in vec4 m_col0;
layout(location = 3) in vec4 m_col1;
layout(location = 4) in vec4 m_col2;
layout(location = 5) in vec4 m_col3;
uniform mat4 view_proj;
out vec3 v_normal;
void main() {
    mat4 model = mat4(m_col0, m_col1, m_col2, m_col3);
    // No mat3(model): the corpus is translation-only, so the normal is unchanged.
    v_normal = normal;
    gl_Position = view_proj * model * vec4(position, 1.0);
}`;
  const FRAG_ALBEDO = `#version 300 es
precision highp float;
in vec3 v_normal;
uniform vec3 base_color;
out vec4 out_color;
void main() {
    // Albedo only: no normalize, no dot, no lighting.
    out_color = vec4(base_color, 1.0);
}`;
  const INSTANCED_FS = `#version 300 es
precision highp float;
in vec3 v_normal;
uniform vec3 base_color;
out vec4 out_color;
void main() {
    vec3 n = normalize(v_normal);
    float ndl = max(dot(n, normalize(vec3(0.25, 0.45, 0.85))), 0.0);
    out_color = vec4(clamp(base_color * (0.12 + ndl), 0.0, 1.0), 1.0);
}`;
  const arrays = [];
  const indices = [];
  const drawCalls = [];

  const view = (ptr, len) => new Uint8Array(memory().buffer, ptr >>> 0, len >>> 0);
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
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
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
      return sessions.length; // id is 1-based; 0 means failure
    },

    gl_resize(session, w, h) {
      canvas.width = w >>> 0;
      canvas.height = h >>> 0;
      gl.viewport(0, 0, canvas.width, canvas.height);
    },

    gl_create_program(session, id, vsPtr, vsLen, fsPtr, fsLen) {
      const dec = new TextDecoder();
      const hit = programCache.get(id >>> 0);
      if (hit) { progs.push(hit); return progs.length; }
      const vsSrc = dec.decode(view(vsPtr, vsLen)).trimStart();
      const fsSrc = dec.decode(view(fsPtr, fsLen)).trimStart();
      const vs = compile(gl.VERTEX_SHADER, vsSrc);
      const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
      const p = gl.createProgram();
      gl.attachShader(p, vs);
      gl.attachShader(p, fs);
      gl.bindAttribLocation(p, 0, 'position');
      gl.bindAttribLocation(p, 1, 'normal');
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
        throw new Error('link: ' + gl.getProgramInfoLog(p));
      }
      progs.push(p);
      programCache.set(id >>> 0, p);
      return progs.length;
    },

    gl_create_array_buffer(session, id, ptr, len) {
      const hit = bufferCache.get('a' + (id >>> 0));
      if (hit) { arrays.push(hit); return arrays.length; }
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, view(ptr, len), gl.STATIC_DRAW);
      arrays.push(b);
      bufferCache.set('a' + (id >>> 0), b);
      return arrays.length;
    },

    gl_create_index_buffer(session, id, ptr, len) {
      const hit = bufferCache.get('i' + (id >>> 0));
      if (hit) { indices.push(hit); return indices.length; }
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, view(ptr, len), gl.STATIC_DRAW);
      indices.push(b);
      bufferCache.set('i' + (id >>> 0), b);
      return indices.length;
    },

    gl_set_mat4(session, prog, namePtr, nameLen, ptr) {
      const p = progs[(prog >>> 0) - 1];
      gl.useProgram(p);
      const loc = gl.getUniformLocation(p, new TextDecoder().decode(view(namePtr, nameLen)));
      gl.uniformMatrix4fv(loc, false, viewF32(ptr, 64));
    },

    gl_set_vec3(session, prog, namePtr, nameLen, ptr) {
      const p = progs[(prog >>> 0) - 1];
      gl.useProgram(p);
      const loc = gl.getUniformLocation(p, new TextDecoder().decode(view(namePtr, nameLen)));
      gl.uniform3fv(loc, viewF32(ptr, 12));
    },

    gl_set_vec4(session, prog, namePtr, nameLen, ptr) {
      const p = progs[(prog >>> 0) - 1];
      gl.useProgram(p);
      const loc = gl.getUniformLocation(p, new TextDecoder().decode(view(namePtr, nameLen)));
      gl.uniform4fv(loc, viewF32(ptr, 16));
    },

    gl_set_float(session, prog, namePtr, nameLen, v) {
      const p = progs[(prog >>> 0) - 1];
      gl.useProgram(p);
      const loc = gl.getUniformLocation(p, new TextDecoder().decode(view(namePtr, nameLen)));
      gl.uniform1f(loc, v);
    },

    gl_begin_frame(session, r, g, b, a) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(r, g, b, a);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      drawCalls[(session >>> 0) - 1] = 0;
    },

    gl_end_frame(session) {
      gl.finish();
      // Force the pipeline to complete: without a readback the driver can defer
      // every command past the clock and the number would be a lie.
      const px = new Uint8Array(4);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    },

    gl_bind_draw(session, prog, array, index, indexType, stride) {
      const p = progs[(prog >>> 0) - 1];
      gl.useProgram(p);
      gl.bindBuffer(gl.ARRAY_BUFFER, arrays[(array >>> 0) - 1]);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride >>> 0, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride >>> 0, 12);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices[(index >>> 0) - 1]);
    },

    gl_draw_elements(session, count, offsetBytes) {
      gl.drawElements(gl.TRIANGLES, count >>> 0, gl.UNSIGNED_INT, offsetBytes >>> 0);
      drawCalls[(session >>> 0) - 1]++;
    },

    gl_create_instance_buffer(session, id, ptr, len) {
      const hit = bufferCache.get('n' + (id >>> 0));
      if (hit) { arrays.push(hit); return arrays.length; }
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, view(ptr, len), gl.STATIC_DRAW);
      // The instance stream is the last entry pushed, and bind_instanced takes
      // it by id, so it is also cached under its own key.
      arrays.push(b);
      bufferCache.set('n' + (id >>> 0), b);
      return arrays.length;
    },

    gl_bind_instanced(session, prog, array, index, instances, indexType, stride) {
      const p = progs[(prog >>> 0) - 1];
      gl.useProgram(p);
      gl.bindBuffer(gl.ARRAY_BUFFER, arrays[(array >>> 0) - 1]);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride >>> 0, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride >>> 0, 12);
      gl.bindBuffer(gl.ARRAY_BUFFER, arrays[(instances >>> 0) - 1]);
      for (let i = 0; i < 4; i++) {
        gl.enableVertexAttribArray(2 + i);
        gl.vertexAttribPointer(2 + i, 4, gl.FLOAT, false, 64, i * 16);
        gl.vertexAttribDivisor(2 + i, 1);
      }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices[(index >>> 0) - 1]);
    },

    gl_draw_elements_instanced(session, count, offsetBytes, instances) {
      gl.drawElementsInstanced(gl.TRIANGLES, count >>> 0, gl.UNSIGNED_INT,
        offsetBytes >>> 0, instances >>> 0);
      drawCalls[(session >>> 0) - 1]++;
    },

    gl_set_vec2(session, prog, namePtr, nameLen, ptr) {
      const p = progs[(prog >>> 0) - 1];
      gl.useProgram(p);
      const loc = gl.getUniformLocation(p, new TextDecoder().decode(view(namePtr, nameLen)));
      gl.uniform2fv(loc, viewF32(ptr, 8));
    },

    gl_create_texture(session, id, w, h, ptr, len) {
      const key = 't' + (id >>> 0);
      if (textureCache.has(key)) return 1; // JS objects cannot cross into wasm
      const t = gl.createTexture();
      textures[0] = t;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w >>> 0, h >>> 0, 0,
        gl.RGBA, gl.UNSIGNED_BYTE, view(ptr, len));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
      textureCache.set(key, t);
      return 1;
    },

    gl_bind_texture(session, prog, namePtr, nameLen, texture, unit) {
      const p = progs[(prog >>> 0) - 1];
      gl.useProgram(p);
      const loc = gl.getUniformLocation(p, new TextDecoder().decode(view(namePtr, nameLen)));
      gl.activeTexture(gl.TEXTURE0 + (unit >>> 0));
      gl.bindTexture(gl.TEXTURE_2D, textures[0]);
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
      return 1;
    },

    gl_begin_depth_pass(session, target) {
      const t = depthTargets.get('d' + (target >>> 0));
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
      gl.viewport(0, 0, t.size, t.size);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
    },

    gl_end_depth_pass(session, target) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
    },

    gl_bind_depth_texture(session, prog, namePtr, nameLen, target) {
      const p = progs[(prog >>> 0) - 1];
      const t = depthTargets.get('d' + (target >>> 0));
      gl.useProgram(p);
      const loc = gl.getUniformLocation(p, new TextDecoder().decode(view(namePtr, nameLen)));
      gl.activeTexture(gl.TEXTURE0 + 1);
      gl.bindTexture(gl.TEXTURE_2D, t.tex);
      gl.uniform1i(loc, 1);
    },

    // A `[f32]` argument arrives as (ptr, len): both halves are in the signature.
    gl_stash_instanced(session, count, vpPtr, vpLen, colorPtr, colorLen, vbuf, ibuf, instbuf, instPtr, instLen, indexCount) {
      stashes.push({
        prog: null,
        vp: new Float32Array(viewF32(vpPtr, vpLen * 4)),
        color: new Float32Array(viewF32(colorPtr, colorLen * 4)),
        vbuf: arrays[(vbuf >>> 0) - 1],
        texture: null,
        ibuf: indices[(ibuf >>> 0) - 1],
        instbuf: arrays[(instbuf >>> 0) - 1],
        // The instance stream is read back once so the per-node path can set a
        // `model` uniform per draw without touching wasm again.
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
      // Bind before every attribute: a lost binding is exactly the bug that
      // produced a 0.1 ms frame with zero pixels.
      gl.bindBuffer(gl.ARRAY_BUFFER, s.vbuf);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, s.vbuf);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 32, 12);
      gl.bindBuffer(gl.ARRAY_BUFFER, s.vbuf);
      gl.enableVertexAttribArray(7);
      gl.vertexAttribPointer(7, 2, gl.FLOAT, false, 32, 24);
      gl.bindBuffer(gl.ARRAY_BUFFER, s.instbuf);
      for (let i = 0; i < 4; i++) {
        gl.enableVertexAttribArray(2 + i);
        gl.vertexAttribPointer(2 + i, 4, gl.FLOAT, false, 64, i * 16);
        gl.vertexAttribDivisor(2 + i, 1);
      }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, s.ibuf);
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

    /// Times `frames` frames of one shader variant on a stashed batch and
    /// returns the median in ms. Variant 0 is the shipping shader, 1 is
    /// albedo-only and 2 skips `mat3(model)`.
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
        gl.bindBuffer(gl.ARRAY_BUFFER, s.vbuf);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, s.vbuf);
        gl.enableVertexAttribArray(1);
        gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
        gl.bindBuffer(gl.ARRAY_BUFFER, s.instbuf);
        for (let i = 0; i < 4; i++) {
          gl.enableVertexAttribArray(2 + i);
          gl.vertexAttribPointer(2 + i, 4, gl.FLOAT, false, 64, i * 16);
          gl.vertexAttribDivisor(2 + i, 1);
        }
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, s.ibuf);
        // Variant 3 measures the fixed cost of the frame: clear, finish and
        // readback, with no draw at all.
        if (v === 4) {
          // One draw per node with a `model` uniform, no instanced attributes.
          gl.disableVertexAttribArray(2); gl.disableVertexAttribArray(3);
          gl.disableVertexAttribArray(4); gl.disableVertexAttribArray(5);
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

    /// Attaches an RGBA texture (already decoded by the browser) to a stash.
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

    gl_destroy_session(session) {
      for (const p of progs) gl.deleteProgram(p);
      for (const b of arrays) gl.deleteBuffer(b);
      for (const b of indices) gl.deleteBuffer(b);
      progs.length = 0; arrays.length = 0; indices.length = 0;
    },
  };
}
