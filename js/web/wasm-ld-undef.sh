#!/bin/sh
# wasm-ld wrapper for the web SDK: Blood declares extern service imports that
# are resolved by the JS bridge at instantiation, so the linker must allow them.
exec wasm-ld --allow-undefined "$@"
