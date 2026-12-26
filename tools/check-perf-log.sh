#!/bin/sh
# check-perf-log: provenance and schema gate for the performance experiment log
# (Ola 15 / Task A7).
#
#   tools/check-perf-log.sh [--root DIR]
#
# Validates bench/perf-log.jsonl line by line: strict JSON object, required
# fields (ts, id, hypothesis, decision, metrics, parity, notes), decision in
# {baseline, keep, discard}, non-empty finite numeric metrics and non-decreasing
# ISO-8601 UTC timestamps (optional fractional seconds). Metric units are a
# naming convention documented in docs/performance.md, not enforced here.
# --root selects another workspace root (used by the fixture test).
set -eu
root=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
if [ "${1:-}" = "--root" ]; then
    [ "$#" -ge 2 ] || { echo "check-perf-log: --root needs a DIR" >&2; exit 2; }
    [ -d "$2" ] || { echo "check-perf-log: no such directory: $2" >&2; exit 2; }
    root=$(CDPATH= cd -- "$2" && pwd)
    shift 2
fi
[ "$#" -eq 0 ] || { echo "usage: tools/check-perf-log.sh [--root DIR]" >&2; exit 2; }
cd "$root"

file=bench/perf-log.jsonl
[ -f "$file" ] || { echo "check-perf-log: missing $file" >&2; exit 1; }

python3 - "$file" <<'PY'
import datetime
import json
import math
import re
import sys

path = sys.argv[1]
required = ("ts", "id", "hypothesis", "decision", "metrics", "parity", "notes")
decisions = {"baseline", "keep", "discard"}
ts_re = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$")
errors = []
ids = set()
previous = None
count = 0

with open(path, encoding="utf-8") as fh:
    for lineno, raw in enumerate(fh, 1):
        line = raw.rstrip("\r\n")
        if not line.strip():
            errors.append("%s:%d: empty line" % (path, lineno))
            continue
        count += 1
        try:
            obj = json.loads(line)
        except ValueError as exc:
            errors.append("%s:%d: invalid JSON (%s)" % (path, lineno, exc))
            continue
        if not isinstance(obj, dict):
            errors.append("%s:%d: expected a JSON object" % (path, lineno))
            continue
        for key in required:
            if key not in obj:
                errors.append("%s:%d: missing required field '%s'" % (path, lineno, key))
        for key in ("ts", "id", "hypothesis", "notes"):
            if key in obj and not isinstance(obj[key], str):
                errors.append("%s:%d: '%s' must be a string" % (path, lineno, key))
        ts = obj.get("ts")
        if isinstance(ts, str):
            if not ts_re.match(ts):
                errors.append("%s:%d: 'ts' must be ISO-8601 UTC (YYYY-MM-DDTHH:MM:SSZ)" % (path, lineno))
            else:
                try:
                    moment = datetime.datetime.fromisoformat(ts[:-1] + "+00:00")
                    if previous is not None and moment < previous:
                        errors.append("%s:%d: timestamp decreases (%s < previous)" % (path, lineno, ts))
                    previous = moment
                except ValueError:
                    errors.append("%s:%d: invalid timestamp '%s'" % (path, lineno, ts))
        ident = obj.get("id")
        if isinstance(ident, str):
            if not ident.strip():
                errors.append("%s:%d: 'id' must not be empty" % (path, lineno))
            elif ident in ids:
                errors.append("%s:%d: duplicate id '%s'" % (path, lineno, ident))
            else:
                ids.add(ident)
        if isinstance(obj.get("hypothesis"), str) and not obj["hypothesis"].strip():
            errors.append("%s:%d: 'hypothesis' must not be empty" % (path, lineno))
        if obj.get("decision") not in decisions:
            errors.append("%s:%d: 'decision' must be one of baseline, keep, discard" % (path, lineno))
        metrics = obj.get("metrics")
        if not isinstance(metrics, dict) or not metrics:
            errors.append("%s:%d: 'metrics' must be a non-empty object" % (path, lineno))
        else:
            for key, value in metrics.items():
                if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
                    errors.append("%s:%d: metric '%s' must be a finite number" % (path, lineno, key))
        if not isinstance(obj.get("parity"), dict):
            errors.append("%s:%d: 'parity' must be an object" % (path, lineno))

if count == 0:
    errors.append("%s: empty perf log" % path)

if errors:
    for err in errors:
        print("check-perf-log: " + err, file=sys.stderr)
    sys.exit(1)
print("ok: perf log %s (%d entries)" % (path, count))
PY
