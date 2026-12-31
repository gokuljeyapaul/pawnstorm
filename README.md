# pawnstorm

Small language models play chess in your browser: watch two SLMs battle, play one yourself, or get coached by another. **SLM showcase:** plug-and-play models, benchmarked honestly.

Pick a bundled model, paste a Hugging Face GGUF link, load a local file or point it at a model server on your own machine. Every game records exactly which model played it, so tournaments, puzzles and a ratings ladder turn pawnstorm into a reproducible chess benchmark for small models. **Browser only:** a static site with no backend; the models run inside the tab on your CPU. No server, no cloud model, no accounts, no tracking. (Already run Ollama or LM Studio? You can plug that in too, but you never need to.)

**Play it:** https://gokuljeyapaul.github.io/pawnstorm/ (published from `main` by GitHub Pages).

**Status:** `COMPLETE`: every planned slice is merged and the owner confirmed the visual checks. One check is still not run: the app on a real phone (A11). See [`docs/status.md`](docs/status.md).

| What | Where |
|---|---|
| Full plan (modes, plug-and-play models, coach, benchmark rules, acceptance IDs, slices) | [docs/BUILD_PLAN.md](docs/BUILD_PLAN.md) |
| Operating rules for the building agent | [AGENTS.md](AGENTS.md) |
| Ledger | [docs/status.md](docs/status.md) |
| Runner mechanics | [docs/runners/](docs/runners/) |

## In the browser

Open the live site, or run it locally with `npm run dev`.

- **Play** a game against the default model by tapping or dragging pieces, or by typing a move (`e4`, `Nf3`, `e7e8q`). Undo, offer a draw, resign, or save the PGN.
- **Play the built-in engine:** gambit, a small chess engine written for this project, at four strengths (easy, medium, strong, max). It is not a language model and is far stronger than every model here. Its 1.7 MB network ships with the app and is also [on Hugging Face](https://huggingface.co/jeygokul/gambit), free to reuse under MIT. It learned from positions scored by Stockfish; no Stockfish code or network is in the app.
- **Watch** two models play, with pause, step once and speed controls. Each model move shows the model's reason.
- **Get coached:** play with a coach beside you. Each press of **Get a hint** goes one level deeper on the same position: 1 where to look, 2 which piece, 3 the move and why (with **Play this move**). After each of your moves the coach flags a blunder, naming the piece left hanging or the mate you allowed.
  - Every hint is checked against the board before it is shown: the move must be legal, and every square, piece and claim it names must be true. A hint that fails is replaced by the rule-based hint for that position, and the screen says so.
  - Pick any model as the coach with **Coach me** on the Models screen. Which coach is the default was decided by measurement: [`docs/evidence/S3/coach_selection.md`](docs/evidence/S3/coach_selection.md).
- **Arena:** run a round-robin of bundled models, your own models and the ladder bots from the browser (`#/arena`). Every pairing plays with colours swapped over the opening suite. The standings update as each game ends, with illegal replies and speed per player, and Bradley–Terry ratings with 95% intervals once a player has 40 games. The same screen runs a model through the puzzle set: tactics from the Lichess puzzle database (CC0), scored as first move and full line, per theme.
  - **Leaderboard** (`#/leaderboard`): every result on this device, filtered by kind, move mode and player; export each as PGN, JSON or a plain-text summary.
  - Every result carries a fingerprint of its settings and moves. The same model files, settings and seed reproduce it.

**Your data, offline and private:**

- **Offline:** after one visit with a downloaded model, the app opens and every mode plays with the network off. A notice says when you're offline.
- **Stays on this device:** downloaded models, models you add, finished games and benchmark results. There is no account, telemetry or analytics, and a strict Content-Security-Policy limits connections to this site, Hugging Face and your own model server.
- **Delete:**
  - A single game or result: on the leaderboard.
  - Your own model or a downloaded bundled model: on the Models screen.
  - Everything: **Clear all data** (the Settings gear at the top right of every screen), optionally keeping downloaded models.
- **Host it yourself:** the app is a static folder; see [`docs/HOSTING.md`](docs/HOSTING.md).

Deep links:

- `#/play?opponent=preset:<id>[&human=b][&fen=<FEN>]`
- `#/coach?opponent=preset:<id>&coach=rules|preset:<id>|user:<id>[&human=b]`
- `#/watch?white=preset:<id>&black=preset:<id>[&speed=slow|normal|fast]`

The first game downloads the model from Hugging Face. The app checks the file against its pinned sha256 and keeps it in the browser's cache.

**Add your own model** on the Models screen (`#/models`):

- **Hugging Face link:** paste a link to a `.gguf` file, like `https://huggingface.co/<owner>/<repo>/resolve/main/<file>.gguf`.
- **File on this device:** pick a `.gguf` file; it is kept in this browser.
- **Model server on your machine or network:** an OpenAI-compatible server such as Ollama, llama.cpp server or LM Studio.

The app checks a file before you can save it:

- It reads the format and size first, and refuses a file that isn't GGUF, is cut short, or is over 4 GB.
- It shows the file's sha256, its chat template and its trained context length. You can change the template and the context length.

Models you add are labelled unverified and can take any seat. When you add one you can leave the moves so far out of its prompt (some small models copy moves from that list); the board position alone is complete, and every game records which prompt each model had.

Model servers are accepted only on your machine (`localhost`, `127.x`, `[::1]`) or a private network (`10.x`, `172.16–31.x`, `192.168.x`, `fc00::/7`), entered by number. Anything else is refused before a request is sent.

The server must allow the page's origin, for example `OLLAMA_ORIGINS=*` for Ollama or `--cors` / the CORS setting in LM Studio. Two browser limits apply:

- A page on `https://` can reach `http://localhost` in Chromium-based browsers, which may first ask to allow local network access.
- A plain-`http` server elsewhere on your network is blocked from an `https` page as mixed content. Run pawnstorm from `npm run dev` on that network, or give the server HTTPS.

A real local server for trying this (dev tooling, not part of the app):

```bash
npx tsx tools/oai_server.ts --preset smollm2-360m --port 8090   # then connect to http://127.0.0.1:8090
```

## Commands

```bash
bash scripts/setup.sh     # npm ci, Playwright Chromium, pinned preset models (sha256-verified) into .cache/models/, test bundle
bash scripts/test.sh      # typecheck, lint, plan lint, Vitest fast + slow (real models in Chromium), Playwright e2e
bash scripts/demo.sh      # a real model plays the L1 ladder bot in headless Chromium (capped), then two bots play
bash scripts/verify.sh    # plan lint + evidence integrity (every PASS backed by a passing JUnit testcase)
```

Play games from the command line (offline once models are cached):

```bash
npm run arena -- --help
npm run arena -- --white preset:lfm2.5-230m-chess --black ladder:L1 --games 2   # chess-trained 230M SLM
npm run arena -- --white preset:qwen3-0.6b --black ladder:L1 --games 2          # general chat SLM
npm run arena -- --white ladder:L3 --black ladder:L0 --games 4
npm run arena -- --white engine:gambit --black ladder:L3 --games 2              # the built-in gambit engine (D17)
npm run arena -- --white engine:gambit:max --black engine:gambit:easy --games 2  # engine levels: easy, medium, strong (default), max (A36)
```

Tournaments and puzzles from the command line (the same code and summary as the Arena):

```bash
npm run arena -- --tournament --players ladder:L0,ladder:L1,preset:lfm2.5-230m-chess --games-per-pair 2 --json result.json
npm run arena -- --puzzles --player preset:lfm2.5-230m-chess --set ci      # or --set all (320 puzzles)
npm run arena -- --tournament --players engine:gambit:easy,ladder:L3 --games-per-pair 4 --openings-file my_openings.json  # another opening suite (A39)
```

The S4 bench (building host; resumable, results in `artifacts/bench/S4/`, report in [`docs/evidence/S4/arena_bench.md`](docs/evidence/S4/arena_bench.md)):

```bash
npx tsx tools/bench_arena.ts --tournament        # 6 players, 8 games per pairing
npx tsx tools/bench_arena.ts --puzzles           # every model and the ladder bots on all 320 puzzles
.cache/pyenv/bin/python tools/bench_quality.py   # move quality from Stockfish (host only, never bundled)
npx tsx tools/bench_arena.ts --report
```

Measure coaches (building host; resumable, results in `artifacts/bench/S3/`):

```bash
npx tsx tools/bench_coach.ts --fixtures --only smollm2-360m        # verified-hint rate on fixtures/coach/
npx tsx tools/bench_coach.ts --learner --only none,rules,smollm2-360m --games 20   # coached-learner games vs L2
npx tsx tools/bench_coach.ts --report                               # docs/evidence/S3/eval/coach_eval.json
```

The look and the words (S6): every colour, size and corner comes from `docs/personality.json`, and every visible string from `src/copy.json`. The design checker runs in the browser on every screen and state:

```bash
npx tsx tools/gen_tokens.ts                                  # regenerate src/app/tokens.css from docs/personality.json
npx playwright test tests/e2e/ui-audit.spec.ts               # ui-validate: every screen x state x phone/desktop x light/dark
.cache/py/bin/python -m pytest -q tests/copy                 # copy audit against the personality
npx tsx tools/ui_shots.ts shots '#/arena?ui-state=results@phone'   # a screen in a state (test builds only)
```

Licenses, limits and the demo (S7): [`docs/LICENSES.md`](docs/LICENSES.md) (generated), [`docs/KNOWN_LIMITS.md`](docs/KNOWN_LIMITS.md), and the demo video [`docs/demo/pawnstorm-demo.mp4`](docs/demo/pawnstorm-demo.mp4) with its [manifest](docs/demo/manifest.json):

```bash
python3 scripts/license_audit.py                             # license audit; --write regenerates docs/LICENSES.md
.cache/py/bin/python -m pytest -q tests/conformance          # licenses (with seeded violations), demo video, known limits
npm run build && npx tsx tools/record_demo.ts                # record the demo again from the production build
```

Seats are `preset:<id>` (pinned models in `scripts/model_manifest.json`), `ladder:L0`..`L3` (built-in bots, shown in the app as Starter, Beginner, Casual and Improver bot: random, greedy, minimax depth 2, alpha-beta depth 3) or `engine:gambit[:easy|medium|strong|max]` (the built-in engine). Each game prints its PGN (with the model, file sha256, runtime, threads, sampling, seed, move mode and prompt profile as headers), the result and every illegal reply. How the default opponent was chosen: [`docs/evidence/S1/model_selection.md`](docs/evidence/S1/model_selection.md) (earlier runs: [S0](docs/evidence/S0/model_selection.md), [S0b](docs/evidence/S0b/model_selection.md)).

**Two kinds of small model.** General chat SLMs (Qwen, SmolLM2, Gemma) get the board as text and answer `Move: …` with a short reason; at ≤ 1B parameters they pick legal moves but barely better than at random ([prompt probe](docs/evidence/S0b/prompt_variants.md)). Chess-trained SLMs such as **LFM2.5-230M-Chess** read the position as chess tokens and choose one legal move token themselves (nothing in pawnstorm searches for them); they play real chess.

Under the hood (kept out of the app's screens): models run with wllama (llama.cpp compiled to WebAssembly) on the CPU, multi-threaded when the page is cross-origin isolated.

## License

pawnstorm is released under the [MIT License](LICENSE). The models it downloads keep their own licenses (Gemma, Llama 3.2 and LFM have their own terms, shown in the app). Dependency, model, artwork and data licenses are inventoried in [`docs/LICENSES.md`](docs/LICENSES.md) (A27).
