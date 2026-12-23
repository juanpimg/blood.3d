#!/bin/sh
# Repo scaffold gate: required root files, pinned toolchain, workspace check.
set -eu
cd "$(dirname "$0")/.."
missing=0
for f in workspace.blood README.md LICENSE NOTICE CONTRIBUTING.md GOVERNANCE.md \
         SECURITY.md docs/architecture.md docs/determinism.md docs/performance.md \
         docs/layouts.md; do
    if [ ! -f "$f" ]; then
        echo "check-repo: missing $f" >&2
        missing=1
    fi
done
[ "$missing" -eq 0 ] || exit 1
grep -q 'toolchain: "0.0.19"' workspace.blood \
    || { echo "check-repo: workspace.blood is not pinned to 0.0.19" >&2; exit 1; }
grep -q 'members:' workspace.blood \
    || { echo "check-repo: workspace.blood has no members" >&2; exit 1; }
BLOOD="${BLOOD:-$HOME/.blood/bin/blood}"
"$BLOOD" check
echo "ok: repo scaffold"
