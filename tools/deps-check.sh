#!/bin/sh
# deps-check: every pkg/<name> the roadmap names must exist at the pinned
# revision (0.0.19). With arguments, checks only those names.
#
# `blood pkg add --dry-run --test <name>` resolves the name against the pinned
# toolchain. `--test` keeps the check about existence: a package already listed
# as a test dependency (verify in blood3d.core) reports "unchanged" instead of
# an "already in test_deps" error.
#
# Not every existing package can be added without authority:
#   - ui / ui.web need --allow-ffi (+ callback) and a workspace Grant;
#   - log needs --caps Clock,Env,Fs,Stdio.
# For those Blood exits 3 with "authority approval required": the package
# exists at the pinned revision, only the authority is missing, so it counts
# as available. Exit 1 ("official package '<name>' not found") is the only
# outcome that means the package is missing.
set -eu
cd "$(dirname "$0")/.."
BLOOD="${BLOOD:-$HOME/.blood/bin/blood}"
CANONICAL="verify cache zip xml motion timeline materials noise shader gpu image color math ui ui.web log"
list=${CANONICAL}
[ "$#" -gt 0 ] && list="$*"
missing=0
for name in $list; do
    status=0
    (cd pkg/blood3d/core && "$BLOOD" pkg add --dry-run --test "$name" >/dev/null 2>&1) || status=$?
    case "$status" in
        0) ;;
        3) ;; # Exists at 0.0.19 but needs ffi/caps authority (see header).
        *)
            echo "deps-check: missing pkg/$name at 0.0.19" >&2
            missing=1 ;;
    esac
done
[ "$missing" -eq 0 ] || exit 1
echo "ok: $(printf '%s\n' $list | wc -l) packages available at 0.0.19"
