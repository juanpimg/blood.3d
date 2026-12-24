#!/bin/sh
# gen-packages.sh: generates docs/packages.md from every package.blood manifest
# (outside .blood/) joined with docs/package-meta.tsv.
#
# docs/package-meta.tsv has no header and one row per package:
#   name<TAB>layer<TAB>target<TAB>runtime
# The manifest supplies name, deps, test_deps and caps. Since the table has no
# caps column, declared caps (ffi/capability authority on a Dep or Package) are
# shown in the Deps cell as "[caps: A,B]". The script fails when a manifest has
# no meta row or a meta row has no manifest.
#
#   tools/gen-packages.sh --check   # fail if docs/packages.md is stale
#   tools/gen-packages.sh --write   # regenerate docs/packages.md
set -eu
cd "$(dirname "$0")/.."

META=docs/package-meta.tsv
OUT=docs/packages.md
mode=${1:-}
case "$mode" in
  --check|--write) ;;
  *) echo "usage: tools/gen-packages.sh --check|--write" >&2; exit 2 ;;
esac

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT INT TERM

find . -path './.git' -prune -o -path '*/.blood' -prune -o -path './tools/mcp/templates' -prune -o -name package.blood -print | LC_ALL=C sort > "$tmp/manifests"

: > "$tmp/rows"
while IFS= read -r file; do
    rel=${file#./}
    awk -v path="$(dirname "$rel")" '
        BEGIN { text = "" }
        { text = text $0 "\n" }
        END {
            name = ""
            if (match(text, /name:[ \t]*"[^"]*"/)) {
                name = substr(text, RSTART, RLENGTH)
                sub(/^name:[ \t]*"/, "", name)
                sub(/"$/, "", name)
            }
            printf "%s\t%s\t%s\t%s\t%s\n", name, path,
                dep_names(block(text, "deps")),
                dep_names(block(text, "test_deps")),
                cap_names(text)
        }
        # Contents of `key: [ ... ]`, matched by bracket depth. A key preceded
        # by an identifier character (deps inside test_deps) is skipped.
        function block(text, key,   rest, re, before, pos, i, c, depth, out) {
            rest = text
            re = key ":[ \t]*\\["
            while (match(rest, re)) {
                before = RSTART > 1 ? substr(rest, RSTART - 1, 1) : ""
                if (before ~ /[A-Za-z0-9_]/) {
                    rest = substr(rest, RSTART + RLENGTH)
                    continue
                }
                pos = RSTART + RLENGTH
                depth = 1
                out = ""
                for (i = pos; i <= length(rest); i++) {
                    c = substr(rest, i, 1)
                    if (c == "[") depth++
                    else if (c == "]") { depth--; if (depth == 0) break }
                    out = out c
                }
                return out
            }
            return ""
        }
        # Every `name: "..."` inside a dependency block, in manifest order.
        function dep_names(b,   rest, m, out) {
            out = ""
            rest = b
            while (match(rest, /name:[ \t]*"[^"]*"/)) {
                m = substr(rest, RSTART, RLENGTH)
                sub(/^name:[ \t]*"/, "", m)
                sub(/"$/, "", m)
                out = out (out == "" ? "" : ", ") m
                rest = substr(rest, RSTART + RLENGTH)
            }
            return out
        }
        # Union of every `caps: [...]` in the manifest, normalised to A,B.
        function cap_names(text,   rest, pos, i, c, depth, out, acc, before) {
            acc = ""
            rest = text
            while (match(rest, /caps:[ \t]*\[/)) {
                before = RSTART > 1 ? substr(rest, RSTART - 1, 1) : ""
                if (before ~ /[A-Za-z0-9_]/) {
                    rest = substr(rest, RSTART + RLENGTH)
                    continue
                }
                pos = RSTART + RLENGTH
                depth = 1
                out = ""
                for (i = pos; i <= length(rest); i++) {
                    c = substr(rest, i, 1)
                    if (c == "[") depth++
                    else if (c == "]") { depth--; if (depth == 0) break }
                    out = out c
                }
                acc = acc (acc == "" ? "" : ",") out
                rest = substr(rest, pos + length(out) + 1)
            }
            return normalize_caps(acc)
        }
        function normalize_caps(s,   n, parts, i, tok, out) {
            out = ""
            n = split(s, parts, ",")
            for (i = 1; i <= n; i++) {
                tok = parts[i]
                gsub(/^[ \t]+|[ \t]+$/, "", tok)
                gsub(/^\./, "", tok)
                if (tok == "") continue
                if (index("," out ",", "," tok ",")) continue
                out = out (out == "" ? "" : ",") tok
            }
            return out
        }
    ' "$file" >> "$tmp/rows"
done < "$tmp/manifests"

awk -F '\t' '
    FNR == NR {
        if ($0 == "") next
        if (NF != 4) {
            printf "gen-packages: docs/package-meta.tsv: expected 4 columns, got %d: %s\n", NF, $0 > "/dev/stderr"
            bad = 1
            next
        }
        layer[$1] = $2
        target[$1] = $3
        runtime[$1] = $4
        declared[$1] = 1
        next
    }
    {
        name = $1
        if (!(name in declared)) {
            printf "gen-packages: no meta row in docs/package-meta.tsv for %s\n", name > "/dev/stderr"
            bad = 1
            next
        }
        used[name] = 1
        deps = $3
        if ($5 != "") deps = deps == "" ? "[caps: " $5 "]" : deps " [caps: " $5 "]"
        printf "%s\t%s\t%s\t%s\t%s\t%s\t%s\n", name, $2, layer[name], target[name], runtime[name], deps, $4
    }
    END {
        for (n in declared) if (!(n in used)) {
            printf "gen-packages: meta row for %s has no package.blood\n", n > "/dev/stderr"
            bad = 1
        }
        exit bad ? 1 : 0
    }
' "$META" "$tmp/rows" > "$tmp/joined"
LC_ALL=C sort -t '	' -k1,1 "$tmp/joined" > "$tmp/table"

{
    printf '# Paquetes\n\n'
    printf 'Tabla generada por `tools/gen-packages.sh` desde los `package.blood`\n'
    printf 'y `docs/package-meta.tsv`. No editar a mano.\n\n'
    printf '| Package | Path | Layer | Target | Runtime | Deps | Test deps |\n'
    printf '|---|---|---|---|---|---|---|\n'
    awk -F '\t' '{
        for (i = 1; i <= 7; i++) if ($i == "") $i = "—"
        printf "| %s | %s | %s | %s | %s | %s | %s |\n", $1, $2, $3, $4, $5, $6, $7
    }' "$tmp/table"
} > "$tmp/packages.md"

if [ "$mode" = "--write" ]; then
    cp "$tmp/packages.md" "$OUT"
    echo "ok: wrote $OUT"
else
    if ! cmp -s "$tmp/packages.md" "$OUT"; then
        echo "gen-packages: $OUT is stale (run tools/gen-packages.sh --write)" >&2
        exit 1
    fi
    echo "ok: $OUT is current"
fi
