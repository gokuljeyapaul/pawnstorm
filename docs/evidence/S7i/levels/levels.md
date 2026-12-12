# Engine levels: measured against each other (A36)

Building host: 4 cores, Node arena CLI (`docs/evidence/S7i/levels/run.sh`), the app's engine code and network, colours swapped over the opening suite (`fixtures/openings.json`). max runs on 3 threads here (one fewer than the cores).

| Match | Games | Score (first player) | Won / drawn / lost | Rating difference | First player's median time per move |
|---|---|---|---|---|---|
| max vs strong | 16 | 14 | 12 / 4 / 0 | about +340 (95% range: +160 or more) | 1.56 s |
| strong vs medium | 8 | 8 | 8 / 0 / 0 | not bounded (no points dropped) | 0.63 s |
| medium vs easy | 8 | 8 | 8 / 0 / 0 | not bounded (no points dropped) | 0.04 s |
| easy vs ladder L3 | 8 | 6.5 | 6 / 1 / 1 | about +255 | 0.003 s |

- easy, medium and strong use a fixed number of positions per move (1,000, 20,000, 300,000), so these games repeat exactly. max thinks for about 2 seconds a move on several threads, so its games do not.
- The ranges are rough: 8 to 16 games per match. The ladder is ordered, but the gaps are not measured precisely.
- No phone was measured. On a slower device every level is slower, and max plays weaker in its 2 seconds.
- Game records: `*.json` (every move, with its reason and time); logs: `*.log`.
