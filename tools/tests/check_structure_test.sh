#!/bin/sh
# check_structure_test: autonomous fixture test for tools/check-structure.sh
# (Ola 15 / Task A8).
#
#   sh tools/tests/check_structure_test.sh
#
# Builds a temporary workspace and checks that the gate:
# 1. fails on a 751-LOC production file, passes on 750;
# 2. fails on a directory with 26 production .blood files, passes on 25;
# 3. rejects *_tests_*.blood and `pub` in *_tests.blood;
# 4. enforces a decreasing-only allowlist (a conforming entry is stale);
# 5. --list reports violations without failing.
set -eu
root=$(CDPATH= cd -- "$(dirname "$0")/../.." && pwd)
checker="$root/tools/check-structure.sh"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

mkdir -p "$tmp/tools" "$tmp/pkg/fixture" "$tmp/pkg/fixture/many"
printf '# ratchet entries=0\n' > "$tmp/tools/structure-allowlist.txt"

gen_lines() { # COUNT > FILE
    i=1
    while [ "$i" -le "$1" ]; do
        printf 'let x%d = %du64\n' "$i" "$i"
        i=$((i + 1))
    done > "$2"
}

run_check() { # OUT_FILE
    status=0
    "$checker" --root "$tmp" >"$tmp/out" 2>&1 || status=$?
    if [ "$status" -ne "$1" ]; then
        echo "FAIL: expected exit $1, got $status" >&2
        cat "$tmp/out" >&2
        exit 1
    fi
}

# 1. 751 LOC fails with path:line:, 750 passes.
gen_lines 751 "$tmp/pkg/fixture/big.blood"
run_check 1
grep -Fq 'pkg/fixture/big.blood:1:' "$tmp/out" || {
    echo "FAIL: error does not name the overlong file with path:line:" >&2
    cat "$tmp/out" >&2
    exit 1
}
gen_lines 750 "$tmp/pkg/fixture/big.blood"
run_check 0

# 2. 26 production files in one directory fail; 25 pass.
i=1
while [ "$i" -le 26 ]; do
    printf 'let v = 1u64\n' > "$(printf '%s/pkg/fixture/many/f%d.blood' "$tmp" "$i")"
    i=$((i + 1))
done
run_check 1
grep -Fq 'pkg/fixture/many:1:' "$tmp/out" || {
    echo "FAIL: error does not name the oversized directory" >&2
    cat "$tmp/out" >&2
    exit 1
}
rm "$tmp/pkg/fixture/many/f26.blood"
run_check 0

# 3. Forbidden test naming and pub in a test file.
printf 'let y = 2u64\n' > "$tmp/pkg/fixture/foo_tests_v2.blood"
run_check 1
grep -Fq 'pkg/fixture/foo_tests_v2.blood:1:' "$tmp/out" || {
    echo "FAIL: error does not name the *_tests_*.blood file" >&2
    cat "$tmp/out" >&2
    exit 1
}
rm "$tmp/pkg/fixture/foo_tests_v2.blood"
printf 'pub fn leaked() -> u64 { 1u64 }\n' > "$tmp/pkg/fixture/unit_tests.blood"
run_check 1
grep -Fq 'pkg/fixture/unit_tests.blood:1:' "$tmp/out" || {
    echo "FAIL: error does not name the pub line in the test file" >&2
    cat "$tmp/out" >&2
    exit 1
}
rm "$tmp/pkg/fixture/unit_tests.blood"

# 4. Allowlist ratchet: only entries whose limit is strictly below the current
#    value are valid; a conforming entry must be removed or decreased.
gen_lines 751 "$tmp/pkg/fixture/big.blood"
printf '# ratchet entries=1\npkg/fixture/big.blood 751\n' > "$tmp/tools/structure-allowlist.txt"
run_check 0
gen_lines 750 "$tmp/pkg/fixture/big.blood"
run_check 1
grep -Fq 'stale' "$tmp/out" || {
    echo "FAIL: stale allowlist entry not reported" >&2
    cat "$tmp/out" >&2
    exit 1
}
printf '# ratchet entries=0\n' > "$tmp/tools/structure-allowlist.txt"

# 5. --list reports the violations and exits 0.
gen_lines 751 "$tmp/pkg/fixture/big.blood"
if ! "$checker" --root "$tmp" --list >"$tmp/out" 2>&1; then
    echo "FAIL: --list must exit 0" >&2
    cat "$tmp/out" >&2
    exit 1
fi
grep -Fq 'pkg/fixture/big.blood:1:' "$tmp/out" || {
    echo "FAIL: --list did not report the violation" >&2
    cat "$tmp/out" >&2
    exit 1
}

echo "ok: structure fixture test (5 cases)"
