#!/bin/sh
# check_perf_log_test: autonomous fixture test for tools/check-perf-log.sh
# (Ola 15 / Task A7).
#
#   sh tools/tests/check_perf_log_test.sh
#
# Builds a temporary workspace with a perf log and checks that the gate:
# 1. fails with exit 1 on a line without `hypothesis`;
# 2. passes on the valid baseline entry;
# 3. rejects an unknown `decision`, an empty `metrics`, malformed JSON,
#    a non-finite metric and a decreasing timestamp.
set -eu
root=$(CDPATH= cd -- "$(dirname "$0")/../.." && pwd)
checker="$root/tools/check-perf-log.sh"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

mkdir -p "$tmp/bench"
log="$tmp/bench/perf-log.jsonl"

baseline='{"ts":"2026-12-26T00:00:00Z","id":"baseline-wave14-v9","hypothesis":"La receta v9 mantiene la paridad y los presupuestos sin regresion.","decision":"baseline","metrics":{"blood_tests":1497,"mcp_tests":53},"parity":{"families":328},"notes":"Ola 14"}'

# 1. Missing hypothesis: exit 1 naming the field.
printf '%s\n' '{"ts":"2026-12-26T00:00:00Z","id":"x","decision":"keep","metrics":{"ms":1.0},"parity":{},"notes":""}' > "$log"
status=0
"$checker" --root "$tmp" >"$tmp/out" 2>&1 || status=$?
if [ "$status" -ne 1 ]; then
    echo "FAIL: expected exit 1 for a missing hypothesis, got $status" >&2
    cat "$tmp/out" >&2
    exit 1
fi
grep -Fq 'hypothesis' "$tmp/out" || {
    echo "FAIL: error does not name hypothesis" >&2
    cat "$tmp/out" >&2
    exit 1
}

# 2. Valid baseline entry: exit 0.
printf '%s\n' "$baseline" > "$log"
if ! "$checker" --root "$tmp" >"$tmp/out" 2>&1; then
    echo "FAIL: expected exit 0 for the valid baseline" >&2
    cat "$tmp/out" >&2
    exit 1
fi

# 3. Invalid decision / empty metrics / malformed JSON / bad metric / decreasing ts.
bad_line() {
    printf '%s\n' "$1" > "$log"
    status=0
    "$checker" --root "$tmp" >"$tmp/out" 2>&1 || status=$?
    if [ "$status" -ne 1 ]; then
        echo "FAIL: expected exit 1 for invalid perf-log line: $1 (got $status)" >&2
        cat "$tmp/out" >&2
        exit 1
    fi
}

bad_line '{"ts":"2026-12-26T00:00:00Z","id":"x","hypothesis":"h","decision":"maybe","metrics":{"ms":1.0},"parity":{},"notes":""}'
bad_line '{"ts":"2026-12-26T00:00:00Z","id":"x","hypothesis":"h","decision":"keep","metrics":{},"parity":{},"notes":""}'
bad_line '{not json}'
bad_line '{"ts":"2026-12-26T00:00:00Z","id":"x","hypothesis":"h","decision":"keep","metrics":{"ms":"slow"},"parity":{},"notes":""}'
bad_line "$(printf '%s\n%s' "$baseline" '{"ts":"2026-12-25T00:00:00Z","id":"y","hypothesis":"h","decision":"keep","metrics":{"ms":1.0},"parity":{},"notes":""}')"

echo "ok: perf log fixture test (7 cases)"
