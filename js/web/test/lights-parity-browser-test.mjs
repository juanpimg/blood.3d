// Pixel parity of the lit glTF path against three.js r188 at 1600x900: many
// lights, spot, point and cascade shadows and a textured material. It runs the
// scenes of lights-bench.mjs without timing them.
//
// Usage: node js/web/test/lights-parity-browser-test.mjs <repo> <three-dir>
process.argv.push('--check');
await import('./lights-bench.mjs');
