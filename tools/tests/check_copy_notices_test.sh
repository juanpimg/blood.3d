#!/bin/sh
# check_copy_notices_test: autonomous fixture test for
# tools/check-copy-notices.sh (Ola 15 / Task A1).
#
#   sh tools/tests/check_copy_notices_test.sh
#
# Builds a minimal temporary workspace with an adapted-source header and
# checks that the gate fails when the upstream path has no notice row,
# passes once the row is added, ignores *.md, and requires the MIT text.
set -eu
root=$(CDPATH= cd -- "$(dirname "$0")/../.." && pwd)
checker="$root/tools/check-copy-notices.sh"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

mkdir -p "$tmp/pkg/fixture" "$tmp/tools"

cat > "$tmp/THIRD-PARTY-NOTICES.md" <<'EOF'
# Third-party notices

## Bloodshot

MIT License

Copyright (c) 2026 Anomaly

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

| fichero cherry.3d | fichero bloodshot | commit |
| --- | --- | --- |
EOF

marker='Adapted from bloodshot'
printf '// %s src/x.blood (MIT, Anomaly, commit 6d06c60)\npub fn x() {}\n' \
    "$marker" > "$tmp/pkg/fixture/x.blood"

# 1. Missing notice row: exit 1 naming both the local file and upstream path.
status=0
"$checker" --root "$tmp" >"$tmp/out" 2>&1 || status=$?
if [ "$status" -ne 1 ]; then
    echo "FAIL: expected exit 1 for an unlisted adapted file, got $status" >&2
    cat "$tmp/out" >&2
    exit 1
fi
grep -Fq 'pkg/fixture/x.blood' "$tmp/out" || {
    echo "FAIL: error does not name the adapted file" >&2
    cat "$tmp/out" >&2
    exit 1
}
grep -Fq 'src/x.blood' "$tmp/out" || {
    echo "FAIL: error does not name the upstream path" >&2
    cat "$tmp/out" >&2
    exit 1
}

# 2. Adding the table row makes the gate pass; *.md headers are ignored.
printf '| pkg/fixture/x.blood | src/x.blood | 6d06c60 |\n' >> "$tmp/THIRD-PARTY-NOTICES.md"
printf '// %s src/ignored.blood (MIT, Anomaly, commit 6d06c60)\n' \
    "$marker" > "$tmp/tools/note.md"
status=0
"$checker" --root "$tmp" >"$tmp/out" 2>&1 || status=$?
if [ "$status" -ne 0 ]; then
    echo "FAIL: expected exit 0 with notice row present, got $status" >&2
    cat "$tmp/out" >&2
    exit 1
fi

# 3. Exact column-2 match: a nested upstream path must not match a flat row
#    (or vice versa), even as a substring.
printf '// %s src/nested/foo.blood (MIT, Anomaly, commit 6d06c60)\npub fn y() {}\n' \
    "$marker" > "$tmp/pkg/fixture/y.blood"
status=0
"$checker" --root "$tmp" >"$tmp/out" 2>&1 || status=$?
if [ "$status" -ne 1 ]; then
    echo "FAIL: expected exit 1 for nested-path mismatch, got $status" >&2
    cat "$tmp/out" >&2
    exit 1
fi
grep -Fq 'src/nested/foo.blood' "$tmp/out" || {
    echo "FAIL: error does not name the nested upstream path" >&2
    cat "$tmp/out" >&2
    exit 1
}
printf '| pkg/fixture/y.blood | src/nested/foo.blood | 6d06c60 |\n' >> "$tmp/THIRD-PARTY-NOTICES.md"
printf '// %s src/foo.blood (MIT, Anomaly, commit 6d06c60)\npub fn z() {}\n' \
    "$marker" > "$tmp/pkg/fixture/z.blood"
status=0
"$checker" --root "$tmp" >"$tmp/out" 2>&1 || status=$?
if [ "$status" -ne 1 ]; then
    echo "FAIL: expected exit 1 for flat path vs nested row, got $status" >&2
    cat "$tmp/out" >&2
    exit 1
fi
printf '| pkg/fixture/z.blood | src/foo.blood | 6d06c60 |\n' >> "$tmp/THIRD-PARTY-NOTICES.md"
"$checker" --root "$tmp" >"$tmp/out" 2>&1 || {
    echo "FAIL: expected exit 0 with exact nested and flat rows present" >&2
    cat "$tmp/out" >&2
    exit 1
}

# 4. The upstream MIT license text must be present.
sed '/^Copyright (c) 2026 Anomaly$/d' "$tmp/THIRD-PARTY-NOTICES.md" > "$tmp/notices-no-mit"
mv "$tmp/notices-no-mit" "$tmp/THIRD-PARTY-NOTICES.md"
status=0
"$checker" --root "$tmp" >"$tmp/out" 2>&1 || status=$?
if [ "$status" -ne 1 ]; then
    echo "FAIL: expected exit 1 when Anomaly MIT copyright is missing, got $status" >&2
    cat "$tmp/out" >&2
    exit 1
fi
grep -Fq 'Anomaly' "$tmp/out" || {
    echo "FAIL: error does not mention the MIT license" >&2
    cat "$tmp/out" >&2
    exit 1
}

echo "ok: copy notices fixture test (4 cases)"
