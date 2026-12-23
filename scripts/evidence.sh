#!/usr/bin/env bash
# Building-host evidence run for one slice (never in CI): the full suite with JUnit into
# docs/evidence/<slice>/junit, plus green.log, e2e.log (uncapped demo), negative.log and versions.json.
#   bash scripts/evidence.sh S0
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
S="${1:?slice id, e.g. S0}"
E="docs/evidence/$S"
mkdir -p "$E/junit"
# rebuild both bundles first: the browser tests load dist-test/ and dist/, and a stale one tests the old app
npx vite build --mode test --outDir dist-test --emptyOutDir --logLevel warn && npx vite build --outDir dist --emptyOutDir --logLevel warn || exit 1
rm -f "$E"/junit/*.xml
scrub() { sed -e "s#$HOME#~#g" -e "s#/tmp/[A-Za-z0-9._/-]*#<tmp>#g"; }
stamp() { echo "# $1 — $(date -u +%FT%TZ) — $(git rev-parse --short HEAD) (+ working tree), source digest $(python3 scripts/verify_evidence.py --print-digest)"; }

{ stamp "GREEN: bash scripts/test.sh (JUnit -> $E/junit)"; PAWNSTORM_UI_EVIDENCE="$E" PAWNSTORM_JUNIT_DIR="$E/junit" bash scripts/test.sh 2>&1; echo "exit_code=$?"; } | scrub > "$E/green.log"
grep -E "Tests |passed|failed|exit_code" "$E/green.log" | tail -8

{ stamp "E2E/DEMO: uncapped observable result + scripts/demo.sh"
  CI_MODEL="$(python3 scripts/smoke_model.py)"
  echo "\$ npm run arena -- --white preset:$CI_MODEL --black ladder:L1 --games 2 --quiet"
  npm run -s arena -- --white "preset:$CI_MODEL" --black ladder:L1 --games 2 --quiet 2>&1; echo "exit_code=$?"
  echo; echo '$ bash scripts/demo.sh'; bash scripts/demo.sh 2>&1; echo "exit_code=$?"; } | scrub > "$E/e2e.log"
grep -E "exit_code|^Result" "$E/e2e.log"

{ stamp "NEGATIVE: refusals, illegal input, fail-closed paths"
  echo '$ npx vitest run --project fast -t "illegal|wrong_side|ambiguous|empty|no_move|instructions|two_moves|refuses|unknown seat|forfeit|cap|retries|fits=false|local-only|redirect|unreachable|not GGUF|cut short|larger than the limit|unsupported|fails|catches every|falls back|refused|refuses a|telemetry|test hooks|reference engine|server or API"'
  npx vitest run --project fast --reporter=dot -t "illegal|wrong_side|ambiguous|empty|instructions|two_moves|refuses|unknown seat|forfeit|cap|retries|fits=false|local-only|redirect|unreachable|not GGUF|cut short|larger than the limit|unsupported|fails|catches every|falls back|refused|refuses a|telemetry|test hooks|reference engine|server or API" 2>&1; echo "exit_code=$?"
  echo; echo '$ npx playwright test tests/e2e/negative.spec.ts tests/e2e/models.spec.ts tests/e2e/guided.spec.ts tests/e2e/offline.spec.ts tests/e2e/engine.spec.ts -g "negative|refus"   # fail-closed paths in the browser app'
  PAWNSTORM_JUNIT_DIR="$(mktemp -d)" npx playwright test tests/e2e/negative.spec.ts tests/e2e/models.spec.ts tests/e2e/guided.spec.ts tests/e2e/offline.spec.ts tests/e2e/engine.spec.ts -g "negative|refus" 2>&1; echo "exit_code=$?"
  echo; echo '$ npx playwright test tests/e2e/ui-audit.spec.ts -g calibration   # ui-validate catches each seeded design mistake (S6+)'
  PAWNSTORM_JUNIT_DIR="$(mktemp -d)" npx playwright test tests/e2e/ui-audit.spec.ts -g calibration 2>&1; echo "exit_code=$?"
  echo; echo '$ .cache/py/bin/python -m pytest -v tests/conformance/test_licenses.py -k seeded   # the license audit catches each seeded violation (S7+)'
  .cache/py/bin/python -m pytest -v -p no:cacheprovider tests/conformance/test_licenses.py -k seeded 2>&1; echo "exit_code=$?"; } | scrub > "$E/negative.log"
grep -E "Tests |exit_code" "$E/negative.log"

# the hosts the pinned presets actually download from (huggingface.co redirects; D16 CSP connect-src)
HOSTS="$(python3 -c "import json;[print(m['repo'],m['revision'],m['file']) for m in json.load(open('scripts/model_manifest.json'))['models']]" | while read -r r v f; do curl -sI --max-time 20 "https://huggingface.co/$r/resolve/$v/$f" | tr -d '\r' | sed -n 's#^[Ll]ocation: \(https://[^/]*\).*#\1#p'; done | sort -u | paste -sd, -)"
DOWNLOAD_HOSTS="https://huggingface.co,${HOSTS}" node -e '
const fs=require("fs");const lock=JSON.parse(fs.readFileSync("package-lock.json","utf8"));
const v=n=>lock.packages["node_modules/"+n]?.version;
const {execSync}=require("child_process");
let chromium="?";try{chromium=execSync("node -e \"require(\x27playwright\x27).chromium.launch().then(async b=>{console.log(b.version());await b.close()})\"").toString().trim()}catch{}
const out={resolved:new Date().toISOString(),node:process.version,npm:execSync("npm -v").toString().trim(),chromium,
 packages:Object.fromEntries(["chess.js","@wllama/wllama","vite","vitest","typescript","@playwright/test","playwright","tsx","eslint","typescript-eslint"].map(n=>[n,v(n)])),
 python:execSync("python3 --version").toString().trim(),pytest:execSync(".cache/py/bin/python -m pytest --version").toString().trim()+" (requirements-dev.txt)",fixture_oracle:"python-chess 1.11.2 (host-only, .cache/pyenv)",
 model_download_hosts:(process.env.DOWNLOAD_HOSTS||"").split(",").filter(Boolean),csp_connect_src:"self https://huggingface.co https://*.hf.co http: (vite.config.ts CSP)",
 models:JSON.parse(fs.readFileSync("scripts/model_manifest.json","utf8")).models.map(m=>({id:m.id,repo:m.repo,revision:m.revision,file:m.file,sha256:m.sha256}))};
fs.writeFileSync(process.argv[1]+"/versions.json",JSON.stringify(out,null,1)+"\n");console.log("versions.json written")' "$E"
