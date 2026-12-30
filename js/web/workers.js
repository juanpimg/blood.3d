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
    const size = Math.min(4, Math.max(1, navigator.hardwareConcurrency || 2), tasks.length);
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

/**
 * Decodes what `glb` (with JSON chunk `json`) needs from the sidecars next to
 * `wasmUrl`. `caps` picks the KTX2 target format. Returns `draco`, the payload
 * of the Draco sidecar, and `images`, the KTX2 payloads by glTF image index;
 * `null` marks input the codec rejected and a missing entry was not decoded.
 */
export async function prepare(wasmUrl, glb, json, caps) {
    const work = { draco: undefined, images: new Map() };
    let doc;
    try { doc = JSON.parse(json) } catch { return work }
    const binary = 28 + new DataView(glb.buffer, glb.byteOffset).getUint32(12, true);
    const target = caps & 1 ? 1 : caps & 2 ? 2 : caps & 4 ? 3 : 0;
    const tasks = [];
    if (json.includes("KHR_draco_mesh_compression"))
        tasks.push({ op: 1, aux: 0, size: Infinity, input: () => glb.slice(), done: out => work.draco = out });
    (doc.images || []).forEach((image, index) => {
        const view = doc.bufferViews?.[image.bufferView];
        if (image.mimeType !== "image/ktx2" || !view) return;
        const at = binary + (view.byteOffset || 0), size = view.byteLength;
        if (at + size <= glb.length)
            tasks.push({ op: 2, aux: target, size, input: () => glb.slice(at, at + size),
                done: out => work.images.set(index, out) });
    });
    // Largest first, so no big image is left to run alone at the end.
    tasks.sort((a, b) => b.size - a.size);
    if (tasks.length) await run(wasmUrl, tasks).catch(console.warn);
    return work;
}
