#!/bin/sh
# ai-gates: the single gate entry point for humans and AI sessions
# (roadmap §5.7). Every subcommand the CI runs exists here; the ones not
# wired yet fail with exit 2 instead of being silently skipped.
#
#   tools/ai-gates.sh <check|lint|test|goldens|size|bench|docs|no-gpu> [--json] [--skip-test]
set -u
cd "$(dirname "$0")/.."
BLOOD="${BLOOD:-$HOME/.blood/bin/blood}"

usage() {
    echo "usage: tools/ai-gates.sh <gate> [--json] [--skip-test]  ·  gates: check lint test goldens size bench docs no-gpu"
}

# A gate that does not exist yet is an error, never a no-op (exit 2).
not_implemented() {
    echo "not implemented: $1" >&2
    exit 2
}

gate=${1:-}
if [ -z "$gate" ]; then
    usage >&2
    exit 2
fi
shift
json=0
skip_test=0
for arg in "$@"; do
    case "$arg" in
        --json) json=1 ;;
        --skip-test) skip_test=1 ;;
        *) usage >&2; exit 2 ;;
    esac
done

fail=0
failed=""
step() {
    label=$1
    shift
    if [ "$json" -eq 1 ]; then
        "$@" >/dev/null 2>&1 || { fail=1; failed="$failed $label"; }
    else
        "$@" || fail=1
    fi
}

# sha256sum is GNU coreutils; macOS ships shasum instead.
sha256_check() {
    if command -v sha256sum >/dev/null 2>&1; then
        sha256sum -c "$1"
    elif command -v shasum >/dev/null 2>&1; then
        shasum -a 256 -c "$1"
    else
        echo "ai-gates: no sha256sum or shasum available" >&2
        return 127
    fi
}

finish() {
    if [ "$json" -eq 1 ]; then
        if [ "$fail" -eq 0 ]; then
            printf '{"gate":"%s","status":"pass"}\n' "$gate"
        else
            list="[]"
            if [ -n "$failed" ]; then
                list=$(printf '%s\n' $failed | awk 'BEGIN { printf "["; first = 1 }
                    { if (!first) printf ","; printf "\"%s\"", $0; first = 0 }
                    END { printf "]" }')
            fi
            printf '{"gate":"%s","status":"fail","failed":%s}\n' "$gate" "$list"
        fi
    fi
    exit "$fail"
}

case "$gate" in
    check)
        step blood-check "$BLOOD" check
        step no-mutable-globals tools/no-mutable-globals.sh
        step spikes tools/spikes-check.sh
        finish
        ;;
    lint)
        # Only workspace sources: `.blood/pkgs/*` holds cached compiler packages
        # (image, verify), whose lint findings are outside this repo.
        step lint "$BLOOD" lint pkg examples bench
        finish
        ;;
    test)
        step test "$BLOOD" test
        finish
        ;;
    goldens)
        # The golden hash is the same in --dev, --release and --release --guard:
        # a contraction or an overflow that behaves differently per mode shows
        # up here (roadmap §5.2).
        step goldens-dev "$BLOOD" test pkg/cherry3d/testing -k golden --dev
        step goldens-release "$BLOOD" test pkg/cherry3d/testing -k golden --release
        step goldens-guard "$BLOOD" test pkg/cherry3d/testing -k golden --release --guard
        step pictures-check tools/pictures.sh --check
        step pt-determinism examples/pt-showcase/verify-determinism.sh
        finish
        ;;
    size)
        step size tools/size-check.sh dist/wasm-smoke.wasm
        finish
        ;;
    docs)
        # check-docs.sh already hosts the structure, lexicon and DAG gates.
        step docs tools/check-docs.sh
        step ai-eval sha256_check tools/ai-eval.sha256
        step copy-notices tools/check-copy-notices.sh
        step perf-log tools/check-perf-log.sh
        finish
        ;;
    no-gpu)
        step goldens-dev "$BLOOD" test pkg/cherry3d/testing -k golden --dev
        step goldens-release "$BLOOD" test pkg/cherry3d/testing -k golden --release
        step goldens-guard "$BLOOD" test pkg/cherry3d/testing -k golden --release --guard
        step docs tools/check-docs.sh
        step ai-eval sha256_check tools/ai-eval.sha256
        if [ "$skip_test" -eq 0 ]; then
            step test "$BLOOD" test
        fi
        step no-mutable-globals tools/no-mutable-globals.sh
        step pt-determinism examples/pt-showcase/verify-determinism.sh
        finish
        ;;
    bench)
        step bench-hierarchy "$BLOOD" run cherry3d.bench.main -- --budgets
        step bench "$BLOOD" bench
        step check-budgets tools/check-budgets.sh
        finish
        ;;
    --help|-h)
        usage
        ;;
    *)
        usage >&2
        exit 2
        ;;
esac
