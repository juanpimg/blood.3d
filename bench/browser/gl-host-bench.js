// Diagnostic and benchmark helpers for bench/browser/gl-host.js. Kept in a
// separate module so the production WebGL2 glue stays under B-JS-GLUE.
import { createGlHost, IV, FA, VM, IF, VP } from './gl-host.js';

// GPU-side timing for bench passes/frames. Uses the WebGL2 timer-query
// extension when available, otherwise a CPU performance.now() + finish()
// fallback. Kept out of gl-host.js so the frozen B-JS-GLUE budget is untouched.
export function attachGpuTimer(gl) {
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const pending = [], ready = [];
  let active = null, fallbackStart = 0, lastMs = null;
  const poll = () => {
    if (!ext) return;
    if (gl.getParameter(ext.GPU_DISJOINT_EXT)) {
      for (const q of pending) gl.deleteQuery(q);
      pending.length = 0; ready.length = 0; lastMs = null; return;
    }
    while (pending.length) {
      const q = pending[0];
      if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
      pending.shift();
      ready.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
      gl.deleteQuery(q);
    }
  };
  return {
    supported: !!ext,
    begin() {
      if (ext && !active) {
        active = gl.createQuery();
        if (active) gl.beginQuery(ext.TIME_ELAPSED_EXT, active);
        else active = null;
      }
      if (!active) fallbackStart = performance.now();
    },
    end() {
      if (ext && active) {
        gl.endQuery(ext.TIME_ELAPSED_EXT);
        pending.push(active); active = null;
      } else {
        gl.finish();
        lastMs = performance.now() - fallbackStart;
      }
    },
    collect() {
      if (!ext) return lastMs;
      // A finish() lets outstanding GPU timestamp queries retire.
      gl.finish(); poll();
      if (ready.length) {
        ready.sort((a, b) => a - b);
        lastMs = ready[Math.floor(ready.length / 2)];
        ready.length = 0;
      }
      return lastMs;
    },
    result() { return lastMs; },
    destroy() {
      for (const q of pending) gl.deleteQuery(q);
      pending.length = 0; ready.length = 0; active = null;
    },
  };
}

export function attachBenchHelpers(host) {
  const B = host.bench();
  const { gl, canvas, S, cp, su, bindL, V, fail, loc, use, px4, getExports } = B;
  const gpuTimer = attachGpuTimer(gl);
  host.gpuTimer = gpuTimer;
  host.gl_gpu_ms = () => gpuTimer.collect();
  host.gl_timed_frame = (fn) => {
    gpuTimer.begin(); const r = fn(); gpuTimer.end(); return r;
  };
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
  // Incremental buffer update, cache coherence and bounds handling.
  const B = h.bench(), [u1p, u1l] = put(f32([9, 0, 0, 1, 0, 0, 0, 1, 0]));
  const ub = h.gl_create_array_buffer(s, 9, ap, al);
  const upd = h.gl_update_buffer(s, 1, 9, 0, u1p, u1l);
  const ubAfter = h.gl_map_resource(s, 1, 9);
  const ubBytes = new Float32Array(9);
  gl.bindBuffer(gl.ARRAY_BUFFER, B.S(s).arrays[ubAfter - 1]);
  gl.getBufferSubData(gl.ARRAY_BUFFER, 0, ubBytes);
  k.update_buffer = ub > 0 && upd === 1 && ubAfter === ub && ubBytes[0] === 9 && ubBytes[3] === 1;
  const again = h.gl_create_array_buffer(s, 9, u1p, u1l);
  const ub2 = new Float32Array(9);
  gl.bindBuffer(gl.ARRAY_BUFFER, B.S(s).arrays[ubAfter - 1]);
  gl.getBufferSubData(gl.ARRAY_BUFFER, 0, ub2);
  k.update_cache = again === ub && ub2[0] === 9;
  k.update_bounds = h.gl_update_buffer(s, 1, 9, al - 4, u1p, u1l) === 0
    && h.gl_update_buffer(s, 1, 77, 0, u1p, u1l) === 0;
  // Incremental texture update, cache coherence and bounds handling.
  const [r4p, r4l] = put(new Uint8Array(16).fill(255));
  const tx = h.gl_create_texture(s, 9, 2, 2, r4p, r4l);
  const green4 = new Uint8Array([255, 0, 0, 255, 255, 0, 0, 255,
    255, 0, 0, 255, 0, 255, 0, 255]);
  const [g4p, g4l] = put(green4);
  const utx = h.gl_update_texture(s, 9, 1, 1, 1, 1, g4p, g4l);
  const txAfter = h.gl_map_resource(s, 4, 9);
  const texOut = new Uint8Array(16);
  gl.bindTexture(gl.TEXTURE_2D, B.S(s).textures[txAfter - 1]);
  gl.getTexImage(gl.TEXTURE_2D, 0, gl.RGBA, gl.UNSIGNED_BYTE, texOut);
  k.update_texture = tx > 0 && utx === 1 && txAfter === tx
    && texOut[12] === 0 && texOut[13] === 255 && texOut[0] === 255;
  const [fullP, fullL] = put(green4);
  const txAgain = h.gl_create_texture(s, 9, 2, 2, fullP, fullL);
  const texOut2 = new Uint8Array(16);
  gl.bindTexture(gl.TEXTURE_2D, B.S(s).textures[txAfter - 1]);
  gl.getTexImage(gl.TEXTURE_2D, 0, gl.RGBA, gl.UNSIGNED_BYTE, texOut2);
  k.texture_cache = txAgain === tx && texOut2[12] === 0 && texOut2[13] === 255;
  k.texture_bounds = h.gl_update_texture(s, 9, 2, 0, 1, 1, g4p, g4l) === 0
    && h.gl_update_texture(s, 77, 0, 0, 1, 1, g4p, g4l) === 0;
  const timer = attachGpuTimer(gl);
  timer.begin(); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); timer.end();
  const gpuMs = timer.collect();
  timer.destroy();
  k.timer = gpuMs === null || (typeof gpuMs === 'number' && gpuMs >= 0);
  h.gl_destroy_session(s);
  const t = h.gl_create_session(64, 64);
  h.gl_begin_frame(t, 0, 0, 0, 1); h.gl_draw_elements(t, 6, 0);
  k.recreate = t === 1 && h.gl_draw_calls(t) === 1;
  h.gl_destroy_session(t);
  return { ok: Object.values(k).every(Boolean), checks: k };
}
