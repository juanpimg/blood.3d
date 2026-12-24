// El Coloso de Cristal — WebGL2 / WebAudio / multitouch host for Blood 0.0.19.
// Implements every `gl_*` import declared by `blood3d.host.web.gl.Gl` with the
// exact ABI (slices are `(ptr, len)` into the module's linear memory).
// No libraries, no external assets, no Math.random / performance.now in logic.

const STATE_FLOATS = 2048;
const FIXED_DT = 1 / 60;
const GL_IDS = {
  vbo: 1, ibo: 2, shadow: 3, baseTex: 4,
  floor: 10, enemies: 11, player: 12, boss: 13,
  legs: 14, particles: 15, glow: 16, ring: 17,
  shadowProg: 10, litProg: 11, glowProg: 12, postProg: 20,
};
const CLEAR = [10 / 255, 13 / 255, 23 / 255, 1];

const canvas = document.getElementById('c');
const errorBox = document.getElementById('error');
const errors = [];
const fail = (msg) => {
  errors.push(String(msg));
  if (errorBox) {
    errorBox.textContent = String(msg);
    errorBox.classList.add('show');
  }
};

// ---------------------------------------------------------------------------
// GLSL: one instanced vertex layout (pos 0, normal 1, uv 2, mat4 3..6,
// per-instance tint 7) shared by shadow / lit / glow, plus a fullscreen post.
// ---------------------------------------------------------------------------
const VS_INSTANCED = `#version 300 es
layout(location = 0) in vec3 position;
layout(location = 1) in vec3 normal;
layout(location = 2) in vec2 uv;
layout(location = 3) in vec4 m_col0;
layout(location = 4) in vec4 m_col1;
layout(location = 5) in vec4 m_col2;
layout(location = 6) in vec4 m_col3;
layout(location = 7) in vec4 inst_color;
uniform mat4 view_proj;
uniform mat4 light_view_proj;
out vec3 v_pos;
out vec3 v_normal;
out vec2 v_uv;
out vec4 v_inst_color;
out vec4 v_shadow;
void main() {
  mat4 model = mat4(m_col0, m_col1, m_col2, m_col3);
  vec4 wp = model * vec4(position, 1.0);
  v_pos = wp.xyz;
  // mat3(model) = R * S (rotación ortonormal * escala diagonal);
  // inversa-transpuesta = R * S^-1 = mat3(model) * S^-2.
  mat3 m3 = mat3(model);
  vec3 inv_s = vec3(
    1.0 / max(length(m3[0]), 1e-6),
    1.0 / max(length(m3[1]), 1e-6),
    1.0 / max(length(m3[2]), 1e-6));
  v_normal = m3 * (normal * (inv_s * inv_s));
  v_uv = uv;
  v_inst_color = inst_color;
  v_shadow = light_view_proj * wp;
  gl_Position = view_proj * wp;
}`;

const FS_SHADOW = `#version 300 es
precision highp float;
out vec4 out_color;
void main() {
  float d = gl_FragCoord.z;
  vec4 enc = vec4(1.0, 255.0, 65025.0, 16581375.0) * d;
  enc = fract(enc);
  enc -= enc.yzww * vec4(1.0 / 255.0, 1.0 / 255.0, 1.0 / 255.0, 0.0);
  out_color = enc;
}`;

const FS_LIT = `#version 300 es
precision highp float;
in vec3 v_pos;
in vec3 v_normal;
in vec2 v_uv;
in vec4 v_inst_color;
in vec4 v_shadow;
uniform sampler2D base_map;
uniform sampler2D shadow_map;
uniform vec3 base_color;
uniform vec3 light_dir;
uniform vec3 cam_pos;
uniform vec3 fog_color;
uniform float fog_density;
uniform vec3 rim_color;
uniform float time;
uniform float uv_scale;
out vec4 out_color;
float unpack_depth(vec4 c) {
  return dot(c, vec4(1.0, 1.0 / 255.0, 1.0 / 65025.0, 1.0 / 16581375.0));
}
float shadow_at(vec2 uv, float z) {
  return unpack_depth(texture(shadow_map, uv)) < z ? 0.0 : 1.0;
}
float pcf_shadow(vec4 sc) {
  vec3 p = sc.xyz / sc.w * 0.5 + 0.5;
  if (p.z > 1.0 || p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0) return 1.0;
  float bias = 0.004;
  float z = p.z - bias;
  vec2 t = 1.5 / vec2(textureSize(shadow_map, 0));
  float s = 0.0;
  s += shadow_at(p.xy + vec2(-t.x, -t.y), z);
  s += shadow_at(p.xy + vec2( t.x, -t.y), z);
  s += shadow_at(p.xy + vec2(-t.x,  t.y), z);
  s += shadow_at(p.xy + vec2( t.x,  t.y), z);
  return s * 0.25;
}
void main() {
  vec3 n = normalize(v_normal);
  vec3 l = normalize(light_dir);
  vec3 v = normalize(cam_pos - v_pos);
  float ndl = max(dot(n, l), 0.0);
  float sh = pcf_shadow(v_shadow);
  float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);
  float spec = pow(max(dot(n, normalize(l + v)), 0.0), 40.0) * 0.5;
  vec3 tex = texture(base_map, v_uv * uv_scale).rgb;
  vec3 albedo = base_color * v_inst_color.rgb * (0.62 + 0.38 * tex);
  vec3 col = albedo * (vec3(0.18, 0.24, 0.36) + vec3(1.10, 1.00, 0.86) * ndl * (0.22 + 0.78 * sh));
  float ndl2 = max(dot(n, normalize(vec3(-0.55, 0.35, -0.60))), 0.0);
  col += albedo * vec3(0.95, 0.42, 0.22) * ndl2 * 0.30;
  col += vec3(0.55, 0.85, 1.0) * spec * sh * 0.65;
  col += rim_color * fres * (0.25 + 0.75 * sh) * (0.22 + 0.78 * v_inst_color.a) * 0.55;
  float dist = length(cam_pos - v_pos);
  float fog = 1.0 - exp(-fog_density * fog_density * dist * dist);
  col = mix(col, fog_color, clamp(fog, 0.0, 0.72));
  out_color = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

const FS_GLOW = `#version 300 es
precision highp float;
in vec3 v_pos;
in vec3 v_normal;
in vec2 v_uv;
in vec4 v_inst_color;
in vec4 v_shadow;
uniform vec3 base_color;
uniform vec3 cam_pos;
out vec4 out_color;
void main() {
  vec3 n = normalize(v_normal);
  vec3 v = normalize(cam_pos - v_pos);
  float fres = pow(1.0 - max(dot(n, v), 0.0), 2.0);
  float pulse = 0.85 + 0.15 * sin(v_uv.x * 12.0 + v_uv.y * 8.0);
  vec3 c = base_color * v_inst_color.rgb * (0.55 + 0.65 * fres) * pulse * v_inst_color.a;
  out_color = vec4(max(c, vec3(0.0)), 1.0);
}`;

const VS_POST = `#version 300 es
layout(location = 0) in vec2 a_pos;
layout(location = 1) in vec2 a_uv;
out vec2 v_uv;
void main() {
  v_uv = a_uv;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const FS_POST = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D scene_map;
uniform float hit_flash;
uniform float shake;
uniform float time;
uniform float uv_scale;
out vec4 out_color;
float grain_hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}
void main() {
  vec2 uv = v_uv;
  vec2 c = uv - 0.5;
  float r = length(c);
  uv += c * (shake * 0.03 * sin(time * 37.0 + r * 18.0));
  vec2 ca = c * (0.0025 + 0.007 * hit_flash);
  vec3 col;
  col.r = texture(scene_map, clamp(uv + ca, 0.001, 0.999)).r;
  col.g = texture(scene_map, clamp(uv, 0.001, 0.999)).g;
  col.b = texture(scene_map, clamp(uv - ca, 0.001, 0.999)).b;
  col *= 1.0 - smoothstep(0.32, 0.85, r) * 0.62;
  col = mix(col, vec3(1.0, 0.18, 0.12), clamp(hit_flash, 0.0, 0.62));
  col += (grain_hash(floor(uv * 640.0) + floor(time * 60.0)) - 0.5) * 0.03;
  col = pow(clamp(col, 0.0, 1.0), vec3(0.92));
  out_color = vec4(col, 1.0);
}`;

const SHADER_BY_ID = {
  [GL_IDS.shadowProg]: [VS_INSTANCED, FS_SHADOW],
  [GL_IDS.litProg]: [VS_INSTANCED, FS_LIT],
  [GL_IDS.glowProg]: [VS_INSTANCED, FS_GLOW],
  [GL_IDS.postProg]: [VS_POST, FS_POST],
};

function createGlHost(gl) {
  const decoder = new TextDecoder();
  const progs = new Map();
  const buffers = new Map();
  const textures = new Map();
  const depthTargets = new Map();
  const vaos = new Map();
  const uniforms = new Map();
  const boundTextures = new Map();
  let memory = null;
  let alloc = null;
  let currentProg = 0;
  let frameDraws = 0;
  let colorTarget = null;
  let postVao = null;
  let shadowState = null;
  let lastLitPixels = 0;

  const viewU8 = (ptr, len) => new Uint8Array(memory.buffer, ptr >>> 0, len >>> 0);
  const viewF32 = (ptr, len) => new Float32Array(memory.buffer, ptr >>> 0, (len >>> 0) / 4);
  const nameOf = (ptr, len) => decoder.decode(viewU8(ptr, len));

  function compile(type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      throw new Error('shader: ' + gl.getShaderInfoLog(sh));
    }
    return sh;
  }
  function link(vsSrc, fsSrc) {
    const vs = compile(gl.VERTEX_SHADER, vsSrc);
    const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
    const p = gl.createProgram();
    gl.attachShader(p, vs); gl.attachShader(p, fs);
    gl.linkProgram(p);
    gl.deleteShader(vs); gl.deleteShader(fs);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      throw new Error('link: ' + gl.getProgramInfoLog(p));
    }
    return p;
  }
  function program(id) {
    const key = id >>> 0;
    let p = progs.get(key);
    if (!p) {
      const pair = SHADER_BY_ID[key];
      if (!pair) throw new Error('unknown program id ' + key);
      p = link(pair[0], pair[1]);
      progs.set(key, p);
    }
    return p;
  }
  function applyUniform(prog, name, apply) {
    let table = uniforms.get(prog);
    if (!table) { table = new Map(); uniforms.set(prog, table); }
    table.set(name, apply);
    if (currentProg === prog) apply(program(prog));
  }
  function useProgram(id) {
    const key = id >>> 0;
    const p = program(key);
    currentProg = key;
    gl.useProgram(p);
    const table = uniforms.get(key);
    if (table) for (const apply of table.values()) apply(p);
    const texs = boundTextures.get(key);
    if (texs) for (const bind of texs.values()) bind(p);
    return p;
  }
  function bindTextureUniform(progId, name, texture, unit) {
    const key = progId >>> 0;
    let table = boundTextures.get(key);
    if (!table) { table = new Map(); boundTextures.set(key, table); }
    table.set(name, (p) => {
      gl.activeTexture(gl.TEXTURE0 + (unit >>> 0));
      gl.bindTexture(gl.TEXTURE_2D, texture);
      const loc = gl.getUniformLocation(p, name);
      if (loc !== null) gl.uniform1i(loc, unit >>> 0);
    });
    if (currentProg === key) table.get(name)(program(key));
  }
  function buffer(id, target, bytes) {
    const key = id >>> 0;
    let rec = buffers.get(key);
    if (!rec) {
      rec = { id: key, buf: gl.createBuffer() };
      buffers.set(key, rec);
    }
    gl.bindVertexArray(null);
    gl.bindBuffer(target, rec.buf);
    gl.bufferData(target, bytes, gl.DYNAMIC_DRAW);
    return rec.buf;
  }
  function bindLayout(vbuf, ibuf, instbuf, stride) {
    const key = `${vbuf ? vbuf.id : 0}:${ibuf ? ibuf.id : 0}:${instbuf ? instbuf.id : 0}:${stride >>> 0}`;
    let vao = vaos.get(key);
    if (!vao) {
      vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbuf.buf);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
      gl.vertexAttribDivisor(0, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
      gl.vertexAttribDivisor(1, 0);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 2, gl.FLOAT, false, stride, 24);
      gl.vertexAttribDivisor(2, 0);
      if (instbuf) {
        gl.bindBuffer(gl.ARRAY_BUFFER, instbuf.buf);
        for (let i = 0; i < 4; i++) {
          gl.enableVertexAttribArray(3 + i);
          gl.vertexAttribPointer(3 + i, 4, gl.FLOAT, false, 80, i * 16);
          gl.vertexAttribDivisor(3 + i, 1);
        }
        gl.enableVertexAttribArray(7);
        gl.vertexAttribPointer(7, 4, gl.FLOAT, false, 80, 64);
        gl.vertexAttribDivisor(7, 1);
      } else {
        for (let i = 3; i <= 7; i++) {
          gl.disableVertexAttribArray(i);
          gl.vertexAttribDivisor(i, 0);
        }
      }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibuf.buf);
      gl.bindVertexArray(null);
      vaos.set(key, vao);
    }
    gl.bindVertexArray(vao);
  }
  const bufOf = (id) => buffers.get(id >>> 0);

  function ensureColorTarget() {
    const w = canvas.width >>> 0;
    const h = canvas.height >>> 0;
    if (colorTarget && colorTarget.w === w && colorTarget.h === h) return colorTarget;
    if (colorTarget) {
      gl.deleteFramebuffer(colorTarget.fbo);
      gl.deleteTexture(colorTarget.tex);
      gl.deleteRenderbuffer(colorTarget.depth);
    }
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const depth = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      fail('WebGL2 color framebuffer incomplete');
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    colorTarget = { fbo, tex, depth, w, h };
    return colorTarget;
  }

  const imports = {
    gl_create_session(width, height) {
      canvas.width = Math.max(1, width >>> 0);
      canvas.height = Math.max(1, height >>> 0);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.clearColor(...CLEAR);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      return 1;
    },
    gl_resize(session, width, height) {
      canvas.width = Math.max(1, width >>> 0);
      canvas.height = Math.max(1, height >>> 0);
      ensureColorTarget();
    },
    gl_create_program(session, id, vsPtr, vsLen, fsPtr, fsLen) {
      try {
        // Blood passes placeholder GLSL strings; the 4 pipeline programs are
        // owned by this host (10 shadow, 11 lit, 12 glow, 20 post).
        void viewU8(vsPtr, vsLen); void viewU8(fsPtr, fsLen);
        return program(id) ? (id >>> 0) : 0;
      } catch (e) { fail(e); return 0; }
    },
    gl_create_array_buffer(session, id, ptr, len) {
      buffer(id, gl.ARRAY_BUFFER, viewU8(ptr, len));
      return id >>> 0;
    },
    gl_create_index_buffer(session, id, ptr, len) {
      buffer(id, gl.ELEMENT_ARRAY_BUFFER, viewU8(ptr, len));
      return id >>> 0;
    },
    gl_create_instance_buffer(session, id, ptr, len) {
      buffer(id, gl.ARRAY_BUFFER, viewU8(ptr, len));
      return id >>> 0;
    },
    gl_set_mat4(session, prog, namePtr, nameLen, ptr) {
      const name = nameOf(namePtr, nameLen);
      const data = new Float32Array(viewF32(ptr, 64));
      applyUniform(prog >>> 0, name, (p) => {
        const loc = gl.getUniformLocation(p, name);
        if (loc !== null) gl.uniformMatrix4fv(loc, false, data);
      });
    },
    gl_set_vec3(session, prog, namePtr, nameLen, ptr) {
      const name = nameOf(namePtr, nameLen);
      const data = new Float32Array(viewF32(ptr, 12));
      applyUniform(prog >>> 0, name, (p) => {
        const loc = gl.getUniformLocation(p, name);
        if (loc !== null) gl.uniform3fv(loc, data);
      });
    },
    gl_set_vec2(session, prog, namePtr, nameLen, ptr) {
      const name = nameOf(namePtr, nameLen);
      const data = new Float32Array(viewF32(ptr, 8));
      applyUniform(prog >>> 0, name, (p) => {
        const loc = gl.getUniformLocation(p, name);
        if (loc !== null) gl.uniform2fv(loc, data);
      });
    },
    gl_set_vec4(session, prog, namePtr, nameLen, ptr) {
      const name = nameOf(namePtr, nameLen);
      const data = new Float32Array(viewF32(ptr, 16));
      applyUniform(prog >>> 0, name, (p) => {
        const loc = gl.getUniformLocation(p, name);
        if (loc !== null) gl.uniform4fv(loc, data);
      });
    },
    gl_set_float(session, prog, namePtr, nameLen, v) {
      const name = nameOf(namePtr, nameLen);
      const value = +v;
      applyUniform(prog >>> 0, name, (p) => {
        const loc = gl.getUniformLocation(p, name);
        if (loc !== null) gl.uniform1f(loc, value);
      });
    },
    gl_create_texture(session, id, w, h, ptr, len) {
      const key = id >>> 0;
      let t = textures.get(key);
      if (!t) {
        t = gl.createTexture();
        textures.set(key, t);
      }
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w >>> 0, h >>> 0, 0,
        gl.RGBA, gl.UNSIGNED_BYTE, viewU8(ptr, len));
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
      return key;
    },
    gl_bind_texture(session, prog, namePtr, nameLen, texture, unit) {
      bindTextureUniform(prog >>> 0, nameOf(namePtr, nameLen),
        textures.get(texture >>> 0) || null, unit >>> 0);
    },
    gl_create_depth_target(session, id, size) {
      const key = id >>> 0;
      if (depthTargets.has(key)) return key;
      const smallScreen = Math.min(window.screen ? window.screen.width : 9999,
        window.screen ? window.screen.height : 9999) < 500;
      const s = (window.devicePixelRatio > 1.5 && smallScreen)
        ? 512 : Math.min(1024, size >>> 0);
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, s, s, 0,
        gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const depth = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, s, s);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
      const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (!ok) { fail('WebGL2 shadow framebuffer incomplete'); return 0; }
      depthTargets.set(key, { fbo, tex, depth, size: s });
      return key;
    },
    gl_begin_depth_pass(session, target) {
      const t = depthTargets.get(target >>> 0);
      if (!t) return;
      frameDraws = 0;
      shadowState = {
        depthMask: gl.getParameter(gl.DEPTH_WRITEMASK),
        colorMask: gl.getParameter(gl.COLOR_WRITEMASK),
        cullFace: gl.getParameter(gl.CULL_FACE_MODE),
      };
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
      gl.viewport(0, 0, t.size, t.size);
      gl.colorMask(true, true, true, true);
      gl.depthMask(true);
      gl.clearColor(1.0, 0.0, 0.0, 0.0);
      gl.clearDepth(1.0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.disable(gl.BLEND);
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.FRONT);
    },
    gl_end_depth_pass(session, target) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindVertexArray(null);
      if (shadowState) {
        gl.colorMask(...shadowState.colorMask);
        gl.depthMask(shadowState.depthMask);
        gl.cullFace(shadowState.cullFace);
        shadowState = null;
      }
    },
    gl_bind_depth_texture(session, prog, namePtr, nameLen, target) {
      const t = depthTargets.get(target >>> 0);
      if (t) bindTextureUniform(prog >>> 0, nameOf(namePtr, nameLen), t.tex, 1);
    },
    gl_begin_frame(session, r, g, b, a) {
      const ct = ensureColorTarget();
      gl.bindFramebuffer(gl.FRAMEBUFFER, ct.fbo);
      gl.viewport(0, 0, ct.w, ct.h);
      gl.clearColor(r, g, b, a);
      gl.clearDepth(1.0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
    },
    gl_bind_draw(session, prog, array, index, indexType, stride) {
      useProgram(prog);
      bindLayout(bufOf(array), bufOf(index), null, stride >>> 0);
    },
    gl_bind_instanced(session, prog, array, index, instances, indexType, stride) {
      useProgram(prog);
      if ((prog >>> 0) === GL_IDS.glowProg) {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
        gl.depthMask(false);
      } else {
        gl.disable(gl.BLEND);
        gl.depthMask(true);
      }
      bindLayout(bufOf(array), bufOf(index), bufOf(instances), stride >>> 0);
    },
    gl_draw_elements(session, count, offset) {
      gl.drawElements(gl.TRIANGLES, count >>> 0, gl.UNSIGNED_INT, offset >>> 0);
      frameDraws++;
    },
    gl_draw_elements_instanced(session, count, offset, instances) {
      if ((instances >>> 0) === 0) return;
      gl.drawElementsInstanced(gl.TRIANGLES, count >>> 0, gl.UNSIGNED_INT,
        offset >>> 0, instances >>> 0);
      frameDraws++;
    },
    gl_stash_instanced(session, count, vpPtr, vpLen, colorPtr, colorLen,
      vbuf, ibuf, instbuf, instPtr, instLen, indexCount) {
      void count; void vpPtr; void vpLen; void colorPtr; void colorLen;
      void vbuf; void ibuf; void instbuf; void instPtr; void instLen; void indexCount;
      return 0;
    },
    gl_draw_stashed(session, stash) { void session; void stash; return 0; },
    gl_end_frame(session) {
      void session;
      // Post pass: fullscreen triangle to the default framebuffer.
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      gl.disable(gl.CULL_FACE);
      useProgram(GL_IDS.postProg);
      const ct = ensureColorTarget();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, ct.tex);
      const loc = gl.getUniformLocation(program(GL_IDS.postProg), 'scene_map');
      if (loc !== null) gl.uniform1i(loc, 0);
      if (!postVao) {
        postVao = gl.createVertexArray();
        gl.bindVertexArray(postVao);
        const buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        const quad = new Float32Array([
          -1, -1, 0, 0,  1, -1, 1, 0,  1, 1, 1, 1,
          -1, -1, 0, 0,  1, 1, 1, 1,  -1, 1, 0, 1,
        ]);
        gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0);
        gl.enableVertexAttribArray(1);
        gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 16, 8);
        gl.bindVertexArray(null);
      }
      gl.bindVertexArray(postVao);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      frameDraws++;
      gl.bindVertexArray(null);
    },
    gl_draw_calls(session) { void session; return frameDraws | 0; },
    gl_read_pixels(session) {
      void session;
      const w = canvas.width >>> 0, h = canvas.height >>> 0;
      const n = w * h * 4;
      if (!alloc || !memory || n === 0) return 0;
      const ptr = alloc(n, 4) >>> 0;
      if (!ptr || ptr + n > memory.buffer.byteLength) return 0;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE,
        new Uint8Array(memory.buffer, ptr, n));
      return ptr;
    },
    gl_destroy_session(session) {
      void session;
      if (colorTarget) {
        gl.deleteFramebuffer(colorTarget.fbo);
        gl.deleteTexture(colorTarget.tex);
        gl.deleteRenderbuffer(colorTarget.depth);
        colorTarget = null;
      }
      for (const v of vaos.values()) gl.deleteVertexArray(v);
      vaos.clear();
      for (const p of progs.values()) gl.deleteProgram(p);
      progs.clear();
      for (const b of buffers.values()) gl.deleteBuffer(b.buf);
      buffers.clear();
      for (const t of textures.values()) gl.deleteTexture(t);
      textures.clear();
      for (const d of depthTargets.values()) {
        gl.deleteFramebuffer(d.fbo); gl.deleteTexture(d.tex); gl.deleteRenderbuffer(d.depth);
      }
      depthTargets.clear();
      uniforms.clear(); boundTextures.clear();
      if (postVao) gl.deleteVertexArray(postVao);
      postVao = null;
      currentProg = 0;
    },
    gl_map_resource(session, kind, id) {
      void session;
      const k = kind >>> 0, i = id >>> 0;
      if (k === 0) return progs.has(i) ? i : 0;
      if (k >= 1 && k <= 3) return buffers.has(i) ? i : 0;
      if (k === 4) return textures.has(i) ? i : 0;
      if (k === 5) return depthTargets.has(i) ? i : 0;
      return 0;
    },
  };
  // Auxiliar del smoke: cuenta píxeles iluminados en la región central,
  // descartando la viñeta y el grano del post-proceso (un frame vacío da 0).
  function litPixels() {
    const w = canvas.width >>> 0, h = canvas.height >>> 0;
    if (!w || !h) return 0;
    const px = new Uint8Array(w * h * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const x0 = Math.floor(w * 0.25), x1 = Math.ceil(w * 0.75);
    const y0 = Math.floor(h * 0.25), y1 = Math.ceil(h * 0.75);
    let lit = 0;
    for (let y = y0; y < y1; y += 2) {
      for (let x = x0; x < x1; x += 2) {
        const i = (y * w + x) * 4;
        if (px[i] + px[i + 1] + px[i + 2] > 150) lit++;
      }
    }
    lastLitPixels = lit;
    return lit;
  }

  return {
    imports,
    setMemory(m) { memory = m; },
    setExports(exports) { alloc = exports && exports.blood_alloc ? exports.blood_alloc : null; },
    drawCalls() { return frameDraws | 0; },
    draw_calls() { return frameDraws | 0; },
    glError() { return gl.getError(); },
    litPixels,
    ids: GL_IDS,
    get lastLitPixels() { return lastLitPixels; },
  };
}

// ---------------------------------------------------------------------------
// Synthesized WebAudio: no files, tolerant of a blocked AudioContext.
// ---------------------------------------------------------------------------
function createAudio() {
  let ctx = null;
  let master = null;
  let noiseBuf = null;
  let muted = false;
  function unlock() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); return; }
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.22;
      master.connect(ctx.destination);
      const n = Math.floor(ctx.sampleRate * 0.3);
      noiseBuf = ctx.createBuffer(1, n, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      let seed = 0x1234567;
      for (let i = 0; i < n; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
        d[i] = ((seed >>> 8) / 8388608.0) - 1;
      }
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    } catch (e) { ctx = null; }
  }
  function tone(freq, endFreq, dur, wave, vol, delay = 0) {
    if (!ctx || muted) return;
    try {
      const t0 = ctx.currentTime + delay;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = wave;
      o.frequency.setValueAtTime(freq, t0);
      o.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol, t0 + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(master);
      o.start(t0); o.stop(t0 + dur + 0.01);
    } catch (_) {}
  }
  function noise(dur, vol, freq, delay = 0) {
    if (!ctx || muted || !noiseBuf) return;
    try {
      const t0 = ctx.currentTime + delay;
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      const flt = ctx.createBiquadFilter();
      flt.type = 'bandpass'; flt.frequency.value = freq; flt.Q.value = 1.2;
      const g = ctx.createGain();
      g.gain.setValueAtTime(vol, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(flt); flt.connect(g); g.connect(master);
      src.start(t0); src.stop(t0 + dur + 0.01);
    } catch (_) {}
  }
  function play(name) {
    if (!ctx || muted) return;
    switch (name) {
      case 'shoot': tone(620, 240, 0.07, 'triangle', 0.16); break;
      case 'impact': noise(0.10, 0.22, 1100); tone(180, 70, 0.12, 'square', 0.10); break;
      case 'dash': tone(220, 980, 0.13, 'sine', 0.18); noise(0.08, 0.12, 2400); break;
      case 'crystal': tone(880, 1320, 0.11, 'sine', 0.16); tone(1320, 1760, 0.12, 'sine', 0.10, 0.06); break;
      case 'boss_hit': tone(110, 42, 0.24, 'sawtooth', 0.22); noise(0.16, 0.20, 500); break;
      case 'phase': tone(220, 660, 0.42, 'sawtooth', 0.14); tone(330, 990, 0.42, 'triangle', 0.12, 0.04); break;
      case 'pulse': tone(160, 1200, 0.32, 'sawtooth', 0.20); noise(0.18, 0.14, 1800); break;
      case 'wave': tone(440, 660, 0.18, 'sine', 0.14); tone(660, 880, 0.18, 'sine', 0.10, 0.10); break;
      case 'victory':
        [523, 659, 784, 1047].forEach((f, i) => tone(f, f * 1.01, 0.28, 'triangle', 0.17, i * 0.12));
        break;
      case 'defeat':
        [392, 330, 262, 196].forEach((f, i) => tone(f, f * 0.96, 0.32, 'sawtooth', 0.13, i * 0.14));
        break;
      default: break;
    }
  }
  return {
    unlock, play,
    get muted() { return muted; },
    set muted(v) { muted = !!v; },
  };
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
const gl = canvas ? canvas.getContext('webgl2', {
  antialias: false, alpha: false, depth: true, preserveDrawingBuffer: true,
}) : null;

if (!gl) {
  fail('WebGL2 no disponible: abre la página en Safari 15+ o Chrome móvil.');
} else {
  const host = createGlHost(gl);
  const audio = createAudio();
  const runtime = { state: null, e: null, host, audio, errors, frames: 0, screenshot: null, gltfClips: 0 };

  try {
    const res = await fetch('./web-colossus.wasm');
    const { instance } = await WebAssembly.instantiate(await res.arrayBuffer(), {
      env: host.imports,
    });
    host.setMemory(instance.exports.memory);
    const e = instance.exports;
    host.setExports(e);
    if (e.__wasm_call_ctors) e.__wasm_call_ctors();
    // Reserve the state inside the wasm heap once, then rebuild the JS view
    // whenever memory.grow detaches the previous ArrayBuffer (ABI rule 3).
    const session = host.imports.gl_create_session(canvas.width, canvas.height);
    e.blood3d_colossus_init(session, canvas.width, canvas.height);
    // Load the skinned glTF corpus through the real Blood loader in wasm.
    try {
      const glb = new Uint8Array(await (await fetch('./skinned.glb')).arrayBuffer());
      const ptr = e.blood_alloc ? (e.blood_alloc(glb.length, 4) >>> 0) : 0;
      if (ptr) new Uint8Array(e.memory.buffer, ptr, glb.length).set(glb);
      runtime.gltfInfo = { ptr, len: glb.length, magic: Array.from(new Uint8Array(e.memory.buffer, ptr, 4)), hasExport: !!e.blood3d_colossus_load_gltf };
      runtime.gltfClips = ptr ? e.blood3d_colossus_load_gltf(ptr, glb.length) : 0;
    } catch (err) { runtime.gltfClips = 0; runtime.gltfError = String(err); }
    const statePtr = e.blood_alloc ? (e.blood_alloc(STATE_FLOATS * 4, 4) >>> 0) : 4096;
    const stateView = () => new Float32Array(e.memory.buffer, statePtr, STATE_FLOATS);
    let state = stateView();
    runtime.e = e;
    e.blood3d_colossus_reset(state.byteOffset, STATE_FLOATS);

    const resize = () => {
      const vv = window.visualViewport;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cw = Math.max(1, Math.round((vv ? vv.width : canvas.clientWidth) * dpr));
      const ch = Math.max(1, Math.round((vv ? vv.height : canvas.clientHeight) * dpr));
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw; canvas.height = ch;
      }
      host.imports.gl_resize(1, cw, ch);
      e.blood3d_colossus_init(1, cw, ch);
    };
    resize();
    window.addEventListener('resize', resize);
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', resize);
      window.visualViewport.addEventListener('scroll', resize);
    }
    // --- Touch: multipointer by pointerId ----------------------------------
    const active = new Map();
    let joyX = 0, joyY = 0, aimNx = 0, aimNy = 0, fire = 0;
    const joyVisual = document.getElementById('joy');
    const joyKnob = document.getElementById('joy-knob');
    const edges = { dash: 0, special: 0, pause: 0 };

    function refreshPointers() {
      let jx = 0, jy = 0, ax = 0, ay = 0, f = 0, n = 0;
      const rect = canvas.getBoundingClientRect();
      const mid = rect.left + rect.width * 0.5;
      for (const p of active.values()) {
        n++;
        if (p.side === 'joy') {
          const dx = p.x - p.startX;
          const dy = p.y - p.startY;
          const radius = Math.max(36, rect.width * 0.14);
          jx = Math.max(-1, Math.min(1, dx / radius));
          jy = Math.max(-1, Math.min(1, -dy / radius));
          if (joyVisual) {
            joyVisual.style.left = (p.startX - rect.left) + 'px';
            joyVisual.style.top = (p.startY - rect.top) + 'px';
            joyVisual.classList.add('active');
          }
          if (joyKnob) {
            joyKnob.style.transform = `translate(${jx * radius * 0.55}px, ${-jy * radius * 0.55}px)`;
          }
        } else {
          ax = Math.max(-1, Math.min(1, ((p.x - rect.left) / rect.width) * 2 - 1));
          ay = Math.max(-1, Math.min(1, -(((p.y - rect.top) / rect.height) * 2 - 1)));
          f = 1;
        }
      }
      if (![...active.values()].some((p) => p.side === 'joy')) {
        jx = 0; jy = 0;
        if (joyVisual) joyVisual.classList.remove('active');
        if (joyKnob) joyKnob.style.transform = 'translate(0px, 0px)';
      }
      joyX = jx; joyY = jy; aimNx = ax; aimNy = ay; fire = f;
      // La sim usa forward=(sin yaw, cos yaw), right=(cos yaw, -sin yaw),
      // mientras que la cámara mirando +z tiene screen-right=-x: se espeja
      // joyX y aimNx para que pantalla, joystick y mira coincidan.
      state[38] = -joyX; state[39] = joyY;
      state[40] = -aimNx; state[41] = aimNy;
      state[42] = fire;
      state[45] = n;
    }

    function startGame() {
      audio.unlock();
      const intro = document.getElementById('intro');
      if (intro) intro.classList.add('hidden');
      const hint = document.querySelector('.hint');
      if (hint) hint.classList.add('hidden');
      if (state[8] < 0.5) state[8] = 1;
      if (navigator.userActivation && navigator.userActivation.hasBeenActive &&
          document.fullscreenEnabled && !document.fullscreenElement &&
          window.matchMedia && window.matchMedia('(display-mode: browser)').matches) {
        document.documentElement.requestFullscreen?.().catch(() => {});
      }
    }

    canvas.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      audio.unlock();
      const rect = canvas.getBoundingClientRect();
      try { canvas.setPointerCapture(ev.pointerId); } catch (_) {}
      active.set(ev.pointerId, {
        side: ev.clientX < rect.left + rect.width * 0.5 ? 'joy' : 'aim',
        startX: ev.clientX, startY: ev.clientY,
        x: ev.clientX, y: ev.clientY,
      });
      startGame();
      refreshPointers();
    }, { passive: false });
    canvas.addEventListener('pointermove', (ev) => {
      const p = active.get(ev.pointerId);
      if (!p) return;
      ev.preventDefault();
      p.x = ev.clientX; p.y = ev.clientY;
      refreshPointers();
    }, { passive: false });
    const releasePointer = (ev) => {
      if (!active.has(ev.pointerId)) return;
      active.delete(ev.pointerId);
      if (!active.size) {
        joyX = 0; joyY = 0; fire = 0; aimNx = 0; aimNy = 0;
      }
      refreshPointers();
    };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      canvas.addEventListener(type, releasePointer);
    }

    const bindBtn = (id, field) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('pointerdown', (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        try { el.setPointerCapture(ev.pointerId); } catch (_) {}
        audio.unlock(); startGame();
        edges[field] = 1;
        el.classList.add('pressed');
      }, { passive: false });
      const up = () => el.classList.remove('pressed');
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        el.addEventListener(type, up);
      }
    };
    bindBtn('dash', 'dash');
    bindBtn('pulse', 'special');

    const enter = document.getElementById('enter');
    if (enter) enter.addEventListener('click', () => { startGame(); audio.play('wave'); });
    const pauseBtn = document.getElementById('pause');
    if (pauseBtn) pauseBtn.addEventListener('click', () => {
      audio.unlock(); edges.pause = 1;
    });
    const muteBtn = document.getElementById('mute');
    if (muteBtn) muteBtn.addEventListener('click', () => {
      audio.unlock();
      audio.muted = !audio.muted;
      state[46] = audio.muted ? 1 : 0;
      muteBtn.textContent = audio.muted ? '🔇' : '🔊';
      muteBtn.classList.toggle('muted', audio.muted);
    });
    const resume = document.getElementById('resume');
    if (resume) resume.addEventListener('click', () => { audio.unlock(); edges.pause = 1; });
    const doRestart = () => {
      audio.unlock();
      e.blood3d_colossus_reset(state.byteOffset, STATE_FLOATS);
      state[8] = 1;
      startGame();
    };
    for (const id of ['restart', 'restart-v']) {
      const btn = document.getElementById(id);
      if (btn) btn.addEventListener('click', doRestart);
    }

    // --- HUD ----------------------------------------------------------------
    const hud = {};
    for (const id of ['hp', 'energy', 'wave', 'score', 'crystals', 'combo',
      'boss-hp', 'boss-phase', 'boss-bar', 'boss-hud', 'dash-cd', 'pulse-cd',
      'gameover', 'victory', 'pause-overlay', 'final-score', 'final-score-v']) {
      hud[id] = document.getElementById(id);
    }
    function updateHud() {
      const set = (el, v) => { if (el) el.textContent = String(v); };
      set(hud.hp, Math.max(0, Math.round(state[3])));
      set(hud.energy, Math.round(state[4]));
      set(hud.wave, Math.round(state[7]));
      set(hud.score, Math.round(state[9]));
      set(hud.crystals, Math.round(state[10]));
      set(hud.combo, Math.round(state[5]));
      const bhp = state[22], bmax = state[23];
      if (hud['boss-bar']) {
        const pct = bmax > 0 ? Math.max(0, Math.min(100, (bhp / bmax) * 100)) : 0;
        hud['boss-bar'].style.width = pct + '%';
      }
      if (hud['boss-hud']) hud['boss-hud'].classList.toggle('show', bhp > 0.5 && state[24] >= 0.5 && state[8] === 1);
      set(hud['boss-phase'], state[24] > 0 ? 'FASE ' + Math.round(state[24]) : '');
      if (hud['dash-cd']) hud['dash-cd'].style.height =
        (Math.max(0, Math.min(1, state[13])) * 100) + '%';
      if (hud['pulse-cd']) hud['pulse-cd'].style.height =
        (Math.max(0, Math.min(1, state[14])) * 100) + '%';
      const phase = Math.round(state[8]);
      if (hud.gameover) hud.gameover.classList.toggle('show', phase === 3);
      if (hud.victory) hud.victory.classList.toggle('show', phase === 4);
      if (hud['pause-overlay']) hud['pause-overlay'].classList.toggle('show', phase === 2);
      const summary = `Puntuación ${Math.round(state[9])} · Oleada ${Math.round(state[7])} · ${Math.round(state[31])} bajas`;
      if (hud['final-score']) hud['final-score'].textContent = summary;
      if (hud['final-score-v']) hud['final-score-v'].textContent = summary;
    }

    // --- Event-driven synth audio ------------------------------------------
    const prev = {
      fireCd: 0, kills: 0, crystals: 0, bossHp: 0, bossPhase: 0,
      wave: 1, phase: 0, hitFlash: 0, dash: 0, combo: 0,
    };
    function audioEvents(stepsRan) {
      // FIRE_CD se reinicia a 0.14 s en cada disparo real de la simulación.
      if (state[21] > prev.fireCd + 0.05) audio.play('shoot');
      if (state[31] > prev.kills) audio.play('impact');
      if (state[10] > prev.crystals) audio.play('crystal');
      if (state[22] < prev.bossHp - 0.5) audio.play('boss_hit');
      if (state[24] > prev.bossPhase) audio.play('phase');
      if (state[7] > prev.wave) audio.play('wave');
      if (state[29] > prev.hitFlash + 0.15) audio.play('impact');
      if (stepsRan && edges.dash) audio.play('dash');
      if (stepsRan && edges.special) audio.play('pulse');
      const ph = Math.round(state[8]);
      if (ph !== prev.phase) {
        if (ph === 4) audio.play('victory');
        if (ph === 3) audio.play('defeat');
      }
      prev.fireCd = state[21];
      prev.kills = state[31]; prev.crystals = state[10];
      prev.bossHp = state[22]; prev.bossPhase = state[24];
      prev.wave = state[7]; prev.hitFlash = state[29]; prev.phase = ph;
    }

    // --- Fixed-timestep loop ------------------------------------------------
    let last = performance.now();
    let acc = 0;
    const loop = (now) => {
      acc += Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      state = stateView();
      refreshPointers();
      state[43] = edges.dash;
      state[44] = edges.special;
      state[47] = edges.pause;
      state[46] = audio.muted ? 1 : 0;
      let steps = 0;
      while (acc >= FIXED_DT && steps < 4) {
        e.blood3d_colossus_step(state.byteOffset, STATE_FLOATS, FIXED_DT);
        state = stateView();
        acc -= FIXED_DT;
        steps++;
        if (edges.dash || edges.special || edges.pause) {
          state[43] = 0; state[44] = 0; state[47] = 0;
        }
      }
      e.blood3d_colossus_draw(state.byteOffset, STATE_FLOATS, session,
        canvas.width, canvas.height);
      state = stateView();
      audioEvents(steps > 0);
      // Conserva los edges hasta que un `blood3d_colossus_step` los consuma:
      // a 120 Hz varios frames pueden correr con steps == 0.
      if (steps > 0) {
        edges.dash = 0; edges.special = 0; edges.pause = 0;
      }
      updateHud();
      runtime.frames++;
      requestAnimationFrame(loop);
    };

    runtime.screenshot = () => {
      try { return canvas.toDataURL('image/png'); } catch (_) { return ''; }
    };
    window.__colossus = {
      get state() { return state; },
      e, host, errors, gltfClips: runtime.gltfClips, gltfInfo: runtime.gltfInfo || null, gltfError: runtime.gltfError || null,
      get frames() { return runtime.frames; },
      screenshot: runtime.screenshot,
    };
    requestAnimationFrame(loop);
  } catch (err) {
    fail('No se pudo iniciar El Coloso de Cristal: ' + String(err));
    window.__colossus = { state: null, e: null, host, errors, frames: 0, screenshot: () => '' };
  }
}
