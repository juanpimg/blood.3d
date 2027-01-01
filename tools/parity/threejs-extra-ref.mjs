#!/usr/bin/env node
// Reference output from three.js r188 loaders on the shared extra fixtures.
// Usage: THREE_REF=/path/to/three node tools/parity/threejs-extra-ref.mjs [family]
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const FIX = path.join(ROOT, 'pkg/cherry3d/loaders/formats/extra/fixtures');
const THREE = process.env.THREE_REF || '/home/jp/.cache/c3d-wt/tmp/node_modules/three';
const A = p => path.join(THREE, 'examples/jsm/loaders', p);
const read = n => fs.readFileSync(path.join(FIX, n));
const ab = n => { const b = read(n); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const r6 = a => Array.from(a || [], v => Math.round(v * 1e6) / 1e6);
const attrs = g => ({
  position: r6(g.getAttribute('position')?.array),
  normal: r6(g.getAttribute('normal')?.array),
  color: r6(g.getAttribute('color')?.array),
  index: Array.from(g.getIndex()?.array || []),
});

globalThis.ProgressEvent = globalThis.ProgressEvent || class ProgressEvent {};

const family = process.argv[2] || 'all';
const out = {};

if (family === 'all' || family === 'xyz') {
  const { XYZLoader } = await import(A('XYZLoader.js'));
  out.xyz = attrs(new XYZLoader().parse(read('points.xyz').toString('utf8')));
}
if (family === 'all' || family === 'pcd') {
  const { PCDLoader } = await import(A('PCDLoader.js'));
  const L = new PCDLoader();
  out.pcd_ascii = attrs(L.parse(ab('cloud.pcd')).geometry);
  out.pcd_binary = attrs(L.parse(ab('cloud_bin.pcd')).geometry);
  out.pcd_lzf = attrs(L.parse(ab('cloud_lzf.pcd')).geometry);
}
if (family === 'all' || family === 'pdb') {
  const { PDBLoader } = await import(A('PDBLoader.js'));
  const r = new PDBLoader().parse(read('molecule.pdb').toString('utf8'));
  out.pdb_atoms = attrs(r.geometryAtoms);
  out.pdb_bonds = attrs(r.geometryBonds);
}
if (family === 'all' || family === 'vtk') {
  const { VTKLoader } = await import(A('VTKLoader.js'));
  out.vtk_ascii = attrs(new VTKLoader().parse(ab('poly.vtk')));
}
if (family === 'all' || family === 'nrrd') {
  const { NRRDLoader } = await import(A('NRRDLoader.js'));
  const L = new NRRDLoader();
  for (const n of ['vol.nrrd', 'vol_gz.nrrd', 'vol_ascii.nrrd']) {
    const v = L.parse(ab(n));
    out[n] = { sizes: v.header.sizes, type: v.header.type, encoding: v.header.encoding,
      dimensions: v.dimensions, spacing: v.spacing, data: r6(v.data) };
  }
}
if (family === 'all' || family === 'bvh') {
  const { BVHLoader } = await import(A('BVHLoader.js'));
  const r = new BVHLoader().parse(read('walk.bvh').toString('utf8'));
  out.bvh = { duration: r.clip.duration, tracks: r.clip.tracks.map(t => ({
    name: t.name, times: r6(t.times), values: r6(t.values)
  })) };
}
if (family === 'all' || family === 'mdd') {
  const { MDDLoader } = await import(A('MDDLoader.js'));
  const r = new MDDLoader().parse(ab('cube.mdd'));
  out.mdd = { morphTargets: r.morphTargets.map(a => r6(a.array)),
    times: r6(r.clip.tracks[0].times) };
}
if (family === 'all' || family === 'ldraw') {
  const { LDrawLoader } = await import(A('LDrawLoader.js'));
  const { LDrawConditionalLineMaterial } = await import(
    path.join(THREE, 'examples/jsm/materials/LDrawConditionalLineMaterial.js'));
  const { LoadingManager } = await import(path.join(THREE, 'build/three.module.js'));
  const sub = read('sub.dat').toString('utf8');
  const manager = new LoadingManager();
  manager.setURLModifier(url => url.endsWith('sub.dat')
    ? 'data:text/plain;base64,' + Buffer.from(sub).toString('base64') : url);
  const L = new LDrawLoader(manager);
  L.setConditionalLineMaterial(LDrawConditionalLineMaterial);
  const group = await new Promise((res, rej) => L.load('data:text/plain;base64,' +
    Buffer.from(read('part.ldr')).toString('base64'), res, undefined, rej));
  const meshes = [];
  group.traverse(o => { if (o.isMesh) meshes.push(attrs(o.geometry)); });
  out.ldraw = { meshCount: meshes.length, meshes };
}
if (family === 'all' || family === 'vrml') {
  const { VRMLLoader } = await import(A('VRMLLoader.js'));
  const group = new VRMLLoader().parse(read('cube.wrl').toString('utf8'));
  const meshes = [];
  group.traverse(o => {
    if (o.isMesh) meshes.push({ position: r6(o.geometry.getAttribute('position').array),
      index: Array.from(o.geometry.getIndex()?.array || []), matrix: r6(o.matrixWorld.elements) });
  });
  out.vrml = meshes;
}
if (family === 'all' || family === 'scene') {
  const { ObjectLoader } = await import(path.join(THREE, 'src/loaders/ObjectLoader.js'));
  const { MaterialLoader } = await import(path.join(THREE, 'src/loaders/MaterialLoader.js'));
  const j = JSON.parse(read('scene.json').toString('utf8'));
  const mat = new MaterialLoader().parse(j.materials[0]);
  const obj = await new Promise((res, rej) => new ObjectLoader().parse(j, res, rej));
  out.material = { type: mat.type, color: mat.color.getHex(), roughness: mat.roughness,
    metalness: mat.metalness, opacity: mat.opacity, transparent: mat.transparent };
  out.scene = [];
  obj.traverse(o => out.scene.push({ type: o.type, name: o.name,
    matrix: r6(o.matrix.elements), color: o.color ? o.color.getHex() : undefined,
    intensity: o.intensity, fov: o.fov, geometry: o.geometry ? attrs(o.geometry) : undefined }));
}

console.log(JSON.stringify(out, null, 1));
