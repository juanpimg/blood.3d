// Corrupt, truncated and random inputs for the on-demand Draco/KTX2 sidecars.
// No external assets: every case must return null without trapping.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.argv[2] || '.');
const wasi = { wasi_snapshot_preview1: new Proxy({}, { get: () => () => 0 }) };

async function load(name) {
  const p = path.join(ROOT, 'js/web/dist', name);
  if (!fs.existsSync(p)) throw new Error(`missing ${p}; run bash js/web/build.sh`);
  const mod = await WebAssembly.instantiate(fs.readFileSync(p), wasi);
  mod.instance.exports._initialize?.();
  return mod.instance.exports;
}

function call(m, op, input, aux = 0) {
  const p = m.c3d_alloc(input.length) >>> 0;
  if (!p) return null;
  new Uint8Array(m.memory.buffer).set(input, p);
  const r = m.c3d_decode(op, p, input.length, aux) >>> 0;
  m.c3d_free(p);
  if (!r) return null;
  const b = m.memory.buffer;
  const n = new Uint32Array(b, r, 1)[0];
  const out = new Uint8Array(b, r + 4, n).slice();
  m.c3d_free(r);
  return out;
}

let seed = 0x12345678;
const rnd = () => {
  seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
  return seed >>> 0;
};
const randomBytes = n => {
  const b = new Uint8Array(n);
  for (let i = 0; i < n; i++) b[i] = rnd() & 255;
  return b;
};

const draco = await load('cherry3d-draco.wasm');
const ktx2 = await load('cherry3d-ktx2.wasm');
let cases = 0;

// Draco: truncated headers, random bytes and random bitstreams behind a header.
const dracoCases = [new Uint8Array(0), new Uint8Array(1), new Uint8Array(31)];
for (let i = 0; i < 40; i++) {
  const n = 32 + (rnd() % 512);
  const b = randomBytes(n);
  if (i % 2 === 0) {
    new Uint32Array(b.buffer, 0, 5).set([0, 1, 2, 0xFFFFFFFF, 0xFFFFFFFF]);
  }
  dracoCases.push(b);
}
for (const b of dracoCases) {
  if (call(draco, 1, b) !== null) throw new Error('Draco accepted corrupt input');
  cases++;
}

// KTX2: truncated magic/header, random payloads and huge declared dimensions.
const ktxCases = [new Uint8Array(0), new Uint8Array(79), randomBytes(80), randomBytes(512)];
const magic = [0xAB, 0x4B, 0x54, 0x58, 0x20, 0x32, 0x30, 0xBB, 0x0D, 0x0A, 0x1A, 0x0A];
for (let i = 0; i < 30; i++) {
  const b = randomBytes(80 + (rnd() % 1024));
  b.set(magic);
  const dv = new DataView(b.buffer);
  dv.setUint32(20, 4 + (rnd() % 256), true);
  dv.setUint32(24, 4 + (rnd() % 256), true);
  dv.setUint32(36, 1, true);
  dv.setUint32(40, 1 + (rnd() % 12), true);
  ktxCases.push(b);
}
const huge = new Uint8Array(80);
huge.set(magic);
new DataView(huge.buffer).setUint32(20, 0xFFFFFFFF, true);
new DataView(huge.buffer).setUint32(24, 0xFFFFFFFF, true);
new DataView(huge.buffer).setUint32(36, 1, true);
new DataView(huge.buffer).setUint32(40, 1, true);
ktxCases.push(huge);
for (const aux of [0, 1, 2, 3]) {
  for (const b of ktxCases) {
    if (call(ktx2, 2, b, aux) !== null) throw new Error(`KTX2 accepted corrupt input (fmt ${aux})`);
    cases++;
  }
}
// Draco: parsing the glTF JSON must be linear in its length. Copying the rest
// of the document for every number made large assets take hundreds of ms.
const numbers = JSON.stringify({ meshes: [], bufferViews: [], extras: new Array(120000).fill(1234567) });
const json = Buffer.from(numbers.padEnd((numbers.length + 3) & ~3, ' '));
const glb = Buffer.alloc(20 + json.length);
glb.writeUInt32LE(0x46546C67, 0);
glb.writeUInt32LE(2, 4);
glb.writeUInt32LE(glb.length, 8);
glb.writeUInt32LE(json.length, 12);
glb.writeUInt32LE(0x4E4F534A, 16);
json.copy(glb, 20);
const began = performance.now();
if (call(draco, 1, glb) === null) throw new Error('Draco rejected a valid JSON with many numbers');
const spent = performance.now() - began;
if (spent > 250) throw new Error(`Draco JSON parsing is not linear: ${spent.toFixed(0)} ms`);

console.log(`ok: ${cases} corrupt/truncated/random codec inputs rejected without traps`);
