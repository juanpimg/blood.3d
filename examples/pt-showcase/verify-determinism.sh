#!/bin/sh
# Verifica determinismo bit-exacto del póster path-traced: dos ejecuciones con
# el mismo (seed, spp, workers) producen el mismo PNG y el mismo hash interno.
set -eu
cd "$(dirname "$0")/../.."
export PATH="$HOME/.blood/bin:$PATH"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT INT TERM

blood run pt_showcase_cli.main -- "$tmp/a.png" 180 320 4 4 20261225 films/showcase/assets/ 1.70 aces > "$tmp/a.log"
blood run pt_showcase_cli.main -- "$tmp/b.png" 180 320 4 4 20261225 films/showcase/assets/ 1.70 aces > "$tmp/b.log"

hash_a=$(sed -n 's/.*hash=\([0-9]*\).*/\1/p' "$tmp/a.log")
hash_b=$(sed -n 's/.*hash=\([0-9]*\).*/\1/p' "$tmp/b.log")
[ -n "$hash_a" ] && [ "$hash_a" = "$hash_b" ] || {
    echo "verify-determinism: hash mismatch ($hash_a vs $hash_b)" >&2
    exit 1
}
[ "$hash_a" = "16806433731208360467" ] || {
    echo "verify-determinism: unexpected fnv64 ($hash_a)" >&2
    exit 1
}
sha256sum "$tmp/a.png" "$tmp/b.png" > "$tmp/sha"
a=$(awk '{print $1}' "$tmp/sha" | sed -n '1p')
b=$(awk '{print $1}' "$tmp/sha" | sed -n '2p')
[ "$a" = "$b" ] || {
    echo "verify-determinism: PNG bytes differ" >&2
    exit 1
}
echo "ok: determinism bit-exacto (muestra 180x320 4spp: fnv64=$hash_a, sha256=$a)"
