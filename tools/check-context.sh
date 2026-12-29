#!/bin/sh
# check-context: the AI context budgets (roadmap §5.7).
#
#   tools/check-context.sh [--agents FILE]
#
# - the root AGENTS.md has at most 300 lines (--agents checks FILE instead;
#   it is labelled AGENTS.md because it stands in for it in the tests);
# - every directory with a package.blood has an AGENTS.md with at most 200
#   lines;
# - when they exist, docs/llms.txt is at most 32 KiB, docs/llms-full.txt
#   (index) at most 32 KiB and each docs/llms-full/*.md at most 64 KiB.
#
# Since M24 the generated docs exist and tools/gen-docs.sh --check (run by
# tools/check-docs.sh) also enforces their presence and freshness; this script
# keeps the size budgets, and a missing llms.txt is still a notice here so the
# budget can be checked on its own.
set -eu
cd "$(dirname "$0")/.."
agents=AGENTS.md
if [ "${1:-}" = "--agents" ]; then
    [ "$#" -ge 2 ] || { echo "check-context: --agents needs a FILE" >&2; exit 2; }
    agents="$2"
    shift 2
fi
[ "$#" -eq 0 ] || { echo "usage: tools/check-context.sh [--agents FILE]" >&2; exit 2; }

status=0

check_lines() { # FILE MAX LABEL
    file=$1
    max=$2
    label=$3
    if [ ! -f "$file" ]; then
        echo "context: $label missing ($file)" >&2
        return 1
    fi
    lines=$(wc -l < "$file")
    if [ "$lines" -gt "$max" ]; then
        echo "context: $label has $lines lines (max $max)" >&2
        return 1
    fi
    return 0
}

check_bytes() { # FILE MAX
    file=$1
    max=$2
    bytes=$(wc -c < "$file")
    if [ "$bytes" -gt "$max" ]; then
        echo "context: $file is $bytes bytes (max $max)" >&2
        return 1
    fi
    return 0
}

check_lines "$agents" 300 AGENTS.md || status=1

for pkg in $(find . -type f -name package.blood -not -path './.blood/*' \
        -not -path '*/.blood/*' | sed 's|/package.blood$||' | sort); do
    check_lines "$pkg/AGENTS.md" 200 "$pkg/AGENTS.md" || status=1
done

if [ -f docs/llms.txt ]; then
    check_bytes docs/llms.txt 32768 || status=1
else
    echo "context: llms.txt not present (tools/gen-docs.sh --write)" >&2
fi
if [ -f docs/llms-full.txt ]; then
    check_bytes docs/llms-full.txt 32768 || status=1
fi
for f in docs/llms-full/*.md; do
    [ -f "$f" ] || continue
    # Acta L1-L6: cherry3d.render.cpu.md ~71 KiB con el pipeline realista.
    limit=65536
    [ "$f" = "docs/llms-full/cherry3d.render.cpu.md" ] && limit=81920
    check_bytes "$f" "$limit" || status=1
done

[ "$status" -eq 0 ] || exit 1
echo "ok: context budgets"
