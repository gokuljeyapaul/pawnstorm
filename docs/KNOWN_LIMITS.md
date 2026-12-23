# Known limits

What pawnstorm does not do, or does only partly, with the measured numbers behind each point. The numbers come from the committed evidence. Each section links the report it is taken from.

## The models are small, and most of them play weak chess

- **The default opponent is `lfm2.5-230m-chess`** (LFM2.5-230M-Chess, 230M parameters, 172 MB). It was chosen by measurement: it scored 97.5% in 40 games against the L0 ladder bot and 90.0% in 10 against L1 ([model selection](evidence/S1/model_selection.md)).
  - It always chooses among legal-move tokens (`constrained` mode), while the plan's ship rule names `listed` mode. The owner accepted this deviation (issue #13). Reverting to `ladder:L1` is one line in `config/models.json`.
- **The general chat models are much weaker.** In the 120-game tournament, Qwen2.5-0.5B scored 9 of 40 points, with 6.6% illegal replies per turn and 18 forfeits. SmolLM2-360M scored 0 of 40, with 65.6% illegal replies per turn, and forfeited every game ([arena bench](evidence/S4/arena_bench.md)). They stay selectable, and the app labels them "Experimental" with a one-line warning on the Models and Arena screens. The chess-trained model is labelled "Plays chess".
- **No small model matches the L2 bot on puzzles.** On 320 Lichess puzzles, LFM2.5-230M-Chess finds the first move 10.0% of the time, against 53.1% for the L2 bot. The chat models score 2.5–7.5% ([arena bench](evidence/S4/arena_bench.md)).
- **Illegal moves are counted and published, never hidden.**
  - A model that gives no legal move after two retries forfeits under the benchmark policy.
  - In casual games it does not forfeit. Instead, the turn is flagged and a fallback move is played.

## Ratings are relative to this app's ladder

- Ratings are ladder-anchored (the L0 bot, shown as Starter bot, is 0). They are **not FIDE or chess-site ratings**, and the leaderboard and the arena bench say so.
- Every rating comes with a 95% confidence interval. A player only gets a number once its games link it to the anchor.
  - A player that wins or loses every game against the rest has no finite rating.
  - This is the case for L2 and LFM2.5-230M-Chess in the S4 tournament, where both scored 36 of 40 points.
- Results from different devices are not directly comparable: each result records its device, model files and settings (D10).

## Colour themes

- Settings offers five themes: Violet (the default), Forest, Ocean, High contrast and Colour-safe. The choice is kept in this browser only.
- Colour-safe is checked by simulation (protanopia, deuteranopia and tritanopia at full strength), not yet with people who have colour vision differences. The pieces keep their usual white and black in every theme.
- On the board, check is a ring round the king's square and the last move a shaded pair of squares, so they differ in shape as well as colour in every theme.

## Fonts

- Inter (text) and Fraunces (headings) ship with the app, Latin characters only (about 85 KB together). A name in another script, such as a model you added, falls back to the device's own font.
- The chess pieces are Unicode symbols drawn with the device's fonts, so they look slightly different from one device to another.

## The built-in engine

- The gambit engine is a search engine with a small network, not a language model. It is far stronger than every model here; it is listed in its own group and is never the default opponent.
- It plays at four levels. easy, medium and strong search a fixed 1,000, 20,000 and 300,000 positions per move on one thread, so their games repeat exactly. Even easy scored 6.5 of 8 against ladder L3: for a gentle game, pick a ladder bot.
- max thinks for about 2 seconds a move on up to 4 threads (one thread fewer than the device has). It needs a page that can share memory between threads (cross-origin isolated); otherwise it thinks for 2 seconds on one thread. Its games do not repeat exactly, so the arena does not offer it.
- None of the levels has been timed on a phone yet. On the building host (4 cores) strong takes about a second a move: a median 1.06 s, measured in gambit with G18, a network of the same size and shape as today's. On a slow phone it may take several seconds.
- It does not coach. Its strength is measured in the owner's gambit project and, for the levels, against each other on the building host (`docs/evidence/S7i/levels/`).
- Its network, gambit's G20, learned from positions scored by Stockfish: the Lichess database's scores and, for the last training round, scores of its own games' positions made with Stockfish on the building host. No Stockfish code or network is in the app. The gain over the previous network (+45 Elo, 95% interval +21 to +70) was measured engine against engine at 200 ms a move, not on a phone; it is not a FIDE or site rating.
- In a game started from a custom position, repetition detection only sees the moves played in that game.

## The coach

- **The default coach is the deterministic rules coach.** No coach model met the ship rule. The best chat model, SmolLM2-360M, had 92.0% of its fixture hints verified, below the 95% bar ([coach selection](evidence/S3/coach_selection.md)).
- **A coach model's hint is shown only if the verifier confirms it on the board.** The verifier checks facts it can compute: pieces, squares, moves, check, capture, attacked, defended, hanging and material.
  - It refuses evaluation words rather than judging them, so some true but evaluative hints fall back to the rules hint.
  - A true hint can still be unhelpful.

## Speed and devices

- **Inference runs on the CPU, in your browser** (wllama, llama.cpp WebAssembly). There is no GPU path.
  - On the 4-core cloud CPU of the building host, LFM2.5-230M-Chess takes about 0.4–0.5 s per move.
  - The chat models take 3.4–15.5 s per move (p50).
  - Phone speed has not been measured (A11 waits for the owner's own phone).
- **Multi-threading needs cross-origin isolation.** Where a host cannot provide it, even with the service-worker shim, the app runs single-thread, says so under "How this works", and is slower.
- **Memory:** a 1B model needs about 2–3 GB of browser memory while loaded (peak 2.4 GB measured for Gemma 3 1B).
  - Phones can run out. The app then shows "That model didn't load" with the reason, and does not pick another model on its own.
  - Adding your own model reads the whole file into memory to check it.
- **Promotion** by tap or drag always makes a queen. To underpromote, type the move (for example `e7e8n`).

## Model servers and the network

- **Model servers must be on loopback or your local network (LAN)** (D4).
  - Names other than `localhost` are refused, because a browser cannot prove a name is local. Enter a LAN server's address as a number.
  - From the https Pages site, browsers block plain-http servers elsewhere on the LAN as mixed content. `localhost` works.
- **The CSP cannot name private IP ranges**, so it admits plain `http:` connections. The app itself only connects to loopback or private addresses.
- **After a new deploy,** visitors get the new version on the visit after it was fetched in the background, usually the second visit.

## Licenses

- Bundled presets are downloaded from Hugging Face; their weights are never part of the site.
- Three of them are not OSI-licensed. Each one's terms are shown in the app under "How this works" and in [LICENSES.md](LICENSES.md):
  - Gemma 3 1B (Gemma Terms of Use);
  - Llama 3.2 1B (Llama 3.2 Community License, "Built with Llama");
  - LFM2.5-230M-Chess (LFM Open License v1.0, commercial use only below USD 10M annual revenue).
- **Models you add yourself are yours to check.** The app says so when you add one.
- pawnstorm's own code is under the MIT License (`LICENSE`, the owner's choice in issue #11). That license does not cover the models it downloads.

## Testing

- **CI runs a capped smoke with real models.** The full benchmarks (the 40-game ship-rule runs, the 120-game tournament, the 320-puzzle set and Stockfish move quality) run on the building host. Stockfish is GPL and bench-only.
- **Only headless Chromium is tested.** Other browsers are not.
- **The design check (ui-validate) is in this repository**, because the external tool is not installed on the builder.
  - It covers every screen and state at 390×844 and 1280×800, in light and dark ([S6 audit](evidence/S6/ui-audit/)).
  - Some states are reached with scripted test-only model seats.
  - Whether the design is elegant is the owner's call (O07).
- **Benchmark speeds come from one shared 4-thread cloud CPU** and are indicative only.
