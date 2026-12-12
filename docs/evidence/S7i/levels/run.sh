#!/usr/bin/env bash
# A36 strength bench (building host, Node arena CLI): each level against the next, colours swapped
# over the opening suite. max is not exactly repeatable (clock and threads); the others are.
set -u
cd "$(dirname "$0")/../../../.."
D=docs/evidence/S7i/levels
npm run -s arena -- --white engine:gambit:max --black engine:gambit:strong --games 16 --quiet --json $D/max-vs-strong.json > $D/max-vs-strong.log 2>&1; echo "max-vs-strong exit=$?"
npm run -s arena -- --white engine:gambit:strong --black engine:gambit:medium --games 8 --quiet --json $D/strong-vs-medium.json > $D/strong-vs-medium.log 2>&1; echo "strong-vs-medium exit=$?"
npm run -s arena -- --white engine:gambit:medium --black engine:gambit:easy --games 8 --quiet --json $D/medium-vs-easy.json > $D/medium-vs-easy.log 2>&1; echo "medium-vs-easy exit=$?"
npm run -s arena -- --white engine:gambit:easy --black ladder:L3 --games 8 --quiet --json $D/easy-vs-L3.json > $D/easy-vs-L3.log 2>&1; echo "easy-vs-L3 exit=$?"
