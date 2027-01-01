// Pixel parity of the lit glTF path against three.js r188 at 1600x900: many
// lights, spot, point and cascade shadows and a textured material. It runs the
// scenes of lights-bench.mjs without timing them.
//
// Usage: node js/web/test/lights-parity-browser-test.mjs <repo> <three-dir>
// lights-bench reads the positional <repo> and <three-dir> from argv[2..3].
// Fill the defaults before adding the flag so it is never taken as the repo.
process.argv[2] ??= '.';
process.argv[3] ??= `${process.env.TMPDIR || '/tmp'}/node_modules/three`;
process.argv.push('--check');
await import('./lights-bench.mjs');
