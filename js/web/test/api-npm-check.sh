#!/bin/sh
# End-to-end check of @cherry3d/web installed from npm pack in two empty projects:
# plain <script type="module"> and Vite (dev + build + preview), both in headless
# Chrome. All test projects and the tarball live outside the repo.
set -eu
ROOT=$(cd "$(dirname "$0")/../../.." && pwd)
TMP="${TMPDIR:-/home/jp/.cache/c3d-wt/tmp}"
NPM="${NPM_DIR:-/home/jp/.local/opt/node24/bin}"
export PATH="$NPM:$PATH"
OUT="$TMP/c3d-npm-check"
PKG="$ROOT/js/web"
rm -rf "$OUT"
mkdir -p "$OUT/plain" "$OUT/vite/src"
node "$ROOT/js/web/test/api-pack-test.mjs"
(cd "$PKG" && npm pack --pack-destination "$OUT" >/dev/null)
TARBALL=$(ls "$OUT"/*.tgz | head -1)

cat > "$OUT/plain/package.json" <<EOF
{ "name": "cherry3d-plain", "private": true, "type": "module",
  "dependencies": { "@cherry3d/web": "file:$TARBALL" } }
EOF
cat > "$OUT/vite/package.json" <<EOF
{ "name": "cherry3d-vite", "private": true, "type": "module",
  "dependencies": { "@cherry3d/web": "file:$TARBALL" },
  "devDependencies": { "vite": "^8.0.0" } }
EOF
cat > "$OUT/vite/index.html" <<'EOF'
<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Vite + cherry3d</title>
<style>html,body{margin:0;height:100%;background:#0d0f17}canvas{width:100vw;height:100vh;display:block}</style>
</head><body><canvas id="c"></canvas><script type="module" src="/src/main.js"></script></body></html>
EOF
cat > "$OUT/vite/src/main.js" <<'EOF'
import { createScene } from '@cherry3d/web/api';
const app = await createScene(document.getElementById('c'));
const cube = app.mesh({ size: [1.2, 1.2, 1.2], color: [0.9, 0.38, 0.12, 1], position: [0, 0.6, 0] });
app.camera.set({ position: [0, 1.6, 3.6], target: [0, 0.5, 0] });
app.animate = t => { cube.rotation = [0, t, 0]; };
window.app = app;
EOF
(cd "$OUT/plain" && npm install --no-audit --no-fund >/dev/null)
(cd "$OUT/vite" && npm install --no-audit --no-fund >/dev/null)
node "$ROOT/js/web/test/api-browser-test.mjs" --root "$OUT/plain" \
  --prefix /node_modules/@cherry3d/web/examples
node "$ROOT/js/web/test/api-vite-test.mjs" --dir "$OUT/vite"
echo "ALL NPM PACKAGE CHECKS PASSED"
