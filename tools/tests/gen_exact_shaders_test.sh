#!/bin/sh
# gen_exact_shaders_test: fixture test for tools/gen-exact-shaders.sh.
#
#   sh tools/tests/gen_exact_shaders_test.sh
#
# Builds a minimal temp workspace with tables.blood (257-entry LUT) and
# math.blood (Q16_ONE), verifies --write output, --check freshness, staleness
# detection and byte-identical regeneration.
set -eu
root=$(CDPATH= cd -- "$(dirname "$0")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

mkdir -p "$tmp/tools" "$tmp/pkg/cherry3d/render/exact" "$tmp/bench/browser"
cp "$root/tools/gen-exact-shaders.sh" "$tmp/tools/gen-exact-shaders.sh"

python3 - "$tmp" <<'PY'
import pathlib, sys
tmp = pathlib.Path(sys.argv[1])
lut = ", ".join(f"{i}u8" for i in range(257))
agx = ", ".join(f"{i}i32" for i in range(257))
pow22 = ", ".join(f"{i}i32" for i in range(257))
tables = (
    f"namespace cherry3d.render.exact\n\nconst SRGB_ENC_LUT: [u8; 257] = [\n    {lut}\n]\n"
    f"const AGX_CURVE_LUT: [i32; 257] = [\n    {agx}\n]\n"
    f"const POW22_LUT: [i32; 257] = [\n    {pow22}\n]\n"
)
math = "namespace cherry3d.render.exact\n\npub const Q16_ONE: i32 = 65536i32\n"
(tmp / "pkg/cherry3d/render/exact/tables.blood").write_text(tables, encoding="utf-8")
(tmp / "pkg/cherry3d/render/exact/math.blood").write_text(math, encoding="utf-8")
PY

sh "$tmp/tools/gen-exact-shaders.sh" --write >/dev/null
grep -q "EXACT_Q16_ONE = 65536" "$tmp/bench/browser/exact-tables.js"
grep -q "256," "$tmp/bench/browser/exact-tables.js"
sh "$tmp/tools/gen-exact-shaders.sh" --check >/dev/null
cp "$tmp/bench/browser/exact-tables.js" "$tmp/first.js"
sh "$tmp/tools/gen-exact-shaders.sh" --write >/dev/null
cmp -s "$tmp/first.js" "$tmp/bench/browser/exact-tables.js"
# Stale output must fail --check.
printf "\n// drift\n" >> "$tmp/bench/browser/exact-tables.js"
if sh "$tmp/tools/gen-exact-shaders.sh" --check >/dev/null 2>&1; then
    echo "gen_exact_shaders_test: stale output accepted" >&2
    exit 1
fi
echo "ok: gen_exact_shaders_test"
