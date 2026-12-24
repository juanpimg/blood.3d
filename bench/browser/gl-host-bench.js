// Diagnostic and benchmark helpers for bench/browser/gl-host.js. Kept in a
// separate module so the production WebGL2 glue stays under B-JS-GLUE.
import { createGlHost, IV, FA, VM, IF, VP } from './gl-host.js';

export function attachBenchHelpers(host) {
  const B = host.bench();
  const { gl, canvas, S, cp, su, bindL, V, fail, loc, use, px4, getExports } = B;
  host.gl_variant_bench = (x, id, vr, nf) => {
    const s = S(x); if (!s) return 0;
    const st = s.sts[(id >>> 0) - 1]; if (!st) return 0;
    const v = vr >>> 0;
    if (!s.vprogs[v]) {
      try { s.vprogs[v] = v === 1 ? cp(IV, FA) : v === 2 ? cp(VM, IF) : v === 4 ? cp(VP, IF) : cp(IV, IF) }
      catch (e) { return fail(s, 'variant: ' + e.message) }
    }
    const p = s.vprogs[v], ts = [];
    for (let f = 0; f < (nf >>> 0); f++) {
      const t0 = performance.now();
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0.05, 0.06, 0.09, 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      use(s, p); su(s, p, st);
      bindL(s, st.vbuf, st.ibuf, v === 4 ? null : st.instbuf, 24);
      if (v === 4) {
        const l = loc(s, p, 'model');
        for (let k = 0; k < st.count; k++) {
          gl.uniformMatrix4fv(l, false, st.mats.subarray(k * 16, k * 16 + 16));
          gl.drawElements(gl.TRIANGLES, st.indexCount, gl.UNSIGNED_INT, 0);
        }
      } else if (v !== 3) gl.drawElementsInstanced(gl.TRIANGLES, st.indexCount, gl.UNSIGNED_INT, 0, st.count);
      gl.finish();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px4);
      ts.push(performance.now() - t0);
    }
    ts.sort((a, b) => a - b);
    return ts[Math.floor(ts.length / 2)];
  };
  host.gl_count_lit_pixels = () => {
    const px = new Uint8Array(canvas.width * canvas.height * 4);
    gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, px);
    let n = 0;
    for (let i = 0; i < px.length; i += 4)
      if (Math.abs(px[i] - 13) > 6 || Math.abs(px[i + 1] - 15) > 6 || Math.abs(px[i + 2] - 23) > 6) n++;
    return n;
  };
  host.gl_read_pixels = () => {
    const n = canvas.width * canvas.height * 4, p = getExports().blood_alloc(n, 4) >>> 0;
    if (!p) return 0;
    gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE,
      new Uint8Array(B.mem.buffer, p, n));
    return p;
  };
  return host;
}

export function glHostAudit() {
  const c = document.createElement('canvas'), m = new ArrayBuffer(0x20000), enc = new TextEncoder();
  c.width = c.height = 64;
  const h = createGlHost(c, () => ({ blood_alloc: () => 0 }));
  if (!h) return { ok: false, reason: 'no webgl2' };
  const gl = c.getContext('webgl2');
  h.setMemory({ buffer: m });
  let z = 0x1000;
  const put = b => { const p = z; z += b.length + 16; new Uint8Array(m, p, b.length).set(b); return [p, b.length] };
  const S = s => put(enc.encode(s)), k = {};
  const s = h.gl_create_session(64, 64), [vp, vl] = put(enc.encode(IV)), [fp, fl] = put(enc.encode(IF));
  const pg = (a, b, d, e) => h.gl_create_program(s, a, b, d, e);
  let p = pg(0, vp, vl, fp, fl);
  k.prog = p > 0; k.cache = pg(0, vp, vl, fp, fl) === p;
  const [bp, bl] = S('#version 999 es\nthis is not glsl');
  k.bad = pg(7, bp, bl, fp, fl) === 0 && h.gl_last_error(s).length > 0;
  const a = h.gl_create_depth_target(s, 1, 64), b = h.gl_create_depth_target(s, 2, 64);
  k.depth = a > 0 && b > 0 && a !== b;
  k.map = h.gl_map_resource(s, 5, 1) === a && h.gl_map_resource(s, 5, 2) === b;
  gl.clearDepth(.4); gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE, gl.ONE, gl.ZERO);
  gl.blendEquationSeparate(gl.FUNC_ADD, gl.FUNC_SUBTRACT);
  gl.activeTexture(gl.TEXTURE2);
  h.gl_begin_depth_pass(s, a); h.gl_end_depth_pass(s, a);
  k.state = gl.getParameter(gl.DEPTH_CLEAR_VALUE) === .4
    && gl.getParameter(gl.BLEND_SRC_ALPHA) === gl.ONE
    && gl.getParameter(gl.BLEND_DST_ALPHA) === gl.ZERO
    && gl.getParameter(gl.BLEND_EQUATION_ALPHA) === gl.FUNC_SUBTRACT
    && gl.getParameter(gl.ACTIVE_TEXTURE) === gl.TEXTURE2;
  gl.disable(gl.BLEND); gl.clearDepth(1);
  h.gl_begin_frame(s, 0, 0, 0, 1);
  h.gl_draw_elements(s, 6, 0); h.gl_draw_elements(s, 6, 0);
  k.draws = h.gl_draw_calls(s) === 2;
  const f32 = a => new Uint8Array(new Float32Array(a).buffer);
  const [ap, al] = put(f32([0, 0, 0, 1, 0, 0, 0, 1, 0]));
  const [ip, il] = put(new Uint8Array(new Uint32Array([0, 1, 2]).buffer));
  let A = 0, I = 0, P = 0, ok = true;
  for (let i = 0; i < 12; i++) {
    const x = h.gl_create_array_buffer(s, 0, ap, al), y = h.gl_create_index_buffer(s, 0, ip, il), q = pg(0, vp, vl, fp, fl);
    if (!i) [A, I, P] = [x, y, q];
    else if (x !== A || y !== I || q !== P) ok = false;
  }
  const [ap2, al2] = put(f32([1, 0, 0, 1, 0, 0, 0, 1, 0]));
  k.content = h.gl_create_array_buffer(s, 0, ap2, al2) === A;
  k.growth = ok;
  h.gl_destroy_session(s);
  const t = h.gl_create_session(64, 64);
  h.gl_begin_frame(t, 0, 0, 0, 1); h.gl_draw_elements(t, 6, 0);
  k.recreate = t === 1 && h.gl_draw_calls(t) === 1;
  h.gl_destroy_session(t);
  return { ok: Object.values(k).every(Boolean), checks: k };
}
