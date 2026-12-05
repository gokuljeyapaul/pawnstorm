#!/usr/bin/env bash
# Real setup (S0+): pinned deps, Playwright Chromium, pinned preset models (size + sha256
# verified, retried up to 6 times), and the test bundle the arena and real-model tests drive.
#   bash scripts/setup.sh              # building host: every preset in the manifest
#   PAWNSTORM_MODELS=ci bash scripts/setup.sh   # CI: only the presets marked "ci": true (D1)
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
bash scripts/preflight.sh build
npm ci --no-audit --no-fund
if [ -n "${CI:-}" ]; then npx playwright install --with-deps chromium; else npx playwright install chromium; fi
python3 -m venv .cache/py && .cache/py/bin/pip install -q --disable-pip-version-check -r requirements-dev.txt   # pinned pytest for the copy audit (A32)
MODELS="${PAWNSTORM_MODELS:-${CI:+ci}}"
if [ "$MODELS" = ci ]; then NODE_USE_ENV_PROXY=1 node --no-warnings scripts/fetch_models.mjs --ci
else NODE_USE_ENV_PROXY=1 node --no-warnings scripts/fetch_models.mjs; fi
npx vite build --mode test --outDir dist-test --emptyOutDir --logLevel warn
npx vite build --outDir dist --emptyOutDir --logLevel warn   # the production build (S5 audit, offline and browser-only tests)
echo "setup OK"
