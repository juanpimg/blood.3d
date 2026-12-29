// Adaptadores de escenarios para los módulos wasm de examples/web-*.
import { W, H, allocFloats, allocBytes, instantiateBlood } from './suite-common.js';

export async function createCherryMany(canvas, wasmBytes, cfg) {
  const c = await instantiateBlood(canvas, wasmBytes);
  const e = c.e;
  const ok = e.cherry3d_suite_many_init(cfg.count, cfg.cols, c.session, cfg.srcFlag) >>> 0;
  if (!ok) throw new Error('cherry3d_suite_many_init falló');
  const vpPtr = allocFloats(e, cfg.vp);
  const frame = (phase) => {
    const draws = e.cherry3d_suite_many_frame(
      cfg.count, cfg.cols, c.session, cfg.anim, phase, cfg.srcFlag, vpPtr, 16) >>> 0;
    if (!draws) throw new Error('cherry3d_suite_many_frame devolvió 0');
    return draws;
  };
  return { ...c, frame, frameFixed: () => frame(cfg.refPhase) };
}

export async function createCherryInstanced(canvas, wasmBytes, cfg) {
  const c = await instantiateBlood(canvas, wasmBytes);
  const e = c.e;
  const ok = e.cherry3d_suite_inst_init(cfg.count, cfg.cols, c.session) >>> 0;
  if (!ok) throw new Error('cherry3d_suite_inst_init falló');
  const vpPtr = allocFloats(e, cfg.vp);
  const statePtr = e.blood_alloc(84, 4) >>> 0;
  if (!statePtr) throw new Error('blood_alloc inst state failed');
  new Float32Array(e.memory.buffer, statePtr, 21).fill(0);
  const frame = () => {
    const draws = e.cherry3d_suite_inst_frame(cfg.count, c.session, vpPtr, 16, statePtr, 21) >>> 0;
    if (!draws) throw new Error('cherry3d_suite_inst_frame devolvió 0');
    return draws;
  };
  return { ...c, frame, frameFixed: frame };
}

export async function createCherryShadow(canvas, wasmBytes, cfg) {
  const c = await instantiateBlood(canvas, wasmBytes);
  const e = c.e;
  const ok = e.cherry3d_suite_shadow_init(cfg.count, cfg.cols, c.session) >>> 0;
  if (!ok) throw new Error('cherry3d_suite_shadow_init falló: ' + c.host.gl_last_error(c.session));
  const vpPtr = allocFloats(e, cfg.vp);
  const lightVpPtr = allocFloats(e, cfg.lightVp);
  const frame = () => {
    const draws = e.cherry3d_suite_shadow_frame(cfg.count, c.session, vpPtr, 16, lightVpPtr, 16) >>> 0;
    if (!draws) throw new Error('cherry3d_suite_shadow_frame devolvió 0');
    return draws;
  };
  return { ...c, frame, frameFixed: frame };
}

// Carga de un GLB con textura + primer frame (web-gltf/main.blood).
export async function createCherryGltf(canvas, wasmBytes, glbBytes, vp) {
  const t0 = performance.now();
  const c = await instantiateBlood(canvas, wasmBytes);
  const e = c.e;
  const t1 = performance.now();
  const ptr = allocBytes(e, glbBytes);
  const pngCap = Math.max(65536, glbBytes.length);
  const pngPtr = e.blood_alloc(pngCap, 4) >>> 0;
  const vpPtr = allocFloats(e, vp);
  const metaPtr = e.blood_alloc(16, 4) >>> 0;
  const t2 = performance.now();
  const stash = e.cherry3d_gltf_load_fast(ptr, glbBytes.length, pngPtr, pngCap,
    c.session, W, H, vpPtr, 16, metaPtr, 4) >>> 0;
  if (!stash) throw new Error('cherry3d_gltf_load_fast falló: ' + c.host.gl_last_error(c.session));
  const t3 = performance.now();
  const meta = new Uint32Array(e.memory.buffer, metaPtr, 3);
  const png = new Uint8Array(e.memory.buffer, pngPtr + meta[0], meta[1]);
  let textured = 0;
  if (meta[2] > 0 && meta[1] > 0) {
    const bmp = await createImageBitmap(new Blob([png], { type: 'image/png' }));
    textured = c.host.gl_stash_texture_bitmap(c.session, stash, bmp) >>> 0;
    bmp.close();
  }
  const t4 = performance.now();
  const frame = () => {
    const draws = e.cherry3d_gltf_draw(c.session, stash) >>> 0;
    if (!draws) throw new Error('cherry3d_gltf_draw devolvió 0');
    return draws;
  };
  const draws = frame();
  c.sync();
  const firstFrameMs = performance.now() - t0;
  const phases = {
    instantiate_wasm_ms: +(t1 - t0).toFixed(3),
    context_ms: +c.contextMs.toFixed(3),
    wasm_instantiate_ms: +c.wasmMs.toFixed(3),
    session_ms: +c.sessionMs.toFixed(3),
    copy_glb_ms: +(t2 - t1).toFixed(3),
    decode_and_upload_ms: +(t3 - t2).toFixed(3),
    image_decode_ms: +(t4 - t3).toFixed(3),
    first_draw_ms: +(firstFrameMs - (t4 - t0)).toFixed(3),
  };
  return { ...c, frame, frameFixed: frame, draws, firstFrameMs, textured, phases };
}
