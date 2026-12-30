// Generates js/web/assets/animated-cube.glb: a tiny self-contained glTF 2.0
// asset with one PBR cube and a looping Y-rotation clip for the package examples.
import fs from 'node:fs';
import path from 'node:path';

const out = path.resolve(process.argv[2] || 'js/web/assets/animated-cube.glb');
const p = [], n = [], ix = [];
// Six faces of a 1.2-unit cube (4 vertices each, CCW from outside).
const faces = [
  [[0, 0, 1], [[-0.6, -0.6, 0.6], [0.6, -0.6, 0.6], [0.6, 0.6, 0.6], [-0.6, 0.6, 0.6]]],
  [[0, 0, -1], [[0.6, -0.6, -0.6], [-0.6, -0.6, -0.6], [-0.6, 0.6, -0.6], [0.6, 0.6, -0.6]]],
  [[0, 1, 0], [[-0.6, 0.6, 0.6], [0.6, 0.6, 0.6], [0.6, 0.6, -0.6], [-0.6, 0.6, -0.6]]],
  [[0, -1, 0], [[-0.6, -0.6, -0.6], [0.6, -0.6, -0.6], [0.6, -0.6, 0.6], [-0.6, -0.6, 0.6]]],
  [[1, 0, 0], [[0.6, -0.6, 0.6], [0.6, -0.6, -0.6], [0.6, 0.6, -0.6], [0.6, 0.6, 0.6]]],
  [[-1, 0, 0], [[-0.6, -0.6, -0.6], [-0.6, -0.6, 0.6], [-0.6, 0.6, 0.6], [-0.6, 0.6, -0.6]]],
];
for (const [normal, quad] of faces) {
  const b = p.length / 3;
  for (const v of quad) { p.push(...v); n.push(...normal); }
  ix.push(b, b + 1, b + 2, b, b + 2, b + 3);
}
// Smooth ping-pong loop: 0 -> 45° -> 90° -> 45° -> 0 so t=1 differs from t=0.
const times = [0, 1, 2, 3, 4];
const angles = [0, Math.PI / 4, Math.PI / 2, Math.PI / 4, 0];
const quats = angles.flatMap(a => [0, Math.sin(a / 2), 0, Math.cos(a / 2)]);
const chunks = [
  Buffer.from(new Float32Array(p).buffer),
  Buffer.from(new Float32Array(n).buffer),
  Buffer.from(new Uint16Array(ix).buffer),
  Buffer.from(new Float32Array(times).buffer),
  Buffer.from(new Float32Array(quats).buffer),
];
const offsets = [];
let at = 0;
for (const c of chunks) { offsets.push(at); at += c.length + (4 - c.length % 4) % 4; }
const bin = Buffer.alloc(at);
chunks.forEach((c, i) => c.copy(bin, offsets[i]));
const json = {
  asset: { version: '2.0', generator: 'cherry3d-api-example' },
  scene: 0,
  scenes: [{ nodes: [0] }],
  nodes: [{ mesh: 0, name: 'SpinningCube' }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: 0 }] }],
  materials: [{ pbrMetallicRoughness: {
    baseColorFactor: [0.9, 0.38, 0.12, 1], metallicFactor: 0.1, roughnessFactor: 0.5 } }],
  buffers: [{ byteLength: bin.length }],
  bufferViews: chunks.map((c, i) => ({ buffer: 0, byteOffset: offsets[i], byteLength: c.length })),
  accessors: [
    { bufferView: 0, componentType: 5126, count: p.length / 3, type: 'VEC3', min: [-0.6, -0.6, -0.6], max: [0.6, 0.6, 0.6] },
    { bufferView: 1, componentType: 5126, count: n.length / 3, type: 'VEC3' },
    { bufferView: 2, componentType: 5123, count: ix.length, type: 'SCALAR' },
    { bufferView: 3, componentType: 5126, count: times.length, type: 'SCALAR', min: [0], max: [4] },
    { bufferView: 4, componentType: 5126, count: quats.length / 4, type: 'VEC4' },
  ],
  animations: [{ name: 'Spin', samplers: [{ input: 3, output: 4, interpolation: 'LINEAR' }],
    channels: [{ sampler: 0, target: { node: 0, path: 'rotation' } }] }],
};
let j = Buffer.from(JSON.stringify(json), 'utf8');
while (j.length % 4) j = Buffer.concat([j, Buffer.from(' ')]);
const head = Buffer.alloc(12);
head.write('glTF', 0, 'ascii'); head.writeUInt32LE(2, 4);
head.writeUInt32LE(12 + 8 + j.length + 8 + bin.length, 8);
const jh = Buffer.alloc(8); jh.writeUInt32LE(j.length, 0); jh.write('JSON', 4, 'ascii');
const bh = Buffer.alloc(8); bh.writeUInt32LE(bin.length, 0); bh.write('BIN\0', 4, 'ascii');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, Buffer.concat([head, jh, j, bh, bin]));
console.log('wrote', out, head.readUInt32LE(8), 'bytes');
