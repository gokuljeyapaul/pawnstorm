# pawnstorm — delivery status and evidence ledger

## Current status

- **Phase:** `BUILDING`. Builder: Claude in a Claude Code cloud session (`docs/runners/claude-cloud.md`); Hermes remains an alternative runner.
- **Current slice:** S0b — make the small models genuinely play (chess-token SLM, prompt v2, resampled retries) and re-run the measured choice of the default opponent. S1 (#3) is built and waits to be rebased on S0b.
- **Next required action:** merge S0b when `ci / verify` is green, verify `main`, then rebase and ship S1 (#3). The owner's answer on the S0b needs-decision issue (constrained vs listed mode for the default) may switch the default back to `ladder:L1`.

## Slice overview

| Slice | Observable result | Status | PR / merge | Evidence |
|---|---|---|---|---|
| S0 | `npm run arena` plays a real pinned SLM (wllama, CPU, headless Chromium) against the ladder with every move legal and full D10 metadata; the default opponent is chosen by measurement | MERGED | [#12](https://github.com/gokuljeyapaul/pawnstorm/pull/12), `69466bd` | `docs/evidence/S0/` |
| S0b | A 230M-parameter chess-trained SLM (LFM2.5-230M-Chess) plays real chess in the browser: 95% vs L0, 90% vs L1, ladder rating 566 (95% CI 388–743); it is the measured default opponent | READY_FOR_MERGE | see PR (refs #2) | `docs/evidence/S0b/` |
| S1 | see plan | NOT_STARTED | - | - |
| S2 | see plan | NOT_STARTED | - | - |
| S3 | see plan | NOT_STARTED | - | - |
| S4 | see plan | NOT_STARTED | - | - |
| S5 | see plan | NOT_STARTED | - | - |
| S6 | see plan | NOT_STARTED | - | - |
| S7 | see plan | NOT_STARTED | - | - |

## S0b — small models that play

- **Branch:** `feature/pawnstorm/S0b-slm-play` (follow-up to S0, refs #2).
- **Acceptance:** A03, A04, A05, A07 re-run; statuses in `docs/evidence/S0b/summary.json`.
- **Why:** in S0 the chat SLMs forfeited nearly every game. Retries at temperature 0 repeated the same rejected move, and the models choose among legal moves at chance (`docs/evidence/S0b/prompt_variants.md`).
- **Changes:**
  - Retries now resample at `retry_temperature` 0.8 with a fixed seed per attempt, so games stay reproducible.
  - Prompt profile v2 puts the legal-move list last.
  - A chess-token player for chess-native SLMs (D6 `constrained`: the model picks one of the legal move tokens).
- **Decision (A05, by measurement):** `LFM2.5-230M-Chess` Q5_K_M (0.23 B parameters, 172 MB, LFM Open License v1.0) is the **default opponent**.
  - 36-4-0 vs L0 and 8-2-0 vs L1, ladder rating 566 (95% CI 388–743).
  - 0.4 s per move, 942 MB peak browser RSS, 0 forfeits in 70 games.
  - Qwen3-0.6B with v2 improved from 49/50 forfeits to 6/14 with games of about 166 plies, but still won no games against L0 (partial sample of 10 games).
  - Full table: `docs/evidence/S0b/model_selection.md`.
- **Deviation raised to the owner:** the ship rule names `listed` mode. LFM's only mode is `constrained`. Without the mask, its top move was legal in 30 of 30 probe positions. A needs-decision issue asks the owner. Reverting to `ladder:L1` is one line in `config/models.json`.
- **Limitations:**
  - The Qwen3 v2 sample is partial (about 9 s per move, games of 100–200 plies); the full run is part of S4.
  - Qwen3 thinking mode produced no move within 1,024 tokens (905 s per position).
  - Latency was measured on a shared cloud CPU.

## S0 — legal chess core and the measured default

- **Branch:** `feature/pawnstorm/S0-legal-chess`
- **Acceptance:** A01–A07; statuses in `docs/evidence/S0/summary.json` (each PASS names its JUnit testcases).
- **Decision (A05, by measurement):** no small model within D1 met the ship rule. Over 40 games vs L0 and 10 vs L1 per candidate (benchmark policy, listed moves, 200-ply cap, 4 threads), the best was Qwen3-0.6B Q4_0 (0 W 1 D 39 L vs L0; 10.3 % illegal replies before retries). The **default opponent is `ladder:L1`**; every SLM is labelled experimental. Qwen3-0.6B is the default model seat for watch mode and the CI real-model smoke. Full table, ladder-anchored ratings with 95 % CIs and sample PGNs: `docs/evidence/S0/model_selection.md`.
- **Quantisation:** all presets are Q4_0 (≈1.5× faster prompt processing than Q4_K_M in WASM on this host).
- **Pages:** `npm run build:pages` (base `/pawnstorm/`) and `npm run smoke:pages -- <url>` exist from S0 so the first `main` deploy is checked; the full A33 smoke (service worker, isolation, a legal move) lands in S1.
- **Limitations:** Llama-3.2-1B (1.24 B params, outside D1) played 4 games only, full run deferred to S4; bench latency measured on a shared cloud CPU; no phone measurements yet; the atina-skills `ui-build` / `ui-validate` are not installed here, so A31/A32 checks will be implemented in-repo (S6); LICENSE awaits the owner's decision (#11).
- **Owner-visual:** O01 — `docs/evidence/S0/model_selection.md` (tick-list posted on the S0 issue).
