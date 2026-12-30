// Codec work in plain Web Workers (no SharedArrayBuffer, so neither COOP nor
// COEP headers are required). Loaded only for GLBs that use Draco or KTX2.
// One shared pool of up to eight workers takes Draco primitives first (largest
// first, so wasm starts parsing as soon as geometry is ready) and then the same
// workers transcode KTX2 images, releasing each codec heap on switch. The wasm
// bridge serves the results synchronously, so the main thread does not decode.
// Sidecars are compiled once per page, in parallel with worker startup.
const CODECS = ["", "cherry3d-draco.wasm", "cherry3d-ktx2.wasm"];
const compiled = [];
const lingering = new Set();
const WORKER = `const I={wasi_snapshot_preview1:new Proxy({},{get:()=>()=>0})},M=[];
const open=async(op,code)=>{M.forEach((v,i)=>{if(i!==op)M[i]=null});
const x=(await WebAssembly.instantiate(code,I)).exports;x._initialize?.();return x};
self.onmessage=async({data:{op,code,buf,aux}})=>{let out=null,ready=false;
try{const x=M[op]||=await open(op,code);ready=true;
const p=x.c3d_alloc(buf.length)>>>0;
if(p){new Uint8Array(x.memory.buffer).set(buf,p);const r=x.c3d_decode(op,p,buf.length,aux)>>>0;x.c3d_free(p);
if(r){out=new Uint8Array(x.memory.buffer,r+4,new Uint32Array(x.memory.buffer,r,1)[0]).slice();x.c3d_free(r)}}}
catch{delete M[op]}
postMessage({ready,out},out?[out.buffer]:[])};`;

const compile = url => WebAssembly.compileStreaming(fetch(url))
    .catch(async () => WebAssembly.compile(await (await fetch(url)).arrayBuffer()));

/**
 * Starts compiling only the codec modules `ops` needs while the GLB is parsed.
 */
export function prewarm(wasmUrl, ops) {
    for (const op of ops) compiled[op] ||= compile(new URL(CODECS[op], wasmUrl));
}

// Runs `tasks` in order over at most `cap` workers. Workers are spawned before
// the codec modules finish compiling; a task whose worker could not run it is
// left alone, and the bridge falls back to the main thread for it.
async function run(wasmUrl, tasks, started, cap = 8) {
    // A new load may start before the previous pool's deferred termination ran.
    for (const old of lingering) old.terminate();
    lingering.clear();
    const code = {};
    for (const op of new Set(tasks.map(t => t.op))) {
        code[op] = compiled[op] ||= compile(new URL(CODECS[op], wasmUrl));
    }
    const source = URL.createObjectURL(new Blob([WORKER], { type: "text/javascript" }));
    const size = Math.min(cap, Math.max(1, navigator.hardwareConcurrency || 2), tasks.length);
    let at = 0;
    const workers = Array.from({ length: size }, () => new Promise(done => {
        const worker = new Worker(source);
        lingering.add(worker);
        // Release idle workers on the next task so termination does not delay
        // the first frame; no messages are in flight once `stop` runs.
        const stop = () => (done(), setTimeout(() => {
            lingering.delete(worker);
            worker.terminate();
        }, 0));
        let task;
        const next = async () => {
            task = tasks[at++];
            if (!task) return stop();
            try {
                const { op, aux } = task, buf = task.input(), mod = await code[op];
                worker.postMessage({ op, code: mod, buf, aux }, [buf.buffer]);
            } catch (_) { stop() }
        };
        worker.onmessage = ({ data }) => {
            if (data.ready) task.done(data.out);
            next();
        };
        worker.onerror = stop;
        next();
    }));
    started?.();
    await Promise.all(workers);
    setTimeout(() => URL.revokeObjectURL(source), 0);
}

// A one-primitive GLB around a single Draco bufferView, so each worker decodes
// one mesh with the same sidecar ABI as the whole-GLB entry point.
function packDracoGlb(attrs, body, jsonCache) {
    const key = body.length + ":" + JSON.stringify(attrs);
    let json = jsonCache.get(key);
    if (!json) {
        json = new TextEncoder().encode(JSON.stringify({
            asset: { version: "2.0" },
            buffers: [{ byteLength: body.length }],
            bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: body.length }],
            meshes: [{ primitives: [{ extensions: {
                KHR_draco_mesh_compression: { bufferView: 0, attributes: attrs },
            } }] }],
        }));
        jsonCache.set(key, json);
    }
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
    const views = doc.bufferViews || [], slots = [], tasks = [], jsonCache = new Map();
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
                input: () => packDracoGlb(draco.attributes, glb.slice(off, off + size), jsonCache),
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
 * Starts decoding what `glb` (with JSON chunk `json`) needs from the sidecars
 * next to `wasmUrl`, without waiting: `caps` picks the KTX2 target format.
 * `dracoReady` resolves once every Draco primitive is decoded so wasm can
 * start parsing while KTX2 images are still transcoding; `done` resolves when
 * all codec and PNG/JPEG work has finished. Returns `draco`, the payload of
 * the Draco sidecar, `images`, the KTX2 payloads by glTF image index,
 * `bitmaps`, the PNG/JPEG bitmaps by index, `ktx2`, the encoded KTX2 images
 * for the main-thread fallback, and `target`.
 */
export function prepare(wasmUrl, glb, json, caps) {
    const work = {
        draco: undefined, images: new Map(), bitmaps: new Map(), bitmap: bitmapImage,
        dracoReady: Promise.resolve(), done: Promise.resolve(), ktx2: [], target: 0,
    };
    let doc;
    try { doc = JSON.parse(json) } catch { return work }
    const binary = 28 + new DataView(glb.buffer, glb.byteOffset).getUint32(12, true);
    const target = caps & 1 ? 1 : caps & 2 ? 2 : caps & 4 ? 3 : 0;
    work.target = target;
    const draco = json.includes("KHR_draco_mesh_compression") ? dracoWork(doc, glb, binary) : null;
    const dracoTasks = draco ? draco.tasks : [], ktx2Tasks = [], decode = [];
    (doc.images || []).forEach((image, index) => {
        const view = doc.bufferViews?.[image.bufferView];
        const at = view ? binary + (view.byteOffset || 0) : 0, size = view?.byteLength || 0;
        const inside = view && at + size <= glb.length;
        if (image.mimeType === "image/ktx2") {
            let bytes = inside ? glb.slice(at, at + size) : null;
            if (!bytes && typeof image.uri === "string" && image.uri.startsWith("data:")) {
                const comma = image.uri.indexOf("base64,");
                if (comma >= 0) {
                    const bin = atob(image.uri.slice(comma + 7));
                    bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
                }
            }
            if (!bytes) return;
            work.ktx2.push({ index, bytes });
            ktx2Tasks.push({ op: 2, aux: target, size: bytes.length,
                input: () => bytes.slice(), done: out => work.images.set(index, out) });
        } else if (inside) {
            decode.push({ index, at, size,
                type: image.mimeType === "image/png" ? "image/png" : "image/jpeg" });
        }
    });
    // Largest first so no big mesh or image is left alone at the tail.
    dracoTasks.sort((a, b) => b.size - a.size);
    ktx2Tasks.sort((a, b) => b.size - a.size);
    let pendingDraco = dracoTasks.length, resolveDraco, resolveStarted;
    const started = new Promise(r => { resolveStarted = r });
    const dracoDone = pendingDraco ? new Promise(r => { resolveDraco = r }) : Promise.resolve();
    for (const task of dracoTasks) {
        const done = task.done;
        task.done = out => {
            done(out);
            if (--pendingDraco === 0) {
                if (draco) work.draco = draco.finish();
                resolveDraco();
            }
        };
    }
    const bitmaps = Promise.all(decode.map(({ index, at, size, type }) =>
        createImageBitmap(new Blob([glb.slice(at, at + size)], { type }))
            .then(bitmap => work.bitmaps.set(index, bitmapImage(bitmap)), () => {})));
    // A single 8-worker pool gives every worker to Draco first (so wasm starts
    // parsing as soon as possible) and then reuses the same workers for KTX2,
    // dropping the Draco instance before allocating the KTX2 heap.
    const shared = dracoTasks.concat(ktx2Tasks);
    const allRun = shared.length
        ? run(wasmUrl, shared, resolveStarted, 8).catch(console.warn) : null;
    work.done = Promise.all([allRun, bitmaps]).then(() => {
        if (draco && work.draco === undefined) work.draco = draco.finish();
    });
    // With no Draco geometry, parsing can start as soon as the KTX2 workers
    // have been spawned; with Draco, wait for the geometry payload.
    work.dracoReady = pendingDraco
        ? Promise.race([dracoDone, work.done])
        : (ktx2Tasks.length ? Promise.race([started, work.done]) : Promise.resolve());
    return work;
}
