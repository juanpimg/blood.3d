// WebGL2 host for Pulso de Cristal (examples/web-touch).
// Implements exactly the 13 `gl_*` imports declared by the Blood wasm module.
// No three.js, no frameworks, no Math.random / performance.now in game logic.

const STATE_FLOATS = 1024;
const FIXED_DT = 1 / 60;

const canvas = document.getElementById('c');
const errorBox = document.getElementById('error');
const over = document.getElementById('over');
const hud = {
  hp: document.getElementById('hp'),
  wave: document.getElementById('wave'),
  score: document.getElementById('score'),
  crys: document.getElementById('crys'),
  final: document.getElementById('final'),
};

// Simple instanced shader: position + normal + per-instance mat4 (columns 2..5).
const VS = `#version 300 es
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
  v_normal = mat3(model) * normal;
  gl_Position = view_proj * model * vec4(position, 1.0);
}`;
const FS = `#version 300 es
precision highp float;
in vec3 v_normal;
uniform vec3 base_color;
uniform vec3 light_dir;
uniform vec3 light_color;
uniform vec3 ambient;
out vec4 out_color;
void main() {
  vec3 n = normalize(v_normal);
  float ndl = max(dot(n, normalize(light_dir)), 0.0);
  out_color = vec4(clamp(base_color * (ambient + light_color * ndl), 0.0, 1.0), 1.0);
}`;

function createGlHost(gl) {
  const progs = new Map();
  const buffers = new Map();
  const locs = new Map();
  const decoder = new TextDecoder();
  let drawCalls = 0;

  const uniformLoc = (p, ptr, len) => {
    const name = decoder.decode(new Uint8Array(memory.buffer, ptr >>> 0, len >>> 0));
    let m = locs.get(p);
    if (!m) { m = new Map(); locs.set(p, m); }
    if (!m.has(name)) m.set(name, gl.getUniformLocation(p, name));
    return m.get(name);
  };
  const program = (id) => {
    let p = progs.get(id >>> 0);
    if (!p) {
      const vs = gl.createShader(gl.VERTEX_SHADER);
      gl.shaderSource(vs, VS); gl.compileShader(vs);
      const fs = gl.createShader(gl.FRAGMENT_SHADER);
      gl.shaderSource(fs, FS); gl.compileShader(fs);
      p = gl.createProgram();
      gl.attachShader(p, vs); gl.attachShader(p, fs); gl.linkProgram(p);
      gl.deleteShader(vs); gl.deleteShader(fs);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      progs.set(id >>> 0, p);
    }
    return p;
  };
  const buffer = (id, target, bytes) => {
    const key = id >>> 0;
    let b = buffers.get(key);
    if (!b) { b = gl.createBuffer(); buffers.set(key, b); }
    if (target === gl.ELEMENT_ARRAY_BUFFER) gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.bindBuffer(target, b);
    gl.bufferData(target, bytes, gl.STATIC_DRAW);
    return b;
  };

  let memory = null;
  return {
    setMemory(m) { memory = m; },
    drawCalls() { return drawCalls; },
    imports: {
      gl_create_session(width, height) {
        gl.viewport(0, 0, width >>> 0, height >>> 0);
        return 1;
      },
      gl_create_program(session, id) { return program(id) ? (id >>> 0) : 0; },
      gl_create_array_buffer(session, id, ptr, len) {
        buffer(id, gl.ARRAY_BUFFER, new Uint8Array(memory.buffer, ptr >>> 0, len >>> 0));
        return id >>> 0;
      },
      gl_create_index_buffer(session, id, ptr, len) {
        buffer(id, gl.ELEMENT_ARRAY_BUFFER, new Uint8Array(memory.buffer, ptr >>> 0, len >>> 0));
        return id >>> 0;
      },
      gl_create_instance_buffer(session, id, ptr, len) {
        buffer(id, gl.ARRAY_BUFFER, new Uint8Array(memory.buffer, ptr >>> 0, len >>> 0));
        return id >>> 0;
      },
      gl_set_mat4(session, id, namePtr, nameLen, ptr) {
        const p = program(id);
        gl.useProgram(p);
        gl.uniformMatrix4fv(uniformLoc(p, namePtr, nameLen), false,
          new Float32Array(memory.buffer, ptr >>> 0, 16));
      },
      gl_set_vec3(session, id, namePtr, nameLen, ptr) {
        const p = program(id);
        gl.useProgram(p);
        gl.uniform3fv(uniformLoc(p, namePtr, nameLen),
          new Float32Array(memory.buffer, ptr >>> 0, 3));
      },
      gl_begin_frame(session, r, g, b, a) {
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.clearColor(r, g, b, 1.0);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.DEPTH_TEST);
        drawCalls = 0;
      },
      gl_end_frame(session) {
        gl.finish();
        const px = new Uint8Array(4);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      },
      gl_bind_instanced(session, id, vbuf, ibuf, instbuf, indexType, stride) {
        const p = program(id);
        gl.useProgram(p);
        const vb = buffers.get(vbuf >>> 0);
        const ib = buffers.get(ibuf >>> 0);
        const inst = buffers.get(instbuf >>> 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, vb);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
        gl.vertexAttribDivisor(0, 0);
        gl.enableVertexAttribArray(1);
        gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
        gl.vertexAttribDivisor(1, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, inst);
        for (let i = 0; i < 4; i++) {
          gl.enableVertexAttribArray(2 + i);
          gl.vertexAttribPointer(2 + i, 4, gl.FLOAT, false, 64, i * 16);
          gl.vertexAttribDivisor(2 + i, 1);
        }
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
      },
      gl_draw_elements_instanced(session, count, offset, instances) {
        gl.drawElementsInstanced(gl.TRIANGLES, count >>> 0, gl.UNSIGNED_INT,
          offset >>> 0, instances >>> 0);
        drawCalls++;
      },
    },
  };
}

const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: true });
if (!gl) {
  errorBox.classList.add('show');
} else {
  const host = createGlHost(gl);
  const res = await fetch('./web-touch.wasm');
  const { instance } = await WebAssembly.instantiate(await res.arrayBuffer(), { env: host.imports });
  host.setMemory(instance.exports.memory);
  const e = instance.exports;
  if (e.__wasm_call_ctors) e.__wasm_call_ctors();

  const state = new Float32Array(e.memory.buffer, 1024, STATE_FLOATS);
  e.blood3d_touch_reset(state.byteOffset, STATE_FLOATS);
  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.floor(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.floor(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    e.blood3d_touch_init(1, w, h);
  };
  resize();
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', resize);

  const pointer = { active: false, id: null };
  const setPointer = (ev, down) => {
    const rect = canvas.getBoundingClientRect();
    const nx = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -(((ev.clientY - rect.top) / rect.height) * 2 - 1);
    state[0] = Math.max(-1, Math.min(1, nx));
    state[1] = Math.max(-1, Math.min(1, ny));
    state[2] = down ? 1 : 0;
    pointer.active = down;
    if (down) {
      pointer.id = ev.pointerId;
      try { canvas.setPointerCapture(ev.pointerId); } catch (_) {}
    } else if (pointer.id === ev.pointerId) {
      pointer.id = null;
    }
  };
  canvas.addEventListener('pointerdown', (ev) => { ev.preventDefault(); setPointer(ev, true); });
  canvas.addEventListener('pointermove', (ev) => {
    if (pointer.active && (pointer.id === null || pointer.id === ev.pointerId)) setPointer(ev, true);
  });
  const release = (ev) => setPointer(ev, false);
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('lostpointercapture', release);

  const hudUpdate = () => {
    hud.hp.textContent = String(Math.max(0, Math.round(state[6])));
    hud.wave.textContent = String(Math.round(state[8]));
    hud.score.textContent = String(Math.round(state[7]));
    hud.crys.textContent = String(Math.round(state[13]));
    const done = state[12] > 0.5;
    over.classList.toggle('show', done);
    if (done) hud.final.textContent = `Puntuación ${Math.round(state[7])} · Oleada ${Math.round(state[8])}`;
  };
  document.getElementById('restart').addEventListener('click', () => {
    e.blood3d_touch_reset(state.byteOffset, STATE_FLOATS);
    over.classList.remove('show');
  });

  let last = performance.now();
  let acc = 0;
  let frames = 0;
  const loop = (now) => {
    acc += Math.min(0.1, (now - last) / 1000);
    last = now;
    let steps = 0;
    while (acc >= FIXED_DT && steps < 4) {
      e.blood3d_touch_step(state.byteOffset, STATE_FLOATS, FIXED_DT);
      acc -= FIXED_DT;
      steps++;
    }
    e.blood3d_touch_draw(state.byteOffset, STATE_FLOATS, 1, canvas.width, canvas.height);
    hudUpdate();
    frames++;
    requestAnimationFrame(loop);
  };
  window.__touchGame = { instance, state, host, e, frames: () => frames };
  requestAnimationFrame(loop);
}
