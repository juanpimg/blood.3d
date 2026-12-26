#!/bin/sh
# check-dag: package layering and acyclicity gate (Ola 15 / Task A8).
#
#   tools/check-dag.sh [--root DIR] [--deps FILE] [--min-packages N]
#
# tools/layers.tsv has `package<TAB>layer` with layers 0 core, 1 data/loaders,
# 2 render, 3 host, 4 video/apps. Every package.blood under pkg/ and examples/
# must have a row, and no dependency between mapped packages may go from a
# lower layer number to a higher one (dependencies flow downward: high -> low).
# External std/.Blood packages are free. Cycles among mapped packages fail.
#
# Dependencies come from `blood map --deps --format=json --limit 10000`;
# --deps FILE overrides that for fixture tests.
set -eu
root=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
BLOOD="${BLOOD:-$HOME/.blood/bin/blood}"
deps=""
min_packages=50
while [ "$#" -gt 0 ]; do
    case "$1" in
        --root)
            [ "$#" -ge 2 ] || { echo "check-dag: --root needs a DIR" >&2; exit 2; }
            [ -d "$2" ] || { echo "check-dag: no such directory: $2" >&2; exit 2; }
            root=$(CDPATH= cd -- "$2" && pwd)
            shift 2
            ;;
        --deps)
            [ "$#" -ge 2 ] || { echo "check-dag: --deps needs a FILE" >&2; exit 2; }
            deps=$2
            shift 2
            ;;
        --min-packages)
            [ "$#" -ge 2 ] || { echo "check-dag: --min-packages needs N" >&2; exit 2; }
            min_packages=$2
            shift 2
            ;;
        *) echo "usage: tools/check-dag.sh [--root DIR] [--deps FILE] [--min-packages N]" >&2; exit 2 ;;
    esac
done
cd "$root"

layers=tools/layers.tsv
[ -f "$layers" ] || { echo "check-dag: missing $layers" >&2; exit 1; }

tmp="${TMPDIR:-/tmp}/check-dag.$$"
mkdir -p "$tmp"
trap 'rm -rf "$tmp"' EXIT INT TERM
if [ -z "$deps" ]; then
    "$BLOOD" map --deps --format=json --limit 10000 > "$tmp/deps.json"
else
    cp "$deps" "$tmp/deps.json"
fi

python3 - "$layers" "$tmp/deps.json" "$min_packages" <<'PY'
import json
import os
import sys

layers_path, deps_path, min_raw = sys.argv[1:4]
min_packages = int(min_raw)
errors = []

layers = {}
with open(layers_path, encoding="utf-8") as fh:
    for lineno, raw in enumerate(fh, 1):
        line = raw.rstrip("\n")
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        parts = line.split("\t")
        if len(parts) != 2 or not parts[0].strip() or not parts[1].strip().isdigit():
            errors.append("check-dag: %s:%d: expected 'package<TAB>layer'" % (layers_path, lineno))
            continue
        pkg, level = parts[0].strip(), int(parts[1].strip())
        if level > 4:
            errors.append("check-dag: %s:%d: invalid layer %d for %s (0..4)" % (layers_path, lineno, level, pkg))
        if pkg in layers:
            errors.append("check-dag: %s:%d: duplicate row for %s" % (layers_path, lineno, pkg))
        layers[pkg] = level

manifests = []
for base in ("pkg", "examples"):
    for cur, dirs, files in os.walk(base):
        dirs[:] = [d for d in dirs if d != ".blood" and d != ".git"]
        if "package.blood" in files:
            manifests.append(cur.replace(os.sep, "/"))
manifests.sort()

for pkg in manifests:
    if pkg not in layers:
        errors.append("check-dag: %s: missing layers.tsv row for package %s" % (layers_path, pkg))
# Workspace member manifests (bench, films/*, tools/mcp/sample-film) also have
# legitimate layers.tsv rows; only rows without any package.blood are stale.
all_manifests = set(manifests)
for base in ("bench", "films", "tools/mcp"):
    if not os.path.isdir(base):
        continue
    for cur, dirs, files in os.walk(base):
        dirs[:] = [d for d in dirs if d != ".blood" and d != ".git"]
        if "package.blood" in files:
            all_manifests.add(cur.replace(os.sep, "/"))
for pkg in sorted(set(layers) - all_manifests):
    errors.append("check-dag: %s: stale layers.tsv row for non-existent package %s" % (layers_path, pkg))
if len(manifests) < min_packages:
    errors.append("check-dag: expected at least %d packages, found %d" % (min_packages, len(manifests)))

try:
    with open(deps_path, encoding="utf-8") as fh:
        data = json.load(fh)
except (OSError, ValueError) as exc:
    print("check-dag: cannot read dependency map: %s" % exc, file=sys.stderr)
    sys.exit(1)
deps = data.get("deps", []) if isinstance(data, dict) else data

edges = set()
for entry in deps:
    src, dst = entry.get("from", ""), entry.get("to", "")
    if src in layers and dst in layers:
        edges.add((src, dst))
        if layers[src] < layers[dst]:
            errors.append(
                "check-dag: %s (layer %d) -> %s (layer %d): upward dependency"
                % (src, layers[src], dst, layers[dst])
            )

# Cycle detection over workspace-package edges (Tarjan / iterative DFS).
color = {}
def visit(start):
    stack = [(start, iter(sorted(dst for s, dst in edges if s == start)))]
    color[start] = 1
    path = [start]
    while stack:
        node, it = stack[-1]
        nxt = next(it, None)
        if nxt is None:
            color[node] = 2
            stack.pop()
            path.pop()
            continue
        if color.get(nxt, 0) == 1:
            errors.append("check-dag: cycle: " + " -> ".join(path[path.index(nxt):] + [nxt]))
        elif color.get(nxt, 0) == 0:
            color[nxt] = 1
            path.append(nxt)
            stack.append((nxt, iter(sorted(dst for s, dst in edges if s == nxt))))

for node in sorted(layers):
    if color.get(node, 0) == 0:
        visit(node)

if errors:
    for err in errors:
        print(err, file=sys.stderr)
    sys.exit(1)
print("ok: DAG gate (%d packages, %d workspace edges, layers 0..4)" % (len(manifests), len(edges)))
PY
