#!/bin/sh
# gen-catalog: generates the agent-searchable API/recipe catalog from the
# generated AI docs (Ola 15 / Task A3).
#
#   tools/gen-catalog.sh --check   # fail if docs/catalog.tsv is stale (default)
#   tools/gen-catalog.sh --write   # regenerate docs/catalog.tsv
#   tools/gen-catalog.sh --root DIR --check|--write
#
# Inputs: docs/llms-full/*.md (headings `### `pub ...`` plus their doc comment)
# and docs/ai-recipes.md (`## ...` sections). Output: docs/catalog.tsv with
# six tab-separated columns: kind, package, name, signature, summary, source.
# Deterministic: sorted by (package, name, kind, source, signature, summary),
# no timestamps, one trailing newline, no tabs inside fields.
set -eu
root="."
mode="--check"
while [ "$#" -gt 0 ]; do
    case "$1" in
        --check) mode="--check"; shift ;;
        --write) mode="--write"; shift ;;
        --root)
            [ "$#" -ge 2 ] || { echo "usage: tools/gen-catalog.sh [--root DIR] --check|--write" >&2; exit 2; }
            root=$2
            shift 2
            ;;
        *) echo "usage: tools/gen-catalog.sh [--root DIR] --check|--write" >&2; exit 2 ;;
    esac
done
cd "$(dirname "$0")/.."
exec python3 - "$mode" "$root" <<'PY'
import pathlib
import re
import sys
import tempfile

mode, root_arg = sys.argv[1], sys.argv[2]
ROOT = pathlib.Path(root_arg)
FULL_DIR = ROOT / "docs" / "llms-full"
RECIPES = ROOT / "docs" / "ai-recipes.md"
OUT = ROOT / "docs" / "catalog.tsv"
HEADER = ("kind", "package", "name", "signature", "summary", "source")

PUB_HEADING = re.compile(r"^### `pub (?:linear )?(fn|struct|enum|const|trait|service|layer) (.*)`$")
SECTION_HEADING = re.compile(r"^#{1,3} ")


def die(message):
    print("gen-catalog: " + message, file=sys.stderr)
    sys.exit(1)


def clean(text):
    """Single-line field: no tabs, no newlines, collapsed spaces."""
    return re.sub(r"\s+", " ", text.replace("\t", " ")).strip()


def first_paragraph(lines):
    """First prose paragraph after a `###` API heading."""
    buf = []
    started = False
    for raw in lines:
        line = raw.strip()
        if not line:
            if started:
                break
            continue
        if SECTION_HEADING.match(line) or line.startswith("**Miembros:**"):
            break
        buf.append(line)
        started = True
    return clean(" ".join(buf))


def api_name(kind, signature):
    if kind == "fn":
        return signature.split("(", 1)[0].strip()
    return re.split(r"[<:]", signature, maxsplit=1)[0].strip()


def api_rows():
    rows = []
    if not FULL_DIR.is_dir():
        die("missing %s" % FULL_DIR.as_posix())
    for path in sorted(FULL_DIR.glob("*.md")):
        package = re.sub(r"\.part\d+$", "", path.stem)
        source = "docs/llms-full/" + path.name
        lines = path.read_text(encoding="utf-8").splitlines()
        i = 0
        while i < len(lines):
            match = PUB_HEADING.match(lines[i])
            if not match:
                i += 1
                continue
            kind = match.group(1)
            signature = clean(lines[i][5:-1])  # strip leading "### `" and trailing "`"
            name = api_name(kind, match.group(2))
            summary = first_paragraph(lines[i + 1:])
            rows.append((kind, package, name, signature, summary, source))
            j = i + 1
            while j < len(lines) and not SECTION_HEADING.match(lines[j]) and not lines[j].startswith("**Miembros:**"):
                j += 1
            i = j
    return rows


def recipe_summary(lines):
    """First prose paragraph; fall back to the first list paragraph."""
    text = "\n".join(l for l in lines if not re.fullmatch(r"\s*[-*]{3,}\s*", l))
    paragraphs = [p.strip() for p in re.split(r"\n\s*\n", text) if p.strip()]

    def label_or_table(p):
        first = p.splitlines()[0].strip()
        return (re.fullmatch(r"\*\*[^*]+\*\*", first)
                or first.startswith("|") or first.startswith("```"))

    prose = [p for p in paragraphs if not label_or_table(p)
             and not p.startswith("- ") and not p.startswith("* ")]
    chosen = prose[0] if prose else next(
        (p for p in paragraphs if not label_or_table(p)), "")
    return clean(" ".join(chosen.splitlines()))


def recipe_rows():
    if not RECIPES.is_file():
        return []
    lines = RECIPES.read_text(encoding="utf-8").splitlines()
    starts = [i for i, line in enumerate(lines) if line.startswith("## ")]
    rows = []
    for index, start in enumerate(starts):
        end = starts[index + 1] if index + 1 < len(starts) else len(lines)
        name = clean(lines[start][3:].replace("`", ""))
        summary = recipe_summary(lines[start + 1:end])
        rows.append(("recipe", "docs", name, name, summary, "docs/ai-recipes.md"))
    return rows


def clip_summary(summary, limit=240):
    """Keep the catalog compact while staying on a word boundary."""
    if len(summary) <= limit:
        return summary
    cut = summary.rfind(" ", 0, limit)
    if cut < limit // 2:
        cut = limit
    return summary[:cut].rstrip() + "..."


def render(rows):
    if not rows:
        die("no catalog entries found under %s" % FULL_DIR.as_posix())
    seen = set()
    unique = []
    for raw_row in sorted(rows, key=lambda r: (r[1], r[2], r[0], r[5], r[3], r[4])):
        row = raw_row[:4] + (clip_summary(raw_row[4]),) + raw_row[5:]
        if len(row) != len(HEADER) or any("\t" in field or "\n" in field for field in row):
            die("invalid tabular field in %r" % (row,))
        if row in seen:
            continue
        seen.add(row)
        unique.append(row)
    return "\n".join(["\t".join(HEADER)] + ["\t".join(row) for row in unique]) + "\n", len(unique)


content, count = render(api_rows() + recipe_rows())
if mode == "--write":
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(content, encoding="utf-8")
    print("ok: wrote %s (%d entries)" % (OUT.as_posix(), count))
else:
    if not OUT.is_file():
        die("%s is stale (run tools/gen-catalog.sh --write)" % OUT.as_posix())
    with tempfile.TemporaryDirectory(prefix="gen-catalog.") as tmp:
        expected = pathlib.Path(tmp) / "catalog.tsv"
        expected.write_text(content, encoding="utf-8")
        if OUT.read_bytes() != expected.read_bytes():
            die("%s is stale (run tools/gen-catalog.sh --write)" % OUT.as_posix())
    print("ok: %s fresh (%d entries)" % (OUT.as_posix(), count))
PY
