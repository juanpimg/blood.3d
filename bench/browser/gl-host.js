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
      const vsSrc = dec.decode(view(vsPtr, vsLen));
      const fsSrc = dec.decode(view(fsPtr, fsLen));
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
