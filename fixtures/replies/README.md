# Model reply fixtures (A03)

`replies.json` holds hand-written and templated replies. Each case has the position (`fen`), the raw `reply` and the `expect`ed parse result. Every expected value is computed by the independent oracle in `tools/gen_fixtures.py` (python-chess, host-only), never by the product's parser.

## The reply contract (prompt profile v1)

A reply must contain exactly one move for the side to move, in SAN or UCI, plus an optional short reason.

- **Labelled move wins.** `Move: Nf3` (any case, optional markdown), or JSON `{"move": "Nf3", "reason": "..."}`.
- **Otherwise** the move part is the text before the first reason marker: a newline, ` because`, ` - `, ` — ` or `Reason`. If the move part has no move token, the whole reply is searched.
- **Tokens.** Castling `O-O`/`O-O-O`/`0-0`/`0-0-0`, UCI (`g1f3`, `g1-f3`, `e7e8q`, case-insensitive), SAN with an uppercase piece letter (`Nf3`, `Nbd2`, `exd5`, `e8=Q`, `e8Q`). Move numbers (`12.`, `12...`), check and annotation marks (`+ # ! ?`) and `e.p.` are ignored. A capture written without `x` is accepted when it names exactly one legal move.
- **Exactly one distinct legal move** among the tokens is a move. Tokens that name no legal move (e.g. a square mentioned in the reason) are ignored when one legal move is present.
- **Errors** (sent back to the model on a retry): `empty` (blank reply), `no_move` (no move token), `multiple_moves` (two or more distinct legal moves), `wrong_side` (legal only for the opponent), `ambiguous` (piece + square that two pieces can reach), `illegal` (anything else).
- Recorded real-model replies may be added here for the parser only. They never stand in for model evidence (AGENTS.md "Real components").
