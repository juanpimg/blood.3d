// On-demand parallel KTX2 transcoding across plain Web Workers (no
// SharedArrayBuffer, so neither COOP nor COEP headers are required). Loaded only
// when a GLB is mounted; the worker pool and transcoded payloads persist across
// mounts. Results are cached by GLB image offset so the wasm bridge serves
// them synchronously with a single GLB decode.
const WORKER = `const I={wasi_snapshot_preview1:new Proxy({},{get:()=>()=>0})};let m;
self.onmessage=async e=>{try{const{url,buf,target,key,rid}=e.data;
if(!m)m=(await WebAssembly.instantiate(await(await fetch(url)).arrayBuffer(),I)).instance.exports;
const p=m.c3d_alloc(buf.byteLength);new Uint8Array(m.memory.buffer).set(new Uint8Array(buf),p);
const r=m.c3d_decode(2,p,buf.byteLength,target)>>>0;m.c3d_free(p);
if(!r){postMessage({key});return}
const s=new Uint32Array(m.memory.buffer,r,1)[0];
const o=new Uint8Array(m.memory.buffer,r+4,s).slice();m.c3d_free(r);
postMessage({key,rid,out:o},[o.buffer]);}catch(x){postMessage({key,rid,err:String(x)});}};`;

const DEC = new TextDecoder();
let pool = null;
const results = new Map();

/**
 * Finds KTX2 images in a GLB's JSON chunk, transcodes them in parallel and
 * stores their payloads in `cache` keyed by the image offset within the GLB.
 */
export async function prepare(url, glb, caps, cache, mem, base) {
    if (glb.length < 20) return;
    const dv = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
    if (dv.getUint32(0, true) !== 0x46546C67) return;
    const jlen = dv.getUint32(12, true);
    if (20 + jlen + 8 > glb.length) return;
    const text = DEC.decode(glb.subarray(20, 20 + jlen));
    if (!text.includes("image/ktx2") && !text.includes("KHR_texture_basisu")) return;
    const doc = JSON.parse(text);
    const views = doc.bufferViews || [];
    const binStart = 20 + jlen + 8;
    const target = caps & 1 ? 1 : caps & 2 ? 2 : caps & 4 ? 3 : 0;
    const ktx2 = new URL((url + "").replace(/[^/]+$/, "cherry3d-ktx2.wasm"), location.href).href;
    const pending = [];
    for (const im of doc.images || []) {
        const v = views[im.bufferView];
        if (!v || v.byteLength === undefined) continue;
        if (im.mimeType !== "image/ktx2") continue;
        const off = binStart + (v.byteOffset || 0), len = v.byteLength;
        const key = target + "|" + off + "|" + len;
        const hit = results.get(key);
        if (hit) cache.set(off, hit);
        else if (!pending.some(p => p[2] === key)) pending.push([off, len, key]);
    }
    if (pending.length === 0) return;
    if (!pool) {
        const count = Math.min(4, Math.max(1, navigator.hardwareConcurrency || 2));
        const src = URL.createObjectURL(new Blob([WORKER], { type: "text/javascript" }));
        pool = Array.from({ length: count }, () => new Worker(src));
    }
    let at = 0, left = pending.length;
    const next = w => {
        if (at >= pending.length) return;
        const [off, len, key] = pending[at++];
        const buf = mem.slice(base + off, base + off + len);
        w.postMessage({ url: ktx2, buf, target, key: off, rid: key }, [buf.buffer]);
    };
    return new Promise(done => {
        for (const w of pool) {
            w.onmessage = e => {
                if (e.data.out) {
                    results.set(e.data.rid, e.data.out);
                    cache.set(e.data.key, e.data.out);
                }
                if (--left === 0) done();
                else next(w);
            };
            next(w);
        }
    });
}
