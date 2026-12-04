# S0b — how the small chat models read a chess prompt (probe, building host)

Dev probe `tools/probe_prompt.ts`: real pinned GGUF weights through wllama in headless Chromium, CPU, temperature 0 on the first try. Each variant answers the **same fixed positions**. Raw numbers: [eval/prompt_variants_mid.json](eval/prompt_variants_mid.json) (40 middlegame positions from L1-vs-L0 games after the opening suite) and [eval/prompt_variants_mate1.json](eval/prompt_variants_mate1.json) (the 20 mate-in-1 fixtures, `fixtures/positions/mates.json`).

## Variants

| Variant | Prompt | Retries |
|---|---|---|
| v1 | S0 profile: FEN, board, history, legal list, then "Your move" | temperature 0 (repeats itself) |
| v1t | v1 | resample at temperature 0.8, fixed seed per attempt |
| v2t | board, FEN, history; **legal list last**, "answer with exactly one of these"; retry message asks for a different move from the list | 0.8 |
| v3t | v2 with the legal moves grouped by piece | 0.8 |
| v4t | v2 plus an explanation of SAN marks (# checkmate, + check, x capture) | 0.8 |

## Qwen3-0.6B, 40 middlegame positions

| Variant | Legal on first try | Legal after ≤ 2 retries | Captures chosen |
|---|---|---|---|
| v1 | 92.5% | 92.5% | 2 |
| v1t | 92.5% | 97.5% | 3 |
| **v2t** | **97.5%** | **97.5%** | 3 |
| v3t | 60.0% | 72.5% | 1 |

Resampling retries recover most rejected replies (v1 → v1t). Putting the choice last helps on the first try (v2t), grouping hurts (v3t). Profile **v2** = v2t; it ships.

## 20 mate-in-1 positions (a random legal move mates about 5% of the time)

| Model | v2t mates found | v4t mates found | v2t legal first try |
|---|---|---|---|
| Qwen3-0.6B | 0 / 20 | 0 / 20 | 100% |
| Qwen2.5-0.5B | 1 / 20 | 1 / 20 | 100% |
| SmolLM2-360M | 1 / 20 | 1 / 20 | 45% (mostly several moves in one reply) |
| Gemma3-1B | 0 / 20 | 0 / 20 | 95% |

Even when the mating move is in the list and the prompt says "a move ending in # is checkmate, always play it", the general chat models at ≤ 1B choose at chance. They copy a legal move but do not evaluate it. So v4's hints were dropped. This is why S0b also measured a chess-trained SLM (below and in [model_selection.md](model_selection.md)).

## Qwen3 thinking mode

Qwen3 can reason before it answers (`enable_thinking`). `tools/probe_prompt.ts --set mid --limit 3 --variants v4think` measured it on the first 3 middlegame positions, allowing 1,024 tokens per reply and up to 3 attempts per position ([eval/prompt_variants_think.json](eval/prompt_variants_think.json)).

- All **9 / 9** attempts were still inside `<think>` when they reached the 1,024-token limit, so no move came out (0 / 3 positions with a legal move).
- It took **905 s per position** on this host's CPU, about 5 minutes per attempt.

A move that takes 15 minutes and still doesn't come is not playable in a browser. Thinking mode was not pursued, and the chat profiles keep `enable_thinking: false`.

## Chess-token protocol layout (LFM2.5-230M-Chess)

`tools/probe_lfm.ts` rebuilds the model's 80-token position prompt from its card and added-token vocabulary, and checks the layout by measurement. With the squares in FEN order (a8 → h1), the model's **unmasked** greedy move was legal in **30 / 30** positions (97% of its top-20 probability on legal moves). With the reverse order (a1 → h8) it was legal in 0 / 30. The demo Space for that model is GPL-3.0. None of its code was used; the encoder in `src/players/chess-tokens.ts` was written from the card and the vocabulary.
