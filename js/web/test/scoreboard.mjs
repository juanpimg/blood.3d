// Reproducible cherry3d vs three.js r188 scoreboard. Active defeat hunting.
//
//   node js/web/test/scoreboard.mjs [--only id] [--json] [--loads=N] [--frames=N]
//
// One command starts a fresh headless Chrome, serves the shared browser harness
// (scoreboard-harness.js), generates deterministic GLB fixtures in $TMPDIR,
// measures download size (brotli q11), time to first frame, CPU/wall/GPU ms per
// frame, memory, garbage, stability and pixel parity on WebGL2 and WebGPU, and
// publishes docs/scoreboard.md + docs/scoreboard.json (< 1 MB).
//
// Reuses existing harnesses: js/web/test/wgpu-harness.mjs (Chrome/CDP launch),
// bench/browser/suite-common.js (stats / comparePixels), bench/browser/
// exact-scene-fixture.js + exact-render.js (neutral PBR Q16 reference), and the
// scene descriptions of bench-crowd.mjs, lights-bench.mjs, bench-post.mjs and
// bench-three.mjs (adapted in scoreboard-harness.js).
//
// Every scene is validated (non-background pixels, colour diversity, animation
// change, draws/triangles > 0 and equal, GL/console errors, MAE <= 2) before
// timing; non-equivalent scenes are reported as "no válida", never as wins.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { launch } from './wgpu-harness.mjs';
import { stats } from '../../../bench/browser/suite-common.js';
import { EXACT_SCENE_FIXTURE } from '../../../bench/browser/exact-scene-fixture.js';
import { sceneBytesJs, compareSceneBytes } from '../../../bench/browser/exact-render.js';

const args = process.argv.slice(2);
const arg = (n, d) => { const i = args.indexOf(n); return i >= 0 && i + 1 < args.length ? args[i + 1] : d; };
const flag = n => args.includes(n);
const ONLY = arg('--only', '');
const JSON_OUT = flag('--json');
const LOADS = Math.max(5, Number(arg('--loads', '5')));
const FRAMES = Math.max(16, Number(arg('--frames', '240')));
const W = 1920, H = 1080;
const REPO = path.resolve(arg('--repo', path.resolve(new URL('.', import.meta.url).pathname, '../../..')));
const TMP = process.env.TMPDIR || '/home/jp/.cache/c3d-wt/tmp';
const FX = path.join(TMP, 'scoreboard-fixtures');
const SHOTS = path.join(TMP, 'scoreboard-shots');
const THREE_DIR = path.resolve(arg('--three',
  [path.join(TMP, 'node_modules/three'), '/home/jp/.cache/c3d-wt/tmp/node_modules/three']
    .find(p => fs.existsSync(path.join(p, 'build/three.module.js'))) || ''));
const ESBUILD = arg('--esbuild', [
  '/home/jp/.npm/_npx/1bbd4feae803c2bb/node_modules/esbuild/bin/esbuild',
].find(p => fs.existsSync(p)) || '');
if (!fs.existsSync(path.join(THREE_DIR, 'build/three.module.js'))) {
  console.error('scoreboard: three.js r188 not found; pass --three <dir>');
  process.exit(2);
}
const ADDONS = path.join(THREE_DIR, 'examples/jsm');
const br11 = b => zlib.brotliCompressSync(b, {
  params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: b.length },
}).length;

// ---- deterministic GLB / PNG fixtures (same CRC/chunk pattern as lights-bench.mjs) ----
const crcT = (() => { const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t; })();
const crc32 = b => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => {
  const o = Buffer.alloc(12 + data.length);
  o.writeUInt32BE(data.length, 0); o.write(type, 4, 'ascii'); data.copy(o, 8);
  o.writeUInt32BE(crc32(o.subarray(4, 8 + data.length)), 8 + data.length); return o;
};
function pngChecker(size) {
  const raw = Buffer.alloc(size * (1 + size * 4));
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const o = y * (1 + size * 4) + 1 + x * 4, c = ((x >> 5) + (y >> 5)) & 1;
    raw[o] = c ? 210 : 45; raw[o + 1] = c ? 120 : 175; raw[o + 2] = c ? 60 : 235; raw[o + 3] = 255;
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0); head.writeUInt32BE(size, 4); head.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
function makeGlb(json, bin) {
  const pad = (n, b) => Buffer.alloc((4 - (n % 4)) % 4, b);
  const j = Buffer.from(JSON.stringify(json)), jp = pad(j.length, 0x20), bp = pad(bin.length, 0);
  const total = 12 + 8 + j.length + jp.length + 8 + bin.length + bp.length;
  const out = Buffer.alloc(total);
  out.write('glTF', 0, 'ascii'); out.writeUInt32LE(2, 4); out.writeUInt32LE(total, 8);
  out.writeUInt32LE(j.length + jp.length, 12); out.write('JSON', 16, 'ascii');
  j.copy(out, 20); jp.copy(out, 20 + j.length);
  const bo = 20 + j.length + jp.length;
  out.writeUInt32LE(bin.length + bp.length, bo); out.write('BIN\0', bo + 4, 'ascii');
  bin.copy(out, bo + 8);
  return out;
}
function makeHeavyGlb() {
  const p = [], n = [], uv = [], idx = [];
  const base = p.length / 3;
  p.push(-3, -1.7, -0.6, 3, -1.7, -0.6, 3, 1.7, -0.6, -3, 1.7, -0.6);
  for (let k = 0; k < 4; k++) n.push(0, 0, 1);
  uv.push(0, 0, 1, 0, 1, 1, 0, 1);
  idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  const seg = 10, ring = 7;
  for (let sy = 0; sy < 5; sy++) for (let sx = 0; sx < 8; sx++) {
    const cx = -2.2 + sx * 0.63, cy = -1.2 + sy * 0.6, cz = 0.15, r = 0.24;
    const off = p.length / 3;
    for (let y = 0; y <= ring; y++) {
      const phi = y / ring * Math.PI;
      for (let x = 0; x <= seg; x++) {
        const th = x / seg * Math.PI * 2;
        const nx = Math.sin(phi) * Math.cos(th), ny = Math.cos(phi), nz = Math.sin(phi) * Math.sin(th);
        p.push(cx + nx * r, cy + ny * r, cz + nz * r); n.push(nx, ny, nz);
        uv.push(x / seg, y / ring);
      }
    }
    for (let y = 0; y < ring; y++) for (let x = 0; x < seg; x++) {
      const a = off + y * (seg + 1) + x, b = a + seg + 1;
      idx.push(a, a + 1, b, a + 1, b + 1, b); // counter-clockwise seen from outside
    }
  }
  const bp = Buffer.from(new Float32Array(p).buffer), bn = Buffer.from(new Float32Array(n).buffer);
  const bu = Buffer.from(new Float32Array(uv).buffer), bi = Buffer.from(new Uint32Array(idx).buffer);
  let off = 0;
  const view = buf => { const v = { buffer: 0, byteOffset: off, byteLength: buf.length,
    target: buf === bi ? 34963 : 34962 }; off += buf.length; return v; };
  const parts = [bp, bn, bu, bi], views = [view(bp), view(bn), view(bu), view(bi)];
  const acc = (v, type, count, comp, mn, mx) => ({ bufferView: v, componentType: comp, count, type,
    ...(mn ? { min: mn, max: mx } : {}) });
  const accessors = [
    acc(0, 'VEC3', p.length / 3, 5126, [-3, -1.7, -1], [3, 1.7, 1]),
    acc(1, 'VEC3', n.length / 3, 5126), acc(2, 'VEC2', uv.length / 2, 5126),
    acc(3, 'SCALAR', idx.length, 5125),
  ];
  const json = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 },
      indices: 3, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.85, 0.85, 0.85, 1],
      metallicFactor: 0, roughnessFactor: 0.9 } }],
    buffers: [{ byteLength: off }], bufferViews: views, accessors };
  return makeGlb(json, Buffer.concat(parts));
}
function makeBoxPrimitive(parts, views, accessors, extras = {}) {
  const p = new Float32Array([-0.5,-0.5, 0.5, 0.5,-0.5,0.5, 0.5,0.5,0.5, -0.5,0.5,0.5,
    -0.5,-0.5,-0.5, 0.5,-0.5,-0.5, 0.5,0.5,-0.5, -0.5,0.5,-0.5]);
  const n = new Float32Array([0,0,1, 0,0,1, 0,0,1, 0,0,1, 0,0,-1, 0,0,-1, 0,0,-1, 0,0,-1]);
  const uv = new Float32Array([0,0, 1,0, 1,1, 0,1, 0,0, 1,0, 1,1, 0,1]);
  const idx = new Uint16Array([0,1,2, 0,2,3, 4,6,5, 4,7,6, 0,4,5, 0,5,1,
    1,5,6, 1,6,2, 2,6,7, 2,7,3, 3,7,4, 3,4,0]);
  const add = b => { views.push({ buffer: 0, byteOffset: parts.reduce((s, x) => s + x.length, 0),
    byteLength: b.length, target: b === idx ? 34963 : 34962 }); parts.push(b); return views.length - 1; };
  const acc = (v, type, count, comp, extra = {}) => {
    accessors.push({ bufferView: v, componentType: comp, count, type, ...extra }); return accessors.length - 1; };
  const vp = add(Buffer.from(p.buffer)), vn = add(Buffer.from(n.buffer));
  const vu = add(Buffer.from(uv.buffer)), vi = add(Buffer.from(idx.buffer));
  const attributes = { POSITION: acc(vp, 'VEC3', 8, 5126, { min: [-0.5,-0.5,-0.5], max: [0.5,0.5,0.5] }),
    NORMAL: acc(vn, 'VEC3', 8, 5126), TEXCOORD_0: acc(vu, 'VEC2', 8, 5126) };
  Object.assign(attributes, extras.attributes || {});
  return { attributes, indices: acc(vi, 'SCALAR', idx.length, 5123) };
}
function makeSkinGlb() {
  const parts = [], views = [], accessors = [];
  const joints = new Uint8Array(8 * 4), weights = new Float32Array(8 * 4);
  for (let i = 0; i < 8; i++) weights[i * 4] = 1;
  const addRaw = b => { views.push({ buffer: 0, byteOffset: parts.reduce((s, x) => s + x.length, 0),
    byteLength: b.length }); parts.push(b); return views.length - 1; };
  const vj = addRaw(Buffer.from(joints)), vw = addRaw(Buffer.from(weights.buffer));
  accessors.push({ bufferView: vj, componentType: 5121, count: 8, type: 'VEC4' });
  accessors.push({ bufferView: vw, componentType: 5126, count: 8, type: 'VEC4' });
  const prim = makeBoxPrimitive(parts, views, accessors, {
    attributes: { JOINTS_0: accessors.length - 2, WEIGHTS_0: accessors.length - 1 },
  });
  prim.material = 0;
  const vibm = addRaw(Buffer.from(new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]).buffer));
  accessors.push({ bufferView: vibm, componentType: 5126, count: 1, type: 'MAT4' });
  const vrot = addRaw(Buffer.from(new Float32Array([0,0,0,1, 0,0,0.7071068,0.7071068]).buffer));
  accessors.push({ bufferView: vrot, componentType: 5126, count: 2, type: 'VEC4' });
  const vtime = addRaw(Buffer.from(new Float32Array([0, 1]).buffer));
  accessors.push({ bufferView: vtime, componentType: 5126, count: 2, type: 'SCALAR', min: [0], max: [1] });
  const json = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, skin: 0, children: [1] }, { translation: [0, 0, 0], rotation: [0, 0, 0, 1] }],
    meshes: [{ primitives: [prim] }],
    skins: [{ inverseBindMatrices: vibm, joints: [1] }],
    animations: [{ samplers: [{ input: accessors.length - 1, output: accessors.length - 2, interpolation: 'LINEAR' }],
      channels: [{ sampler: 0, target: { node: 1, path: 'rotation' } },
        { sampler: 0, target: { node: 0, path: 'rotation' } }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.9, 0.38, 0.12, 1], metallicFactor: 0, roughnessFactor: 0.8 } }],
    buffers: [{ byteLength: parts.reduce((s, x) => s + x.length, 0) }], bufferViews: views, accessors };
  return makeGlb(json, Buffer.concat(parts));
}
function makeMorphGlb() {
  const parts = [], views = [], accessors = [];
  const prim = makeBoxPrimitive(parts, views, accessors);
  prim.material = 0;
  const d1 = new Float32Array(8 * 3), d2 = new Float32Array(8 * 3);
  for (let i = 0; i < 8; i++) {
    d1[i * 3 + 1] = 0.35 * (i & 2 ? 1 : -1); d2[i * 3 + 0] = 0.35 * (i & 1 ? 1 : -1);
  }
  const add = (b, count, type) => {
    views.push({ buffer: 0, byteOffset: parts.reduce((s, x) => s + x.length, 0), byteLength: b.length });
    parts.push(b);
    return accessors.push({ bufferView: views.length - 1, componentType: 5126, count, type }) - 1;
  };
  prim.targets = [{ POSITION: add(Buffer.from(d1.buffer), 8, 'VEC3') },
    { POSITION: add(Buffer.from(d2.buffer), 8, 'VEC3') }];
  const vw = add(Buffer.from(new Float32Array([0, 0, 1, 0.5]).buffer), 4, 'SCALAR');
  const vt = add(Buffer.from(new Float32Array([0, 1]).buffer), 2, 'SCALAR');
  const json = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [prim], weights: [0, 0] }],
    animations: [{ samplers: [{ input: vt, output: vw, interpolation: 'LINEAR' }],
      channels: [{ sampler: 0, target: { node: 0, path: 'weights' } }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.9, 0.38, 0.12, 1], metallicFactor: 0, roughnessFactor: 0.8 } }],
    buffers: [{ byteLength: parts.reduce((s, x) => s + x.length, 0) }], bufferViews: views, accessors };
  return makeGlb(json, Buffer.concat(parts));
}
function makeBigTexGlb(size = 2048) {
  const parts = [], views = [], accessors = [];
  const prim = makeBoxPrimitive(parts, views, accessors);
  prim.material = 0;
  const png = pngChecker(size), off = parts.reduce((s, x) => s + x.length, 0);
  parts.push(png); views.push({ buffer: 0, byteOffset: off, byteLength: png.length });
  const json = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [prim] }],
    materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 0.8 } }],
    textures: [{ source: 0 }], images: [{ bufferView: views.length - 1, mimeType: 'image/png' }],
    buffers: [{ byteLength: parts.reduce((s, x) => s + x.length, 0) }], bufferViews: views, accessors };
  return makeGlb(json, Buffer.concat(parts));
}
function generateFixtures() {
  fs.mkdirSync(FX, { recursive: true });
  fs.mkdirSync(SHOTS, { recursive: true });
  const files = { heavy: makeHeavyGlb(), skin: makeSkinGlb(), morph: makeMorphGlb(), bigtex: makeBigTexGlb() };
  for (const [k, v] of Object.entries(files)) {
    const p = path.join(FX, k + '.glb');
    if (!fs.existsSync(p) || !fs.readFileSync(p).equals(v)) fs.writeFileSync(p, v);
  }
}
generateFixtures();

// ---- download size (brotli q11, minified + tree-shaken three.js) ----
function threeBundle(entry, out) {
  if (!ESBUILD) return null;
  const r = spawnSync(ESBUILD, [entry, '--bundle', '--minify', '--format=esm', '--platform=browser',
    '--outfile=' + out], { encoding: 'utf8', cwd: TMP });
  if (r.status !== 0) throw new Error('esbuild: ' + (r.stderr || r.error));
  return fs.readFileSync(out);
}
function measureDownloads() {
  const repoJs = b => br11(fs.readFileSync(path.join(REPO, b)));
  const cMinJs = repoJs('js/web/index.js');
  // The variants index.js picks by itself; variants-browser-test proves they draw
  // the same pixels as the full build.
  const cCore = repoJs('js/web/dist/cherry3d-core.wasm'), cGltf = repoJs('js/web/dist/cherry3d-gltf.wasm');
  const cLoad = repoJs('js/web/dist/load.js'), cWorkers = repoJs('js/web/dist/workers.js');
  const srcDir = path.join(TMP, 'scoreboard-bundles'); fs.mkdirSync(srcDir, { recursive: true });
  fs.writeFileSync(path.join(srcDir, 'min.js'), `import * as THREE from '${path.join(THREE_DIR, 'build/three.module.js')}';
const r = new THREE.WebGLRenderer({antialias:false});
const s = new THREE.Scene(), c = new THREE.PerspectiveCamera(50,1,0.1,100);
s.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({color:0xff8833})));
r.render(s,c);`);
  fs.writeFileSync(path.join(srcDir, 'gltf.js'), `import * as THREE from '${path.join(THREE_DIR, 'build/three.module.js')}';
import {GLTFLoader} from '${path.join(ADDONS, 'loaders/GLTFLoader.js')}';
import {DRACOLoader} from '${path.join(ADDONS, 'loaders/DRACOLoader.js')}';
import {KTX2Loader} from '${path.join(ADDONS, 'loaders/KTX2Loader.js')}';
const r = new THREE.WebGLRenderer({antialias:false});
const l = new GLTFLoader().setDRACOLoader(new DRACOLoader()).setKTX2Loader(new KTX2Loader().detectSupport(r));
l.load('a.glb', g => r.render(g.scene, new THREE.PerspectiveCamera()));`);
  const tMin = threeBundle(path.join(srcDir, 'min.js'), path.join(srcDir, 'min.out.js'));
  const tGltf = threeBundle(path.join(srcDir, 'gltf.js'), path.join(srcDir, 'gltf.out.js'));
  const row = (id, cherryBytes, threeBytes, detail) => ({
    id, label: id === 'download_min' ? 'descarga mínima' : 'descarga con glTF',
    metric: id === 'download_min' ? 'descarga mínima (JS+wasm brotli q11)' : 'descarga glTF (JS+wasm+loaders brotli q11)',
    unit: 'bytes brotli', conditions: 'página mínima / página glTF, three.js r188 tree-shaken y minificado con esbuild',
    cherry: { median: cherryBytes, interval: [cherryBytes, cherryBytes], detail },
    three: { median: threeBytes, interval: [threeBytes, threeBytes], detail: 'three.module.js bundle' },
    ratio: +(threeBytes / cherryBytes).toFixed(3),
    cause: id === 'download_min' ? 'wasm de runtime completo frente al bundle ES mínimo de r188'
      : 'wasm + loaders/workers frente al bundle glTF de r188',
    fixFile: id === 'download_min' ? 'examples/web-runtime/main.blood, js/web/build.sh'
      : 'js/web/load.js, examples/web-runtime/codec.blood',
    verdict: threeBytes / cherryBytes >= 1.05 ? 'gana' : threeBytes / cherryBytes <= 0.95 ? 'pierde' : 'empata',
  });
  return [
    row('download_min', cMinJs + cCore, tMin ? br11(tMin) : 0,
      { 'index.js': cMinJs, 'cherry3d-core.wasm': cCore }),
    row('download_gltf', cMinJs + cGltf + cLoad + cWorkers, tGltf ? br11(tGltf) : 0,
      { 'index.js': cMinJs, 'cherry3d-gltf.wasm': cGltf, 'load.js': cLoad, 'workers.js': cWorkers }),
  ];
}

// ---- case catalog ----
const CASES = [
  { id: 'download_min', label: 'tamaño de descarga mínima', kind: 'static' },
  { id: 'download_gltf', label: 'tamaño de descarga con glTF', kind: 'static' },
  { id: 'first_frame', label: 'tiempo hasta primer frame (GLB+HDR)', kind: 'first', animated: false,
    cause: 'carga GLB+HDR y compilación de shaders en el arranque', fixFile: 'js/web/load.js, examples/web-runtime/gltf_load.blood' },
  { id: 'meshes_1', label: '1 malla', kind: 'frame', animated: false },
  { id: 'meshes_400', label: '400 mallas distintas', kind: 'frame', animated: false },
  { id: 'meshes_10000', label: '10 000 mallas distintas', kind: 'frame', animated: false, heavy: true,
    cause: 'coste por draw call / plan de lote en el mesh store', fixFile: 'examples/web-runtime/store_frame.blood' },
  { id: 'instanced', label: '4 000 instanciadas', kind: 'frame', animated: false },
  { id: 'moving_10000', label: '10 000 mallas moviéndose', kind: 'frame', animated: true, heavy: true,
    cause: 'actualización de 10 000 matrices por frame en Blood', fixFile: 'examples/web-runtime/crowd.blood, store.blood' },
  { id: 'materials_many', label: '64 materiales distintos', kind: 'frame', animated: false,
    cause: 'MAX_MATERIALS=32 en el estado del runtime web', fixFile: 'examples/web-runtime/abi.blood, js/web/api.js' },
  { id: 'transparent', label: '400 transparentes ordenadas', kind: 'frame', animated: false,
    cause: 'orden de mezcla y profundidad de lotes transparentes', fixFile: 'examples/web-runtime/store_frame.blood' },
  { id: 'skinning_1', label: 'skinning 1 personaje', kind: 'frame', animated: true,
    cause: 'coste del vertex shader de paletas de huesos', fixFile: 'pkg/cherry3d/host.web/gl/pbr.blood' },
  { id: 'skinning_50', label: 'skinning 50 personajes', kind: 'frame', animated: true, heavy: true,
    cause: 'crowd_gltf replica draws sin paletas de huesos por instancia', fixFile: 'examples/web-runtime/crowd.blood, gltf_anim.blood' },
  { id: 'skinning_200', label: 'skinning 200 personajes', kind: 'frame', animated: true, heavy: true,
    cause: 'crowd_gltf replica draws sin paletas de huesos por instancia', fixFile: 'examples/web-runtime/crowd.blood, gltf_anim.blood' },
  { id: 'morph', label: 'morph targets', kind: 'frame', animated: true,
    cause: 'evaluación de pesos morph en el vertex shader', fixFile: 'pkg/cherry3d/host.web/gl/pbr.blood' },
  { id: 'shadows', label: 'sombras (1 cascada / 1 shadow map 1024)', kind: 'frame', animated: false,
    cause: 'filtro PCF de 9 taps frente al PCF hardware de r188', fixFile: 'pkg/cherry3d/host.web/gl/lights.blood' },
  { id: 'lights_1', label: '1 luz puntual', kind: 'frame', animated: false,
    cause: 'modelo de atenuación/fórmula de luz frente a PointLight de r188', fixFile: 'pkg/cherry3d/host.web/gl/instanced.blood' },
  { id: 'lights_64', label: '64 luces puntuales', kind: 'frame', animated: false,
    cause: 'bucle de luces por fragmento y coste de uniforms', fixFile: 'pkg/cherry3d/host.web/gl/instanced.blood' },
  { id: 'lights_256', label: '256 luces puntuales', kind: 'frame', animated: false, heavy: true,
    cause: 'bucle de 256 luces por fragmento; r188 no compila forward WebGL2', fixFile: 'pkg/cherry3d/host.web/gl/instanced.blood' },
  { id: 'post', label: 'post completo (SSAO+bloom+DoF+TAA+FXAA)', kind: 'frame', animated: false,
    cause: 'algoritmos de post propios frente a los pases de r188', fixFile: 'examples/web-runtime/post.blood' },
  { id: 'lines', label: '400 líneas de 6 px', kind: 'frame', animated: false,
    cause: 'ancho de línea y antialiasing frente a Line2 de r188', fixFile: 'pkg/cherry3d/host.web/gl/prim.blood' },
  { id: 'points', label: '1 000 puntos', kind: 'frame', animated: false },
  { id: 'sprites', label: '600 sprites', kind: 'frame', animated: false },
  { id: 'text', label: 'texto SDF', kind: 'frame', animated: false },
  { id: 'picking', label: 'picking / raycast malla grande', kind: 'frame', animated: false },
  { id: 'dyn_geometry', label: 'actualización de geometría dinámica', kind: 'frame', animated: true },
  { id: 'textures_large', label: 'textura 2048²', kind: 'frame', animated: false,
    cause: 'muestreo de textura grande en el fragment shader PBR', fixFile: 'pkg/cherry3d/host.web/gl/pbr.blood' },
  { id: 'resize', label: 'redimensionado', kind: 'frame', animated: true },
  { id: 'leaks', label: 'crear/destruir recursos (20×/frame)', kind: 'frame', animated: false,
    cause: 'api.js no libera ranuras de geometría/material (topes fijos 32/32)', fixFile: 'js/web/api.js, examples/web-runtime/abi.blood' },
  { id: 'pbr_accuracy', label: 'exactitud PBR (DamagedHelmet+HDR)', kind: 'frame', animated: false,
    cause: 'diferencias de BRDF / IBL / tono frente a r188', fixFile: 'pkg/cherry3d/host.web/gl/pbr.blood' },
];
const BACKENDS = ['webgl2', 'webgpu'];
const wanted = ONLY ? ONLY.split(',').map(s => s.trim()) : null;
const select = c => !wanted || wanted.includes(c.id)
  || (!CASES.some(x => wanted.includes(x.id)) && wanted.some(w => c.id.startsWith(w)));

function neutralPbrReference() {
  const fx = EXACT_SCENE_FIXTURE;
  return { source: 'bench/browser/exact-scene-fixture.js (Q16.16 CPU reference)',
    width: fx.width, height: fx.height, ...compareSceneBytes(fx.expected, sceneBytesJs(fx)) };
}
const PAGE = `<!doctype html><html><head><meta charset="utf-8">
<script>window.__err=[];addEventListener('error',e=>__err.push(String(e.message||e.error)));
addEventListener('unhandledrejection',e=>__err.push(String(e.reason)));</script>
<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/webgpu":"/three/build/three.webgpu.js","three/tsl":"/three/build/three.tsl.js","three/addons/":"/three/examples/jsm/"}}</script>
</head><body><script type="module" src="/harness/scoreboard-harness.js"></script></body></html>`;

const percentile = (a, p) => { const s = a.slice().sort((x, y) => x - y);
  return +s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)].toFixed(3); };
const interval = a => a.length < 2 ? [a[0], a[0]] : [percentile(a, 0.25), percentile(a, 0.75)];
const summarize = (a, digits = 3) => !a.length ? { median: null, interval: [null, null], samples: [] }
  : { median: +stats(a).median.toFixed(digits), interval: interval(a).map(v => +Number(v).toFixed(digits)),
    samples: a.map(v => +v.toFixed(digits)) };
function verdictOf(c, t, unsupported, ci, ti) {
  if (unsupported) return 'no soportado';
  if (c == null || t == null) return 'no válida';
  if (ci && ti && ci[0] <= ti[1] && ti[0] <= ci[1]) return 'empata';
  const r = t / c;
  return r >= 1.05 ? 'gana' : r <= 0.95 ? 'pierde' : 'empata';
}
const med = xs => { const s = xs.slice().sort((a, b) => a - b); return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2; };

async function main() {
  const downloads = measureDownloads();
  const selected = CASES.filter(select);
  const cases = [];
  const openSession = async () => {
    const sess = await launch({ '/repo': REPO, '/three': THREE_DIR, '/fx': FX,
      '/harness': path.join(REPO, 'js/web/test') },
    { pages: { '/score.html': PAGE }, flags: ['--js-flags=--expose-gc --enable-precise-memory-info'] });
    await sess.goto('/score.html', 'window.scoreReady === true');
    return sess;
  };
  let s = await openSession();
  const env = await s.evalJS('window.scoreEnvironment()');
  const SPEC = {
    gltf: '/fx/heavy.glb', skinGltf: '/fx/skin.glb', morphGltf: '/fx/morph.glb',
    bigtexGltf: '/fx/bigtex.glb',
    env: '/repo/films/showcase/assets/studio_small_09_1k.hdr',
    pbrGltf: '/repo/films/showcase/assets/DamagedHelmet.glb',
  };
  console.error(`scoreboard: three r${env.threeVersion}, ${W}x${H}, ${selected.length} cases, loads=${LOADS}, frames=${FRAMES}`);
  try {
    for (const dl of downloads) cases.push(dl);
    for (const c of selected.filter(x => x.kind === 'frame')) for (const backend of BACKENDS) {
      // Chrome's GPU process keeps memory/contexts of navigated-away pages
      // until the browser exits; a 1920x1080 WebGL2 or WebGPU case plus its
      // five loads can drop the WebGPU instance of the next case. Restart
      // cleanly for every backend case so rows are independent.
      await s.close(); s = await openSession();
      const id = c.id + '@' + (backend === 'webgl2' ? 'gl2' : 'wgpu');
      const spec = { id: c.id, backend, ...SPEC, ...(c.id === 'pbr_accuracy' ? { gltf: SPEC.pbrGltf } : {}) };
      const frames = c.heavy ? Math.min(32, FRAMES) : FRAMES;
      const cherry = [], three = [], cherryCpu = [], threeCpu = [], cherryGpu = [], threeGpu = [];
      const cherryStab = [], threeStab = [], cherryGarb = [], threeGarb = [], cherryJam = [], threeJam = [];
      const cycle = { cherry: [], three: [] }, mem = { cherry: null, three: null };
      let validation = null, unsupported = null, setupError = null, info = null, bestV = 'default', variants = null, setupDone = false;
      for (let load = 0; load < LOADS; load++) {
        const order = load % 2 === 0 ? ['cherry', 'three'] : ['three', 'cherry'];
        try {
          // Fresh document per load: Chrome caps live WebGL contexts per page.
          await s.evalJS('window.scoreDispose && window.scoreDispose()').catch(() => {});
          await s.goto('/score.html', 'window.scoreReady === true');
          await new Promise(r => setTimeout(r, 60));
          if (load === 0 && !setupDone) {
            await s.evalJS(`window.scoreSetup(${JSON.stringify({ ...spec, allVariants: true })})`);
            variants = await s.evalJS('window.score.variants');
            if (variants.length > 1) {
              const scores = {};
              for (const v of variants) {
                const xs = [];
                for (let k = 0; k < 2; k++)
                  xs.push((await s.evalJS(`window.scoreMeasure('three:${v}', ${frames}, {stability:false,garbage:false,gpu:false})`)).wallMs);
                scores[v] = +med(xs).toFixed(3);
              }
              bestV = Object.entries(scores).sort((a, b) => a[1] - b[1])[0][0];
              variants = scores;
              // Rebuild with only the winning variant to release extra contexts.
              await s.evalJS('window.scoreDispose && window.scoreDispose()').catch(() => {});
              await s.goto('/score.html', 'window.scoreReady === true');
            }
          }
          await s.evalJS(`window.scoreSetup(${JSON.stringify({ ...spec, variant: bestV })})`);
          const threeWhich = 'three:' + bestV;
          setupDone = true;
          const setupState = await s.evalJS(`({cherry: window.score.engines.cherry?.unsupported || null, three: window.score.engines[${JSON.stringify(threeWhich)}]?.unsupported || null})`);
          unsupported = setupState.cherry ? 'cherry: ' + setupState.cherry
            : setupState.three ? 'three: ' + setupState.three : null;
          for (const which of order) {
            if (which === 'cherry' && setupState.cherry) continue;
            if (which === 'three' && setupState.three) continue;
            const r = await s.evalJS(`window.scoreMeasure(${JSON.stringify(which === 'cherry' ? 'cherry' : threeWhich)}, ${frames})`);
            if (!r) continue;
            if (which === 'cherry') {
              cherry.push(r.wallMs); cherryCpu.push(r.cpuMs);
              if (r.gpuMs != null) cherryGpu.push(r.gpuMs);
              if (r.stability) cherryStab.push(r.stability);
              if (r.garbageBytesPerFrame != null) cherryGarb.push(r.garbageBytesPerFrame);
              cherryJam.push(r.jsHeapBytes || 0); info = { ...info, cherry: r.info };
            } else {
              three.push(r.wallMs); threeCpu.push(r.cpuMs);
              if (r.gpuMs != null) threeGpu.push(r.gpuMs);
              if (r.stability) threeStab.push(r.stability);
              if (r.garbageBytesPerFrame != null) threeGarb.push(r.garbageBytesPerFrame);
              threeJam.push(r.jsHeapBytes || 0); info = { ...info, three: r.info };
            }
          }
          if (load === 0 && !unsupported) {
            validation = await s.evalJS(`window.scoreValidate(${JSON.stringify(threeWhich)}, ${!!c.animated})`);
            for (const [engine, w] of [['cherry', 'cherry'], ['three', threeWhich]]) {
              const b64 = await s.evalJS(`window.scoreFramePng(${JSON.stringify(w)}, 0)`);
              fs.writeFileSync(path.join(SHOTS, `${id}-${engine}.png`), Buffer.from(b64, 'base64'));
            }
          }
          if (c.id === 'leaks' && !unsupported) {
            for (const w of order) {
              const r = await s.evalJS(`window.scoreResourceCycle(${JSON.stringify(w)}, ${JSON.stringify(backend)}, 5)`);
              cycle[w].push(r);
            }
          }
          if (load === 0 && c.id === 'textures_large' && !unsupported) {
            mem.cherry = await s.evalJS(`window.scoreMemory('cherry')`);
            mem.three = await s.evalJS(`window.scoreMemory('three')`);
          }
        } catch (e) {
          setupError = setupError || ('error: ' + String(e.message || e).slice(0, 180)
            + (s.errors.length ? ' | console: ' + s.errors.slice(-2).join(' / ').slice(0, 160) : ''));
          s.errors.length = 0;
        }
      }
      // WebGPU: exclude queue/vsync fence from the primary frame cost; use
      // max(CPU submission, GPU timestamp-query) instead.
      const pickPrimary = backend === 'webgpu'
        ? (wall, cpu, gpu) => (gpu != null ? Math.max(cpu, gpu) : cpu)
        : (wall, cpu, gpu) => wall;
      const cPrim = cherry.map((v, k) => pickPrimary(v, cherryCpu[k] ?? v, cherryGpu[k]));
      const tPrim = three.map((v, k) => pickPrimary(v, threeCpu[k] ?? v, threeGpu[k]));
      const cs = summarize(cPrim), ts = summarize(tPrim);
      let v = verdictOf(cs.median, ts.median, unsupported || setupError, cs.interval, ts.interval);
      const invalidReasons = [];
      if (setupError) { v = 'no válida'; invalidReasons.push(setupError); }
      if (v !== 'no soportado' && !setupError) {
        if (!validation || !validation.valid)
          invalidReasons.push(...(validation?.problems || ['validación no disponible']));
        if (!cs.median || !ts.median) invalidReasons.push('medición incompleta');
        // Chrome's performance.now() is quantised to 0.1 ms; amortised over
        // `frames` frames, a median below 8x that resolution is not reliable.
        const res = 0.1 / frames;
        if (cs.median < 8 * res || ts.median < 8 * res)
          invalidReasons.push(`mediana bajo resolución del temporizador (${res.toFixed(4)} ms/frame amortizado)`);
        if (invalidReasons.length) v = 'no válida';
      }
      const avgStab = arr => !arr.length ? null : {
        p95: summarize(arr.map(x => x.p95)).median, p99: summarize(arr.map(x => x.p99)).median,
        droppedFrames: summarize(arr.map(x => x.dropped)).median,
      };
      const row = {
        id, label: c.label + ' · ' + (backend === 'webgl2' ? 'WebGL2' : 'WebGPU'),
        metric: 'ms/frame', unit: 'ms',
        primary: backend === 'webgpu' ? 'max(CPU, GPU timestamp-query)' : 'wall (1 sync GPU/batch)',
        conditions: `${c.label}; ${W}x${H}; ${LOADS} cargas alternas × ${frames} frames; ${backend}; three variante=${bestV}`,
        threeVariant: bestV, threeVariants: variants,
        cherry: { median: cs.median, interval: cs.interval, samples: cs.samples,
          wallMs: summarize(cherry).median, cpuMs: summarize(cherryCpu).median,
          gpuMs: cherryGpu.length ? summarize(cherryGpu).median : null,
          stability: avgStab(cherryStab),
          garbageBytesPerFrame: cherryGarb.length ? summarize(cherryGarb).median : null,
          jsHeapBytes: cherryJam.length ? Math.max(...cherryJam) : null,
          gpuAllocBytes: mem.cherry?.gpuAllocBytes ?? null, info },
        three: { median: ts.median, interval: ts.interval, samples: ts.samples,
          wallMs: summarize(three).median, cpuMs: summarize(threeCpu).median,
          gpuMs: threeGpu.length ? summarize(threeGpu).median : null,
          stability: avgStab(threeStab),
          garbageBytesPerFrame: threeGarb.length ? summarize(threeGarb).median : null,
          jsHeapBytes: threeJam.length ? Math.max(...threeJam) : null,
          gpuAllocBytes: mem.three?.gpuAllocBytes ?? null, info: info?.three ?? null },
        ratio: cs.median && ts.median ? +(ts.median / cs.median).toFixed(3) : null,
        verdict: v, unsupported: setupError ? null : unsupported, setupError, validation,
        invalidReasons: invalidReasons.length ? invalidReasons : null,
        resourceCycle: c.id === 'leaks' ? {
          cherry: summarize(cycle.cherry.map(x => x.msPerCycle)),
          three: summarize(cycle.three.map(x => x.msPerCycle)),
          cherryHeapGrowth: summarize(cycle.cherry.map(x => x.heapGrowthBytes)),
          threeHeapGrowth: summarize(cycle.three.map(x => x.heapGrowthBytes)),
        } : null,
        cause: c.cause || null, fixFile: c.fixFile || null,
      };
      cases.push(row);
      console.error(`  ${id.padEnd(28)} c=${String(cs.median).padStart(7)} t=${String(ts.median).padStart(7)} `
        + `ratio=${String(row.ratio).padStart(6)} ${v.padEnd(12)} var=${bestV} `
        + `MAE=${validation ? validation.mae : '—'}${invalidReasons.length ? ' :: ' + invalidReasons[0].slice(0, 100) : ''}${unsupported ? ' :: ' + unsupported.slice(0, 100) : ''}`);
    }
    // Time to first frame from a fresh build per engine, alternating.
    for (const c of selected.filter(x => x.kind === 'first')) for (const backend of BACKENDS) {
      const spec = { id: c.id, backend, ...SPEC };
      const ms = { cherry: [], three: [] };
      for (let load = 0; load < LOADS; load++) {
        if (load % 3 === 0) { await s.close(); s = await openSession(); }
        else await s.goto('/score.html', 'window.scoreReady === true');
        for (const which of load % 2 === 0 ? ['cherry', 'three'] : ['three', 'cherry']) {
          const r = await s.evalJS(`window.scoreFirstFrame(${JSON.stringify(backend)}, ${JSON.stringify(spec)}, ${JSON.stringify(which)})`);
          if (r?.ms != null) ms[which].push(r.ms);
        }
      }
      const a = summarize(ms.cherry, 1), b = summarize(ms.three, 1);
      const ratio = a.median && b.median ? +(b.median / a.median).toFixed(3) : null;
      cases.push({ id: c.id + '@' + (backend === 'webgl2' ? 'gl2' : 'wgpu'),
        label: c.label + ' · ' + (backend === 'webgl2' ? 'WebGL2' : 'WebGPU'),
        metric: 'ms hasta primer frame', unit: 'ms', primary: 'mount → 1 frame sync',
        conditions: `${c.label}; ${LOADS} cargas alternas; ${W}x${H}; ${backend}`,
        cherry: { ...a, wallMs: a.median }, three: { ...b, wallMs: b.median },
        ratio, verdict: verdictOf(a.median, b.median, null, a.interval, b.interval),
        cause: c.cause, fixFile: c.fixFile });
    }
  } finally { await s.close(); }
  const cpuModel = (() => { try {
    return fs.readFileSync('/proc/cpuinfo', 'utf8').match(/^model name\s*:\s*(.+)$/m)?.[1] || '';
  } catch { return ''; } })();
  const chromeVersion = (() => { try {
    return spawnSync('google-chrome-stable', ['--version'], { encoding: 'utf8' }).stdout.trim();
  } catch { return ''; } })();
  const report = {
    schema: 2, generated: new Date().toISOString(), repo: REPO, threeVersion: env.threeVersion,
    environment: { ...env, cpuModel, chromeVersion, width: W, height: H, loads: LOADS, frames: FRAMES },
    methodology: {
      ratio: 'three/cherry (>1 gana cherry3d)', tie: 'intervalos p25–p75 solapados o |ratio-1| < 5 %',
      primary: 'WebGL2: wall ms/frame con 1 sync GPU/batch; WebGPU: max(CPU, GPU timestamp-query) sin espera de cola',
      cpu: 'performance.now() alrededor de N frames sin sync interno',
      gpu: 'EXT_disjoint_timer_query_webgl2 / WebGPU timestamp-query',
      validity: 'no válida si falla MAE<=2, píxeles no fondo, colores, animación, draws/triángulos iguales, getError/consola o resolución del temporizador',
      unsupported: 'lo que un motor no soporta se publica como no soportado, no como victoria del otro',
    },
    neutralPbrReference: neutralPbrReference(), cases,
  };
  const json = JSON.stringify(report, null, 2);
  fs.writeFileSync(path.join(REPO, 'docs/scoreboard.json'), json + '\n');
  fs.writeFileSync(path.join(REPO, 'docs/scoreboard.md'), renderMarkdown(report));
  if (JSON_OUT) console.log(json);
  else console.log(`scoreboard: ${cases.length} filas -> docs/scoreboard.md, docs/scoreboard.json (${(json.length / 1024).toFixed(1)} KiB); PNGs en ${SHOTS}`);
}

export function renderMarkdown(r) {
  const f = v => v == null ? '—' : (Math.abs(v) < 1 ? Number(v).toFixed(3)
    : Math.abs(v) < 10 ? Number(v).toFixed(2) : Number(v).toFixed(0));
  const out = [];
  out.push('# Marcador reproducible: cherry3d vs three.js r188');
  out.push('');
  out.push('Generado por `node js/web/test/scoreboard.mjs`. ' + r.generated + '.');
  out.push('');
  out.push(`Entorno: ${r.environment.chromeVersion}, ${r.environment.cpuModel}, three.js r${r.threeVersion}, `
    + `${W}×${H}, ${r.environment.loads} cargas, ${r.environment.frames} frames/muestra, ${r.environment.webglRenderer}, `
    + `timer WebGL2 ${r.environment.timerQuery ? 'sí' : 'no'}, WebGPU ${r.environment.webgpu ? (r.environment.webgpu.vendor + '/' + r.environment.webgpu.architecture + ', timestamp-query ' + (r.environment.webgpu.timestamp ? 'sí' : 'no')) : 'no'}, `
    + `memoria precisa ${r.environment.preciseMemory ? 'sí' : 'no'}, GC explícito ${r.environment.gc ? 'sí' : 'no'}.`);
  out.push('');
  out.push('Veredicto: `ratio = three / cherry` sobre la métrica primaria (menor es mejor), '
    + '> 1,05 gana cherry3d, < 0,95 pierde, **empata si los intervalos p25–p75 se solapan**. '
    + 'WebGL2 usa `wall` (1 sync GPU/batch); WebGPU usa `max(CPU, GPU timestamp-query)` sin espera de cola. '
    + 'Toda fila con escena no equivalente (MAE > 2, píxeles/colores/animación/draws/triángulos/getError) '
    + 'lleva veredicto **`no válida`**, nunca gana/pierde. Capturas PNG por motor y escena en `$TMPDIR/scoreboard-shots/`.');
  out.push('');
  out.push('## Derrotas reales (escenas válidas)');
  out.push('');
  const losses = r.cases.filter(c => c.verdict === 'pierde');
  losses.sort((a, b) => (b.ratio ? Math.log2(1 / b.ratio) : 0) - (a.ratio ? Math.log2(1 / a.ratio) : 0));
  if (!losses.length) out.push('Ninguna.');
  else {
    out.push('| id | cherry / three (ms) | ratio | causa probable | dónde arreglarlo |');
    out.push('|---|---|---:|---|---|');
    for (const c of losses) out.push(`| ${c.id} | ${f(c.cherry.median)} / ${f(c.three.median)} | ${f(c.ratio)} `
      + `| ${(c.cause || 'medición directa').replace(/\|/g, '/')} | \`${c.fixFile || 'ver harness'}\` |`);
  }
  out.push('');
  out.push('## No soportado por motor');
  out.push('');
  const uns = r.cases.filter(c => c.verdict === 'no soportado');
  if (!uns.length) out.push('Ninguno.');
  else {
    out.push('| id | motor | motivo |');
    out.push('|---|---|---|');
    for (const c of uns) {
      const who = String(c.unsupported).startsWith('cherry') ? 'cherry3d' : 'three.js r188';
      const why = String(c.unsupported).replace(/^(cherry|three):\s*/, '').replace(/\s*\n\s*/g, ' ').replace(/\|/g, '/');
      out.push(`| ${c.id} | ${who} | ${why} |`);
    }
  }
  out.push('');
  out.push('## Filas no válidas y motivo píxel a píxel');
  out.push('');
  const bad = r.cases.filter(c => c.verdict === 'no válida');
  if (!bad.length) out.push('Ninguna.');
  else {
    out.push('| id | MAE | motivo |');
    out.push('|---|---:|---|');
    for (const c of bad) out.push(`| ${c.id} | ${f(c.validation?.mae)} | ${(c.invalidReasons || []).map(x => String(x).replace(/\s*\n\s*/g, ' ').replace(/\|/g, '/')).join('; ')} |`);
  }
  out.push('');
  out.push('## Todas las métricas');
  out.push('');
  out.push('| id | cherry mediana [p25–p75] | three mediana [p25–p75] | ratio | veredicto | variante three | CPU c/t | GPU c/t | p95 c/t | caídas c/t | basura c/t (B) | MAE |');
  out.push('|---|---|---|---:|---|---|---|---|---|---|---|---|');
  for (const c of r.cases) {
    const ci = c.cherry?.interval || [null, null], ti = c.three?.interval || [null, null];
    out.push(`| ${c.id} | ${f(c.cherry?.median)} [${f(ci[0])}–${f(ci[1])}] ${c.unit} | ${f(c.three?.median)} [${f(ti[0])}–${f(ti[1])}] ${c.unit} `
      + `| ${f(c.ratio)} | ${c.verdict} | ${c.threeVariant || '—'} | ${f(c.cherry?.cpuMs)}/${f(c.three?.cpuMs)} `
      + `| ${f(c.cherry?.gpuMs)}/${f(c.three?.gpuMs)} | ${f(c.cherry?.stability?.p95)}/${f(c.three?.stability?.p95)} `
      + `| ${f(c.cherry?.stability?.droppedFrames)}/${f(c.three?.stability?.droppedFrames)} `
      + `| ${f(c.cherry?.garbageBytesPerFrame)}/${f(c.three?.garbageBytesPerFrame)} | ${c.validation ? c.validation.mae : '—'} |`);
  }
  out.push('');
  out.push('## Crear/destruir motor completo (sin fugas)');
  out.push('');
  const cycles = r.cases.filter(c => c.resourceCycle);
  if (cycles.length) {
    out.push('| id | cherry ms/ciclo | three ms/ciclo | ratio | crecimiento heap c/t (B) |');
    out.push('|---|---:|---:|---:|---|');
    for (const c of cycles) {
      const a = c.resourceCycle.cherry.median, b = c.resourceCycle.three.median;
      out.push(`| ${c.id} | ${f(a)} | ${f(b)} | ${f(b / a)} | ${f(c.resourceCycle.cherryHeapGrowth.median)}/${f(c.resourceCycle.threeHeapGrowth.median)} |`);
    }
  }
  out.push('');
  out.push('## Referencia PBR neutral y reproducción');
  out.push('');
  const ref = r.neutralPbrReference;
  out.push(`Fuente: \`${ref.source}\`, ${ref.width}×${ref.height}: ${Object.entries(ref)
    .filter(([k]) => !['source', 'width', 'height'].includes(k))
    .map(([k, v]) => `${k}=${v}`).join(', ')}.`);
  out.push('');
  out.push('- Un solo comando: `node js/web/test/scoreboard.mjs [--only id] [--json] [--loads=N] [--frames=N]`.');
  out.push('- Arneses reutilizados: `js/web/test/wgpu-harness.mjs`, `bench/browser/suite-common.js`, '
    + '`bench/browser/exact-scene-fixture.js`, y las descripciones de escena de `bench-crowd.mjs`, '
    + '`lights-bench.mjs`, `bench-post.mjs` y `bench-three.mjs` adaptadas en `js/web/test/scoreboard-harness.js`.');
  out.push('- Fixtures GLB deterministas en `$TMPDIR/scoreboard-fixtures`; PNGs de validación en `$TMPDIR/scoreboard-shots`.');
  return out.join('\n') + '\n';
}
import { fileURLToPath } from 'node:url';
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch(e => { console.error('scoreboard:', e.stack || e); process.exitCode = 1; });
}
