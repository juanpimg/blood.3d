// Verifies that `npm pack` includes every file the browser runtime loads and
// nothing from the test/build tree, and keeps the package private.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const cwd = new URL('..', import.meta.url).pathname;
const [pack] = JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--json'], { cwd, encoding: 'utf8' }));
const files = new Set(pack.files.map(f => f.path));
const required = [
  'package.json', 'README.md', 'LICENSE', 'NOTICE', 'THIRD-PARTY-NOTICES.md',
  'index.js', 'index.d.ts', 'api.js', 'api.d.ts',
  'webgpu.js', 'dist/cherry3d-web.wasm', 'dist/cherry3d-draco.wasm',
  'dist/cherry3d-ktx2.wasm', 'dist/load.js', 'dist/workers.js',
  'wgsl/mesh.wgsl', 'wgsl/pbr.wgsl', 'wgsl/post.wgsl', 'wgsl/prims.wgsl',
  'wgsl/cull.wgsl', 'wgsl/hiz.wgsl',
  'wgsl/particles.wgsl', 'wgsl/ssr.wgsl', 'wgsl/gi.wgsl',
  'assets/animated-cube.glb', 'assets/dejavu_sdf.bin', 'assets/sprite.bin',
  ...['cube', 'gltf', 'lights', 'crowd', 'post', 'picking'].map(n => `examples/api-${n}.html`),
];
const missing = required.filter(f => !files.has(f));
const extra = [...files].filter(f => /^(test|codecs)\//.test(f)
  || /^(build\.sh|build-codecs\.sh|wasm-ld-undef\.sh)$/.test(f));
const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
if (missing.length || extra.length || manifest.private !== true)
  throw new Error(`pack mismatch: missing=${missing.join(',')} extra=${extra.join(',')} private=${manifest.private}`);
console.log(`ok: npm pack ${files.size} files, private=true, tarball=${pack.size} B`);
