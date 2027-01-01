// Lazy WebGL2 transform-feedback bridge for Blood-driven GPU particles.
// index.js stays at its brotli ceiling: it ignores the sentinel OP_UNIFORM_1F
// on the unused `x13` slot (location null, a legal no-op), and on the first
// sentinel imports this module, which wraps the live WebGL2 context. No import
// or proxy is needed before mount().
const SH_INIT_VS = 11010, SH_STEP_VS = 11012, SH_TF_FS = 11014;
const SH_DRAW_VS = 11016, SH_DRAW_FS = 11018;
const SI_ENABLED = 11000, SI_STEP = 11003;
const SF_SEED = 12010, SF_DT = 12011, SF_SIZE = 12012;
const PART_STRIDE = 32;

let bridge = null;
let raw = null;
let vp = null;
const progs = {};
let bufs = [];
let vaos = [];
let emptyVao = null;
let cur = 0;
let count = 0;

let slices = null;
function siWords() {
    return new Uint32Array(bridge.memory.buffer, slices[2], 16384);
}
function sfFloats() {
    return new Float32Array(bridge.memory.buffer, slices[0], 12288);
}
function seedBits() {
    return sfFloats()[SF_SEED];
}
function glsl(si) {
    const w = siWords();
    return new TextDecoder().decode(new Uint8Array(bridge.memory.buffer,
        (slices[12] >>> 0) + w[si], w[si + 1]));
}
function compile(type, source) {
    const sh = raw.createShader(type);
    raw.shaderSource(sh, source);
    raw.compileShader(sh);
    if (!raw.getShaderParameter(sh, raw.COMPILE_STATUS))
        throw new Error('cherry3d particles: ' + raw.getShaderInfoLog(sh));
    return sh;
}
function link(vs, fs, tf) {
    const p = raw.createProgram();
    raw.attachShader(p, vs);
    raw.attachShader(p, fs);
    if (tf) raw.transformFeedbackVaryings(p,
        ['v_pos_life', 'v_vel_seed'], raw.INTERLEAVED_ATTRIBS);
    raw.linkProgram(p);
    if (!raw.getProgramParameter(p, raw.LINK_STATUS))
        throw new Error('cherry3d particles: ' + raw.getProgramInfoLog(p));
    return p;
}
function saveState() {
    return {
        program: raw.getParameter(raw.CURRENT_PROGRAM),
        vao: raw.getParameter(raw.VERTEX_ARRAY_BINDING),
        blend: raw.isEnabled(raw.BLEND), depth: raw.isEnabled(raw.DEPTH_TEST),
        discard: raw.isEnabled(raw.RASTERIZER_DISCARD),
        depthMask: raw.getParameter(raw.DEPTH_WRITEMASK),
        src: raw.getParameter(raw.BLEND_SRC_RGB), dst: raw.getParameter(raw.BLEND_DST_RGB),
        srcA: raw.getParameter(raw.BLEND_SRC_ALPHA), dstA: raw.getParameter(raw.BLEND_DST_ALPHA),
        tfBuf: raw.getParameter(raw.TRANSFORM_FEEDBACK_BUFFER_BINDING),
    };
}
function restoreState(s) {
    raw.bindBufferBase(raw.TRANSFORM_FEEDBACK_BUFFER, 0, s.tfBuf);
    raw.bindVertexArray(s.vao);
    raw.useProgram(s.program);
    if (s.blend) raw.enable(raw.BLEND); else raw.disable(raw.BLEND);
    if (s.depth) raw.enable(raw.DEPTH_TEST); else raw.disable(raw.DEPTH_TEST);
    if (s.discard) raw.enable(raw.RASTERIZER_DISCARD); else raw.disable(raw.RASTERIZER_DISCARD);
    raw.depthMask(s.depthMask);
    raw.blendFuncSeparate(s.src, s.dst, s.srcA, s.dstA);
}
function ensurePrograms() {
    if (progs.init) return;
    const vsInit = compile(raw.VERTEX_SHADER, glsl(SH_INIT_VS));
    const vsStep = compile(raw.VERTEX_SHADER, glsl(SH_STEP_VS));
    const fsTf = compile(raw.FRAGMENT_SHADER, glsl(SH_TF_FS));
    const vsDraw = compile(raw.VERTEX_SHADER, glsl(SH_DRAW_VS));
    const fsDraw = compile(raw.FRAGMENT_SHADER, glsl(SH_DRAW_FS));
    progs.init = link(vsInit, fsTf, true);
    progs.step = link(vsStep, fsTf, true);
    progs.draw = link(vsDraw, fsDraw, false);
    progs.uInitSeed = raw.getUniformLocation(progs.init, 'u_seed');
    progs.uStepSeed = raw.getUniformLocation(progs.step, 'u_seed');
    progs.uStepStep = raw.getUniformLocation(progs.step, 'u_step');
    progs.uStepDt = raw.getUniformLocation(progs.step, 'u_dt');
    progs.uDrawVp = raw.getUniformLocation(progs.draw, 'vp');
    progs.uDrawSize = raw.getUniformLocation(progs.draw, 'point_size');
}
function ensureBuffers(n) {
    if (bufs.length === 2 && count === n) return;
    for (const b of bufs) raw.deleteBuffer(b);
    for (const v of vaos) raw.deleteVertexArray(v);
    if (emptyVao) raw.deleteVertexArray(emptyVao);
    count = n;
    bufs = [raw.createBuffer(), raw.createBuffer()];
    vaos = [raw.createVertexArray(), raw.createVertexArray()];
    for (let i = 0; i < 2; i++) {
        raw.bindBuffer(raw.ARRAY_BUFFER, bufs[i]);
        raw.bufferData(raw.ARRAY_BUFFER, n * PART_STRIDE, raw.DYNAMIC_COPY);
        raw.bindVertexArray(vaos[i]);
        raw.enableVertexAttribArray(0);
        raw.vertexAttribPointer(0, 4, raw.FLOAT, false, PART_STRIDE, 0);
        raw.enableVertexAttribArray(1);
        raw.vertexAttribPointer(1, 4, raw.FLOAT, false, PART_STRIDE, 16);
    }
    emptyVao = raw.createVertexArray();
    raw.bindBuffer(raw.ARRAY_BUFFER, null);
    cur = 0;
}
function tfPass(program, srcIndex, dstIndex, n, setup) {
    raw.useProgram(program);
    setup();
    raw.bindVertexArray(srcIndex < 0 ? emptyVao : vaos[srcIndex]);
    raw.bindBufferBase(raw.TRANSFORM_FEEDBACK_BUFFER, 0, bufs[dstIndex]);
    raw.enable(raw.RASTERIZER_DISCARD);
    raw.beginTransformFeedback(raw.POINTS);
    raw.drawArrays(raw.POINTS, 0, n);
    raw.endTransformFeedback();
    raw.disable(raw.RASTERIZER_DISCARD);
    raw.bindBufferBase(raw.TRANSFORM_FEEDBACK_BUFFER, 0, null);
}
function sentinel(val) {
    const f = new Float32Array(1), u = new Uint32Array(f.buffer);
    f[0] = val;
    const bits = u[0];
    if ((bits >>> 24) !== 0x4A) return;
    const op = (bits >>> 20) & 15, n = bits & 0xFFFFF;
    const si = siWords(), sf = sfFloats();
    if (!si[SI_ENABLED] || n === 0) return;
    const s = saveState();
    ensurePrograms();
    ensureBuffers(n);
    if (op === 1) {
        // INIT: deterministic seed-only state generation on the GPU.
        const seed = seedBits();
        tfPass(progs.init, -1, 0, n, () => raw.uniform1ui(progs.uInitSeed, seed));
        cur = 0;
    } else if (op === 2) {
        // STEP: fixed timestep, integer step counter, ping-pong swap.
        const seed = seedBits(), step = si[SI_STEP], dt = sf[SF_DT];
        tfPass(progs.step, cur, 1 - cur, n, () => {
            raw.uniform1ui(progs.uStepSeed, seed);
            raw.uniform1ui(progs.uStepStep, step);
            raw.uniform1f(progs.uStepDt, dt);
        });
        cur = 1 - cur;
    } else if (op === 3) {
        // DRAW: additive round point sprites into the current scene target.
        raw.useProgram(progs.draw);
        if (vp) raw.uniformMatrix4fv(progs.uDrawVp, false, vp);
        raw.uniform1f(progs.uDrawSize, sf[SF_SIZE]);
        raw.bindVertexArray(vaos[cur]);
        raw.enable(raw.BLEND);
        raw.blendFuncSeparate(raw.SRC_ALPHA, raw.ONE, raw.ONE, raw.ONE);
        raw.depthMask(false);
        raw.enable(raw.DEPTH_TEST);
        raw.drawArrays(raw.POINTS, 0, n);
    }
    restoreState(s);
}

/** Installs the WebGL2 sentinel proxy on a mounted bridge, lazily. */
export function attach(exports, ss, gl) {
    bridge = exports;
    slices = ss;
    raw = gl;
    if (attach.done) return;
    attach.done = true;
    const uf = gl.uniform1f.bind(gl);
    gl.uniform1f = (loc, val) => {
        if (loc == null && bridge && raw === gl) sentinel(val);
        return uf(loc, val);
    };
    const um = gl.uniformMatrix4fv.bind(gl);
    gl.uniformMatrix4fv = (loc, tr, v, off, len) => {
        const o = off || 0;
        if (len === 16 && Math.abs(v[o + 11] + 1) < 1e-6)
            vp = new Float32Array(v.subarray(o, o + 16));
        return um(loc, tr, v, off, len);
    };
}

/** Kept for older harnesses that call install() before mount(). */
export function install() {}

/** Test helper: reports the captured view-projection matrix. */
export const debug = () => ({ vp: vp && Array.from(vp), hasBridge: !!bridge, hasRaw: !!raw });
