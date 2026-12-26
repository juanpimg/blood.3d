#!/usr/bin/env python3
"""Generates the four negative parity fixtures from docs/parity-status.json.

Each fixture injects exactly one defect and therefore fails
`tools/parity/check.sh --status FILE` with its documented message:

  duplicate       duplicate id M-01          -> parity: duplicate id: M-01
  missing         remove row M-02            -> parity: expected 328 rows, found 327
  p0-difference   M-01 intentional-difference-> parity: P0 row M-01 may not be intentional-difference
  bad-tier-count  P2-animation-ccdik -> P3   -> parity: tier count mismatch: P2 expected 107, found 106

Usage: python3 tools/parity/gen-fixtures.py [OUTPUT_DIR]
"""

import copy
import json
import os
import sys

STATUS = "docs/parity-status.json"


def find_id(rows, fid):
    for i, row in enumerate(rows):
        if row["id"] == fid:
            return i
    raise SystemExit(f"gen-fixtures: {fid} not found in {STATUS}")


def build(rows):
    fixtures = {}

    duplicate = copy.deepcopy(rows)
    i = find_id(duplicate, "M-01")
    duplicate.insert(i + 1, copy.deepcopy(duplicate[i]))
    fixtures["duplicate"] = duplicate

    missing = copy.deepcopy(rows)
    del missing[find_id(missing, "M-02")]
    fixtures["missing"] = missing

    p0 = copy.deepcopy(rows)
    row = p0[find_id(p0, "M-01")]
    row["state"] = "intentional-difference"
    row["decision_id"] = "D-01"
    fixtures["p0-difference"] = p0

    tiers = copy.deepcopy(rows)
    tiers[find_id(tiers, "P2-animation-ccdik")]["tier"] = "P3"
    fixtures["bad-tier-count"] = tiers

    return fixtures


def main():
    out_dir = sys.argv[1] if len(sys.argv) > 1 else "."
    with open(STATUS, encoding="utf-8") as f:
        rows = json.load(f)
    os.makedirs(out_dir, exist_ok=True)
    for name, data in build(rows).items():
        path = os.path.join(out_dir, f"{name}.json")
        with open(path, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2, ensure_ascii=False)
            f.write("\n")
    print(f"ok: generated {len(build(rows))} parity fixtures from {STATUS} in {out_dir}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
