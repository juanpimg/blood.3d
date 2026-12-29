#!/usr/bin/env python3
"""Normalizes `blood bench` output into a comparable Baseline JSON.

`blood bench --compare` checks the compiler checksum `ck` verbatim, but `ck`
scales with the autocalibrated `ips` (iterations per sample), so two quiet runs
of the same build fail with `CHECKSUM_MISMATCH`. This tool converts either
`blood bench --format=json` or `blood bench --save` NDJSON into the `Baseline`
shape consumed by `blood run cherry3d.bench.main -- --compare BASE CAND`:

  * `ck = raw_ck // ips` — per-iteration work checksum, independent of ips;
  * `p50_ns`, `p95_ns`, `p99_ns`, `min_ns` as float ns/iteration;
  * `rss_bytes = 0` — process peak RSS is too noisy across runs (memory is
    gated via allocs/heap in `tools/check-budgets.sh`);
  * `hardware`, `blood`, `cherry3d`, `head`, `target` — provenance. `head` and
    `ck` are recorded but never gate the comparison.

See `docs/performance.md` ("Protocolo de comparación normalizada").
"""

import argparse
import json
import os
import platform
import re
import subprocess
import sys


def percentile(values, q):
    if not values:
        return 0.0
    xs = sorted(values)
    rank = (q * len(xs) + 99) // 100
    return xs[max(0, min(len(xs) - 1, rank - 1))]


def load_input(path):
    if path == "-":
        text = sys.stdin.read()
    else:
        with open(path, encoding="utf-8") as f:
            text = f.read()
    objs = []
    for line in text.splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            objs.append(json.loads(line))
        except json.JSONDecodeError as e:
            raise SystemExit(f"bench-baseline: invalid JSON in {path}: {e}")
    if not objs:
        raise SystemExit(f"bench-baseline: empty input: {path}")
    # `--save` appends one NDJSON line per invocation; keep the last complete one.
    for obj in reversed(objs):
        if "benchmarks" in obj or "rows" in obj:
            return obj
    raise SystemExit(f"bench-baseline: no benchmarks or rows in {path}")


def value_of(row, key, stats_key=None):
    if key in row and row[key] is not None:
        return row[key]
    stats = row.get("stats") or {}
    return stats.get(stats_key or key)


def source_rows(data):
    if "rows" in data:
        return data["rows"]
    return [
        {"name": b["name"], "ck": b.get("checksum", 0),
         "ips": b["stats"].get("iters_per_sample", 0),
         "median_ns": b["stats"]["median_ns_per_iter"],
         "p95_ns": b["stats"]["p95_ns_per_iter"],
         "batch_ns": [t * b["stats"]["iters_per_sample"] for t in b.get("batch_ns", [])]}
        for b in data["benchmarks"]
    ]


def normalize_entry(row):
    ips = int(value_of(row, "ips") or 0)
    raw_ck = int(value_of(row, "ck") or 0)
    p50 = float(value_of(row, "median_ns", "median_ns_per_iter") or 0.0)
    p95 = float(value_of(row, "p95_ns", "p95_ns_per_iter") or 0.0)
    batch = row.get("batch_ns") or []
    per_iter = [float(t) / ips for t in batch] if ips > 0 and batch else []
    p99 = percentile(per_iter, 99) if per_iter else p95
    min_ns = min(per_iter) if per_iter else p50
    # Blood's BenchEntry uses f64 ns/iteration so sub-10 ns micro-benchmarks
    # keep enough precision for a 5 % p95 comparison.
    return {
        "name": row["name"],
        "min_ns": min_ns,
        "p50_ns": p50,
        "p95_ns": p95,
        "p99_ns": p99,
        "rss_bytes": 0,
        "wasm_bytes": 0,
        "ck": raw_ck // ips if ips > 0 else 0,
        "ips": ips,
        "allocs": value_of(row, "allocs", "allocs_per_iter"),
        "heap_bytes": value_of(row, "heap_bytes", "heap_bytes_per_iter"),
        "buffer_copies": value_of(row, "buffer_copies", "buffer_copies_per_iter"),
    }


def collect(args):
    def git(*cmd):
        try:
            return subprocess.check_output(["git", *cmd], text=True, stderr=subprocess.DEVNULL).strip()
        except (OSError, subprocess.CalledProcessError):
            return ""

    hardware = args.hardware
    if not hardware:
        model = ""
        try:
            with open("/proc/cpuinfo", encoding="utf-8") as f:
                for line in f:
                    if line.startswith("model name"):
                        model = line.split(":", 1)[1].strip()
                        break
        except OSError:
            pass
        hardware = f"linux-{platform.machine()} ({model or 'unknown CPU'})"

    blood = args.blood
    if not blood:
        try:
            out = subprocess.check_output([args.blood_bin, "--version"], text=True)
            m = re.search(r"blood\s+(\d+\.\d+\.\d+)", out)
            blood = m.group(1) if m else "unknown"
        except (OSError, subprocess.CalledProcessError):
            blood = "unknown"

    cherry3d = args.cherry3d
    if not cherry3d:
        try:
            with open("bench/package.blood", encoding="utf-8") as f:
                m = re.search(r'version:\s*"([^"]+)"', f.read())
                cherry3d = m.group(1) if m else "0.1.0"
        except OSError:
            cherry3d = "0.1.0"

    return hardware, blood, cherry3d, args.head or git("rev-parse", "--short=12", "HEAD")


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("input", help="JSON file from `blood bench --format=json` or `--save` (`-` for stdin)")
    ap.add_argument("-o", "--output", help="write the normalized Baseline here (default: stdout)")
    ap.add_argument("--hardware", help="override the hardware identifier")
    ap.add_argument("--blood", help="override the Blood toolchain version")
    ap.add_argument("--cherry3d", help="override the cherry3d version")
    ap.add_argument("--head", help="override the git HEAD provenance")
    ap.add_argument("--blood-bin", default=os.environ.get("BLOOD", os.path.expanduser("~/.blood/bin/blood")))
    args = ap.parse_args()

    data = load_input(args.input)
    rows = source_rows(data)
    if not rows:
        diag = data.get("diagnostics") or []
        hint = ("; first diagnostic: " + str(diag[0]).splitlines()[0]) if diag else ""
        raise SystemExit(f"bench-baseline: no benchmark rows in {args.input} (did `blood bench` fail?{hint})")
    hardware, blood, cherry3d, head = collect(args)
    out = {
        "version": 1,
        "hardware": hardware,
        "blood": blood,
        "cherry3d": cherry3d,
        "head": head,
        "target": data.get("target", ""),
        "protocol": "normalized-v1",
        "entries": [normalize_entry(r) for r in rows],
    }
    text = json.dumps(out, indent=2) + "\n"
    if args.output:
        with open(args.output, "w", encoding="utf-8") as f:
            f.write(text)
    else:
        sys.stdout.write(text)
    return 0


if __name__ == "__main__":
    sys.exit(main())
