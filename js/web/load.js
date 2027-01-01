// On-demand asset loading for both renderers: HDR/GLB staging, sidecar codecs,
// `db` growth and decoded images. Kept out of index.js to fit the bridge budget
// without raising the ceiling. Codec work runs in the workers of workers.js; the
// main-thread sidecar instances below only cover what they did not decode.
const CODECS = ["", "cherry3d-draco.wasm", "cherry3d-ktx2.wasm"];
// KTX2 transcode targets as [linear, sRGB] GL formats: RGBA8, ASTC 4x4, BC7, ETC2.
const GL_FORMATS = [[32856, 35907], [37808, 37840], [36492, 36493], [37496, 37500]];
// Sidecar instances, shared by every mount.
const modules = [];
// Shader variants are compiled once per WebGL context, so only the first load
// in a document needs the planning/prewarm pass.
let seenLoad = false;

// A transcoded KTX2 blob `[format, width, height, levels, _, sizes...]` + data.
// Format 0 is RGBA8; `up` uploads it to the bound WebGL2 texture and says
// whether mipmaps still have to be generated.
function compressed(data) {
    const [format, width, height, count] = new Uint32Array(data.buffer, 0, 4);
    let at = 20 + 4 * count;
    const levels = Array.from(new Uint32Array(data.buffer, 20, count), n => data.subarray(at, at += n));
    return {
        width, height, format, levels,
        up(gl, srgb) {
            const internal = GL_FORMATS[format][srgb ? 1 : 0];
            // Allocate once and fill levels with subimage uploads: Mesa's
            // compressedTexImage2D reallocates storage on every mip level.
            gl.texStorage2D(gl.TEXTURE_2D, count, internal, width, height);
            levels.forEach((bytes, l) => {
                const w = Math.max(width >> l, 1), h = Math.max(height >> l, 1);
                if (format) gl.compressedTexSubImage2D(gl.TEXTURE_2D, l, 0, 0, w, h, internal, bytes);
                else gl.texSubImage2D(gl.TEXTURE_2D, l, 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
            });
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, count - 1);
            return !format && count === 1;
        },
    };
}

// Queues the PBR program variants of the JSON chunk while KTX2 workers are
// busy, so Mesa compiles them in parallel instead of blocking the first frame.
// Returns true when the variants were staged; the later du-table prewarm is
// then unnecessary.
function prewarmShaders(k, x, a, stage, json) {
    if (!k.prog) return false;
    const enc = new TextEncoder().encode(json), jp = stage(enc);
    const planSize = 1 << 20, plan = x.blood_alloc(planSize, 16) >>> 0;
    const code = x.cherry3d_sdk_load_plan(a[2], a[3], a[8], a[9], a[10], a[11],
        a[12], a[13], jp, enc.length, plan, planSize) >>> 0;
    x.blood_free(jp, enc.length);
    if (code !== 0) { x.blood_free(plan, planSize); return false }
    const m = x.memory.buffer, dv = new DataView(m, plan, planSize), dec = new TextDecoder();
    const si = a[2] >>> 2, w = new Uint32Array(m), db = a[12] >>> 0;
    const vsOff = db + w[si + 8202], vsLen = w[si + 8203];
    const vs = dec.decode(new Uint8Array(m, vsOff, vsLen));
    const count = dv.getUint32(0, true), p = k.prog, seen = new Set();
    const add = (off, len) => {
        if (!len) return;
        const fs = dec.decode(new Uint8Array(m, plan + off, len)), key = vs + "\n" + fs;
        if (!seen.has(key)) { seen.add(key); p(vs, fs, false) }
    };
    for (let i = 0; i < count; i++) {
        const e = 4 + 16 * i;
        add(dv.getUint32(e, true), dv.getUint32(e + 4, true));
        add(dv.getUint32(e + 8, true), dv.getUint32(e + 12, true));
    }
    x.blood_free(plan, planSize);
    return true;
}

/**
 * Loads an optional HDR environment and/or GLB into wasm memory. `k` is the
 * core owned by the renderer: `x` the exports, `a` the `[pointer, length]`
 * pairs of the seven slices (sf, si, ev, out, df, du, db), `h` the decoded
 * images and `f` the compressed-texture capability bits. Installs `k.c`, the
 * `sdk_codec` import, and updates the `db` pair of `a` when it has to grow.
 */
export async function load(k, wasmUrl, envUrl, glbUrl) {
    const firstLoad = !seenLoad;
    seenLoad = true;
    const x = k.x, a = k.a;
    let work = { draco: undefined, images: new Map(), bitmaps: new Map(), bitmap: undefined,
        dracoReady: Promise.resolve(), done: Promise.resolve(), ktx2: [], target: 0 };
    let earlyPrewarm = false;
    const bytes = () => new Uint8Array(x.memory.buffer);
    const words = () => new Uint32Array(x.memory.buffer);
    // `si` word where Blood and the codecs report the `db` size they need.
    const need = () => (a[2] >>> 2) + 8209;
    const fetched = async url => new Uint8Array(await (await fetch(url)).arrayBuffer());
    const stage = data => {
        const at = x.blood_alloc(data.length, 16) >>> 0;
        bytes().set(data, at);
        return at;
    };
    const grow = () => {
        const n = Math.max(words()[need()] >>> 0, 2 * a[13]), at = x.blood_alloc(n, 16) >>> 0;
        bytes().copyWithin(at, a[12] >>> 0, (a[12] >>> 0) + a[13]);
        x.blood_free(a[12], a[13]);
        a[12] = at;
        a[13] = n;
    };
    k.c = (op, input, length, output, capacity, aux) => {
        // A codec is ready when its sidecar is loaded or its work is already done.
        if (!op) return k.f | (modules[1] || work.draco !== undefined ? 8 : 0)
            | (modules[2] || work.images.size || work.ktx2.length ? 16 : 0);
        input >>>= 0;
        output >>>= 0;
        // Output too small: report the whole `db` size the retry needs.
        const short = n => (words()[need()] = output - (a[12] >>> 0) + n, -3);
        // KTX2: target in low byte of `aux`, image index above it, and bit 24
        // says the bridge keeps the transcoded payload in `work.images`.
        const image = (aux >>> 8) & 0xFFFF;
        const host = (aux & 0x1000000) !== 0;
        const ready = op === 1 ? work.draco : work.images.get(image);
        if (ready !== undefined) {
            if (!ready) return -2;
            if (ready.length > capacity) return short(ready.length);
            if (!host) bytes().set(ready, output);
            return ready.length;
        }
        const m = modules[op];
        if (!m) return -1;
        const at = m.c3d_alloc(length) >>> 0;
        if (!at) return -2;
        new Uint8Array(m.memory.buffer).set(new Uint8Array(x.memory.buffer, input, length), at);
        const result = m.c3d_decode(op, at, length, aux & 255) >>> 0;
        m.c3d_free(at);
        if (!result) return -2;
        const size = new Uint32Array(m.memory.buffer, result, 1)[0];
        let code = size;
        if (size > capacity) code = short(size);
        else if (host && op === 2) work.images.set(image,
            new Uint8Array(m.memory.buffer, result + 4, size).slice());
        else bytes().set(new Uint8Array(m.memory.buffer, result + 4, size), output);
        m.c3d_free(result);
        return code;
    };
    const codec = async i => {
        if (modules[i]) return modules[i];
        const wasm = await fetched(new URL(CODECS[i], wasmUrl));
        const { instance } = await WebAssembly.instantiate(wasm, {
            wasi_snapshot_preview1: new Proxy({}, { get: () => () => 0 })
        });
        instance.exports._initialize?.();
        return modules[i] = instance.exports;
    };
    if (envUrl) {
        const data = await fetched(envUrl);
        let code;
        do {
            const at = stage(data);
            code = x.cherry3d_sdk_load_env(a[2], a[3], a[12], a[13], at, data.length) >>> 0;
            x.blood_free(at, data.length);
        } while (code === 72 && (grow(), true));
        if (code) throw new Error(`cherry3d: invalid HDR environment (C3D-00${code})`);
    }
    if (!glbUrl) return;
    // Load the worker module while the GLB is fetched.
    const warm = import(new URL("workers.js", wasmUrl).href);
    let data = await fetched(glbUrl);
    const jlen = data.length >= 20 ? new DataView(data.buffer).getUint32(12, true) : 0;
    if (20 + jlen + 8 <= data.length) {
        let json = new TextDecoder().decode(data.subarray(20, 20 + jlen));
        if (/KHR_draco_mesh_compression|KHR_texture_basisu|image\/ktx2|"images"\s*:\s*\[/.test(json)) {
            const m = await warm;
            const ops = [];
            if (json.includes("KHR_draco_mesh_compression")) ops.push(1);
            if (json.includes("image/ktx2") || json.includes("KHR_texture_basisu")) ops.push(2);
            m.prewarm(wasmUrl, ops);
            work = m.prepare(wasmUrl, data, json, k.f);
            // With no Draco pool contending for cores, parse the JSON and stage
            // the PBR variants while the KTX2/PNG workers run: Mesa compiles
            // them in parallel instead of blocking the first frame.
            if (firstLoad && ops.length && ops[0] !== 1) {
                earlyPrewarm = prewarmShaders(k, x, a, stage, json);
            }
        }
    }
    // Draco runs first in the shared worker pool; wasm parses as soon as Draco
    // is ready (CODEC_FLAG_DEFER_KTX2 reserves KTX2 staging).
    await work.dracoReady;
    let code;
    for (;;) {
        const glb = stage(data);
        // Blood writes this word only when it asks for more; never reread a stale one.
        words()[need()] = 0;
        code = x.cherry3d_sdk_load_glb(a[0], a[1], a[2], a[3], a[8], a[9], a[10], a[11],
            a[12], a[13], glb, data.length) >>> 0;
        x.blood_free(glb, data.length);
        if (code === 72) { grow(); continue; }
        if (code !== 70 && code !== 71) break;
        const missing = words()[need()] || code - 69;
        await Promise.all([missing & 1 && codec(1), missing & 2 && codec(2)]);
    }
    if (code === 0) {
        // With many materials, queue the PBR variants before the first frame so
        // Mesa compiles them while the last workers and bitmaps settle. For a
        // single material on a cold shader cache this only adds a variant.
        if (firstLoad && !earlyPrewarm && k.prog && words()[(a[2] >>> 2) + 8195] >= 8) {
            const p = k.prog, si = a[2] >>> 2, du = a[10] >>> 2, db = a[12] >>> 0;
            const dec = new TextDecoder(), w = words(), m = bytes();
            const vsOff = db + w[si + 8202], vs = dec.decode(m.subarray(vsOff, vsOff + w[si + 8203]));
            const seen = new Set(), add = (off, len) => {
                if (!len) return;
                const fs = dec.decode(m.subarray(db + off, db + off + len)), key = vs + "\n" + fs;
                if (!seen.has(key)) { seen.add(key); p(vs, fs, false) }
            };
            const count = w[si + 8195];
            for (let i = 0; i < count; i++) {
                add(w[du + 16384 + 4 * i], w[du + 16384 + 4 * i + 1]);
                add(w[du + 16640 + 4 * i], w[du + 16640 + 4 * i + 1]);
            }
        }
        await work.done;
    }
    const images = work.bitmaps, transcoded = work.images, wrap = work.bitmap;
    const ktx2 = work.ktx2, target = work.target;
    // `k.c` outlives the load: drop the decoded payloads it holds.
    work = { draco: undefined, images: new Map(), bitmaps: new Map(), bitmap: undefined,
        dracoReady: Promise.resolve(), done: Promise.resolve(), ktx2: [], target: 0 };
    if (code) throw new Error(`cherry3d: invalid GLB (C3D-00${code})`);
    // Deferred KTX2: serve what the workers transcoded; retry rejected or
    // data-URI images on the main-thread sidecar before reporting C3D-0082.
    for (const { index, bytes } of ktx2) {
        if (transcoded.get(index)) continue;
        const m = await codec(2);
        const at = m.c3d_alloc(bytes.length) >>> 0;
        if (at) {
            new Uint8Array(m.memory.buffer).set(bytes, at);
            const r = m.c3d_decode(2, at, bytes.length, target) >>> 0;
            m.c3d_free(at);
            if (r) {
                const size = new Uint32Array(m.memory.buffer, r, 1)[0];
                if (size >= 20) transcoded.set(index,
                    new Uint8Array(m.memory.buffer, r + 4, size).slice());
                m.c3d_free(r);
            }
        }
    }
    if (ktx2.some(({ index }) => !transcoded.get(index)))
        throw new Error("cherry3d: invalid GLB (C3D-0082)");
    const si = a[2] >>> 2, count = words()[si + 8198];
    for (let i = 0; i < count; i++) {
        const ready = images.get(i);
        if (ready) { k.h[i] = ready; continue; }
        const [kind, offset, length] = words().subarray(si + 12288 + 4 * i);
        try {
            if (kind === 2) {
                // The host kept the payload: no wasm round trip for the texels.
                k.h[i] = compressed(transcoded.get(i));
                continue;
            }
            const from = (a[12] >>> 0) + offset, image = bytes().slice(from, from + length);
            const blob = new Blob([image], { type: kind === 0 ? "image/png" : "image/jpeg" });
            k.h[i] = wrap(await createImageBitmap(blob));
        } catch (_) { k.h[i] = null }
    }
}
