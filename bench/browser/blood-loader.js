// Loader for a Blood wasm module built with `--allow-undefined`.
//
// The only file that knows about the DOM: it supplies the imports the module
// declared as `extern service`, and exposes the `@export`ed functions.
//
// Notes that matter for a backend:
// - `u32` arrives as a signed Number; use `>>> 0` before using it.
// - `u64` arrives as a BigInt.
// - Any `memory.grow` (an alloc, a bigger framebuffer) invalidates every view,
//   so the views are rebuilt on each call instead of cached.

export async function loadBlood(url) {
  const decoder = new TextDecoder('utf-8', { fatal: false });
  const log = [];

  const imports = {
    env: {
      js_log: (ptr, len) => {
        const view = new Uint8Array(wasm.instance.exports.memory.buffer, ptr >>> 0, len >>> 0);
        log.push(decoder.decode(view));
      },
      js_now_ms: () => performance.now(),
    },
  };

  const response = await fetch(url);
  const bytes = await response.arrayBuffer();
  const { instance } = await WebAssembly.instantiate(bytes, imports);
  const wasm = { instance, log };
  const e = instance.exports;
  if (e.__wasm_call_ctors) e.__wasm_call_ctors();

  // Rebuild a view every time: a `memory.grow` inside Blood invalidates it.
  wasm.bytes = () => new Uint8Array(e.memory.buffer);

  wasm.bridgeStatus = () => e.cherry3d_boot() >>> 0;
  wasm.add = (a, b) => e.cherry3d_add(a, b) | 0;
  return wasm;
}
