// Generates small glTF 2.0 binary fixtures with one UV sphere and one KHR
// material extension, for pixel parity checks of the WebGPU PBR variants
// against WebGL2 and three.js r188. Exports `buildFixture(dir, name, ext)`.
import fs from 'node:fs';
import path from 'node:path';

const f32 = nums => Buffer.from(new Float32Array(nums).buffer);
const u16 = nums => Buffer.from(new Uint16Array(nums).buffer);
const u32 = nums => Buffer.from(new Uint32Array(nums).buffer);

export function sphere(segments = 24, rings = 16) {
  const pos = [], nrm = [], uv = [], idx = [];
  for (let y = 0; y <= rings; y++) {
    const v = y / rings, phi = Math.PI * v;
    for (let x = 0; x <= segments; x++) {
      const u = x / segments, theta = 2 * Math.PI * u;
      const nx = -Math.sin(phi) * Math.cos(theta), ny = Math.cos(phi), nz = Math.sin(phi) * Math.sin(theta);
      pos.push(nx, ny, nz); nrm.push(nx, ny, nz); uv.push(u, v);
    }
  }
  for (let y = 0; y < rings; y++) for (let x = 0; x < segments; x++) {
    const a = y * (segments + 1) + x, b = a + segments + 1;
    idx.push(a, a + 1, b, b, a + 1, b + 1);
  }
  return { pos, nrm, uv, idx };
}

export function buildFixture(dir, name, extension) {
  const { pos, nrm, uv, idx } = sphere();
  const pad = b => Buffer.concat([b, Buffer.alloc((4 - b.length % 4) % 4)]);
  const parts = [], views = [], accessors = [];
  let off = 0;
  const add = (buf, target, type, count, extra = {}) => {
    const p = pad(buf);
    views.push({ buffer: 0, byteOffset: off, byteLength: buf.length, target });
    accessors.push({ bufferView: views.length - 1, componentType: type === 'SCALAR' ? 5123 : 5126,
      count, type, ...extra });
    parts.push(p); off += p.length;
    return accessors.length - 1;
  };
  const pAcc = add(f32(pos), 34962, 'VEC3', pos.length / 3,
    { min: [-1, -1, -1], max: [1, 1, 1] });
  const nAcc = add(f32(nrm), 34962, 'VEC3', nrm.length / 3);
  const tAcc = add(f32(uv), 34962, 'VEC2', uv.length / 2);
  const iAcc = add(u16(idx), 34963, 'SCALAR', idx.length);
  const material = {
    name,
    pbrMetallicRoughness: { baseColorFactor: [0.62, 0.58, 0.52, 1], metallicFactor: 0.1, roughnessFactor: 0.38 },
  };
  const extensionsUsed = [];
  if (extension) {
    material.extensions = { [extension.key]: extension.value };
    extensionsUsed.push(extension.key);
  }
  const doc = {
    asset: { version: '2.0', generator: 'cherry3d wgpu-fx fixtures' },
    scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, scale: [1.1, 1.1, 1.1] }],
    meshes: [{ primitives: [{ attributes: { POSITION: pAcc, NORMAL: nAcc, TEXCOORD_0: tAcc },
      indices: iAcc, material: 0 }] }],
    materials: [material], buffers: [{ byteLength: off }],
    bufferViews: views, accessors,
    ...(extensionsUsed.length ? { extensionsUsed } : {}),
  };
  const blob = Buffer.concat(parts);
  doc.buffers[0].byteLength = blob.length;
  const json = pad(Buffer.from(JSON.stringify(doc)));
  const bin = pad(blob);
  const total = 12 + 8 + json.length + 8 + bin.length;
  const header = Buffer.alloc(20);
  header.write('glTF', 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(total, 8);
  header.writeUInt32LE(12 + 8 + json.length + 8 + bin.length, 12);
  header.writeUInt32LE(json.length, 16);
  const jsonChunk = Buffer.alloc(8);
  jsonChunk.writeUInt32LE(json.length, 0); jsonChunk.write('JSON', 4);
  const binChunk = Buffer.alloc(8);
  binChunk.writeUInt32LE(bin.length, 0); binChunk.writeUInt32LE(0x004E4942, 4);
  const file = Buffer.concat([header, jsonChunk, json, binChunk, bin]);
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, `${name}.glb`);
  fs.writeFileSync(target, file);
  return target;
}

export const MATERIALS = {
  clearcoat: { key: 'KHR_materials_clearcoat', value: { clearcoatFactor: 1, clearcoatRoughnessFactor: 0.08 } },
  transmission: { key: 'KHR_materials_transmission', value: { transmissionFactor: 0.85 } },
  iridescence: { key: 'KHR_materials_iridescence', value: { iridescenceFactor: 1, iridescenceIor: 1.3, iridescenceThicknessMinimum: 100, iridescenceThicknessMaximum: 400 } },
  sheen: { key: 'KHR_materials_sheen', value: { sheenColorFactor: [0.9, 0.3, 0.6], sheenRoughnessFactor: 0.4 } },
  specular: { key: 'KHR_materials_specular', value: { specularFactor: 1, specularColorFactor: [0.9, 0.7, 0.4] } },
  unlit: { key: 'KHR_materials_unlit', value: {} },
};

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = process.argv[2] || '/home/jp/.cache/c3d-wt/tmp/c3d-wgpu-fx';
  buildFixture(dir, 'base', null);
  for (const [name, ext] of Object.entries(MATERIALS)) buildFixture(dir, name, ext);
  console.log(dir);
}
