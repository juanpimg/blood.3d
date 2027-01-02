// Optional typed API over the wasm shared memory. The scene, animation, culling,
// picking and command buffer stay in Blood; this file only writes state words and
// drives the existing one-call-per-frame loop of mount().
// Offsets mirror examples/web-runtime/{abi,scene,geometry,post,gltf_abi,
// lights_abi,crowd}.blood.
import { mount } from './index.js';

const SF_LEN = 12288, SI_LEN = 16384, DF_LEN = 131072;
const F_AMB_R = 13, F_LDIR_X = 16, F_LCOL_R = 19, F_CLEAR_R = 22;
const F_MAT_BASE = 64, F_MESH_BASE = 192, F_GEOM_BASE = 2240, F_GEOM_STRIDE = 12;
const F_CUSTOM_BASE = 2688, F_CUSTOM_CAP = 8192;
const F_POST_EXPOSURE = 56, F_ENV_INTENSITY = 29;
const I_FRAME = 2, I_MESH_COUNT = 6, I_MAT_COUNT = 7, I_GEOM_COUNT = 8;
const I_LAST_PICK = 16, I_PICK_SEQ = 17;
const I_GEOM_UPLOADED_BASE = 32, I_GEOM_VERT_OFF_BASE = 64;
const I_GEOM_VERT_COUNT_BASE = 96, I_GEOM_INDEX_OFF_BASE = 128;
const I_GEOM_INDEX_COUNT_BASE = 160, I_GEOM_KIND_BASE = 192;
const I_GEOM_ARRAY_SLOT_BASE = 224, I_GEOM_INDEX_SLOT_BASE = 256;
const I_MESH_BASE = 320, I_MESH_VISIBLE_BASE = 576, I_APP_BASE = 768;
const I_CUSTOM_IDX_BASE = 1024, I_CUSTOM_IDX_CAP = 6144;
const I_GLTF_CLIP_COUNT = 8197, I_GLTF_CLIP = 8200;
const I_POST_FLAGS = 8230, I_POST_TONEMAP = 8231;
const I_CROWD_N = 8293, I_CROWD_FLAGS = 8294;
const I_LIGHT_COUNT = 9000, I_LIGHT_CASCADES = 9006;
const DF_LIGHT_STATE = 70000, LIGHT_STRIDE = 16;
const MAX_MESHES = 128, MAX_GEOMETRIES = 32, MAX_MATERIALS = 4096, MAT_INLINE = 32;
const POST_FLAGS = { hdr: 1, bloom: 2, ssao: 4, fxaa: 8, taa: 16, dof: 32, msaa: 64 };
const TONEMAPS = { neutral: 0, aces: 1, agx: 2 };

const vec3 = (v, d) => [v?.[0] ?? d[0], v?.[1] ?? d[1], v?.[2] ?? d[2]];
const view = (b, off, C, n) => new C(b.exports.memory.buffer, off, n);

function compose(sf, o, p, r, s) {
  const cx = Math.cos(r[0]), sx = Math.sin(r[0]);
  const cy = Math.cos(r[1]), sy = Math.sin(r[1]);
  const cz = Math.cos(r[2]), sz = Math.sin(r[2]);
  sf[o] = (cy * cz + sy * sx * sz) * s[0];
  sf[o + 1] = cx * sz * s[0];
  sf[o + 2] = (-sy * cz + cy * sx * sz) * s[0];
  sf[o + 3] = 0;
  sf[o + 4] = (-cy * sz + sy * sx * cz) * s[1];
  sf[o + 5] = cx * cz * s[1];
  sf[o + 6] = (sy * sz + cy * sx * cz) * s[1];
  sf[o + 7] = 0;
  sf[o + 8] = sy * cx * s[2];
  sf[o + 9] = -sx * s[2];
  sf[o + 10] = cy * cx * s[2];
  sf[o + 11] = 0;
  sf[o + 12] = p[0]; sf[o + 13] = p[1]; sf[o + 14] = p[2]; sf[o + 15] = 1;
}

/** Creates a cherry3d scene on `canvas` with zero bundler configuration.
 *  By default the wasm and its workers are resolved next to this module. */
export async function createScene(canvas, options = {}) {
  const full = options.backend === 'webgpu' || options.light || options.post
    || options.crowd || options.onPick || options.pointLight;
  const variant = full ? 'web' : (options.gltf || options.env) ? 'gltf' : 'core';
  const wasmUrl = options.wasmUrl
    ? new URL(options.wasmUrl, location.href)
    : new URL(`./dist/cherry3d-${variant}.wasm`, import.meta.url);
  const gltfUrl = options.gltf ? new URL(options.gltf, location.href) : undefined;
  const envUrl = options.env ? new URL(options.env, location.href) : undefined;
  if (options.backend === 'webgpu') canvas.dataset.backend = 'webgpu';
  const bridge = await mount(canvas, wasmUrl, gltfUrl, envUrl);
  bridge.pause();
  const st = bridge.state;
  const sf = () => view(bridge, st.sf, Float32Array, SF_LEN);
  const si = () => view(bridge, st.si, Uint32Array, SI_LEN);
  const df = () => view(bridge, st.df, Float32Array, DF_LEN);
  // Drop the demo scene built by app_setup; app_tick must not revive its meshes.
  {
    const i = si();
    i[I_MESH_COUNT] = 0; i[I_MAT_COUNT] = 0; i[I_GEOM_COUNT] = 0;
    i[I_APP_BASE + 32] = 0xFFFFFFFF; i[I_APP_BASE + 33] = 0xFFFFFFFF;
  }
  let disposed = false;
  const fullOnly = what => {
    if (variant === 'web') return;
    const opt = what === 'post' ? '{ post: true }' : what === 'crowd' ? '{ crowd: true }'
      : what === 'pointLight' ? '{ pointLight: true } (or { light: true })' : '{ onPick: true }';
    throw new Error(`cherry3d: ${what} requires the full runtime; pass ${opt} to createScene()`);
  };
  function checkGeom(id) {
    const n = si()[I_GEOM_COUNT];
    if (!Number.isInteger(id) || id < 0 || id >= n)
      throw new Error(`cherry3d: geometry id ${id} out of range 0..${Math.max(0, n - 1)} (C3D-0084)`);
    return id;
  }
  function checkMat(id) {
    const n = si()[I_MAT_COUNT];
    if (!Number.isInteger(id) || id < 0 || id >= n)
      throw new Error(`cherry3d: material id ${id} out of range 0..${Math.max(0, n - 1)} (C3D-0084)`);
    return id;
  }

  function geometry(spec) {
    if (typeof spec === 'number') return checkGeom(spec);
    const f = sf(), i = si(), n = i[I_GEOM_COUNT];
    if (n >= MAX_GEOMETRIES) throw new Error('cherry3d: geometry limit (32) reached');
    const o = F_GEOM_BASE + n * F_GEOM_STRIDE;
    let mn, mx, kind = 0, p = [0, 0, 0, 0], count = 36;
    if (spec?.custom) {
      kind = 3;
      const { positions, normals, indices } = spec.custom;
      const vc = positions.length / 3;
      if (vc * 3 !== positions.length || vc * 3 !== normals.length
          || vc * 6 > F_CUSTOM_CAP || indices.length > I_CUSTOM_IDX_CAP || !indices.length)
        throw new Error('cherry3d: invalid custom geometry');
      mn = [Infinity, Infinity, Infinity]; mx = [-Infinity, -Infinity, -Infinity];
      for (let v = 0; v < vc; v++) {
        const b = F_CUSTOM_BASE + v * 6;
        for (let k = 0; k < 3; k++) {
          const c = positions[v * 3 + k];
          f[b + k] = c; f[b + 3 + k] = normals[v * 3 + k];
          if (c < mn[k]) mn[k] = c;
          if (c > mx[k]) mx[k] = c;
        }
      }
      i.set(indices, I_CUSTOM_IDX_BASE);
      i[I_GEOM_VERT_OFF_BASE + n] = F_CUSTOM_BASE;
      i[I_GEOM_VERT_COUNT_BASE + n] = vc;
      i[I_GEOM_INDEX_OFF_BASE + n] = I_CUSTOM_IDX_BASE;
      i[I_GEOM_INDEX_COUNT_BASE + n] = indices.length;
      count = indices.length;
    } else if (spec?.sphere) {
      kind = 1;
      const s = spec.sphere;
      p = [s[0] ?? 1, s[1] ?? 16, s[2] ?? 12, 0];
      if (p[0] <= 0 || p[1] < 3 || p[2] < 2) throw new Error('cherry3d: invalid sphere');
      mn = [-p[0], -p[0], -p[0]]; mx = [p[0], p[0], p[0]];
      count = p[1] * (p[2] - 1) * 6;
    } else if (spec?.plane) {
      kind = 2;
      p = [spec.plane[0] ?? 1, spec.plane[1] ?? 1, 0, 0];
      if (p[0] <= 0 || p[1] <= 0) throw new Error('cherry3d: invalid plane');
      mn = [-p[0] / 2, -p[1] / 2, 0]; mx = [p[0] / 2, p[1] / 2, 0];
      count = 6;
    } else {
      p = spec?.box ?? spec?.size ?? (Array.isArray(spec) ? spec : [1, 1, 1]);
      if (p[0] <= 0 || p[1] <= 0 || p[2] <= 0) throw new Error('cherry3d: invalid box');
      mn = [-p[0] / 2, -p[1] / 2, -p[2] / 2]; mx = [p[0] / 2, p[1] / 2, p[2] / 2];
    }
    for (let k = 0; k < 4; k++) f[o + k] = p[k];
    for (let k = 0; k < 3; k++) { f[o + 4 + k] = mn[k]; f[o + 7 + k] = mx[k]; }
    if (kind !== 3) {
      i[I_GEOM_VERT_OFF_BASE + n] = 0; i[I_GEOM_VERT_COUNT_BASE + n] = 0;
      i[I_GEOM_INDEX_OFF_BASE + n] = 0;
    }
    i[I_GEOM_INDEX_COUNT_BASE + n] = count;
    i[I_GEOM_KIND_BASE + n] = kind;
    i[I_GEOM_UPLOADED_BASE + n] = 0;
    i[I_GEOM_ARRAY_SLOT_BASE + n] = n * 2;
    i[I_GEOM_INDEX_SLOT_BASE + n] = n * 2 + 1;
    i[I_GEOM_COUNT] = n + 1;
    return n;
  }

  function material(color = [1, 1, 1, 1]) {
    const n = si()[I_MAT_COUNT];
    if (n >= MAX_MATERIALS) throw new Error(`cherry3d: material limit (${MAX_MATERIALS}) reached`);
    const c = color.length === 3 ? [...color, 1] : color;
    if (n < MAT_INLINE) {
      const f = sf(), o = F_MAT_BASE + n * 4;
      for (let k = 0; k < 4; k++) f[o + k] = c[k];
    } else {
      bridge.exports.cherry3d_sdk_mat_set(st.si, SI_LEN, n, c[0], c[1], c[2], c[3]);
    }
    // The export may grow wasm memory, detaching cached TypedArray views.
    si()[I_MAT_COUNT] = n + 1;
    return n;
  }

  function mesh(spec = {}) {
    const n = si()[I_MESH_COUNT];
    if (n >= MAX_MESHES) throw new Error('cherry3d: use crowd() past 128 meshes');
    const gNum = typeof spec.geometry === 'number' ? checkGeom(spec.geometry) : null;
    const mNum = typeof spec.material === 'number' ? checkMat(spec.material) : null;
    const g = gNum !== null ? gNum : geometry(spec.geometry ?? spec);
    const m = mNum !== null ? mNum : material(spec.color ?? [1, 1, 1, 1]);
    const i = si();
    i[I_MESH_BASE + n * 2] = g;
    i[I_MESH_BASE + n * 2 + 1] = m;
    i[I_MESH_VISIBLE_BASE + n] = spec.visible === false ? 0 : 1;
    i[I_MESH_COUNT] = n + 1;
    const o = F_MESH_BASE + n * 16;
    const state = {
      position: vec3(spec.position, [0, 0, 0]),
      rotation: vec3(spec.rotation, [0, 0, 0]),
      scale: vec3(spec.scale, [1, 1, 1]),
    };
    const handle = {
      id: n,
      get position() { return state.position; },
      set position(v) { for (let k = 0; k < 3; k++) state.position[k] = v[k]; write(); },
      get rotation() { return state.rotation; },
      set rotation(v) { for (let k = 0; k < 3; k++) state.rotation[k] = v[k]; write(); },
      get scale() { return state.scale; },
      set scale(v) { for (let k = 0; k < 3; k++) state.scale[k] = v[k]; write(); },
      set visible(v) { si()[I_MESH_VISIBLE_BASE + n] = v ? 1 : 0; },
      get visible() { return si()[I_MESH_VISIBLE_BASE + n] !== 0; },
      set matrix(m16) { sf().set(m16, o); },
      setColor(c) {
        const m = si()[I_MESH_BASE + n * 2 + 1];
        const v = c.length === 3 ? [...c, 1] : c;
        if (m < MAT_INLINE) {
          const f = sf(), o = F_MAT_BASE + m * 4;
          for (let k = 0; k < 4; k++) f[o + k] = v[k];
        } else {
          bridge.exports.cherry3d_sdk_mat_set(st.si, SI_LEN, m, v[0], v[1], v[2], v[3]);
        }
      },
      dispose() { si()[I_MESH_VISIBLE_BASE + n] = 0; },
    };
    const write = () => compose(sf(), o, state.position, state.rotation, state.scale);
    if (spec.matrix) handle.matrix = spec.matrix;
    else write();
    return handle;
  }

  function light(spec = {}) {
    if (variant === 'core' && (spec.cascades !== undefined || spec.envIntensity !== undefined))
      throw new Error('cherry3d: light cascades and envIntensity require the full runtime; pass { light: true } (or { light: { cascades: 2 } }) to createScene()');
    const f = sf(), i = si();
    if (spec.ambient) {
      const a = vec3(spec.ambient, [0.14, 0.15, 0.18]);
      f[F_AMB_R] = a[0]; f[F_AMB_R + 1] = a[1]; f[F_AMB_R + 2] = a[2];
    }
    if (spec.direction) {
      const d = vec3(spec.direction, [0.25, 0.45, 0.85]);
      f[F_LDIR_X] = d[0]; f[F_LDIR_X + 1] = d[1]; f[F_LDIR_X + 2] = d[2];
    }
    if (spec.color) {
      const c = vec3(spec.color, [1, 1, 1]);
      f[F_LCOL_R] = c[0]; f[F_LCOL_R + 1] = c[1]; f[F_LCOL_R + 2] = c[2];
    }
    if (spec.clear) {
      const c = vec3(spec.clear, [0.05, 0.06, 0.09]);
      f[F_CLEAR_R] = c[0]; f[F_CLEAR_R + 1] = c[1]; f[F_CLEAR_R + 2] = c[2];
    }
    if (spec.cascades !== undefined) i[I_LIGHT_CASCADES] = spec.cascades;
    if (spec.envIntensity !== undefined) f[F_ENV_INTENSITY] = spec.envIntensity;
  }

  function pointLight(spec = {}) {
    fullOnly('pointLight');
    const d = df(), i = si(), n = i[I_LIGHT_COUNT];
    if (n >= 256) throw new Error('cherry3d: light limit (256) reached');
    const spot = spec.spot ? 1 : 0;
    if (spec.shadow) {
      let spots = 0, points = 0;
      for (let k = 0; k < n; k++) {
        const kind = d[DF_LIGHT_STATE + k * LIGHT_STRIDE + 14];
        if (kind > 0.5 && kind < 1.5) spots++;
        else if (kind > 1.5) points++;
      }
      if (spot && spots >= 4) throw new Error('cherry3d: at most 4 shadow-casting spot lights fit the shadow atlas (C3D-0085)');
      if (!spot && points >= 1) throw new Error('cherry3d: at most 1 shadow-casting point light fits the shadow atlas (C3D-0085)');
    }
    const o = DF_LIGHT_STATE + n * LIGHT_STRIDE;
    const p = vec3(spec.position, [0, 2, 0]);
    const c = vec3(spec.color, [1, 1, 1]);
    const dir = vec3(spec.direction, [0, -1, 0]);
    d[o] = p[0]; d[o + 1] = p[1]; d[o + 2] = p[2];
    d[o + 3] = spec.range ?? 10;
    d[o + 4] = c[0]; d[o + 5] = c[1]; d[o + 6] = c[2];
    d[o + 7] = spot;
    // The shader stores the direction from the target towards the light; the
    // API takes the direction the spot shines (three.js-like, default down).
    d[o + 8] = -dir[0]; d[o + 9] = -dir[1]; d[o + 10] = -dir[2];
    d[o + 11] = 2;
    d[o + 12] = spec.coneCos ?? 0.8;
    d[o + 13] = spec.penumbraCos ?? 0.9;
    d[o + 14] = spec.shadow ? (spot ? 1 : 2) : -1;
    d[o + 15] = 1;
    i[I_LIGHT_COUNT] = n + 1;
    return n;
  }

  const camera = {
    get position() {
      const f = sf(), t = camera.target, d = f[5], cp = Math.cos(f[4]);
      return [t[0] + d * cp * Math.sin(f[3]), t[1] + d * Math.sin(f[4]),
        t[2] + d * cp * Math.cos(f[3])];
    },
    set position(p) {
      const f = sf(), t = camera.target;
      const dx = p[0] - t[0], dy = p[1] - t[1], dz = p[2] - t[2];
      const d = Math.hypot(dx, dy, dz) || 0.001;
      f[3] = Math.atan2(dx, dz);
      f[4] = Math.asin(Math.max(-1, Math.min(1, dy / d)));
      f[5] = d;
    },
    get target() { const f = sf(); return [f[6], f[7], f[8]]; },
    set target(t) { const f = sf(); f[6] = t[0]; f[7] = t[1]; f[8] = t[2]; },
    get fov() { return sf()[9]; },
    set fov(v) { sf()[9] = v; },
    get near() { return sf()[10]; },
    set near(v) { sf()[10] = v; },
    get far() { return sf()[11]; },
    set far(v) { sf()[11] = v; },
    set(spec) {
      if (spec.target) this.target = spec.target;
      if (spec.position) this.position = spec.position;
      if (spec.fov !== undefined) this.fov = spec.fov;
      if (spec.near !== undefined) this.near = spec.near;
      if (spec.far !== undefined) this.far = spec.far;
    },
  };

  let raf = 0, lastSeq = si()[I_PICK_SEQ];
  let animate = options.animate, onPick = options.onPick;
  function pollPick() {
    const i = si(), seq = i[I_PICK_SEQ];
    if (seq !== lastSeq) {
      lastSeq = seq;
      if (onPick) onPick(i[I_LAST_PICK] === 0xFFFFFFFF ? null : i[I_LAST_PICK]);
    }
  }
  const app = {
    bridge,
    sf, si, df,
    geometry, material, mesh, light, pointLight, camera,
    crowd(count, flags = 0) {
      fullOnly('crowd');
      if (!Number.isInteger(count) || count < 0 || count > 65536)
        throw new Error(`cherry3d: crowd count must be an integer 0..65536, got ${count}`);
      if (!Number.isInteger(flags) || flags < 0)
        throw new Error(`cherry3d: crowd flags must be a non-negative integer, got ${flags}`);
      si()[I_CROWD_N] = count; si()[I_CROWD_FLAGS] = flags;
    },
    set clip(index) { si()[I_GLTF_CLIP] = index; },
    get clip() { return si()[I_GLTF_CLIP]; },
    get clipCount() { return si()[I_GLTF_CLIP_COUNT]; },
    get frames() { return si()[I_FRAME]; },
    get backend() { return bridge.backend; },
    set animate(fn) { animate = fn; },
    set onPick(fn) { fullOnly('onPick'); onPick = fn; },
    set post(o) {
      fullOnly('post');
      const f = sf(), i = si();
      let flags = i[I_POST_FLAGS];
      for (const [k, bit] of Object.entries(POST_FLAGS))
        if (o[k] !== undefined) flags = o[k] ? (flags | bit) : (flags & ~bit);
      i[I_POST_FLAGS] = flags;
      if (o.tonemap !== undefined)
        i[I_POST_TONEMAP] = typeof o.tonemap === 'number' ? o.tonemap : TONEMAPS[o.tonemap] ?? 0;
      if (o.exposure !== undefined) f[F_POST_EXPOSURE] = o.exposure;
      if (o.bloomThreshold !== undefined) f[57] = o.bloomThreshold;
      if (o.bloomStrength !== undefined) f[58] = o.bloomStrength;
      if (o.ssaoIntensity !== undefined) f[60] = o.ssaoIntensity;
    },
    get post() { return si()[I_POST_FLAGS]; },
    frame(time) {
      if (disposed) throw new Error('cherry3d: scene disposed; create a new scene with createScene()');
      if (animate) animate(typeof time === 'number' ? time : sf()[0] + sf()[1], app);
      bridge.frame(time);
      pollPick();
      return bridge.state;
    },
    pause() { if (raf) { cancelAnimationFrame(raf); raf = 0; } },
    resume() {
      if (disposed) throw new Error('cherry3d: scene disposed; create a new scene with createScene()');
      if (raf) return;
      const loop = ms => { raf = requestAnimationFrame(loop); app.frame(ms / 1000); };
      raf = requestAnimationFrame(loop);
    },
    resize(width, height) {
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    },
    dispose() { if (disposed) return; disposed = true; app.pause(); bridge.dispose(); },
    whenReady: () => bridge.whenReady?.() ?? Promise.resolve(),
  };
  if (options.camera) camera.set(options.camera);
  if (options.light) light(options.light);
  if (options.post) app.post = options.post;
  if (options.crowd) app.crowd(options.crowd.count ?? options.crowd, options.crowd.flags ?? 0);
  if (options.autoStart !== false) app.resume();
  return app;
}
