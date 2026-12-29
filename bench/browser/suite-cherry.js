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
  const frame = () => {
    const draws = e.cherry3d_suite_inst_frame(cfg.count, c.session, vpPtr, 16) >>> 0;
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
  const ptr = allocBytes(e, glbBytes);
  const vpPtr = allocFloats(e, vp);
  const metaPtr = e.blood_alloc(16, 4) >>> 0;
  const stash = e.cherry3d_gltf_load(ptr, glbBytes.length, c.session, W, H,
    vpPtr, 16, metaPtr, 4) >>> 0;
  if (!stash) throw new Error('cherry3d_gltf_load falló');
  const meta = new Uint32Array(e.memory.buffer, metaPtr, 3);
  const png = new Uint8Array(e.memory.buffer, ptr + meta[0], meta[1]).slice();
  let textured = 0;
  if (meta[2] > 0 && meta[1] > 0) {
    const bmp = await createImageBitmap(new Blob([png], { type: 'image/png' }));
    const cv = document.createElement('canvas');
    cv.width = bmp.width; cv.height = bmp.height;
    const ctx = cv.getContext('2d');
    ctx.drawImage(bmp, 0, 0);
    const data = ctx.getImageData(0, 0, bmp.width, bmp.height).data;
    textured = c.host.gl_stash_texture(c.session, stash, bmp.width, bmp.height, data) >>> 0;
  }
  const frame = () => {
    const draws = e.cherry3d_gltf_draw(c.session, stash) >>> 0;
    if (!draws) throw new Error('cherry3d_gltf_draw devolvió 0');
    return draws;
  };
  const draws = frame();
  c.sync();
  const firstFrameMs = performance.now() - t0;
  return { ...c, frame, frameFixed: frame, draws, firstFrameMs, textured };
}
