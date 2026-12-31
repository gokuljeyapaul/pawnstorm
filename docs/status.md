# pawnstorm — delivery status and evidence ledger

## Current status

- **Phase:** `COMPLETE` (2026-12-31): every slice is merged and the owner confirmed every owner-visual item, O01–O07. Builder: Claude in a Claude Code cloud session (`docs/runners/claude-cloud.md`); Hermes remains an alternative runner.
- **Last slice:** S7q (gambit's G20 network, G18 retrained on self-play positions scored by Stockfish; owner approval of 2026-12-23, [#52](https://github.com/gokuljeyapaul/pawnstorm/issues/52)), merged as [#53](https://github.com/gokuljeyapaul/pawnstorm/pull/53) (`452334c`); `main` CI (run 51233988534) and the Pages deploy + live smoke (run 51233988646) are green after it. Previous: S7p (wider engine network on all the data) merged as [#51](https://github.com/gokuljeyapaul/pawnstorm/pull/51) (`b4b4962`); `main` CI and the Pages deploy + live smoke are green after it.
- **Owner decision (2026-12-22):** Stockfish, run on the building host only, may score training positions for gambit's networks; the docs and the model card of a network trained that way say so. No Stockfish code or network enters the product.
- **Owner requests (2026-12-12):** you choose every player (the opponent, your colour, the coach, White and Black when watching), and the engine is one of the players, not a separate card; a stronger engine; colour themes, one for colour vision differences, named in neutral words. Each lands as its own slice (S7h, then S7i and S7j). Then a polish pass before work moves to gambit: Settings behind a gear at the top right, bot names a player understands, clearer add-model help, Inter and Fraunces fonts, a cleaner layout (S7k). Then gambit improvements one by one, brought into the app with a "who's ahead" bar and a cleaner arena player picker (S7l).
- **Owner decisions (2026-12-11):** the built-in gambit engine ships with its network committed and served with the app (D17; only engine networks under 2 MB that are the owner's own MIT work); anything published to Hugging Face must be reusable by others; gambit's own language-model track is closed.
- **Owner decisions (2026-12-07):** the last-move shading stays green; the move history in the prompt becomes a per-model setting (D6 amended).
- **Previous:** S7c (pawnstorm is MIT, the owner's choice on #11) merged as [#25](https://github.com/gokuljeyapaul/pawnstorm/pull/25) (`3248b9b`); `main` CI and the Pages deploy + live smoke are green.
- **Owner-visual items:** O01–O07 confirmed by the owner on 2026-12-31, in chat ("Yes fo all O01 to O07").
- **Still not run:** A11 (P1, the owner's real phone: a bundled model loads or fails closed, and a game against a model server on the same Wi-Fi). It stays `NOT_RUN` until the owner runs it; the other 40 acceptance IDs have passing tests.
- **Next required action:** none that blocks. New work starts as a new slice at the owner's request.

## Slice overview

| Slice | Observable result | Status | PR / merge | Evidence |
|---|---|---|---|---|
| S0 | `npm run arena` plays a real pinned SLM (wllama, CPU, headless Chromium) against the ladder with every move legal and full D10 metadata; the default opponent is chosen by measurement | MERGED | [#12](https://github.com/gokuljeyapaul/pawnstorm/pull/12), `69466bd` | `docs/evidence/S0/` |
| S0b | A 230M-parameter chess-trained SLM (LFM2.5-230M-Chess) plays real chess in the browser: 95% vs L0, 90% vs L1, ladder rating 566 (95% CI 388–743); it is the measured default opponent | MERGED | [#14](https://github.com/gokuljeyapaul/pawnstorm/pull/14), `3559ac5` | `docs/evidence/S0b/` |
| S1 | In the browser (phone or laptop), watch two SLMs play with their reasons shown, or play the default model by tap, drag or typing. It runs multi-threaded from a static host and is live on GitHub Pages | MERGED | [#15](https://github.com/gokuljeyapaul/pawnstorm/pull/15), `01373fe` | `docs/evidence/S1/` |
| S2 | Add your own model from a Hugging Face link, a file on this device, or a model server on your own machine or network (anything else is refused); it is checked, saved, labelled unverified, and can take any seat | MERGED | [#16](https://github.com/gokuljeyapaul/pawnstorm/pull/16), `02d8344` | `docs/evidence/S2/` |
| S3 | Guided games: ask for a hint at level 1, 2 or 3 and get flagged when you blunder. Every coach hint is checked against the board before it is shown, otherwise the board-rules hint appears. The default coach was chosen by measurement: no SLM beat the board rules, so `rules` ships and SLM coaches are experimental | MERGED | [#17](https://github.com/gokuljeyapaul/pawnstorm/pull/17), `396ff9b` | `docs/evidence/S3/` |
| S4 | The Arena: run a round-robin tournament of models and bots from the browser with live standings, ladder-anchored ratings, illegal-move rates and speed; run a model on 320 Lichess puzzles with accuracy per theme; every result is fingerprinted, reproducible and kept on a leaderboard with filters and PGN, JSON and text export | MERGED | [#18](https://github.com/gokuljeyapaul/pawnstorm/pull/18), `5dc0871` | `docs/evidence/S4/` |
| S5 | Works offline after one visit, keeps everything on your device, and lets you delete any one game, result or model, or clear all data; the production build runs every mode from a plain static server, with a strict CSP and a committed privacy/build audit and `docs/HOSTING.md` | MERGED | [#19](https://github.com/gokuljeyapaul/pawnstorm/pull/19), `83d4baf` | `docs/evidence/S5/` |
| S6 | Every screen has the pawnstorm look and voice: violet kit colours, type and spacing only from `personality.json`, one obvious main action, cheeky but honest copy from one file, internals behind "How this works"; an in-browser design checker passes every screen in every state, phone and desktop, light and dark | MERGED | [#20](https://github.com/gokuljeyapaul/pawnstorm/pull/20), `b75d5d7` | `docs/evidence/S6/` |
| S7 | The license inventory (every package, model, artwork and data source; the reference engine bench-only) is generated and audited with seeded violations; each bundled model shows its license in the app; `docs/KNOWN_LIMITS.md` states the limits with measured numbers; a 720p demo video of the finished app, recorded from the production build with real models, is in the repo | MERGED | [#21](https://github.com/gokuljeyapaul/pawnstorm/pull/21), `b534d32` | `docs/evidence/S7/` |
| S7b | The app tells the player what the measurements found: chat models are labelled "Experimental" with a one-line warning (weak chess, often illegal moves) on the Models and Arena screens; the chess-trained model is labelled "Plays chess". The game's move list is an accordion, so the page stops growing as you play | MERGED | [#23](https://github.com/gokuljeyapaul/pawnstorm/pull/23), `d5afc7d` | `docs/evidence/S7b/` |
| S7c | pawnstorm's own code is under the MIT License (the owner's choice, #11); the license audit checks that the LICENSE file is there and matches the inventory | MERGED | [#25](https://github.com/gokuljeyapaul/pawnstorm/pull/25), `3248b9b` | `docs/evidence/S7c/` |
| S7d | Move cues for every player: picking up a piece marks where it can go (play and guided); the last move is shaded green on both squares and the piece slides there; a computer reply waits at least 600 ms | MERGED | [#27](https://github.com/gokuljeyapaul/pawnstorm/pull/27), `b195f57` | `docs/evidence/S7d/` |
| S7e | A model can play from the board alone: its profile, or the Add-a-model screen, can leave the moves so far out of the prompt (some small models copy moves from that list); every game records which prompt each model had | MERGED | [#29](https://github.com/gokuljeyapaul/pawnstorm/pull/29), `21dffe8` | `docs/evidence/S7e/` |
| S7f | The forfeit message counts what really happens: "Three illegal moves, so it forfeits" (one answer and two retries), in the personality and the app, checked against the retry limit | MERGED | [#30](https://github.com/gokuljeyapaul/pawnstorm/pull/30), `3da27dd` | `docs/evidence/S7f/` |
| S7g | The built-in gambit engine plays you, plays the models and takes a seat in the arena: a home-screen card offers it apart from the language models; it searches in a background worker, its bundled network is checked against its pinned checksum before every load (a damaged file is refused with a message), and it works offline | MERGED | [#33](https://github.com/gokuljeyapaul/pawnstorm/pull/33), `e25084b` | `docs/evidence/S7g/` |
| S7h | You pick the players: the opponent, your colour and the coach when you play, White and Black when you watch; every list holds the built-in engine, the bundled models, your own models and the ladder bots, and the engine's separate home card is gone | MERGED | [#35](https://github.com/gokuljeyapaul/pawnstorm/pull/35), `ededeaa` | `docs/evidence/S7h/` |
| S7i | The engine plays at four levels in every player list: easy, medium and strong (fixed positions per move, repeatable) and max (about 2 s a move on up to 4 threads), measured against each other | MERGED | [#37](https://github.com/gokuljeyapaul/pawnstorm/pull/37), `51d98bf` | `docs/evidence/S7i/` |
| S7j | Colour themes in Settings: Violet, Forest, Ocean, High contrast and Colour-safe (built for every kind of colour vision); each recolours the app and the board, and every theme passes the UI audit; the board's light square is on the right again | MERGED | [#39](https://github.com/gokuljeyapaul/pawnstorm/pull/39), `8721ae8` | `docs/evidence/S7j/` |
| S7k | Polish: Settings behind a gear at the top right of every screen; bots named Starter, Beginner, Casual and Improver bot, with player lists from weakest to strongest and a line on each pick; presets show their names; Add model says what each way needs; Inter and Fraunces bundled; a new home screen, board coordinates; the UI audit also passes at tablet and large-desktop widths | MERGED | [#41](https://github.com/gokuljeyapaul/pawnstorm/pull/41), `cb75de7` | `docs/evidence/S7k/` |
| S7l | The engine plays with gambit's measured search additions; a "who's ahead" bar under the board (the engine's evaluation, from White's side, hidden by a Settings switch, off with a note if the engine can't start); the arena lists players as chips with a live count and folds them to one line during a run; the arena CLI takes `--openings-file` | MERGED | [#43](https://github.com/gokuljeyapaul/pawnstorm/pull/43), `3a48945` | `docs/evidence/S7l/` |
| S7m | The built-in engine is faster (about 1.19x more positions per second, the same moves at the same search size) and skips captures that lose material, measured +37 Elo in gambit; every game records the additions in full | MERGED | [#45](https://github.com/gokuljeyapaul/pawnstorm/pull/45), `22e1fbb` | `docs/evidence/S7m/` |
| S7n | The built-in engine plays with gambit's stronger network (five times the training data, then a round of its own self-play), +182 Elo over the previous one in gambit; pinned and recorded in every game | MERGED | [#47](https://github.com/gokuljeyapaul/pawnstorm/pull/47), `b3387e1` | `docs/evidence/S7n/` |
| S7o | The built-in engine plays with gambit's G15 network (the same recipe on twice G12's data, 189.1M positions), +105 Elo over the previous one in gambit (+97 in its CI grade); pinned and recorded in every game | MERGED | [#49](https://github.com/gokuljeyapaul/pawnstorm/pull/49), `5925a8a` | `docs/evidence/S7o/` |
| S7p | The built-in engine plays with gambit's G18 network (twice as wide, trained on all twenty data files, 412.4M positions), +72 Elo over the previous one in gambit at equal time (+77 in its CI grade); pinned and recorded in every game | MERGED | [#51](https://github.com/gokuljeyapaul/pawnstorm/pull/51), `b4b4962` | `docs/evidence/S7p/` |
| S7q | The built-in engine plays with gambit's G20 network (G18 retrained for one round on its own self-play positions, scored by Stockfish on the building host), +60 Elo over the previous one in gambit at equal time (+45 in its CI grade); pinned and recorded in every game | MERGED | [#53](https://github.com/gokuljeyapaul/pawnstorm/pull/53), `452334c` | `docs/evidence/S7q/` |

## S7q: engine network retrained on Stockfish-scored self-play

- **Branch:** `feature/pawnstorm/S7q-engine-g20`, issue [#52](https://github.com/gokuljeyapaul/pawnstorm/issues/52), on the owner's approval to put G20 into pawnstorm and on Hugging Face with the docs up to date.
- **gambit first (bench only, gokuljeyapaul/gambit `docs/PAPER.md` section 5.8, G19–G21):** a self-play round from G18 with its own scores (G19) gave nothing (+3, -22 to +27). The same 273,285 positions scored by Stockfish 16 on the building host (G20): **+60 (+34 to +86) over the shipped network**, 400 games at 200 ms a move; gambit's CI grade +45 (+21 to +70), RELEASE_WORTHY with every release check passed. A second such round on four times the positions (G21) tied with G20 (+14, -10 to +38) and is not shipped.
- **Feature:** `src/players/gambit/gambit-g20-r1.bin` replaces `gambit-g18.bin` (same format, size and width, 1,710,740 bytes; sha256 4a8bb8ad…4dd9 pinned in `pin.ts`, licenses updated); the engine code is unchanged. The A40 identical-play fixture was re-recorded with the new network (1 of 6 moves changed).
- **Docs:** the README now presents the built-in engine and names its seat; the known limits state how the network was trained and the measured time per move (strong takes about a second on the building host; the old text said under half a second); the plan's network size is corrected (under 2 MB).
- **RED:** `tests/unit/engine-network.test.ts` failed against `main`'s network (`docs/evidence/S7q/red.log`, exit 1: the pin and the games named `gambit-g18.bin`).
- **GREEN:** `bash scripts/evidence.sh S7q` exit 0: Vitest 1187 + 8 passed, Playwright 222 passed (Chromium), negative tests and demo exit 0, the UI audit clean. A first run failed 3 browser tests because `dist-test/` still held the old network's build; `scripts/evidence.sh` now rebuilds both bundles first, and the whole run was repeated.
- **Acceptance:** A41 (amended to name G20; 3 testcases); every other ID re-runs (`docs/evidence/S7q/summary.json`, 35 PASS).
- **Limitations:** the gain was measured in gambit on the building host, not on a phone, from one training trial with one seed; size and speed are unchanged.

## S7p: wider engine network on all the data

- **Branch:** `feature/pawnstorm/S7p-engine-g18`, issue [#50](https://github.com/gokuljeyapaul/pawnstorm/issues/50), continuing the owner's request to train gambit with more data and bring the gain into the app.
- **gambit first (bench only, gokuljeyapaul/gambit `docs/ENGINE.md`, G17–G18):** training now reads the data in pieces (per-file shards, streamed, with checkpoints that resume after a restart), so all twenty files of the CC0 dataset fit: 412.4M positions. G15's recipe on them (G17) gave +39 (+13 to +66) locally but graded BASELINE in CI (+22, -6 to +50), so it is not shipped. The same data with 512 hidden units instead of 256 (G18; screened after 2 of 8 epochs before the full run): held-out error 0.0674 against 0.0714 and, at equal time, **+72 (+44 to +101) over the shipped network** and +26 (-1 to +53) over G17, 400 games each at 200 ms a move; gambit's CI grade +77 (+49 to +105), RELEASE_WORTHY with every release check passed.
- **Feature:** `src/players/gambit/gambit-g18.bin` replaces `gambit-g15-xxl.bin` (same format, 512 hidden units, 1,710,740 bytes; sha256 159fe6d1…59ba pinned in `pin.ts`, licenses updated); the engine reads the width from the file, so its code is unchanged. The A40 identical-play fixture was re-recorded with the new network (3 of 6 moves changed).
- **RED:** `tests/unit/engine-network.test.ts` failed against `main`'s network (`docs/evidence/S7p/red.log`, exit 1: the pin and the games named `gambit-g15-xxl.bin`).
- **GREEN:** `bash scripts/evidence.sh S7p` exit 0: Vitest 1187 + 8 passed, Playwright 222 passed (Chromium), negative tests and demo exit 0, the UI audit clean.
- **Acceptance:** A41 (amended to name G18; 3 testcases); every other ID re-runs (`docs/evidence/S7p/summary.json`, 35 PASS).
- **Limitations:** the gain was measured in gambit on the building host, not on a phone; the file and the cost of each evaluation double (the one-time download grows by about 0.85 MB), and the gain is measured at equal time, so it already pays for the slower search.

## S7o: engine network trained on twice the data

- **Branch:** `feature/pawnstorm/S7o-engine-g15`, issue [#48](https://github.com/gokuljeyapaul/pawnstorm/issues/48), continuing the owner's request to train gambit with more data and bring the gain into the app.
- **gambit first (bench only, gokuljeyapaul/gambit `docs/ENGINE.md`, G14–G16):** a second self-play round from G13 (G14) gave only +28 (+1 to +55). The same recipe trained from scratch on ten of the dataset's twenty files (G15, 189.1M positions, CC0) instead of five: held-out error 0.0714 against 0.0758 and **+105 (+76 to +135) over the shipped network**, 400 games at 200 ms a move; gambit's CI grade +97 (+68 to +127), RELEASE_WORTHY with every release check passed. Two container restarts interrupted its training; the last 3 of 8 epochs resumed from the saved epoch-5 network. A self-play round from G15 (G16) added only +27 (+1 to +53) and failed the 16-bit golden check, so it is not shipped.
- **Feature:** `src/players/gambit/gambit-g15-xxl.bin` replaces `gambit-g13-r1.bin` (same size and format; sha256 2b118431…df5f pinned in `pin.ts`, licenses updated); the engine code is unchanged. The A40 identical-play fixture was re-recorded with the new network (3 of 6 moves changed).
- **RED:** `tests/unit/engine-network.test.ts` failed against `main`'s network (`docs/evidence/S7o/red.log`, exit 1: the pin and the games named `gambit-g13-r1.bin`).
- **GREEN:** `bash scripts/evidence.sh S7o` exit 0: Vitest 1187 + 8 passed, Playwright 222 passed (Chromium), negative tests and demo exit 0, the UI audit clean.
- **Acceptance:** A41 (amended to name G15; 3 testcases); every other ID re-runs (`docs/evidence/S7o/summary.json`, 35 PASS).
- **Limitations:** the gain was measured in gambit on the building host, not on a phone; speed is unchanged.

## S7n: stronger engine network

- **Branch:** `feature/pawnstorm/S7n-engine-network`, issue [#46](https://github.com/gokuljeyapaul/pawnstorm/issues/46). The owner asked for gambit to be trained with more data and the gain brought into the app.
- **gambit first (bench only, gokuljeyapaul/gambit `docs/ENGINE.md`, G12–G13):** the two-view network's recipe on 70.3M Lichess positions (CC0; five of the 20 files of Lichess/chess-position-evaluations, deduplicated) instead of 14.5M: held-out error 0.0744 against 0.0826, +286 over the same recipe on less data and +43 (+13 to +74) over the shipped network; gambit's CI grade +54 (+24 to +86), RELEASE_WORTHY. One round of its own self-play on top (G13): +93 (+67 to +121) over G12 and **+182 (+149 to +217) over the shipped network**, 400 games each at 200 ms a move. Outside datasets were not used (Stockfish's training sets state no license; Leela's terms could not be confirmed).
- **Feature:** `src/players/gambit/gambit-g13-r1.bin` replaces `gambit-n4r2.bin` (same size and format; sha256 4e1f14f2…dfb27 pinned in `pin.ts`, licenses updated); the engine code is unchanged. The A40 identical-play fixture was re-recorded with the new network.
- **RED:** `tests/unit/engine-network.test.ts` failed against `main`'s network (`docs/evidence/S7n/red.log`, exit 1: the pin and the games named `gambit-n4r2.bin`).
- **GREEN:** `bash scripts/evidence.sh S7n` exit 0: Vitest 1187 + 8 passed, Playwright 222 passed (Chromium), negative tests and demo exit 0, the UI audit clean.
- **Acceptance:** A41 (new, owned by S6, delivered by S7n; 3 testcases); every other ID re-runs (`docs/evidence/S7n/summary.json`).
- **Limitations:** the gain was measured in gambit on the building host, not on a phone; speed is unchanged.

## S7m: engine speed-up and safer captures

- **Branch:** `feature/pawnstorm/S7m-engine-speed-see`, issue [#44](https://github.com/gokuljeyapaul/pawnstorm/issues/44). The owner asked for the gambit improvements to be made one by one and then brought into the app together.
- **gambit first (bench only, gokuljeyapaul/gambit `docs/ENGINE.md`, G6–G11):** G6 speed-up 304,000 to 364,000 positions per second (about 1.19x) with identical searches; of four new search additions only static exchange evaluation in the capture search helped, +37 Elo (95% +12 to +64, 400 games at 200 ms a move); two time-management changes, output buckets and a deeper self-play round showed no clear gain and did not ship (G7, G8, G10: deeper self-play networks -20 and -15 over 400 games). Re-rated against full-strength Stockfish (bench only, G11): the engine at 200 ms a move plays like Stockfish at about 700 to 800 positions per move, 1353 on the ladder scale (95% 1174 to 1641; not FIDE or site ratings).
- **Feature:** the built-in engine (same pinned network) is copied from gambit@591d9c0: the speed-up, static exchange evaluation in the capture search (`seeq`) in play, the arena, helper threads and "who's ahead", recorded in every game as `asp+rfp+fut+lmp+delta+seeq`, and the network-format version 2 reader.
- **RED:** `tests/unit/engine-see.test.ts` failed against `main` (`3a48945`) before the change (`docs/evidence/S7m/red.log`, exit 1: the games recorded `asp+rfp+fut+lmp+delta`, no `seeq`). Its identical-play test passed there by design: its fixture was recorded from `main`'s engine.
- **GREEN:** `bash scripts/evidence.sh S7m` exit 0: Vitest 1184 + 8 passed, Playwright 222 passed (Chromium), negative tests and demo exit 0, the UI audit clean.
- **Acceptance:** A40 (new, owned by S6, delivered by S7m; 2 testcases); every other ID re-runs (`docs/evidence/S7m/summary.json`).
- **Limitations:** the speed-up and the +37 were measured in gambit on the building host, not on a phone; the bundled network is unchanged; no version 2 network ships yet.

## S7l: engine update, who's ahead, arena picker

- **Branch:** `feature/pawnstorm/S7l-engine-eval-arena`, issue [#42](https://github.com/gokuljeyapaul/pawnstorm/issues/42). The owner asked for the gambit improvements to be made one by one and then brought into the app, with the changes proposed alongside (who's ahead), and for the arena screen, which looked unappealing, to be fixed.
- **gambit first (bench only, gokuljeyapaul/gambit `docs/ENGINE.md`):** a 200-opening balanced suite (Lichess chess-openings, CC0, Stockfish-checked within 50 cp); on it S4N4 (round 2) vs S4N3 +43 Elo (95% +12 to +74, 400 games). Six search additions, all six vs none +201 (+170 to +236, 400 games at 200 ms a move); leave-one-out keeps five (the history malus showed no gain). A third self-play round +18 (-10 to +46): not shipped. A 512-unit network no more accurate and -40 (-84 to +3) at equal time: not shipped. The network format is documented with a reference reader.
- **Feature:** the built-in engine (same pinned network) searches with the five additions in play, in the arena and in its helper threads, and records them (`engine_search_ext`). A "who's ahead" bar under the board shows the engine's evaluation from White's side in a bar and in words; it follows every move, never shows an earlier position's score, shows the result at the end, and a Settings switch hides it (kept in this browser). If the engine can't start, the bar hides and a note says so. The arena lists each player as a chip sized to its name with the Experimental tag inside it, the note with its group, a live "3 players, 6 games" line by Start, group names in a left column on desktop, and the players folded to one line during a run. `npm run arena -- --openings-file <f>` plays another suite and refuses an illegal one.
- **RED:** `tests/e2e/eval.spec.ts`, `tests/e2e/arena-chips.spec.ts`, `tests/unit/arena-openings.test.ts` and `tests/unit/engine-ext.test.ts` failed against `main` (`cb75de7`) before the change (`docs/evidence/S7l/red.log`, exit 1: no bar, no chips, the file ignored, no search additions recorded).
- **GREEN:** `bash scripts/evidence.sh S7l` exit 0: Vitest 1182 + 8 passed, Playwright 222 passed (Chromium), negative tests and demo exit 0; the UI audit is clean on every screen and state, phone, tablet, desktop and large desktop, light and dark. Owner-visual: `docs/evidence/S7l/owner/` (arena, who's ahead, Settings; phone and desktop, light and dark).
- **Acceptance:** A39 (new, owned by S6, delivered by S7l; 20 testcases); every other ID re-runs (`docs/evidence/S7l/summary.json`).
- **Limitations:** who's ahead is a short search (40,000 positions), a quick read, not timed on a phone; at the fast watch speed it mostly says it is thinking; the evaluation is the gambit network's own, not Stockfish's or a site's.

## S7k: polish

- **Branch:** `feature/pawnstorm/S7k-polish`, issue [#40](https://github.com/gokuljeyapaul/pawnstorm/issues/40). The owner asked for Settings somewhere more visible, bot names a player understands, clear add-model help, more professional fonts and a more elegant, intuitive layout, "great and spotless" before work moves to gambit.
- **Feature:** a gear at the top right of the header opens Settings (a dialog) on every screen. Bots read Starter, Beginner, Casual and Improver bot (L0–L3 stay in benchmark data); every player list runs weakest to strongest with one plain line on the chosen player; presets show their names. Add model explains each way (a `.gguf` link with `/resolve/`; a file that never leaves the device; a server at localhost, with `OLLAMA_ORIGINS` and the https limit under Server setup). Inter (text) and Fraunces (headings) are bundled from pinned `@fontsource-variable` packages, Latin only. Home has a hero, three choice cards and three facts; the board shows coordinates; the game screen goes two-column from 760 px.
- **Decisions:** OFL-1.1 joins the product license allowlist for the two fonts (the font files keep their license; it does not reach the app's code). The owner chose the fonts (2026-12-12), and `docs/PERSONALITY.md` §7 and `docs/personality.json` (`type`) follow. The home screen's settings disclosure is gone (§8).
- **RED:** `tests/e2e/polish.spec.ts` failed before the implementation (`docs/evidence/S7k/red.log`, exit 1: no gear, system fonts, "Ladder L1", no help lines).
- **GREEN:** `bash scripts/evidence.sh S7k` exit 0: Vitest 1171 + 8 passed, Playwright 213 passed (Chromium), negative tests 10 passed, demo OK; the UI audit is clean on phone, tablet, desktop and large desktop, light and dark.
- **Acceptance:** A38 (new, owned by S6, delivered by S7k; 31 testcases); every other ID re-runs (`docs/evidence/S7k/summary.json`).
- **Limitations:** the audit measures defects, not elegance (the owner's call); the tablet and large-desktop audit covers each screen's showcase state; the fonts cover Latin only.

## S7j: colour themes

- **Branch:** `feature/pawnstorm/S7j-themes`, issue [#38](https://github.com/gokuljeyapaul/pawnstorm/issues/38). The owner asked for a few themes, one for people with colour vision differences, named in neutral words.
- **Feature:** Settings has a Theme list: Violet (the default), Forest, Ocean, High contrast and Colour-safe. The themes live in `docs/personality.json` (`themes`, owner request), each with light and dark palettes and board colours; `tools/gen_tokens.ts` writes them into `tokens.css` under `html[data-theme]`. The choice is kept in this browser, applied before the first screen, and goes with Clear all data. Colour-safe uses blue and orange (Okabe–Ito). `docs/PERSONALITY.md` (§7) records the themes and the naming rule.
- **Found and fixed:** the board drew a1 as a light square (every square's colour was swapped). The light square is on the right again; the theme test checks a1 and h1.
- **RED:** `tests/unit/themes.test.ts` (2 of 5) and `tests/e2e/themes.spec.ts` failed with the S7j code set aside (`docs/evidence/S7j/red.log`, exit 1: no themes, no Theme list).
- **GREEN:** `bash scripts/test.sh`: Vitest 1171 + 8, Playwright 182, exit 0 (`green.log`); demo and negatives exit 0. Owner-visual: `docs/evidence/S7j/owner/` (every theme, light and dark, phone).
- **Acceptance:** A37 (new, owned by S1, delivered by S7j); every other ID re-runs (`docs/evidence/S7j/summary.json`).
- **Limitations:** Colour-safe is checked by simulation, not yet with people who have colour vision differences; the theme audit covers the home and game screens on a phone.

## S7i: engine levels

- **Branch:** `feature/pawnstorm/S7i-stronger-engine`, issue [#36](https://github.com/gokuljeyapaul/pawnstorm/issues/36). The owner asked for a stronger and better engine.
- **Feature:** every player list offers the engine at easy (1,000 positions per move), medium (20,000), strong (300,000, the S7g engine, still `engine:gambit`) and max. max thinks for about 2 s a move on up to 4 threads (one fewer than the device's cores) when the page is cross-origin isolated, else on one thread. Its helpers are gambit's Lazy SMP threads (`fast-threads.ts`, `fast-worker.ts`, copied from gambit@fd369ec, which also adds the time budget to the search). The arena offers the three repeatable levels only. Games record the level, the budget and the threads.
- **RED:** `tests/unit/gambit-levels.test.ts` (3) and `tests/e2e/engine-levels.spec.ts` (4) failed with the S7i code set aside (`docs/evidence/S7i/red.log`, exit 1: unknown seat, no levels listed, the search had no time budget).
- **GREEN:** `bash scripts/test.sh`: Vitest 1166 + 8, Playwright 164, exit 0 (`green.log`); demo and negatives exit 0. The first evidence run stopped at the license check: `docs/LICENSES.md` did not list the new helper-thread file; it was regenerated and the run repeated.
- **Bench:** `docs/evidence/S7i/levels/levels.md`: max 14 of 16 against strong (12 wins, 4 draws), strong 8 of 8 against medium, medium 8 of 8 against easy, easy 6.5 of 8 against ladder L3.
- **Acceptance:** A36 (new, owned by S0, delivered by S7i); every other ID re-runs (`docs/evidence/S7i/summary.json`).
- **Limitations:** no level timed on a phone; max does not repeat exactly, so the arena leaves it out; the level gaps come from 8 to 16 games; even easy is stronger than every ladder bot.

## S7h: pick the players

- **Branch:** `feature/pawnstorm/S7h-pick-players`, issue [#34](https://github.com/gokuljeyapaul/pawnstorm/issues/34). The owner asked to choose the engine and any model on the play and watch screens, and to fold the engine into the other players.
- **Feature:** the play and coach screens have "Opponent" and "You play" lists, and the coach screen a "Coach" list; the watch screen has "White" and "Black". Player lists group the built-in engine, the language models, your models and the ladder bots. A change starts a new game, and its address names the players. The engine's home card is gone; the Play and Watch cards say you can pick.
- **RED:** `tests/e2e/pick-players.spec.ts` (5) failed on the missing behaviour against the test build of `main` (`docs/evidence/S7h/red.log`, exit 1: the engine card still there, no lists). Two test fixes followed before GREEN: the lists are read once drawn, and labels are matched exactly.
- **GREEN:** `bash scripts/test.sh`: pytest 8 + 23, Vitest 1163 + 8, Playwright 160, exit 0 (`green.log`); demo and negatives exit 0; A31 audit clean with the new lists. Owner-visual screenshots: `docs/evidence/S7h/owner/` (play and watch, phone and desktop, dark).
- **Acceptance:** A35 (new, plan row added; owned by S1, delivered by S7h); A34's wording now says the engine is listed in its own group in every player list. Every other ID re-runs (`docs/evidence/S7h/summary.json`).
- **Limitations:** the coach list has no engine yet (it must first be measured against the board-rules hints, A18); changing a player mid-game starts a new game without asking; bundled models are listed by file id, as in the game title.

## S7g: the built-in gambit engine

- **Branch:** `feature/pawnstorm/S7g-engine-player`. The owner's decision on [#32](https://github.com/gokuljeyapaul/pawnstorm/issues/32) (option 2): the engine's network is committed and served with the app; plan D17 and AGENTS.md record the narrow exception (engine networks under 2 MB that are the owner's own MIT work, pinned by sha256).
- **What changed:** `src/players/gambit/` holds the engine (copied from the owner's gambit project at `1469781`: S4 search, N4 network with 16-bit WebAssembly arithmetic), its network `gambit-n4r2.bin` (857,748 bytes, sha256 `3869c18c…`), the pin (`pin.ts`), a Web Worker (`worker.ts`) and the browser loader (`browser.ts`, checksum check before use). Seat `engine:gambit[:<nodes>]` works in play, watch, the arena (`src/app/seats.ts`, `arena-view.ts`) and the arena CLI (in Node, `tools/arena.ts`); a home-screen card offers it (`src/main.ts`); the Models screen lists its file, size, checksum and license under How this works; a damaged file shows "The engine's network file is damaged, so it can't play." Every game records `engine_search`, `engine_nodes`, `engine_threads`, `engine_net`, `engine_net_sha256`. License inventory, `docs/LICENSES.md`, `docs/KNOWN_LIMITS.md`, README and `scripts/demo.sh` updated.
- **RED:** `tests/unit/gambit-engine.test.ts` (3) and `tests/e2e/engine.spec.ts` (4) failed on the missing behaviour (`docs/evidence/S7g/red.log`, exit 1: unknown seat, no listing, the generic load message, no arena seat). One host test then called a rules method by the wrong name (`move` for `play`); it was fixed before GREEN.
- **GREEN:** `bash scripts/test.sh`: pytest 8 + 23, Vitest 1163 + 8, Playwright 155, exit 0 (`green.log`); demo (the engine beat ladder L3 twice by checkmate) and negatives exit 0. The first full run failed A31 on the Models screen (phone height 1,962 px of 1,800 with the add form open; the engine section took 192 px), so the engine moved to a home-screen card and the listing test changed to match; the rerun passed. A new browser test shows the production build playing the engine offline after a visit that never used it.
- **CI fix:** the first CI run failed the offline engine test: the page asked the network for the app root after the network was cut. The test now waits until the service worker controls the page, then loads the app offline and waits for the offline banner before opening the game, as the A24 offline test does. The evidence was re-run after this change.
- **Acceptance:** A34 (new, PASS, 8 testcases); every other ID re-runs, all PASS (`docs/evidence/S7g/summary.json`).
- **Limitations:** one fixed strength (300,000 positions a move, one thread), no strength setting or threads in the app yet; timed only on the building host; the engine does not coach; repetition detection in games from a custom position sees only that game's moves; the demo video was not re-recorded.

## S7f: the forfeit message counts what really happens

- **Branch:** `feature/pawnstorm/S7f-forfeit-wording`. The owner's answer to the S6 question on #8: keep two retries, and say three.
- **What changed:** the §6 error body in `docs/PERSONALITY.md` now reads "Three illegal moves, so it forfeits. Harsh but fair." (was "Two"; the owner approved this edit); `src/copy.json` and the copy audit's mirror follow.
- **RED:** a new copy test reads the §6 row and the copy file and checks that the number matches 1 + `maxRetries`; it failed on "Two" (`docs/evidence/S7f/red.log`, exit 1).
- **GREEN:** `bash scripts/test.sh`: pytest 8 + 23, Vitest 1160 + 8, Playwright 150, exit 0.
- **Acceptance:** A32 (copy); every other ID re-runs, all PASS (`docs/evidence/S7f/summary.json`).

## S7e: moves so far in the prompt, per model

- **Branch:** `feature/pawnstorm/S7e-prompt-history`. Asked for by the owner after a fine-tuned SmolLM2-135M (the external gambit project, benchmarked through this arena) copied moves from the history: 1/40 points and 38 forfeits with the moves in the prompt, 18.5/40 and no forfeits without them.
- **What changed:** `src/models/profile.ts` accepts `promptHistory` (`full` default, or `none`); `src/players/model-player.ts` leaves the moves out when it is `none`, saying the FEN is the full position, and records `prompt_history` in the game metadata (PGN tags, text export); presets and models you add pass it through; the Add-a-model screen asks "Moves so far in the prompt" (`src/app/models-view.ts`, `src/copy.json`); `fitPrompt` treats a profile's limit as a cap. D6 in the plan is amended (owner decision).
- **RED:** three unit tests and one browser test failed on the missing behaviour (`docs/evidence/S7e/red.log`, exit 1): the schema refused the field, the prompt still listed the moves, the record had no `prompt_history`, the screen had no control.
- **GREEN:** `bash scripts/test.sh`: pytest 7 + 23, Vitest 1160 + 8, Playwright 150, exit 0 (`green.log`); demo and negatives exit 0.
- **Acceptance:** A07, A12, A15 (new behaviour); every other ID re-runs, all PASS (`docs/evidence/S7e/summary.json`).
- **Limitations:** bundled presets keep the full history; with the moves left out a model cannot see repetitions; the demo video was not re-recorded.

## S7d: move cues (where a piece can go, and what just moved)

- **Branch:** `feature/pawnstorm/S7d-move-cues`. Asked for by the owner: a fast model's move was hard to follow.
- **What changed:** `src/app/board.ts` marks the legal destinations of a tapped or dragged piece (`data-target` = `move` | `capture`), shades the last move's squares (`data-last` = `from` | `to`) and slides the moved piece (220 ms, skipped with reduced motion); `src/app/session.ts` gains `minReplyMs`, and the game screen sets it to 600 ms for games against you; the shading is a new board-art token `--art-last`, generated from the palette's success green like the other board colours (`tools/gen_tokens.ts`).
- **RED:** `tests/e2e/move-cues.spec.ts` (8 tests) and two pacing tests in `tests/unit/session.test.ts` failed on the missing behaviour (`docs/evidence/S7d/red.log`, exit 1). The slide test first passed falsely, because it counted the squares' colour fade and press scale as slides; it was tightened twice, and the log records each run.
- **Acceptance:** A10 (the game screen), every other ID re-runs (`docs/evidence/S7d/summary.json`).
- **Limitations:** the reply pause is for games against you only (watch games keep the speed setting); only the moving piece slides; the green is board artwork, derived from the palette, the same in light and dark mode.

## S7c: the project license (MIT)

- **Branch:** `feature/pawnstorm/license-mit`. Closes #11.
- **What changed:** `LICENSE` (MIT, `Copyright (c) 2026 gokuljeyapaul`); `config/licenses.json` and the generated `docs/LICENSES.md` say MIT; `scripts/license_audit.py` fails when `LICENSE` is missing or names a different license than the inventory; README and `docs/KNOWN_LIMITS.md` updated.
- **RED:** three new tests in `tests/conformance/test_licenses.py` failed on the missing behaviour (no LICENSE file; the audit passed with no LICENSE file and with an Apache file), `docs/evidence/S7c/red.log`, exit 1.
- **Acceptance:** A27 gains the license-file test and two seeded violations; every other ID re-runs (`docs/evidence/S7c/summary.json`).
- **Limitations:** the downloaded models keep their own licenses; `package.json` has no `license` field yet.

## S7b: telling the player which models are weak, and a move list that stays out of the way

- **Branch:** `feature/pawnstorm/S7b-model-labels`.
- **Why:** the owner asked whether the finding that general chat SLMs play weak chess is written down. It was in `KNOWN_LIMITS.md` and the bench reports, but the app said nothing, and `KNOWN_LIMITS.md` called them "experimental" while the app showed no such label.
- **App:**
  - Models screen: each bundled chat model's badge reads "Experimental", and the chess-trained model's reads "Plays chess". One line under "Bundled models" says why.
  - Arena: each chat model's checkbox carries the "Experimental" badge, and a line under Players explains that these models forfeit a lot.
- **Move list as an accordion (owner request):** the game screen's move list is now a disclosure, closed by default. Its header shows the move count and the last move ("Moves (6) · 3… c5"), so the page stops growing as you play on a phone (before: 999 px → 1251 px over 10 plies).
- **Bigger board on phones (owner request):** the board runs edge to edge (the full screen width; it was 8 px narrower) and starts right under the header. The game title stays, set smaller.
- **Acceptance:** `tests/e2e/model-labels.spec.ts` (filed under A05, because the ship rule says weak models stay available as experimental). Every other ID re-runs, including ui-validate on every screen (`docs/evidence/S7b/summary.json`).
- **Limitations:** see `milestone-status.json`.

## S7: conformance, licenses and the demo

- **Branch:** `feature/pawnstorm/S7-conformance` (closes #9, merged in #21 as `b534d32`).
- **Acceptance:** statuses in `docs/evidence/S7/summary.json`.
  - A27: `tests/conformance/test_licenses.py` runs the real `scripts/license_audit.py` on this repository and on copies of its inputs, with one violation seeded per test. `tests/e2e/licenses.spec.ts` checks the license lines in the app.
  - A28: `tests/conformance/test_demo_video.py` reads the MP4 container itself (no ffprobe) and checks it against `docs/demo/manifest.json`.
  - Every earlier acceptance ID re-runs, including the ui-validate audit on the final screens (`docs/evidence/S7/ui-audit/`).
- **License inventory:** [`docs/LICENSES.md`](LICENSES.md), generated from `package-lock.json`, `scripts/model_manifest.json`, `config/licenses.json`, `fixtures/puzzles/source.json` and `dist/`.
  - Bundled: `@wllama/wllama` (MIT, with llama.cpp inside, MIT) and `chess.js` (BSD-2-Clause). Every other package is development-only.
  - Pieces are Unicode symbols drawn with the device's own fonts, and fonts are system stacks. No images or font files are shipped.
  - The puzzles are Lichess CC0-1.0, and the opening suite is the project's own.
  - Stockfish and python-chess (both GPL-3.0-or-later) are bench-only.
  - The audit fails on: a copyleft or unlicensed package in the bundle; the reference engine in `dist/` or `package.json`; a model without a license check; share-alike artwork; a build file the inventory does not explain; a non-free puzzle source; or a stale `LICENSES.md`.
- **In the app:** the Models screen's "How this works" lists each bundled model's license with the notice its terms ask for ("Built with Llama", the Gemma use policy, the LFM revenue limit). The add form says that models you add are yours to check.
- **Known limits:** [`docs/KNOWN_LIMITS.md`](KNOWN_LIMITS.md) covers model strength, ratings, the coach, speed and devices, model servers, licenses and testing, with the measured numbers and links to the reports.
- **Demo:** [`docs/demo/pawnstorm-demo.mp4`](demo/pawnstorm-demo.mp4) (1280×720 H.264, about 2 minutes, 1.0 MB), with its [manifest](demo/manifest.json).
  - It shows watch, play, guided, plug in a model, tournament and leaderboard in one continuous take, with nothing sped up.
  - It was recorded by `tools/record_demo.ts` from the production build in Chromium, with the real pinned models.
- **Limitations:** see `milestone-status.json`.
- **Owner-visual:** O06: `docs/demo/pawnstorm-demo.mp4` and `docs/HOSTING.md`.

## S6: the pawnstorm personality, validated

- **Branch:** `feature/pawnstorm/S6-ui-personality` (closes #8, merged in #20 as `b75d5d7`).
- **Acceptance:** statuses in `docs/evidence/S6/summary.json`.
  - A31: `tests/e2e/ui-audit.spec.ts` in real Chromium. There is one case per screen × state × phone/desktop × light/dark (84 cells), plus a focus-ring test per screen and the validator's calibration self-test. Reports are in `ui-audit/*.json`, and the self-test log is `ui-selftest.log`. The colour-literal scan is `tests/unit/tokens.test.ts`.
  - A32: the pytest copy audit `tests/copy/test_copy_audit.py` (pytest is pinned in `requirements-dev.txt` and installed by `setup.sh`), plus the A26 check that the `?ui-state=` hook is absent from `dist/`.
  - Every earlier acceptance ID re-runs.
- **Design checker:** `tests/ui/validator.ts` (in-repo `ui-validate`, profile `full`). It checks copy leaks and banned words, one primary action, palette-only colour, the type scale and stacks, the 4px grid, radii, clipping, contrast, 44px tap targets, height budgets, line length, repeats and structure.
  - The self-test (`tests/ui/selftest.ts`) seeds one mistake per check and requires each to be caught. A clean page must report nothing.
- **Test-only state hook:** `?ui-state=` (`src/test-hooks/ui-states.ts`) seeds storage, sets the seats each state needs and taps the UI. Fixture seats (`src/test-hooks/fixtures.ts`) cover the states a model would have to misbehave for. Both exist only in test builds.
- **App:**
  - Tokens: `src/app/tokens.css` is generated from `personality.json` by `tools/gen_tokens.ts`, and no other file spells a colour.
  - Home shows the three choices (Play first) and a first-run welcome. The header holds Arena, Leaderboard and Models.
  - Pieces are solid and outlined, so they read on both square colours. The board is one tab stop, with arrow keys.
  - Copy:
    - Every visible string is in `src/copy.json`, in a `buttons` group (≤3 words) and a `how` group.
    - The `how` group (seat ids, files, checksums, cores, fingerprints, raw errors, the rating method) shows only inside "How this works" / "How ratings work".
  - New states:
    - out of memory;
    - a forfeit card with New game;
    - an empty leaderboard;
    - Share results (share sheet or clipboard).
  - Models: "Add model" opens the add form, bundled and your own models are listed with sizes, and checksums are in How this works.
  - Arena: "Openings and seeds" and Puzzles sit behind disclosures.
  - Phone tables stack into cards.
  - `PERSONALITY.md`/`personality.json` §8: the game screen's path is aligned to the real route `/play` (pre-authorized).
- **Limitations:** see `milestone-status.json`.
- **Owner-visual:** O07, `docs/evidence/S6/owner/gallery.md`: before/after of every screen, phone and desktop, light and dark.

## S5: browser only, offline, privacy and clearing data

- **Branch:** `feature/pawnstorm/S5-offline-privacy` (closes #7, merged in #19 as `83d4baf`).
- **Acceptance:** statuses in `docs/evidence/S5/summary.json`. A24, A25 and A29 run in real Chromium against the production build on a plain static server; A26 and the A29 source audit are Vitest checks of `dist/` and `src/`; A08–A10, A12–A23, A30 and A33 re-run.
- **App:**
  - The service worker keeps every file of the build (listed by the build in `precache.json`) and serves it from Cache Storage, still adding the isolation headers. Online, the page refreshes in the background. Offline, nothing is fetched. Each build registers a fresh worker and copy. A "You're offline" notice shows on every screen.
  - Finished games (including resignations) are saved on this device and listed on the leaderboard (kind "Games") with PGN, JSON and text export and Delete.
  - Models screen: "Delete download" removes one downloaded bundled model; "Remove" removes one of your own models and its file.
  - Home, Settings: "Clear all data" (with "Keep downloaded models") empties Cache Storage, IndexedDB, the private file system, local and session storage, and unregisters the service worker, after a confirmation that says what goes.
  - Strict CSP in every build (`vite.config.ts`): `default-src 'self'`, no eval or inline script, `connect-src` limited to this site, `huggingface.co`, `*.hf.co` and `http:` for local servers (D4).
  - `docs/HOSTING.md`: build, serve on any static host, what the page connects to, data and updates.
- **Limitations:** see `milestone-status.json`.
- **Owner-visual:** none for S5 (O06, the demo and HOSTING.md, is checked in S7).

## S4: arena, tournaments, puzzles and the leaderboard

- **Branch:** `feature/pawnstorm/S4-arena` (closes #6, merged in #18).
- **Acceptance:** statuses in `docs/evidence/S4/summary.json`. A19 (Vitest against an independent numpy Bradley–Terry reference), A20 and A21 (Vitest plus the real pinned model), A22 (real Chromium), A23 (Stockfish on the building host); A08–A10, A30, A12–A18 and A33 re-run.
- **App:**
  - `#/arena`: pick models and bots, games per pairing, max plies, seed and move mode; live standings, ratings (shown from 40 games against 2 or more opponents), illegal replies per turn and ms per move. The same screen runs a model on the CI puzzle subset (20) or the full set (320), with first-move and full-line accuracy per theme.
  - `#/leaderboard`: every stored result (IndexedDB, on this device only), filtered by kind, move mode and player; export PGN, JSON or a plain-text summary.
  - Every result carries a fingerprint (sha256 of settings and games, timings excluded); re-running with the same model files, settings and seed reproduces it.
  - CLI: `npm run arena -- --tournament --players a,b,c --games-per-pair N` and `npm run arena -- --puzzles --player X --set ci|all`.
- **Bench (`docs/evidence/S4/arena_bench.md`):** 120-game tournament (L0, L1, L2, LFM2.5-230M-Chess, SmolLM2-360M, Qwen2.5-0.5B): L2 and LFM 36/40 each, L1 20, L0 19, Qwen2.5 9 (18 forfeits), SmolLM2 0 (40 forfeits). Puzzles first move / full line: LFM 10.0% / 2.8%, chat SLMs 2.5–7.5% / 0–0.9%, L1 20.3%, L2 53.1%, L3 82.8%. Stockfish depth 12: LFM 73.9 average centipawn loss, 7.2% blunders.
- **Fixed by the bench:** a group of players that won every game against the rest (here L2 and LFM) now has no finite rating instead of an artifact (RED in `red.log`).
- **Limitations:** see `milestone-status.json`.
- **Owner-visual:** O05 is `docs/evidence/S4/owner/` (arena standings, puzzle report and leaderboard, phone and desktop, light and dark) and `docs/evidence/S4/owner/bench-tournament-summary.txt`.

## S3: guided games with a verified coach

- **Branch:** `feature/pawnstorm/S3-guided-coach` (closes #5, merged in #17).
- **Acceptance:** statuses in `docs/evidence/S3/summary.json`. A16 (Vitest against an independent python-chess oracle), A17 (real Chromium, real models) and A18 (coach selection bench); A08, A09, A10, A30, A12–A15 and A33 re-run.
- **App:**
  - `#/coach?opponent=…&coach=rules|preset:…|user:…` (home card "Get coached"; "Coach me" on the Models screen).
  - One "Get a hint" button escalates per position: level 1 (what to look at), level 2 (which of your pieces), level 3 (a move, with "Play this move").
  - After each of your moves a blunder flag names a piece left hanging or a mate allowed; undo clears it.
  - The coach SLM is given board facts computed in code and answers in fixed JSON under a grammar. A verifier checks every move, square, piece and claim and the level rules; any problem shows the deterministic hint instead, labelled as such. A coach that fails to load falls back to board rules with a visible notice.
  - Games record the coach, its kind and the prompt version (`coach-v1`) in the PGN metadata.
- **Decision (A18, by measurement):** the default coach is `rules`. Fixture hints verified (of 336): LFM2.5-230M-Chess 336 (move coach), SmolLM2-360M 309 (92.0%), Llama 3.2 1B 301, Qwen2.5-0.5B 295, Gemma 3 1B 277, Qwen3-0.6B 240. Learner (L1 with blunders, following hints) vs L2: none 0/40, rules 9.5/40, SLMs 1–3/20. Full tables: `docs/evidence/S3/coach_selection.md`.
- **Limitations:** see `milestone-status.json`.
- **Owner-visual:** O04 is `docs/evidence/S3/owner/` (a guided game with hints at each level and a blunder flag, rules and SLM coach, phone and desktop, light and dark).

## S2: plug and play

- **Branch:** `feature/pawnstorm/S2-plug-and-play` (closes #4, merged in #16).
- **Acceptance:** statuses in `docs/evidence/S2/summary.json`. A12, A13, A14, A15 PASS from Vitest and real Chromium with real GGUF files; A08, A09, A10, A30, A33 re-run.
- **App:**
  - `#/models` lists the bundled models and the user's own (labelled Unverified), with Play and Watch links; any model can take any seat (`user:<id>`).
  - Add a model from a Hugging Face file link (a 1 MiB probe checks the GGUF magic and size before the rest downloads), a GGUF file on this device, or an OpenAI-compatible model server.
  - Every file is read as GGUF before it can be saved: sha256, size, trained context and chat template are shown, and context length and template can be overridden. Files are kept in the origin-private file system by sha256 and re-hashed before each load.
  - Model servers must be on loopback or a private network address (checked before every request; redirects refused; DNS names other than localhost refused). Constrained mode is reported as unsupported on servers, never rewritten.
  - Model profiles share one validated schema (`src/models/profile.ts`); `config/models.json` is checked at start-up.
  - A model that throws mid-game stops the game with a visible error instead of moving for it.
- **Dev tool:** `tools/oai_server.ts` serves a real pinned GGUF (wllama in headless Chromium) behind an OpenAI-compatible API on 127.0.0.1, used by the A14 test.
- **Limitations:** see `milestone-status.json` (DNS names refused, mixed content from https Pages to http LAN servers, endpoint token estimate, whole-file hashing in memory, the save race fixed without a reproducing test, user models unverified until S4, plain styling until S6).
- **Owner-visual:** O03 is `docs/evidence/S2/owner/` (adding from each source, the refused-server message and the list, phone and desktop, light and dark).

## S1: watch and play in the browser

- **Branch:** `feature/pawnstorm/S1-watch-and-play` (closes #3, merged in #15).
- **Acceptance:** statuses in `docs/evidence/S1/summary.json`.
  - A08, A09, A10, A30 and A33 PASS, from real Chromium with the real pinned models.
  - A11 NOT_RUN: it needs the owner's phone.
  - A04 and A05 re-run.
- **App:**
  - Hash routes `#/play` and `#/watch`.
  - The board is a grid of 64 buttons: tap, drag, or type a move.
  - Undo, draw offer, resign, Save PGN.
  - Every ending is announced.
  - Watch has pause, step and speed controls.
  - Models download from their pinned Hugging Face revision in 32 MB range requests. The sha256 is checked before anything runs, and the file is kept in Cache Storage and checked again when reused.
  - A service-worker shim adds COOP/COEP, so the page is cross-origin isolated and multi-threaded even on GitHub Pages.
- **Found and fixed through the owner screenshots:**
  - The chess-token player never read LFM's own value token: llama.cpp returns ids only when logprobs are requested, so v1 always passed `<v:32>` and showed "51%". `chess-tokens-v2` reads it.
  - LFM was re-benched: 38-2-0 vs L0, 8-2-0 vs L1, rating 601 (95% CI 426–776). It stays the default (`docs/evidence/S1/model_selection.md`).
  - Black pieces are now visible in dark mode.
- **Limitations:**
  - Tap or drag promotion always makes a queen; typing underpromotes.
  - A11 waits for the owner's device.
  - CSP and the production-build audit are in S5 (A26).
  - `ui-validate` is not installed here, so A10 is checked by in-repo Playwright tests; personality polish is S6.
  - The live A33 smoke runs in the pages workflow after merge.
- **Owner-visual:** O02 is `docs/evidence/S1/owner/` (home, play and watch at phone and desktop size, light and dark).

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
