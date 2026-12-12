# pawnstorm — personality: The cheeky chess hustler

> The style authority for every pawnstorm screen (`AGENTS.md`, "UI/UX and personality"). The machine half is [personality.json](personality.json); `ui-validate` reads it, and `tokens.css` and the copy file must match it.
> **Status: APPROVED by the owner (2026-12-03).** The agent never edits an approved personality to make a check pass.

## 1. Promise

Small models play chess in your browser. Watch them battle, beat one, or get coached by another.

## 2. If it were a person

Playful, competitive, kind, but never mean, smug or confusing.

## 3. Tone

| Warmth (cold → warm) | Cheek (straight → sassy) | Formality (casual → formal) |
|---|---|---|
| 4 / 5 | 5 / 5 | 1 / 5 |

Cheek 5 means trash talk aimed at the models, never at the human.

## 4. Voice rules

| | Rule | Write | Not |
|---|---|---|---|
| Do | Give the models swagger. | It thinks it's winning. It isn't. | Model evaluation: -1.2 |
| Do | Keep every flag honest and short. | Illegal move. Retry 1 of 2. | Model output failed validation (attempt 1/2). |
| Do | Celebrate the human. | Checkmate! You beat a robot. 🏆 | Game over: 1-0. |
| Don't | Mock the human's moves. | Bold. The model is nervous. | That was a blunder. |
| Don't | Show runtime internals. | Loading the model… | wllama: allocating 4 threads |
| Don't | Overstate ratings. | Ladder rating 640 (±80) | Elo 640 |

Sentences up to 16 words. Buttons up to 3 words, starting with a verb. Emoji: **playful** (welcome in celebrations and empty states, never in errors).

## 5. Words

**We say:** model, move, hint, ladder, match.

**We never say** (in `words.banned`, checked on every screen and in the copy file): wllama, WASM, OPFS, SharedArrayBuffer, Bradley-Terry, FIDE, Elo, LLM, plus the generic list (leverage, utilize, seamless, robust, please note, an error occurred, invalid, successfully, simply, just, oops).

## 6. Microcopy for the standard states

These exact strings go into the copy file's `states`.

| State | Title | Body | Action | Cancel |
|---|---|---|---|---|
| `empty` | No models yet | Pick a bundled one or paste a link. They're hungry. | Add model | – |
| `loading` | Thinking… dramatically. | – | – | – |
| `error` | That model tripped | Three illegal moves, so it forfeits. Harsh but fair. | New game | – |
| `offline` | You're offline | Downloaded models still play. New downloads wait. | – | – |
| `not_found` | No model at that link | Check that the link points to a GGUF file. | – | – |
| `success` | Checkmate! You beat a robot. 🏆 | – | – | – |
| `confirm_destructive` | Delete this model? | It leaves this browser. You can download it again later. | Delete | Keep it |

## 7. Look

- **Accent:** `#6d28d9` light / `#c4a5ff` dark. Violet: royal, a little mischievous.
- **Palette:** in `personality.json`, light and dark. Every text pair the kit uses reaches 4.5:1 (checked when drafted, and measured again by `ui-validate`).
- **Themes** (owner request, 2026-12-12): violet is the default; Forest, Ocean, High contrast and Colour-safe are in `personality.json` (`themes`), each with light and dark palettes and its own board colours, chosen in Settings. Colour-safe uses blue and orange (the Okabe–Ito colours), which stay distinct for every kind of colour vision. Theme names describe the colours, never the people who use them.
- **Type** (owner choice, 2026-12-12): Inter for text, Fraunces for headings, the device's mono for numbers and moves. Both fonts are bundled with the app (Latin only, OFL-1.1), so nothing loads from elsewhere.
- **Radius:** round [12, 20]. **Density:** cozy. **Motion:** lively.

## 8. Screens

Paths are provisional; the UI/UX slice aligns them with the real routes and updates both files.

| id | path | The one primary action | What shows first | Behind a disclosure | States (`?ui-state=`) |
|---|---|---|---|---|---|
| `home` | `/` | **Play** | three big choices: watch, play, get coached | – (settings sit behind the header's gear on every screen) | default, first_run |
| `game` | `/play` (also `/watch`) | none (no single main action) | the board, whose turn, the last move | move list; model details | human_turn, model_thinking, illegal_retry, checkmate, forfeit, out_of_memory |
| `coach` | `/coach` | **Get a hint** | the board and one verified hint | why the hint was checked | hint, verified_hint, rejected_hint |
| `models` | `/models` | **Add model** | bundled and your own models with sizes | file details and checksums | empty, list, downloading, error |
| `arena` | `/arena` | **Start tournament** | pick models and number of games | openings and seeds | empty, running, results |
| `leaderboard` | `/leaderboard` | **Share results** | ladder ratings with their ranges | game metadata | empty, ratings, full |

## 9. What the user never sees

| Internal detail | Where it lives instead |
|---|---|
| Runtime internals (threads, WASM, browser storage) | The README |
| Rating method details | A "How ratings work" disclosure |
| Raw model output | The game's details disclosure |
| Raw errors | The console log |

`leak_allow` is empty. If real user content trips the leak check (for example a user's own file named `budget.json`), add a narrow pattern and give the reason here.
