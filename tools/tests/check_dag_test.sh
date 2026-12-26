#!/bin/sh
# check_dag_test: autonomous fixture test for tools/check-dag.sh
# (Ola 15 / Task A8).
#
#   sh tools/tests/check_dag_test.sh
#
# Builds a temporary three-package workspace with a `blood map --deps`-shaped
# JSON file and checks that the gate:
# 1. fails on an edge from layer 0 to layer 2, passes on 2 to 0;
# 2. detects cycles among workspace packages;
# 3. requires a layers.tsv row for every package and a valid layer 0..4;
# 4. ignores external std/.Blood dependencies.
set -eu
root=$(CDPATH= cd -- "$(dirname "$0")/../.." && pwd)
checker="$root/tools/check-dag.sh"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

mkdir -p "$tmp/tools" "$tmp/pkg/a" "$tmp/pkg/b" "$tmp/pkg/c" "$tmp/pkg/d"
for p in a b c d; do
    printf 'Package { name: "fixture.%s" }\n' "$p" > "$tmp/pkg/$p/package.blood"
done
printf 'pkg/a\t0\npkg/b\t2\npkg/c\t1\npkg/d\t1\n' > "$tmp/tools/layers.tsv"

deps="$tmp/deps.json"
write_deps() { printf '%s\n' "$1" > "$deps"; }
run_check() { # EXPECT
    status=0
    "$checker" --root "$tmp" --deps "$deps" --min-packages 3 >"$tmp/out" 2>&1 || status=$?
    if [ "$status" -ne "$1" ]; then
        echo "FAIL: expected exit $1, got $status" >&2
        cat "$tmp/out" >&2
        exit 1
    fi
}

# 1. 0 -> 2 is forbidden; 2 -> 0 is allowed.
write_deps '{"deps":[{"from":"pkg/a","to":"pkg/b","count":3}]}'
run_check 1
grep -Fq 'pkg/a (layer 0) -> pkg/b (layer 2)' "$tmp/out" || {
    echo "FAIL: error does not name the upward edge" >&2
    cat "$tmp/out" >&2
    exit 1
}
write_deps '{"deps":[{"from":"pkg/b","to":"pkg/a","count":3}]}'
run_check 0

# 2. Cycle among mapped packages (same layer, so no upward edge masks it).
write_deps '{"deps":[{"from":"pkg/c","to":"pkg/d","count":1},{"from":"pkg/d","to":"pkg/c","count":1}]}'
run_check 1
grep -Fq 'cycle' "$tmp/out" || {
    echo "FAIL: cycle not reported" >&2
    cat "$tmp/out" >&2
    exit 1
}

# 3. Missing row and invalid layer.
printf 'pkg/a\t0\npkg/b\t2\npkg/d\t1\n' > "$tmp/tools/layers.tsv"
write_deps '{"deps":[]}'
run_check 1
grep -Fq 'pkg/c' "$tmp/out" || {
    echo "FAIL: missing layers.tsv row not reported" >&2
    cat "$tmp/out" >&2
    exit 1
}
printf 'pkg/a\t0\npkg/b\t2\npkg/c\t5\npkg/d\t1\n' > "$tmp/tools/layers.tsv"
run_check 1
grep -Fq 'layer' "$tmp/out" || {
    echo "FAIL: invalid layer not reported" >&2
    cat "$tmp/out" >&2
    exit 1
}
printf 'pkg/a\t0\npkg/b\t2\npkg/c\t1\npkg/d\t1\n' > "$tmp/tools/layers.tsv"

# 4. External .blood/pkgs and std dependencies are free.
write_deps '{"deps":[{"from":"pkg/a","to":".blood/pkgs/abc/math","count":10},{"from":"pkg/c","to":"std","count":5},{"from":"pkg/b","to":"pkg/a","count":2}]}'
run_check 0

# 5. Stale rows for non-existent packages are rejected.
printf 'pkg/a\t0\npkg/b\t2\npkg/c\t1\npkg/d\t1\npkg/gone\t0\n' > "$tmp/tools/layers.tsv"
write_deps '{"deps":[]}'
run_check 1
grep -Fq 'stale layers.tsv row' "$tmp/out" || {
    echo "FAIL: stale layers.tsv row not reported" >&2
    cat "$tmp/out" >&2
    exit 1
}

echo "ok: DAG fixture test (5 cases)"
