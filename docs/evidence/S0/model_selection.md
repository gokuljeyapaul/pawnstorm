# S0 — default opponent, chosen by measurement (A05, O01)

Generated 2026-12-03T08:46:51.648Z from `artifacts/bench/S0/` by `npx tsx tools/bench_select.ts --report`. Raw numbers: [eval/model_selection.json](eval/model_selection.json). Sample games: [pgn/](pgn/).

**Host:** 4 × Intel(R) Xeon(R) Processor @ 2.10GHz, 16 GB RAM, Linux 6.18.44-fc-v1157. Real pinned GGUF weights, wllama (llama.cpp WebAssembly) in headless Chromium, CPU only, multi-threaded (cross-origin isolated).

## Rules (D10)

- Each candidate plays **40 games against L0** (20 openings from `fixtures/openings.json`, colours swapped) and **10 against L1** (5 more openings, colours swapped).
- `listed` move mode (legal moves in the prompt), temperature 0 (greedy), fixed seeds, 200-ply cap (then a draw by adjudication).
- Benchmark illegal-move policy: an illegal or unparseable reply is retried twice with the specific error; a third failure **forfeits the game**.
- **Ship rule:** score vs L0 ≥ 60% and illegal-move rate before retries ≤ 10%; the best eligible candidate ships as the default opponent. Otherwise the default opponent is **L1** and the models stay available as "experimental".

## Decision

**No candidate meets the ship rule. The default opponent is the ladder bot `ladder:L1`;** every SLM ships as "experimental". This is the finding, published with numbers as the plan requires. The best-scoring SLM, `qwen3-0.6b`, is the default model seat for watch mode and the CI real-model smoke.

## Results

| Model | Params / file | vs L0 (W-D-L, score) | vs L1 (W-D-L, score) | Illegal before retries | Forfeits | Avg plies | Move latency p50 / p95 | Tokens out / turn | Peak browser RSS | Ship rule |
|---|---|---|---|---|---|---|---|---|---|---|
| Qwen2.5 0.5B Instruct | 0.49B / 429 MB Q4_0 | 0-0-40, 0.0% | 0-0-10, 0.0% | 56.1% (98 turns) | 50 / 50 games | 9 | 4.7 s / 6.3 s | 25 | 1606 MB | fails |
| Qwen3 0.6B | 0.6B / 382 MB Q4_0 | 0-1-39, 1.3% | 0-0-10, 0.0% | 10.3% (555 turns) | 49 / 50 games | 27 | 7.1 s / 12.2 s | 31 | 2092 MB | fails |
| SmolLM2 360M Instruct | 0.36B / 230 MB Q4_0 | 0-0-40, 0.0% | 0-0-10, 0.0% | 38.2% (131 turns) | 50 / 50 games | 10 | 3.4 s / 4.6 s | 13 | 1404 MB | fails |
| Gemma 3 1B instruct | 1B / 722 MB Q4_0 | 0-0-40, 0.0% | 0-0-10, 0.0% | 62.7% (102 turns) | 50 / 50 games | 9 | 8.3 s / 17.1 s | 19 | 2381 MB | fails |
| Llama 3.2 1B Instruct | 1.24B / 773 MB Q4_0 | 0-0-4, 0.0% | – | 17.1% (129 turns) | 4 / 4 games | 69 | 15.5 s / 20.5 s | 23 | 2296 MB | outside D1 (host bench only) |

**Outside D1:** Llama 3.2 1B Instruct (1.24B parameters) exceeds D1's 1B-parameter cap for a shipped default, so it is a host-bench candidate and not eligible to ship by default. Its games are long (it plays legal moves for 100+ plies before forfeiting), about 30 minutes per pair on this host, so its selection run was stopped after 4 games; the full run is part of the S4 tournament bench. Its row is partial and shown for information only.

### Illegal-move table (every rejected reply, by kind)

| Model | cap_tokens | illegal | wrong_side | total rejected | model turns |
|---|---|---|---|---|---|
| Qwen2.5 0.5B Instruct | 17 | 103 | 6 | 126 | 98 |
| Qwen3 0.6B | 0 | 137 | 18 | 155 | 555 |
| SmolLM2 360M Instruct | 8 | 117 | 9 | 134 | 131 |
| Gemma 3 1B instruct | 0 | 134 | 31 | 165 | 102 |
| Llama 3.2 1B Instruct | 0 | 30 | 1 | 31 | 129 |

### How games ended

| Model | forfeit_illegal | threefold_repetition |
|---|---|---|
| Qwen2.5 0.5B Instruct | 50 | 0 |
| Qwen3 0.6B | 49 | 1 |
| SmolLM2 360M Instruct | 50 | 0 |
| Gemma 3 1B instruct | 50 | 0 |
| Llama 3.2 1B Instruct | 4 | 0 |

## Ladder ratings (relative to this app's ladder, L0 = 0, 95% CI)

Bradley–Terry fit over every bench game plus 240 ladder-vs-ladder anchor games. Not FIDE or online-site ratings. Shown only with ≥ 40 games against ≥ 2 opponents (D9).

| Player | Games | Opponents | Score | Rating | 95% CI |
|---|---|---|---|---|---|
| ladder:L0 | 284 | 8 | 64.3% | 0 | 0 … 0 |
| ladder:L1 | 160 | 7 | 40.3% | 46 | -58 … 150 |
| ladder:L2 | 120 | 3 | 68.3% | 585 | 390 … 780 |
| ladder:L3 | 120 | 3 | 95.4% | 921 | 685 … 1158 |
| model:gemma3-1b | 50 | 2 | 0.0% | lost every game: below the ladder, unbounded | – |
| model:llama3.2-1b | 4 | 1 | 0.0% | lost every game: below the ladder, unbounded | – |
| model:qwen2.5-0.5b | 50 | 2 | 0.0% | lost every game: below the ladder, unbounded | – |
| model:qwen3-0.6b | 50 | 2 | 1.0% | -790 | -1274 … -306 |
| model:smollm2-360m | 50 | 2 | 0.0% | lost every game: below the ladder, unbounded | – |

## What this does and does not show

- Results hold for these exact files (sha256 in `scripts/model_manifest.json`), the `v1` prompt profile, `listed` mode and temperature 0, on this CPU.
- The ladder bots are deliberately simple; beating L0 means "plays better than random legal moves", not "plays good chess".
- Latency is wall-clock per model turn including retries, measured while the build host occasionally ran other work.
- Move quality from a reference engine (average centipawn loss, blunder rate) is S4 (A23).

## Owner check (O01)

Read a few sample games in [pgn/](pgn/) (plain text). The owner confirms: *the comparison is fair and the games look like real (if weak) chess*.
