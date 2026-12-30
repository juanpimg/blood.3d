// Codec work in plain Web Workers (no SharedArrayBuffer, so neither COOP nor
// COEP headers are required). Loaded only for GLBs that use Draco or KTX2.
// The Draco meshes and every KTX2 image are decoded side by side and the wasm
// bridge then serves the results synchronously, so the main thread does not
// decode. Sidecars are compiled once per page; the workers, and with them the
// codec heaps, are released when the load is done.
const CODECS = ["", "cherry3d-draco.wasm", "cherry3d-ktx2.wasm"];
const compiled = [];
const WORKER = `const I={wasi_snapshot_preview1:new Proxy({},{get:()=>()=>0})},M=[];
const open=async code=>{const x=(await WebAssembly.instantiate(code,I)).exports;x._initialize?.();return x};
self.onmessage=async({data:{op,code,buf,aux}})=>{let out=null,ready=false;
try{const x=M[op]||=await open(code);ready=true;
const p=x.c3d_alloc(buf.length)>>>0;
if(p){new Uint8Array(x.memory.buffer).set(buf,p);const r=x.c3d_decode(op,p,buf.length,aux)>>>0;x.c3d_free(p);
if(r){out=new Uint8Array(x.memory.buffer,r+4,new Uint32Array(x.memory.buffer,r,1)[0]).slice();x.c3d_free(r)}}}
catch{delete M[op]}
postMessage({ready,out},out?[out.buffer]:[])};`;

const compile = url => WebAssembly.compileStreaming(fetch(url))
    .catch(async () => WebAssembly.compile(await (await fetch(url)).arrayBuffer()));

// Runs `tasks` in order over at most four workers. A task whose worker could not
// run it is left alone, and the bridge falls back to the main thread for it.
async function run(wasmUrl, tasks) {
    const code = [];
    await Promise.all([...new Set(tasks.map(t => t.op))].map(async op => {
        code[op] = await (compiled[op] ||= compile(new URL(CODECS[op], wasmUrl)));
    }));
    const source = URL.createObjectURL(new Blob([WORKER], { type: "text/javascript" }));
    const size = Math.min(8, Math.max(1, navigator.hardwareConcurrency || 2), tasks.length);
    let at = 0;
    await Promise.all(Array.from({ length: size }, () => new Promise(done => {
        const worker = new Worker(source);
        const stop = () => (worker.terminate(), done());
        let task;
        const next = () => {
            task = tasks[at++];
            if (!task) return stop();
            const { op, aux } = task, buf = task.input();
            worker.postMessage({ op, code: code[op], buf, aux }, [buf.buffer]);
        };
        worker.onmessage = ({ data }) => {
            if (data.ready) task.done(data.out);
            next();
        };
        worker.onerror = stop;
        next();
    })));
    URL.revokeObjectURL(source);
}

// A one-primitive GLB around a single Draco bufferView, so each worker decodes
// one mesh with the same sidecar ABI as the whole-GLB entry point.
function packDracoGlb(attrs, body) {
    const json = new TextEncoder().encode(JSON.stringify({
        asset: { version: "2.0" },
        buffers: [{ byteLength: body.length }],
        bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: body.length }],
        meshes: [{ primitives: [{ extensions: {
            KHR_draco_mesh_compression: { bufferView: 0, attributes: attrs },
        } }] }],
    }));
    const jlen = (json.length + 3) & ~3, blen = (body.length + 3) & ~3;
    const out = new Uint8Array(12 + 8 + jlen + 8 + blen);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, 0x46546C67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true);
    dv.setUint32(12, jlen, true); dv.setUint32(16, 0x4E4F534A, true);
    out.set(json, 20); out.fill(0x20, 20 + json.length, 20 + jlen);
    const bo = 20 + jlen;
    dv.setUint32(bo, blen, true); dv.setUint32(bo + 4, 0x004E4942, true);
    out.set(body, bo + 8);
    return out;
}

// One worker task per Draco primitive, reassembled in flat glTF primitive
// order into the payload `codec_draco_decode` expects. A rejected or missing
// primitive yields `undefined`, so the bridge falls back and reports the error.
function dracoWork(doc, glb, binary) {
    const views = doc.bufferViews || [], slots = [], tasks = [];
    for (const mesh of doc.meshes || []) {
        for (const prim of mesh.primitives || []) {
            const draco = prim.extensions?.KHR_draco_mesh_compression;
            const at = slots.length;
            slots.push(null);
            if (!draco) { slots[at] = new Uint8Array(4); continue }
            const view = views[draco.bufferView];
            if (!view) continue;
            const off = binary + (view.byteOffset || 0), size = view.byteLength;
            if (off + size > glb.length) continue;
            tasks.push({ op: 1, aux: 0, size,
                input: () => packDracoGlb(draco.attributes, glb.slice(off, off + size)),
                done: out => { slots[at] = out && out.length > 4 ? out.subarray(4) : null } });
        }
    }
    if (!tasks.length) return null;
    return {
        tasks,
        finish() {
            let total = 4;
            for (const s of slots) { if (!s) return undefined; total += s.length }
            const out = new Uint8Array(total);
            new DataView(out.buffer).setUint32(0, slots.length, true);
            let at = 4;
            for (const s of slots) { out.set(s, at); at += s.length }
            return out;
        },
    };
}

/**
 * Wraps an `ImageBitmap` as a texture source for the renderer's `up` hook, so
 * PNG/JPEG images are uploaded straight to WebGL without a 2D canvas copy.
 */
export function bitmapImage(bitmap) {
    let pixels;
    return {
        width: bitmap.width, height: bitmap.height,
        // The WebGPU backend reads RGBA bytes directly; convert on demand so
        // WebGL keeps uploading the bitmap without a 2D canvas copy.
        get data() {
            if (!pixels) {
                const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
                context.drawImage(bitmap, 0, 0);
                pixels = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
            }
            return pixels;
        },
        up(gl, srgb) {
            gl.texImage2D(gl.TEXTURE_2D, 0, srgb ? 35907 : 32856,
                gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
            bitmap.close();
            return true;
        },
    };
}

/**
 * Decodes what `glb` (with JSON chunk `json`) needs from the sidecars next to
 * `wasmUrl`. `caps` picks the KTX2 target format. Returns `draco`, the payload
 * of the Draco sidecar, `images`, the KTX2 payloads by glTF image index, and
 * `bitmaps`, the PNG/JPEG bitmaps by index. `null` marks input the codec
 * rejected and a missing entry was not decoded (the bridge then falls back).
 * PNG/JPEG decoding runs in parallel with the codec workers and with wasm's
 * GLB load, so no image waits behind another one on the main thread.
 */
export async function prepare(wasmUrl, glb, json, caps) {
    const work = { draco: undefined, images: new Map(), bitmaps: new Map(), bitmap: bitmapImage };
    let doc;
    try { doc = JSON.parse(json) } catch { return work }
    const binary = 28 + new DataView(glb.buffer, glb.byteOffset).getUint32(12, true);
    const target = caps & 1 ? 1 : caps & 2 ? 2 : caps & 4 ? 3 : 0;
    const draco = json.includes("KHR_draco_mesh_compression") ? dracoWork(doc, glb, binary) : null;
    const tasks = draco ? draco.tasks.slice() : [], decode = [];
    (doc.images || []).forEach((image, index) => {
        const view = doc.bufferViews?.[image.bufferView];
        if (!view) return;
        const at = binary + (view.byteOffset || 0), size = view.byteLength;
        if (at + size > glb.length) return;
        if (image.mimeType === "image/ktx2") {
            tasks.push({ op: 2, aux: target, size, input: () => glb.slice(at, at + size),
                done: out => work.images.set(index, out) });
        } else {
            decode.push({ index, at, size,
                type: image.mimeType === "image/png" ? "image/png" : "image/jpeg" });
        }
    });
    // Largest first, so no big image is left to run alone at the end.
    tasks.sort((a, b) => b.size - a.size);
    const bitmaps = Promise.all(decode.map(({ index, at, size, type }) =>
        createImageBitmap(new Blob([glb.slice(at, at + size)], { type }))
            .then(bitmap => work.bitmaps.set(index, bitmapImage(bitmap)), () => {})));
    await Promise.all([tasks.length ? run(wasmUrl, tasks).catch(console.warn) : null, bitmaps]);
    if (draco) work.draco = draco.finish();
    return work;
}
