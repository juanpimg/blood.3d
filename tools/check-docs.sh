#!/bin/sh
# check-docs: the documentation gates (roadmap §5.7).
#
#   tools/check-docs.sh
#
# 1. C3D registry: every emitted code is registered and vice versa.
# 2. Doc comments: every `pub fn|struct|enum|const|trait|service|layer` has a
#    `///` immediately before it (attributes such as @derive may sit between
#    the doc comment and the item).
# 3. Generated AI docs: docs/llms.txt, docs/llms-full.txt and
#    docs/llms-full/*.md are exactly what tools/gen-docs.sh produces from the
#    doc comments (stale = fail), and their relative links resolve.
# 4. Context budgets: AGENTS.md line limits and llms.* sizes.
# 5. Cited commands: every command in AGENTS.md, the cherry3d skill, the
#    generated index and the recipes exists.
# 6. Documented figures: published test counts, package count and frozen
#    layout sizes match the code (test declarations, package.blood manifests
#    and std.mem.size_of assertions).
# 7. Single source of truth for GLSL/WGSL shaders: generated shaders.js must
#    match the `.blood` literals with no inline copies in the browser harnesses.
set -eu
cd "$(dirname "$0")/.."

tools/check-c3d.sh

bad=0
for f in $(tools/blood-sources.sh); do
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
tools/gen-catalog.sh --check
tools/gen-exact-shaders.sh --check
# Catalog row structure and count: header plus one well-formed six-column row
# per generated API item or recipe (freshness is enforced byte-for-byte above).
awk -F '\t' '
    BEGIN { bad = 0 }
    NR == 1 {
        if ($0 != "kind\tpackage\tname\tsignature\tsummary\tsource") {
            print "docs: docs/catalog.tsv: unexpected header" > "/dev/stderr"
            bad = 1
        }
        next
    }
    {
        if (NF != 6 || $1 == "" || $2 == "" || $3 == "" || $6 == "") {
            printf "docs: docs/catalog.tsv:%d: malformed row (%d columns)\n", NR, NF > "/dev/stderr"
            bad = 1
        }
        rows++
    }
    END {
        if (bad || rows < 100 || NR < 101) {
            printf "docs: docs/catalog.tsv: invalid catalog (%d entries)\n", rows > "/dev/stderr"
            exit 1
        }
        printf "ok: catalog rows (%d entries)\n", rows
    }
' docs/catalog.tsv
tools/check-doc-commands.sh AGENTS.md skills/cherry3d/SKILL.md docs/llms.txt docs/ai-recipes.md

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

python3 - <<'PY'
import os, pathlib, re, sys

root = pathlib.Path(".")
errors = []

def sources(base, suffix):
    """Sorted files under base, pruning .blood caches instead of walking them."""
    for cur, dirs, files in os.walk(root / base):
        dirs[:] = [d for d in dirs if d != ".blood" and d != ".git"]
        for name in files:
            if name.endswith(suffix):
                yield pathlib.Path(cur) / name

def mismatch(loc, kind, published, expected):
    errors.append("docs: %s: published %s %d != real %d" % (loc, kind, published, expected))

# 1. Test count: the same declaration grep used by the repo.
test_re = re.compile(r'^[ \t]*test "', re.M)
real_tests = 0
for base in ("pkg", "examples", "bench"):
    for path in sorted(sources(base, ".blood")):
        if ".blood" in path.parts:
            continue
        real_tests += len(test_re.findall(path.read_text(encoding="utf-8", errors="replace")))

def check_tests(file, pattern, label):
    text = (root / file).read_text(encoding="utf-8")
    matches = list(re.finditer(pattern, text))
    if not matches:
        errors.append("docs: %s: no %s figure found (expected %d)" % (file, label, real_tests))
        return
    for m in matches:
        loc = "%s:%d" % (file, text[:m.start()].count("\n") + 1)
        for num in m.groups():
            if num is not None and int(num) != real_tests:
                mismatch(loc, label, int(num), real_tests)

check_tests("README.md", r"tests-(\d+)%20passing", "test badge")
check_tests("README.md", r"(\d+) tests en verde", "test count")
check_tests("AGENTS.md", r"(\d+) tests verdes", "test count")
check_tests("bench/calibration.md", r"`B-TEST-TIME`[^\n]*?\b(\d+) tests\b", "B-TEST-TIME test count")
check_tests("docs/history/work-queue.md", r"\((\d+)/(\d+)[^)\n]*no-gpu", "verification test count")

# 2. Package count: every package.blood under pkg/ and examples/ (bench is the
#    benchmark harness, not a package).
real_packages = sum(1 for base in ("pkg", "examples")
                      for p in sources(base, "package.blood"))
for file in ("README.md", "AGENTS.md"):
    text = (root / file).read_text(encoding="utf-8")
    matches = list(re.finditer(r"\b(\d+) paquetes\b", text))
    if not matches:
        errors.append("docs: %s: no package count found (expected %d)" % (file, real_packages))
        continue
    for m in matches:
        loc = "%s:%d" % (file, text[:m.start()].count("\n") + 1)
        if int(m.group(1)) != real_packages:
            mismatch(loc, "package count", int(m.group(1)), real_packages)

# 3. Frozen layout sizes: docs/layouts.md table vs exact size_of assertions.
doc_sizes = {}
for line in (root / "docs/layouts.md").read_text(encoding="utf-8").splitlines():
    if not line.startswith("| `"):
        continue
    cols = [c.strip() for c in line.strip().strip("|").split("|")]
    if len(cols) < 6:
        continue
    size = cols[4]
    if size.startswith("≤") or "por definir" in size:
        continue
    m = re.search(r"\b(\d+)\s*B\b", size)
    if not m:
        continue
    for name in re.findall(r"`([A-Za-z_][A-Za-z0-9_]*)`", cols[0]):
        doc_sizes[name] = int(m.group(1))

size_of_re = re.compile(
    r"assert\s+std\.mem\.size_of<([A-Za-z0-9_.]+)>\(\)\s*==\s*(\d+)(?:u64|u32)?\b")
overhead_re = re.compile(
    r"assert\s+(?:[A-Za-z0-9_]+\.)*([A-Za-z_][A-Za-z0-9_]*)\.overhead_bytes\(\)\s*==\s*(\d+)(?:u64|u32)?\b")
overhead_link_re = re.compile(
    r"assert\s+(?:[A-Za-z0-9_]+\.)*([A-Za-z_][A-Za-z0-9_]*)\.overhead_bytes\(\)\s*==\s*std\.mem\.size_of<")
code_sizes = {}
for path in sorted(sources("pkg/cherry3d", "_tests.blood")):
    text = path.read_text(encoding="utf-8", errors="replace")
    for m in size_of_re.finditer(text):
        code_sizes.setdefault(m.group(1).split(".")[-1], set()).add(int(m.group(2)))
    linked = {m.group(1) for m in overhead_link_re.finditer(text)}
    for m in overhead_re.finditer(text):
        if m.group(1) in linked:
            code_sizes.setdefault(m.group(1), set()).add(int(m.group(2)))

compared = 0
for name in sorted(set(doc_sizes) & set(code_sizes)):
    compared += 1
    doc, code = doc_sizes[name], code_sizes[name]
    if code != {doc}:
        errors.append("docs: docs/layouts.md: %s published %d B != code assertion(s) %s B"
                      % (name, doc, sorted(code)))
if compared == 0:
    errors.append("docs: docs/layouts.md: no layout sizes compared against code assertions")

if errors:
    for err in errors:
        print(err, file=sys.stderr)
    sys.exit(1)
print("ok: documented test counts and layout sizes match code (%d layouts, %d tests, %d packages)"
      % (compared, real_tests, real_packages))
PY

# 7. Single source of truth for GLSL/WGSL shaders: the generated browser module
#    must match the `.blood` literals byte for byte, with no inline copies.
python3 tools/mcp/cherry3d_mcp.py --check-shaders

# 8. Structure, lexicon and DAG gates (Ola 15 / Task A8), plus their fixture tests;
#    the visual-golden diff/approve workflow (Task A9) has its own fixture test.
tools/check-structure.sh
tools/check-lexicon.sh
tools/check-dag.sh
sh tools/tests/check_structure_test.sh
sh tools/tests/check_lexicon_test.sh
sh tools/tests/check_dag_test.sh
sh tools/tests/pictures_test.sh
sh tools/tests/gen_exact_shaders_test.sh

echo "ok: docs gates"
