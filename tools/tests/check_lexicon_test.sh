#!/bin/sh
# check_lexicon_test: autonomous fixture test for tools/check-lexicon.sh
# (Ola 15 / Task A8).
#
#   sh tools/tests/check_lexicon_test.sh
#
# Builds a temporary workspace and checks that the gate:
# 1. rejects pub names with get_/of_/make_ prefixes and
#    Opts/Cfg/Err/Problem/Info/Bank suffixes;
# 2. rejects pub in *_tests.blood and *_tests_*.blood;
# 3. rejects new enum variants named None (std.Option.None is fine);
# 4. enforces a per-instance decreasing-only allowlist ratchet (a second pub
#    or None variant in an allowlisted file fails).
set -eu
root=$(CDPATH= cd -- "$(dirname "$0")/../.." && pwd)
checker="$root/tools/check-lexicon.sh"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

mkdir -p "$tmp/tools" "$tmp/pkg/fixture"
printf '# ratchet sym=0 testpub=0 nones=0\n' > "$tmp/tools/lexicon-allowlist.txt"

run_check() { # EXPECT FILE
    status=0
    "$checker" --root "$tmp" >"$tmp/out" 2>&1 || status=$?
    if [ "$status" -ne "$1" ]; then
        echo "FAIL: expected exit $1, got $status ($2)" >&2
        cat "$tmp/out" >&2
        exit 1
    fi
}

# 1. Forbidden pub names.
for decl in \
    'pub fn get_x() -> u64 { 1u64 }' \
    'pub fn of_x() -> u64 { 1u64 }' \
    'pub fn make_x() -> u64 { 1u64 }' \
    'pub struct FooOpts' \
    'pub struct Cfg' \
    'pub struct LoadErr' \
    'pub enum BadProblem' \
    'pub struct FrameInfo' \
    'pub struct NodeBank'; do
    printf 'namespace fixture\n\n%s\n' "$decl" > "$tmp/pkg/fixture/api.blood"
    run_check 1 "$decl"
    grep -Fq 'pkg/fixture/api.blood:3:' "$tmp/out" || {
        echo "FAIL: error does not name path:line for $decl" >&2
        cat "$tmp/out" >&2
        exit 1
    }
done

# 2. pub in tests, and *_tests_*.blood naming.
printf 'namespace fixture\n\npub fn leaked() -> u64 { 1u64 }\n' \
    > "$tmp/pkg/fixture/smoke_tests.blood"
run_check 1 'pub in *_tests.blood'
grep -Fq 'pkg/fixture/smoke_tests.blood:3:' "$tmp/out" || {
    echo "FAIL: pub in test not reported with path:line" >&2
    cat "$tmp/out" >&2
    exit 1
}
rm "$tmp/pkg/fixture/smoke_tests.blood"
printf 'namespace fixture\n\nfn helper() -> u64 { 1u64 }\n' \
    > "$tmp/pkg/fixture/legacy_tests_v2.blood"
run_check 1 '*_tests_*.blood'
rm "$tmp/pkg/fixture/legacy_tests_v2.blood" "$tmp/pkg/fixture/api.blood"

# 3. New .None enum variant vs. std.Option.None usage.
printf 'namespace fixture\n\npub enum Maybe {\n    Some\n    None\n}\n' \
    > "$tmp/pkg/fixture/types.blood"
run_check 1 'enum variant None'
grep -Fq 'pkg/fixture/types.blood:5:' "$tmp/out" || {
    echo "FAIL: enum None variant not reported with path:line" >&2
    cat "$tmp/out" >&2
    exit 1
}
printf 'namespace fixture\n\nfn maybe(x: u64) -> Option<u64> {\n    if x == 0u64 { .None } else { .Some(x) }\n}\n' \
    > "$tmp/pkg/fixture/types.blood"
run_check 0 'Option.None usage'

# 4. Ratchet allowlist: per-instance counts (not just one entry per file).
printf 'namespace fixture\n\n/// Doc.\npub struct FooOpts\n' > "$tmp/pkg/fixture/api.blood"
printf 'namespace fixture\n\n/// Doc.\npub enum Maybe {\n    Some\n    None\n}\n' > "$tmp/pkg/fixture/types.blood"
printf 'namespace fixture\n\n/// Doc.\npub fn helper() -> u64 { 1u64 }\n' > "$tmp/pkg/fixture/smoke_tests.blood"
printf '# ratchet sym=1 testpub=1 nones=1\nsymbol\tFooOpts\ntest-pub\tpkg/fixture/smoke_tests.blood\t1\nenum-none\tpkg/fixture/types.blood\t1\n' \
    > "$tmp/tools/lexicon-allowlist.txt"
run_check 0 'allowlisted violations'

# A second pub in the allowlisted test file must fail with path:line.
printf 'namespace fixture\n\n/// Doc.\npub fn helper() -> u64 { 1u64 }\n/// Doc.\npub fn helper2() -> u64 { 2u64 }\n' \
    > "$tmp/pkg/fixture/smoke_tests.blood"
run_check 1 'second pub in allowlisted test file'
grep -Fq 'pkg/fixture/smoke_tests.blood:6:' "$tmp/out" || {
    echo "FAIL: second pub in allowlisted test file was not reported" >&2
    cat "$tmp/out" >&2
    exit 1
}
printf 'namespace fixture\n\n/// Doc.\npub fn helper() -> u64 { 1u64 }\n' \
    > "$tmp/pkg/fixture/smoke_tests.blood"

# A second None variant in the allowlisted enum file must fail with path:line.
printf 'namespace fixture\n\n/// Doc.\npub enum Maybe {\n    Some\n    None\n}\n/// Doc.\npub enum Other {\n    None\n}\n' \
    > "$tmp/pkg/fixture/types.blood"
run_check 1 'second None variant in allowlisted file'
grep -Fq 'pkg/fixture/types.blood:10:' "$tmp/out" || {
    echo "FAIL: second None variant in allowlisted file was not reported" >&2
    cat "$tmp/out" >&2
    exit 1
}
printf 'namespace fixture\n\n/// Doc.\npub enum Maybe {\n    Some\n    None\n}\n' \
    > "$tmp/pkg/fixture/types.blood"

# An unused allowlist entry is stale and must be removed.
printf 'symbol\tUnusedOpts\n' >> "$tmp/tools/lexicon-allowlist.txt"
run_check 1 'unused allowlist entry'
grep -Fq 'stale' "$tmp/out" || {
    echo "FAIL: unused entry not reported as stale" >&2
    cat "$tmp/out" >&2
    exit 1
}
# A per-file count above the real count is stale (ratchet must be lowered).
printf '# ratchet sym=1 testpub=2 nones=1\nsymbol\tFooOpts\ntest-pub\tpkg/fixture/smoke_tests.blood\t2\nenum-none\tpkg/fixture/types.blood\t1\n' \
    > "$tmp/tools/lexicon-allowlist.txt"
run_check 1 'per-file count above real count'
grep -Fq 'stale' "$tmp/out" || {
    echo "FAIL: loose per-file count not reported as stale" >&2
    cat "$tmp/out" >&2
    exit 1
}
# A ratchet ceiling that exceeds the real total fails too.
printf '# ratchet sym=2 testpub=1 nones=1\nsymbol\tFooOpts\ntest-pub\tpkg/fixture/smoke_tests.blood\t1\nenum-none\tpkg/fixture/types.blood\t1\n' \
    > "$tmp/tools/lexicon-allowlist.txt"
run_check 1 'ratchet ceiling above real count'
grep -Fq 'ratchet' "$tmp/out" || {
    echo "FAIL: ratchet ceiling increase not reported" >&2
    cat "$tmp/out" >&2
    exit 1
}

# Clean production code passes.
rm "$tmp/pkg/fixture/smoke_tests.blood" "$tmp/pkg/fixture/types.blood"
printf 'namespace fixture\n\n/// Doc.\npub fn build_scene() -> u64 { 1u64 }\n' > "$tmp/pkg/fixture/api.blood"
printf '# ratchet sym=0 testpub=0 nones=0\n' > "$tmp/tools/lexicon-allowlist.txt"
run_check 0 'clean code'

echo "ok: lexicon fixture test (6 cases)"
