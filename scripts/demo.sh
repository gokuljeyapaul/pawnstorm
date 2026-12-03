#!/usr/bin/env bash
# S0 demo (offline after setup): a real pinned SLM plays the L1 ladder bot in headless Chromium,
# capped to the CI budget (D1); then two ladder bots play a full game. The building host's
# uncapped two-game run is recorded in docs/evidence/S0/e2e.log.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
CI_MODEL="$(python3 -c "import json;print(next(m['id'] for m in json.load(open('scripts/model_manifest.json'))['models'] if m['ci']))")"
npm run -s arena -- --white "preset:$CI_MODEL" --black ladder:L1 --games 2 --max-plies "${DEMO_MAX_PLIES:-20}" --policy casual --quiet
npm run -s arena -- --white ladder:L3 --black ladder:L1 --games 1 --quiet
echo "demo OK"
