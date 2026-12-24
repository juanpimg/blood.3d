#!/bin/sh
# blood-sources: the sorted list of tracked .blood sources, pruning the .blood
# compiler cache so gates never walk the ~735 MiB of cached packages.
set -eu
cd "$(dirname "$0")/.."
find pkg examples bench -path '*/.blood' -prune -o -type f -name '*.blood' -print | LC_ALL=C sort
