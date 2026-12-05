#!/usr/bin/env bash
# Real test suite (S0+): typecheck, lint, plan lint, Vitest fast (no inference) and slow (real
# pinned models in real Chromium), Playwright e2e (Chromium). JUnit goes to $PAWNSTORM_JUNIT_DIR
# (default test-results/junit; the building host's evidence run points it at docs/evidence/<slice>/junit).
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
J="${PAWNSTORM_JUNIT_DIR:-test-results/junit}"
mkdir -p "$J"
export PAWNSTORM_JUNIT_DIR="$J"
python3 scripts/plan_lint.py --self-test
python3 scripts/plan_lint.py
python3 scripts/verify_evidence.py --self-test
.cache/py/bin/python -m pytest -q tests/copy --junitxml="$J/copy.xml"
.cache/py/bin/python -m pytest -q tests/conformance --junitxml="$J/conformance.xml"   # A27 licenses, A28 demo video, KNOWN_LIMITS
npm run -s typecheck
npm run -s lint
npx vitest run --project fast --reporter=default --reporter=junit --outputFile.junit="$J/host.xml"
npx vitest run --project slow --reporter=default --reporter=junit --outputFile.junit="$J/host-slow.xml"
npx playwright test
echo "test OK (JUnit in $J)"
