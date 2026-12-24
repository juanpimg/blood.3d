#!/bin/sh
# check-docs: the documentation gates (roadmap §5.7).
#
#   tools/check-docs.sh
#
# 1. B3D registry: every emitted code is registered and vice versa.
# 2. Doc comments: every `pub fn|struct|enum|const|trait|service|layer` has a
#    `///` immediately before it (attributes such as @derive may sit between
#    the doc comment and the item).
# 3. Generated AI docs: docs/llms.txt, docs/llms-full.txt and
#    docs/llms-full/*.md are exactly what tools/gen-docs.sh produces from the
#    doc comments (stale = fail), and their relative links resolve.
# 4. Context budgets: AGENTS.md line limits and llms.* sizes.
# 5. Cited commands: every command in AGENTS.md, the blood3d skill, the
#    generated index and the recipes exists.
set -eu
cd "$(dirname "$0")/.."

tools/check-b3d.sh

bad=0
for f in $(find pkg examples bench -type f -name '*.blood' \
        -not -path '*/.blood/*' | sort); do
    out=$(awk -v file="$f" '
        { line[NR] = $0 }
        END {
            for (i = 1; i <= NR; i++) {
                if (line[i] ~ /^[[:space:]]*pub[[:space:]]+(linear[[:space:]]+)?(fn|struct|enum|const|trait|service|layer)([^A-Za-z0-9_]|$)/) {
                    j = i - 1
                    while (j >= 1 && line[j] ~ /^[[:space:]]*@/) j--
                    if (j < 1 || line[j] !~ /^[[:space:]]*\/\/\//)
                        printf "%s:%d: %s\n", file, i, line[i]
                }
            }
        }
    ' "$f")
    if [ -n "$out" ]; then
        printf '%s\n' "$out" >&2
        bad=1
    fi
done
if [ "$bad" -ne 0 ]; then
    echo "docs: pub items without a doc comment" >&2
    exit 1
fi

tools/check-context.sh
tools/gen-docs.sh --check
tools/check-doc-commands.sh AGENTS.md skills/blood3d/SKILL.md docs/llms.txt docs/ai-recipes.md

# Every tools/*.sh path cited anywhere in AGENTS.md must exist and be
# executable (catches dangling references left by retired scripts).
grep -oE 'tools/[A-Za-z0-9_./-]+\.sh' AGENTS.md | LC_ALL=C sort -u | while IFS= read -r script; do
    if [ ! -x "$script" ]; then
        echo "docs: AGENTS.md cites missing or non-executable script: $script" >&2
        exit 1
    fi
done || exit 1

if find . -path ./.git -prune -o -path '*/.blood' -prune -o \
        \( -name '*.md' -o -name '*.blood' \) -type f -print0 \
    | xargs -0 grep -nE '^(<<<<<<<|=======|>>>>>>>|\|\|\|\|\|\|\|)' 2>/dev/null; then
    echo "docs: unresolved conflict markers" >&2
    exit 1
fi

echo "ok: docs gates"
