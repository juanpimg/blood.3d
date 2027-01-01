#!/bin/sh
# gaps-check: validates the honest 43-gap ledger against the tests that close it.
# A gap is only marked `covered`/`closed` when its test file exists and declares tests.
set -eu
cd "$(dirname "$0")/../.."
python3 - <<'PY'
import json, sys
rows = json.load(open('docs/parity-gaps.json', encoding='utf-8'))
errors = []
seen = set()
for row in rows:
    path = row.get('file', '')
    status = row.get('status', '')
    if not path or path in seen:
        errors.append('duplicate or empty gap file: %r' % path)
    seen.add(path)
    if status not in ('covered', 'closed', 'design-exclusion'):
        errors.append('%s: illegal status %r' % (path, status))
    if status in ('covered', 'closed'):
        tid = row.get('test_id', '')
        if not tid or not __import__('os').path.isfile(tid):
            errors.append('%s: missing test_id %r' % (path, tid))
        elif 'test "' not in open(tid, encoding='utf-8').read():
            errors.append('%s: test_id %s declares no tests' % (path, tid))
    else:
        if not row.get('reason'):
            errors.append('%s: design-exclusion needs a reason' % path)
if len(rows) != 43:
    errors.append('expected 43 gap entries, found %d' % len(rows))
if errors:
    for e in errors:
        print('gaps-check: ' + e, file=sys.stderr)
    sys.exit(1)
n_cov = sum(1 for r in rows if r['status'] == 'covered')
n_cls = sum(1 for r in rows if r['status'] == 'closed')
print('ok: 43 gaps ledger (%d closed by tests, %d historically closed, %d design exclusions)'
      % (n_cov, n_cls, sum(1 for r in rows if r['status'] == 'design-exclusion')))
PY
