#!/bin/sh
# check-doc-commands: every command cited in the AI docs exists.
#
#   tools/check-doc-commands.sh FILE...
#
# Reads inline code spans and fenced code lines that start with `blood ` or
# `tools/`. For `blood <verb>` it runs `blood <verb> --help` and requires exit
# 0; for `tools/<script>` it requires an executable file. This is why the docs
# never cite a command form the pinned CLI does not accept.
set -eu
cd "$(dirname "$0")/.."
BLOOD="${BLOOD:-$HOME/.blood/bin/blood}"
[ "$#" -gt 0 ] || { echo "usage: tools/check-doc-commands.sh FILE..." >&2; exit 2; }

tmp="${TMPDIR:-/tmp}/check-doc-commands.$$"
trap 'rm -f "$tmp"' EXIT
: > "$tmp"

for f in "$@"; do
    [ -f "$f" ] || { echo "check-doc-commands: no such file: $f" >&2; exit 1; }
    awk '
        /^[[:space:]]*```/ { fence = !fence; next }
        fence {
            line = $0
            sub(/^[[:space:]]+/, "", line)
            if (line ~ /^blood[[:space:]]/ || line ~ /^tools\//) print line
            next
        }
        {
            line = $0
            while (match(line, /`[^`]+`/)) {
                span = substr(line, RSTART + 1, RLENGTH - 2)
                if (span ~ /^blood[[:space:]]/ || span ~ /^tools\//) print span
                line = substr(line, RSTART + RLENGTH)
            }
        }
    ' "$f" >> "$tmp"
done
sort -u "$tmp" -o "$tmp"

count=0
while IFS= read -r cmd; do
    [ -n "$cmd" ] || continue
    count=$((count + 1))
    first=${cmd%% *}
    rest=${cmd#"$first"}
    rest=${rest# }
    case "$first" in
        blood)
            verb=${rest%% *}
            ok=0
            if [ -z "$verb" ]; then
                ok=1
            elif [ "${verb#-}" != "$verb" ]; then
                # A flag form such as `blood --version`: run it as written.
                "$BLOOD" "$verb" >/dev/null 2>&1 || ok=1
            else
                "$BLOOD" "$verb" --help >/dev/null 2>&1 || ok=1
            fi
            if [ "$ok" -ne 0 ]; then
                echo "check-doc-commands: unknown blood command: \`$cmd\`" >&2
                exit 1
            fi
            ;;
        tools/*)
            if [ ! -x "$first" ]; then
                echo "check-doc-commands: missing script: $first (cited as \`$cmd\`)" >&2
                exit 1
            fi
            ;;
    esac
done < "$tmp"
echo "ok: $count documented commands exist"
