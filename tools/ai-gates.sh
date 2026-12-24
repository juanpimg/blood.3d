#!/bin/sh
# ai-gates: the single gate entry point for humans and AI sessions
# (roadmap §5.7). Every subcommand the CI runs exists here; the ones not
# wired yet fail with exit 2 instead of being silently skipped.
#
#   tools/ai-gates.sh <check|lint|test|goldens|size|bench|docs|no-gpu> [--json]
set -u
cd "$(dirname "$0")/.."
BLOOD="${BLOOD:-$HOME/.blood/bin/blood}"

usage() {
    echo "usage: tools/ai-gates.sh <gate> [--json]  ·  gates: check lint test goldens size bench docs no-gpu"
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
for arg in "$@"; do
    case "$arg" in
        --json) json=1 ;;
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
        finish
        ;;
    lint)
        step lint "$BLOOD" lint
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
        step goldens-dev "$BLOOD" test pkg/blood3d/testing -k golden --dev
        step goldens-release "$BLOOD" test pkg/blood3d/testing -k golden --release
        step goldens-guard "$BLOOD" test pkg/blood3d/testing -k golden --release --guard
        finish
        ;;
    size)
        step size tools/size-check.sh dist/wasm-smoke.wasm
        finish
        ;;
    docs)
        step docs tools/check-docs.sh
        step ai-eval sha256sum -c tools/ai-eval.sha256
        finish
        ;;
    no-gpu)
        step goldens-dev "$BLOOD" test pkg/blood3d/testing -k golden --dev
        step goldens-release "$BLOOD" test pkg/blood3d/testing -k golden --release
        step goldens-guard "$BLOOD" test pkg/blood3d/testing -k golden --release --guard
        step docs tools/check-docs.sh
        step ai-eval sha256sum -c tools/ai-eval.sha256
        step test "$BLOOD" test
        step no-mutable-globals tools/no-mutable-globals.sh
        finish
        ;;
    bench)
        step bench-hierarchy "$BLOOD" run blood3d.bench.main -- --budgets
        step bench "$BLOOD" bench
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
