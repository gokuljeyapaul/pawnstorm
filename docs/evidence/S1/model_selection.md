# Default opponent, chosen by measurement (A05, O01): S0b re-run, updated in S1

Generated 2026-12-04T15:05:27.014Z from `artifacts/bench/S0/`, `artifacts/bench/S0b/` and `artifacts/bench/S1/` by `npx tsx tools/bench_select.ts --report`. Raw numbers: [eval/model_selection.json](eval/model_selection.json). Sample games: [pgn/](pgn/). Earlier reports stay as they were: S0 (prompt v1 only) in [../S0/model_selection.md](../S0/model_selection.md), S0b in [../S0b/model_selection.md](../S0b/model_selection.md).

## Why S0b and S1

- In S0, retries at temperature 0 repeated the same rejected move three times, so almost every game ended in a forfeit, not in chess. Retries now resample at `retry_temperature` 0.8 with a fixed seed per attempt (still reproducible).
- Prompt profile **v2** puts the legal-move list last with "answer with exactly one of these" (first-try legality 92.5% → 97.5% for Qwen3-0.6B on 40 fixed positions; see [../S0b/prompt_variants.md](../S0b/prompt_variants.md)).
- A **chess-token SLM** joined the candidates: LFM2.5-230M-Chess, a 230M-parameter language model fine-tuned for chess, whose vocabulary has one token per square state and per move. It reads the position as tokens and picks one legal move token (D6 `constrained`); nothing in pawnstorm searches for it.
- **S1, chess-token v2:** the S1 screenshots showed the same "51%" value on every LFM move. v1 never read the model's value token (llama.cpp returns the token id only when logprobs are requested), so it always passed `<v:32>`, the fallback, before the move. v2 reads the model's own value, and the model plays with it. The v1 row is kept as superseded.

**Host:** 4 × Intel(R) Xeon(R) Processor @ 2.30GHz, 16 GB RAM, Linux 6.18.44-fc-v1252. Real pinned GGUF weights, wllama (llama.cpp WebAssembly) in headless Chromium, CPU only, multi-threaded (cross-origin isolated).

## Rules (D10)

- Each candidate plays **40 games against L0** (20 openings from `fixtures/openings.json`, colours swapped) and **10 against L1** (5 more openings, colours swapped).
- `listed` move mode (legal moves in the prompt), temperature 0 (greedy), fixed seeds, 200-ply cap (then a draw by adjudication).
- Benchmark illegal-move policy: an illegal or unparseable reply is retried twice with the specific error; a third failure **forfeits the game**.
- **Ship rule:** score vs L0 ≥ 60% and illegal-move rate before retries ≤ 10%; the best eligible candidate ships as the default opponent. Otherwise the default opponent is **L1** and the models stay available as "experimental".

## Decision

**Default opponent: `preset:lfm2.5-230m-chess`.** It meets the ship rule's thresholds (table below): 97.5% against L0 over 40 games.

**Deviation, recorded for the owner:** the plan's ship rule names `listed` mode. This model has no text interface, so `constrained` (one legal move token chosen by the model) is its only mode; its "illegal before retries" rate is 0 by construction. Measured separately with no mask, its own top move was legal in 30 of 30 probe positions (`tools/probe_lfm.ts`). The chat SLMs keep their `listed` results below. If the owner wants the letter of the rule, the default reverts to `ladder:L1` with one line in `config/models.json`.

## Results

| Model | Prompt profile / move mode | Params / file | vs L0 (W-D-L, score) | vs L1 (W-D-L, score) | Illegal before retries | Forfeits | Avg plies | Move latency p50 / p95 | Tokens out / turn | Peak browser RSS | Ship rule |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Qwen2.5 0.5B Instruct | v1 / listed (superseded) | 0.49B / 429 MB Q4_0 | 0-0-40, 0.0% | 0-0-10, 0.0% | 56.1% (98 turns) | 50 / 50 games | 9 | 4.7 s / 6.3 s | 25 | 1606 MB | superseded profile |
| Qwen3 0.6B | v1 / listed (superseded) | 0.6B / 382 MB Q4_0 | 0-1-39, 1.3% | 0-0-10, 0.0% | 10.3% (555 turns) | 49 / 50 games | 27 | 7.1 s / 12.2 s | 31 | 2092 MB | superseded profile |
| Qwen3 0.6B | v2 / listed | 0.6B / 382 MB Q4_0 | 0-5-5, 25.0% | 0-2-2, 25.0% | 2.5% (1125 turns) | 6 / 14 games | 166 | 8.6 s / 15.3 s | 33 | 2887 MB | partial sample (10 < 40 games): not eligible |
| SmolLM2 360M Instruct | v1 / listed (superseded) | 0.36B / 230 MB Q4_0 | 0-0-40, 0.0% | 0-0-10, 0.0% | 38.2% (131 turns) | 50 / 50 games | 10 | 3.4 s / 4.6 s | 13 | 1404 MB | superseded profile |
| Gemma 3 1B instruct | v1 / listed (superseded) | 1B / 722 MB Q4_0 | 0-0-40, 0.0% | 0-0-10, 0.0% | 62.7% (102 turns) | 50 / 50 games | 9 | 8.3 s / 17.1 s | 19 | 2381 MB | superseded profile |
| Llama 3.2 1B Instruct | v1 / listed (superseded) | 1.24B / 773 MB Q4_0 | 0-0-4, 0.0% | – | 17.1% (129 turns) | 4 / 4 games | 69 | 15.5 s / 20.5 s | 23 | 2296 MB | outside D1 (host bench only) |
| LFM2.5 230M Chess | chess-tokens-v1 / constrained (superseded) | 0.23B / 172 MB Q5_K_M | 36-4-0, 95.0% | 8-2-0, 90.0% | 0 by construction (masked to legal moves; unmasked probe 30/30 legal) (2217 turns) | 0 / 70 games | 70 | 0.4 s / 0.5 s | 1 (move token) | 942 MB | superseded profile |
| LFM2.5 230M Chess | chess-tokens-v2 / constrained | 0.23B / 172 MB Q5_K_M | 38-2-0, 97.5% | 8-2-0, 90.0% | 0 by construction (masked to legal moves; unmasked probe 30/30 legal) (1540 turns) | 0 / 70 games | 50 | 0.4 s / 0.4 s | 1 (move token) | 1013 MB | **meets** |

**Partial samples:** Qwen3 0.6B (v2, 10 games vs L0). With prompt v2 and resampled retries these games run to 100–200 plies at about 9 s per model move (p50 8.6 s) on this 4-core host (17–33 minutes per pair of games), so the run was stopped at this sample to keep the host free for the slice's tests. A sample under 40 games cannot meet the ship rule; the row shows how the fixes changed the chat models' play (compare its forfeits and game length with the superseded v1 row). The full 40-game run is part of the S4 tournament bench.

**Outside D1:** Llama 3.2 1B Instruct (1.24B parameters) exceeds D1's 1B-parameter cap for a shipped default, so it is a host-bench candidate and not eligible to ship by default. Its games are long (it plays legal moves for 100+ plies before forfeiting), about 30 minutes per pair on this host, so its selection run was stopped after 4 games; the full run is part of the S4 tournament bench. Its row is partial and shown for information only.

### Illegal-move table (every rejected reply, by kind)

| Model | cap_tokens | illegal | wrong_side | total rejected | model turns |
|---|---|---|---|---|---|
| Qwen2.5 0.5B Instruct | 17 | 103 | 6 | 126 | 98 |
| Qwen3 0.6B | 0 | 137 | 18 | 155 | 555 |
| Qwen3 0.6B | 0 | 41 | 0 | 41 | 1125 |
| SmolLM2 360M Instruct | 8 | 117 | 9 | 134 | 131 |
| Gemma 3 1B instruct | 0 | 134 | 31 | 165 | 102 |
| Llama 3.2 1B Instruct | 0 | 30 | 1 | 31 | 129 |
| LFM2.5 230M Chess | 0 | 0 | 0 | 0 | 2217 |
| LFM2.5 230M Chess | 0 | 0 | 0 | 0 | 1540 |

### How games ended

| Model | adjudication_max_plies | checkmate | forfeit_illegal | stalemate | threefold_repetition |
|---|---|---|---|---|---|
| Qwen2.5 0.5B Instruct | 0 | 0 | 50 | 0 | 0 |
| Qwen3 0.6B | 0 | 0 | 49 | 0 | 1 |
| Qwen3 0.6B | 7 | 1 | 6 | 0 | 0 |
| SmolLM2 360M Instruct | 0 | 0 | 50 | 0 | 0 |
| Gemma 3 1B instruct | 0 | 0 | 50 | 0 | 0 |
| Llama 3.2 1B Instruct | 0 | 0 | 4 | 0 | 0 |
| LFM2.5 230M Chess | 0 | 52 | 0 | 3 | 15 |
| LFM2.5 230M Chess | 0 | 61 | 0 | 2 | 7 |

## Ladder ratings (relative to this app's ladder, L0 = 0, 95% CI)

Bradley–Terry fit over every bench game plus 240 ladder-vs-ladder anchor games. Not FIDE or online-site ratings. Shown only with ≥ 40 games against ≥ 2 opponents (D9).

| Player | Games | Opponents | Score | Rating | 95% CI |
|---|---|---|---|---|---|
| ladder:L0 | 374 | 11 | 51.6% | 0 | 0 … 0 |
| ladder:L1 | 184 | 10 | 37.8% | 49 | -48 … 146 |
| ladder:L2 | 140 | 5 | 65.4% | 538 | 399 … 677 |
| ladder:L3 | 140 | 5 | 91.8% | 819 | 657 … 980 |
| model:gemma3-1b@v1 | 50 | 2 | 0.0% | lost every game: below the ladder, unbounded | – |
| model:lfm2.5-230m-chess@chess-tokens-v1 | 70 | 4 | 78.6% | 556 | 389 … 724 |
| model:lfm2.5-230m-chess@chess-tokens-v2 | 70 | 4 | 80.7% | 601 | 426 … 776 |
| model:llama3.2-1b@v1 | 4 | 1 | 0.0% | lost every game: below the ladder, unbounded | – |
| model:qwen2.5-0.5b@v1 | 50 | 2 | 0.0% | lost every game: below the ladder, unbounded | – |
| model:qwen3-0.6b@v1 | 50 | 2 | 1.0% | -789 | -1274 … -305 |
| model:qwen3-0.6b@v2 | 14 | 2 | 25.0% | hidden (below minimum) | – |
| model:smollm2-360m@v1 | 50 | 2 | 0.0% | lost every game: below the ladder, unbounded | – |

## What this does and does not show

- Results hold for these exact files (sha256 in `scripts/model_manifest.json`), the prompt profile and move mode shown on each row, and temperature 0 (retries resample at 0.8 with fixed seeds), on this CPU.
- The ladder bots are deliberately simple; beating L0 means "plays better than random legal moves", not "plays good chess".
- Latency is wall-clock per model turn including retries, measured while the build host occasionally ran other work.
- Move quality from a reference engine (average centipawn loss, blunder rate) is S4 (A23).

## Owner check (O01)

Read a few sample games in [pgn/](pgn/) (plain text). The owner confirms: *the comparison is fair and the games look like real (if weak) chess*.
