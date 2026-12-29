// Minimal WebGL2 host for `GlBatch`: Blood builds the whole frame in linear
// memory and crosses into JavaScript ONCE per frame. No per-object calls, no
// vertex buffer (corners come from gl_VertexID), nothing else to download.
//
// Shader contract: `u[]` holds the frame uniforms, `t[8]` the textures, and
// instance attributes 0..k-1 are vec4.
export function createBatchHost(canvas, getExports) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false });
  if (!gl) return null;
  const textures = [], bound = [], dec = new TextDecoder();
  let F, U, buffer, count = 0, stride = 0, uniforms, offset = -1, error = '';
  const views = () => {
    const m = getExports().memory.buffer;
    if (buffer !== m) { buffer = m; F = new Float32Array(m); U = new Uint32Array(m); }
  };
  const text = (p, l) => dec.decode(new Uint8Array(getExports().memory.buffer, p >>> 0, l)).trimStart();
  const bind = (unit, t) => {
    if (bound[unit] === t) return;
    bound[unit] = t;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
  };
  return {
    gl,
    error: () => error,
    resize(w, h) { canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h); },
    // Uploads (or replaces) texture `id` straight from a decoded image.
    texture(id, source) {
      const t = textures[id] ??= gl.createTexture();
      bind(0, t);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
      gl.generateMipmap(gl.TEXTURE_2D);
      return t;
    },
    env: {
      gl_batch_program(vp, vl, fp, fl, k) {
        const p = gl.createProgram();
        for (const [type, src] of [[gl.VERTEX_SHADER, text(vp, vl)], [gl.FRAGMENT_SHADER, text(fp, fl)]]) {
          const s = gl.createShader(type);
          gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s);
          if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) error += gl.getShaderInfoLog(s);
          gl.deleteShader(s);
        }
        gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { error += gl.getProgramInfoLog(p); gl.deleteProgram(p); return 0; }
        gl.useProgram(p);
        uniforms = gl.getUniformLocation(p, 'u');
        gl.uniform1iv(gl.getUniformLocation(p, 't'), [0, 1, 2, 3, 4, 5, 6, 7]);
        gl.bindVertexArray(gl.createVertexArray());
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        count = k; stride = k * 16; offset = -1;
        for (let i = 0; i < k; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribDivisor(i, 1); }
        gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        return 1;
      },
      // u: frame uniforms, d: instance floats, r: runs of [first, count, n, id * 8]
      gl_batch_draw(up, ul, dp, dl, rp, rl) {
        views();
        gl.clearColor(F[up >>> 2], F[(up >>> 2) + 1], F[(up >>> 2) + 2], 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        if (!dl) return;
        gl.uniform4fv(uniforms, F, up >>> 2, ul);
        gl.bufferData(gl.ARRAY_BUFFER, F, gl.STREAM_DRAW, dp >>> 2, dl);
        for (let r = rp >>> 2, end = r + rl; r < end; r += 11) {
          for (let i = 0; i < U[r + 2]; i++) bind(i, textures[U[r + 3 + i]] ?? null);
          const o = U[r] * stride;
          if (o !== offset) {
            offset = o;
            for (let i = 0; i < count; i++) gl.vertexAttribPointer(i, 4, gl.FLOAT, false, stride, o + i * 16);
          }
          gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, U[r + 1]);
        }
      },
    },
  };
}
