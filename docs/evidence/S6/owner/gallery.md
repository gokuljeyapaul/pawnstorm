# S6 gallery — before and after (O07)

Every screen before the UI/UX slice (the pre-S6 production build) and after it (from the passing `ui-validate` run, `tests/e2e/ui-audit.spec.ts`), at phone (390×844) and desktop (1280×800), in light and dark.
The "after" shot of each screen is the state named below; every other listed state was audited too (`docs/evidence/S6/ui-audit/*.json`, zero violations each).

**For the owner (O07):** does it read like `docs/PERSONALITY.md`? Is the main action obvious on every screen? Does anything feel cramped or noisy? Is the tone right? Reply `O07 ok` or `O07 no: <why>`.

## Home (`home`, after: `default`)

| | Before | After |
|---|---|---|
| phone, light | <img src="before/home-phone-light.png" width="240"> | <img src="after/home-phone-light.png" width="240"> |
| phone, dark | <img src="before/home-phone-dark.png" width="240"> | <img src="after/home-phone-dark.png" width="240"> |
| desktop, light | <img src="before/home-desktop-light.png" width="420"> | <img src="after/home-desktop-light.png" width="420"> |
| desktop, dark | <img src="before/home-desktop-dark.png" width="420"> | <img src="after/home-desktop-dark.png" width="420"> |

## Game (you vs a model) (`game`, after: `human_turn`)

| | Before | After |
|---|---|---|
| phone, light | <img src="before/game-phone-light.png" width="240"> | <img src="after/game-phone-light.png" width="240"> |
| phone, dark | <img src="before/game-phone-dark.png" width="240"> | <img src="after/game-phone-dark.png" width="240"> |
| desktop, light | <img src="before/game-desktop-light.png" width="420"> | <img src="after/game-desktop-light.png" width="420"> |
| desktop, dark | <img src="before/game-desktop-dark.png" width="420"> | <img src="after/game-desktop-dark.png" width="420"> |

## Guided game (`coach`, after: `verified_hint`)

| | Before | After |
|---|---|---|
| phone, light | <img src="before/coach-phone-light.png" width="240"> | <img src="after/coach-phone-light.png" width="240"> |
| phone, dark | <img src="before/coach-phone-dark.png" width="240"> | <img src="after/coach-phone-dark.png" width="240"> |
| desktop, light | <img src="before/coach-desktop-light.png" width="420"> | <img src="after/coach-desktop-light.png" width="420"> |
| desktop, dark | <img src="before/coach-desktop-dark.png" width="420"> | <img src="after/coach-desktop-dark.png" width="420"> |

## Models (`models`, after: `list`)

| | Before | After |
|---|---|---|
| phone, light | <img src="before/models-phone-light.png" width="240"> | <img src="after/models-phone-light.png" width="240"> |
| phone, dark | <img src="before/models-phone-dark.png" width="240"> | <img src="after/models-phone-dark.png" width="240"> |
| desktop, light | <img src="before/models-desktop-light.png" width="420"> | <img src="after/models-desktop-light.png" width="420"> |
| desktop, dark | <img src="before/models-desktop-dark.png" width="420"> | <img src="after/models-desktop-dark.png" width="420"> |

## Arena (`arena`, after: `results`)

| | Before | After |
|---|---|---|
| phone, light | <img src="before/arena-phone-light.png" width="240"> | <img src="after/arena-phone-light.png" width="240"> |
| phone, dark | <img src="before/arena-phone-dark.png" width="240"> | <img src="after/arena-phone-dark.png" width="240"> |
| desktop, light | <img src="before/arena-desktop-light.png" width="420"> | <img src="after/arena-desktop-light.png" width="420"> |
| desktop, dark | <img src="before/arena-desktop-dark.png" width="420"> | <img src="after/arena-desktop-dark.png" width="420"> |

## Leaderboard (`leaderboard`, after: `ratings`)

| | Before | After |
|---|---|---|
| phone, light | <img src="before/leaderboard-phone-light.png" width="240"> | <img src="after/leaderboard-phone-light.png" width="240"> |
| phone, dark | <img src="before/leaderboard-phone-dark.png" width="240"> | <img src="after/leaderboard-phone-dark.png" width="240"> |
| desktop, light | <img src="before/leaderboard-desktop-light.png" width="420"> | <img src="after/leaderboard-desktop-light.png" width="420"> |
| desktop, dark | <img src="before/leaderboard-desktop-dark.png" width="420"> | <img src="after/leaderboard-desktop-dark.png" width="420"> |

## What changed

- Colours, type, spacing and corners come only from `src/app/tokens.css`, generated from `docs/personality.json`; no other file spells a colour.
- One primary action per screen as §8 names it (Play, Get a hint, Add model, Start tournament, Share results; none on the game screen).
- Home leads with the three big choices; arena, leaderboard and models move to the header.
- Pieces are solid glyphs, white ones outlined, so they read on both square colours (the "before" white pieces were hard to see).
- Internal details (seat ids, files, checksums, cores, fingerprints, raw errors, the rating method) live in "How this works" / "How ratings work" disclosures.
- New states: a first-run welcome, out of memory, a clear forfeit card with New game, an empty leaderboard, share results.
- Tables stack into cards on phones; the board is one tab stop with arrow keys; every tab stop shows a focus ring.
