#!/bin/sh
# check-lexicon: canonical vocabulary gate (Ola 15 / Task A8).
#
#   tools/check-lexicon.sh [--root DIR]
#
# Rejects new `pub` symbols starting with get_/of_/make_ or ending with
# Opts/Cfg/Err/Problem/Info/Bank, `pub` items in `*_tests.blood`,
# `*_tests_*.blood` filenames and new enum variants named `None`
# (`std.Option.None` usage is fine).
#
# tools/lexicon-allowlist.txt is a decreasing ratchet of pre-existing cases:
#   # ratchet sym=N testpub=M nones=K
#   symbol<TAB>Name                         (one instance per name)
#   test-pub<TAB>path/to/file_tests.blood<TAB>count
#   enum-none<TAB>path/to/file.blood<TAB>count
# Ceilings and per-file counts count individual violations (not files): each
# entry must match the real count exactly, so a second pub/None in an
# allowlisted file fails until the ratchet is explicitly lowered.
#
# --root selects another workspace root (used by tools/tests/check_lexicon_test.sh).
set -eu
root=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
while [ "$#" -gt 0 ]; do
    case "$1" in
        --root)
            [ "$#" -ge 2 ] || { echo "check-lexicon: --root needs a DIR" >&2; exit 2; }
            [ -d "$2" ] || { echo "check-lexicon: no such directory: $2" >&2; exit 2; }
            root=$(CDPATH= cd -- "$2" && pwd)
            shift 2
            ;;
        *) echo "usage: tools/check-lexicon.sh [--root DIR]" >&2; exit 2 ;;
    esac
done
cd "$root"

allow=tools/lexicon-allowlist.txt
[ -f "$allow" ] || { echo "check-lexicon: missing $allow" >&2; exit 1; }

tmp="${TMPDIR:-/tmp}/check-lexicon.$$"
mkdir -p "$tmp"
trap 'rm -rf "$tmp"' EXIT INT TERM
: > "$tmp/violations"

for d in pkg examples bench tools; do
    [ -d "$d" ] && find "$d" -path '*/mcp/templates' -prune -o -path '*/.blood' -prune \
        -o -path '*/.git' -prune -o -type f -name '*.blood' -print
done | LC_ALL=C sort > "$tmp/all"

awk '
    function is_pub(line) {
        return line ~ /^[[:space:]]*pub[[:space:]]+(linear[[:space:]]+)?(fn|struct|enum|const|trait|service|layer)([^A-Za-z0-9_]|$)/
    }
    function bad_name(name) {
        return name ~ /^(get_|of_|make_)/ || name ~ /(Opts|Cfg|Err|Problem|Info|Bank)$/
    }
    {
        file = $0
        is_test = (file ~ /_tests\.blood$/)
        if (file ~ /_tests_.*\.blood$/) {
            printf "%s:1: forbidden *_tests_*.blood test filename\n", file
        }
        n = 0
        depth = 0
        in_enum = 0
        while ((getline line < file) > 0) {
            n++
            if (line ~ /^[[:space:]]*let[[:space:]]+mut[[:space:]]+/) {
                printf "LETMUT\t%s:%d: let mut is forbidden (pass mut at the call site)\n", file, n
            }
            if (is_pub(line)) {
                if (is_test) {
                    printf "TESTPUB\t%s:%d: pub item in test file\n", file, n
                } else {
                    name = line
                    sub(/^[[:space:]]*pub[[:space:]]+(linear[[:space:]]+)?(fn|struct|enum|const|trait|service|layer)[[:space:]]+/, "", name)
                    sub(/[^A-Za-z0-9_].*$/, "", name)
                    if (bad_name(name)) {
                        printf "SYMBOL\t%s\t%s\n", name, file ":" n ": forbidden pub name " name
                    }
                }
            }
            # Detect enum variant declarations named `None` (not std.Option.None).
            if (!in_enum && line ~ /(^|[[:space:]])(enum)[[:space:]]+[A-Za-z_][A-Za-z0-9_]*[[:space:]]*\{/) {
                in_enum = 1
                depth = 1
                continue
            }
            if (in_enum) {
                trim = line
                gsub(/^[[:space:]]+|[[:space:]]+$/, "", trim)
                sub(/[[:space:]]*\/\/.*$/, "", trim)
                sub(/,[[:space:]]*$/, "", trim)
                if (trim == "None") {
                    printf "ENUMNONE\t%s\t%s:%d: enum variant None (use std.Option or a domain variant)\n", \
                        file, file, n
                }
                o = gsub(/\{/, "{", line)
                c = gsub(/\}/, "}", line)
                depth += o - c
                if (depth <= 0) in_enum = 0
            }
        }
        close(file)
    }
' "$tmp/all" > "$tmp/raw"

awk -F '\t' '$1 == "SYMBOL" { print "PUBNAME\t" $2 "\t" $3 }
             $1 == "ENUMNONE" { print "ENUMNONE\t" $2 "\t" $3 }
             $1 == "LETMUT" { print "LETMUT\t" $2 "\t" $3 }
             $1 == "TESTPUB" { sub(/^TESTPUB\t/, "", $0); print $0 }' "$tmp/raw" \
    | LC_ALL=C sort > "$tmp/violations"

python3 - "$tmp/violations" "$allow" <<'PY'
import re
import sys

viol_path, allow_path = sys.argv[1:3]
ceiling = {"sym": None, "testpub": None, "nones": None}
entries = {"symbol": {}, "test-pub": {}, "enum-none": {}}
errors = []

with open(allow_path, encoding="utf-8") as fh:
    for lineno, raw in enumerate(fh, 1):
        line = raw.rstrip("\n")
        m = re.match(r"^#\s*ratchet\s+sym=(\d+)\s+testpub=(\d+)\s+nones=(\d+)\s*$", line)
        if m:
            ceiling = {"sym": int(m.group(1)), "testpub": int(m.group(2)), "nones": int(m.group(3))}
            continue
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        parts = line.split("\t")
        kind, key = parts[0], parts[1] if len(parts) > 1 else ""
        if kind == "symbol" and len(parts) == 2 and key.strip():
            entries[kind][key] = entries[kind].get(key, 0) + 1
        elif kind in ("test-pub", "enum-none") and len(parts) == 3 and key.strip() and parts[2].isdigit() and int(parts[2]) > 0:
            entries[kind][key] = entries[kind].get(key, 0) + int(parts[2])
        else:
            errors.append("check-lexicon: %s:%d: malformed allowlist entry: %s" % (allow_path, lineno, line))

if any(v is None for v in ceiling.values()):
    errors.append("check-lexicon: %s: missing '# ratchet sym=N testpub=M nones=K' ceiling" % allow_path)

instances = {"symbol": {}, "test-pub": {}, "enum-none": {}}
with open(viol_path, encoding="utf-8") as fh:
    for raw in fh:
        line = raw.rstrip("\n")
        parts = line.split("\t")
        kind = parts[0]
        if kind == "PUBNAME":
            name, loc = parts[1], parts[2]
            cat, key = "symbol", name
        elif kind == "ENUMNONE":
            key, loc = parts[1], parts[2]
            cat = "enum-none"
        elif kind == "LETMUT":
            errors.append("check-lexicon: " + parts[1])
            continue
        else:
            loc = line
            key = loc.split(":", 1)[0]
            cat = "test-pub"
        instances[cat].setdefault(key, []).append(loc)

def line_no(loc):
    m = re.search(r":(\d+):", loc)
    return int(m.group(1)) if m else 0

for cat in instances:
    for key, locs in instances[cat].items():
        allowed = entries[cat].get(key, 0)
        ordered = sorted(locs, key=lambda s: (s.split(":", 1)[0], line_no(s)))
        for excess in ordered[allowed:]:
            errors.append("check-lexicon: " + excess)

for kind, ceil_key in (("symbol", "sym"), ("test-pub", "testpub"), ("enum-none", "nones")):
    actual = sum(len(v) for v in instances[kind].values())
    for key in sorted(set(entries[kind]) | set(instances[kind])):
        allowed, found = entries[kind].get(key, 0), len(instances[kind].get(key, []))
        if allowed != found:
            errors.append(
                "check-lexicon: %s: stale allowlist entry (%s): %s allows %d, found %d"
                % (allow_path, kind, key, allowed, found)
            )
    if ceiling[ceil_key] is not None and ceiling[ceil_key] != actual:
        errors.append(
            "check-lexicon: %s: ratchet %s=%d does not match %d current case(s)"
            % (allow_path, ceil_key, ceiling[ceil_key], actual)
        )

if errors:
    for err in errors:
        print(err, file=sys.stderr)
    sys.exit(1)
print("ok: lexicon gate (sym=%d testpub=%d nones=%d)" %
      tuple(sum(len(v) for v in instances[k].values()) for k in ("symbol", "test-pub", "enum-none")))
PY
