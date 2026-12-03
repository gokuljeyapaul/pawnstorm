# pawnstorm — delivery status and evidence ledger

## Current status

- **Phase:** `BUILDING`. Builder: Claude in a Claude Code cloud session (`docs/runners/claude-cloud.md`); Hermes remains an alternative runner.
- **Current slice:** S0 — legal chess core, ladder bots, real-model arena CLI and the measured choice of the default opponent.
- **Next required action:** merge S0 when `ci / verify` is green, verify `main` (ci + pages deploy + smoke), then start S1 (#3).

## Slice overview

| Slice | Observable result | Status | PR / merge | Evidence |
|---|---|---|---|---|
| S0 | `npm run arena` plays a real pinned SLM (wllama, CPU, headless Chromium) against the ladder with every move legal and full D10 metadata; the default opponent is chosen by measurement | READY_FOR_MERGE | see PR for #2 | `docs/evidence/S0/` |
| S1 | see plan | NOT_STARTED | - | - |
| S2 | see plan | NOT_STARTED | - | - |
| S3 | see plan | NOT_STARTED | - | - |
| S4 | see plan | NOT_STARTED | - | - |
| S5 | see plan | NOT_STARTED | - | - |
| S6 | see plan | NOT_STARTED | - | - |
| S7 | see plan | NOT_STARTED | - | - |

## S0 — legal chess core and the measured default

- **Branch:** `feature/pawnstorm/S0-legal-chess`
- **Acceptance:** A01–A07; statuses in `docs/evidence/S0/summary.json` (each PASS names its JUnit testcases).
- **Decision (A05, by measurement):** no small model within D1 met the ship rule. Over 40 games vs L0 and 10 vs L1 per candidate (benchmark policy, listed moves, 200-ply cap, 4 threads), the best was Qwen3-0.6B Q4_0 (0 W 1 D 39 L vs L0; 10.3 % illegal replies before retries). The **default opponent is `ladder:L1`**; every SLM is labelled experimental. Qwen3-0.6B is the default model seat for watch mode and the CI real-model smoke. Full table, ladder-anchored ratings with 95 % CIs and sample PGNs: `docs/evidence/S0/model_selection.md`.
- **Quantisation:** all presets are Q4_0 (≈1.5× faster prompt processing than Q4_K_M in WASM on this host).
- **Pages:** `npm run build:pages` (base `/pawnstorm/`) and `npm run smoke:pages -- <url>` exist from S0 so the first `main` deploy is checked; the full A33 smoke (service worker, isolation, a legal move) lands in S1.
- **Limitations:** Llama-3.2-1B (1.24 B params, outside D1) played 4 games only, full run deferred to S4; bench latency measured on a shared cloud CPU; no phone measurements yet; the atina-skills `ui-build` / `ui-validate` are not installed here, so A31/A32 checks will be implemented in-repo (S6); LICENSE awaits the owner's decision (#11).
- **Owner-visual:** O01 — `docs/evidence/S0/model_selection.md` (tick-list posted on the S0 issue).
