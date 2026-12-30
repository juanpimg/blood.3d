// On-demand HDR/GLB asset loading for the wasm runtime: sidecar codecs,
// dynamic db growth, KTX2 worker dispatch and decoded image staging. Kept out
// of index.js to fit the bridge budget without raising the ceiling.
const CODECS = ["", "cherry3d-draco.wasm", "cherry3d-ktx2.wasm"];

/**
 * Loads an optional HDR environment and/or GLB into wasm memory using state
 * `S` owned by the bridge, reporting the GLB base pointer via `setGLB`.
 */
export async function load(S, setGLB, setDB, envUrl, glbUrl) {
    const sync = () => {
        S.z(S.ee);
        S.m = new Uint8Array(S.ee.memory.buffer);
        S.b = new Uint32Array(S.ee.memory.buffer);
    };
    const grow = need => {
        const n = Math.max(need >>> 0, 2 * S.n), r = S.ee.blood_alloc(n, 16) >>> 0;
        sync();
        S.m.set(S.m.subarray(S.oe, S.oe + S.n), r);
        S.ee.blood_free(S.oe, S.n);
        S.oe = r; S.n = n; S.N = S.oe; S._e.db = S.oe; setDB(r, n);
    };
    const codec = async i => {
        if (S.SC[i]) return;
        const t = await (await fetch(new URL(CODECS[i], S.WU))).arrayBuffer();
        const r = await WebAssembly.instantiate(t, {
            wasi_snapshot_preview1: new Proxy({}, { get: () => () => 0 })
        });
        r.instance.exports._initialize?.();
        S.SC[i] = r.instance.exports;
    };
    if (envUrl) {
        const bytes = new Uint8Array(await (await fetch(envUrl)).arrayBuffer());
        let code;
        for (;;) {
            const ptr = S.ee.blood_alloc(bytes.length, 16) >>> 0;
            sync(); S.m.set(bytes, ptr);
            code = S.ee.cherry3d_sdk_load_env(S.re, S.t, S.oe, S.n, ptr, bytes.length) >>> 0;
            S.ee.blood_free(ptr, bytes.length);
            if (code !== 72) break;
            grow(S.b[(S.re >>> 2) + 8209]);
        }
        if (code) throw new Error(`cherry3d: invalid HDR environment (C3D-00${code})`);
    }
    if (!glbUrl) return;
    const buf = await (await fetch(glbUrl)).arrayBuffer(), bytes = new Uint8Array(buf);
    const jlen = bytes.length >= 20 ? new DataView(buf, 0, bytes.length).getUint32(12, true) : 0;
    if (20 + jlen + 8 <= bytes.length) {
        const js = new TextDecoder().decode(bytes.subarray(20, 20 + jlen));
        if (js.includes("image/ktx2") || js.includes("KHR_texture_basisu"))
            await (await import(new URL("ktx2.js", S.WU).href)).prepare(S.WU.href, bytes, S.K, S.UC, bytes, 0);
    }
    let code;
    for (;;) {
        const ptr = S.ee.blood_alloc(bytes.length, 16) >>> 0;
        setGLB(ptr);
        sync(); S.m.set(bytes, ptr);
        code = S.ee.cherry3d_sdk_load_glb(S.te, S.e, S.re, S.t, S.ne, S.E, S.Te, S.a,
            S.oe, S.n, ptr, bytes.length) >>> 0;
        S.ee.blood_free(ptr, bytes.length);
        if (code === 72) { grow(S.b[(S.re >>> 2) + 8209]); continue }
        if (code !== 70 && code !== 71) break;
        sync();
        const need = S.b[(S.re >>> 2) + 8209] || (code === 70 ? 1 : 2);
        await Promise.all([(need & 1) && codec(1), (need & 2) && codec(2)]);
    }
    if (code) throw new Error(`cherry3d: invalid GLB (C3D-00${code})`);
    sync();
    const si = S.re >>> 2, count = S.b[si + 8198];
    for (let i = 0; i < count; i++) {
        const at = si + 12288 + 4 * i, kind = S.b[at], off = S.b[at + 1], len = S.b[at + 2];
        if (kind === 2) { S.h[i] = null; continue }
        try {
            const blob = new Blob([S.m.slice(S.N + off, S.N + off + len)],
                { type: kind === 0 ? "image/png" : "image/jpeg" });
            const bitmap = await createImageBitmap(blob);
            const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
            ctx.drawImage(bitmap, 0, 0);
            const img = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
            bitmap.close();
            S.h[i] = { w: img.width, h: img.height, d: img.data };
        } catch (_) { S.h[i] = null }
    }
}
