#!/bin/sh
# Repo scaffold gate: required root files, pinned toolchain, workspace check.
#   tools/check-repo.sh [--skip-check]
set -eu
cd "$(dirname "$0")/.."
skip_check=0
case "${1:-}" in
  --skip-check) skip_check=1 ;;
  '') ;;
  *) echo "usage: tools/check-repo.sh [--skip-check]" >&2; exit 2 ;;
esac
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
grep -q 'toolchain: "0.0.23"' workspace.blood \
    || { echo "check-repo: workspace.blood is not pinned to 0.0.23" >&2; exit 1; }
grep -q 'members:' workspace.blood \
    || { echo "check-repo: workspace.blood has no members" >&2; exit 1; }
BLOOD="${BLOOD:-$HOME/.blood/bin/blood}"
[ "$skip_check" -eq 1 ] || "$BLOOD" check
echo "ok: repo scaffold"
