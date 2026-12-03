#!/usr/bin/env bash
# Real verify (S0+): plan lint + evidence integrity (JUnit-backed PASS, source digest, logs).
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
python3 scripts/plan_lint.py
python3 scripts/verify_evidence.py
echo "verify OK"
