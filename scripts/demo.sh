#!/usr/bin/env bash
# Demo (offline after setup): the shipped default model (scripts/smoke_model.py) plays the L1
# ladder bot in headless Chromium, capped to the CI budget (D1); then two ladder bots play a full
# game, and the built-in gambit engine plays ladder L3 (D17). The building host's uncapped run is recorded in docs/evidence/<slice>/e2e.log.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
CI_MODEL="$(python3 scripts/smoke_model.py)"
npm run -s arena -- --white "preset:$CI_MODEL" --black ladder:L1 --games 2 --max-plies "${DEMO_MAX_PLIES:-20}" --policy casual --quiet
npm run -s arena -- --white ladder:L3 --black ladder:L1 --games 1 --quiet
npm run -s arena -- --white engine:gambit --black ladder:L3 --games 2 --quiet
npm run -s arena -- --white engine:gambit:medium --black engine:gambit:easy --games 2 --quiet
echo "demo OK"
