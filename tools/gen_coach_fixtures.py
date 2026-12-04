#!/usr/bin/env python3
"""Generate pawnstorm's coach fixtures (fixtures/coach/) from an independent oracle.

python-chess (GPL-3) is used ONLY here, on the building host, to compute the board facts and
the gold claims that the product's own facts code and hint verifier (src/coach/) are tested
against, so the coach is never checked against itself. Installed in the gitignored
.cache/pyenv by `bash scripts/setup.sh --fixtures`; never bundled or imported by the product.

  .cache/pyenv/bin/python tools/gen_coach_fixtures.py          # rewrites fixtures/coach/
  .cache/pyenv/bin/python tools/gen_coach_fixtures.py --check  # exit 1 if they differ

Definitions (shared with src/coach/facts.ts, documented in fixtures/coach/README.md):
- attackers of a piece: enemy pieces that attack its square (direct attacks; pins ignored)
- defenders: own pieces that attack its square
- hanging: not a king, attacked, and either undefended or attacked by a cheaper piece
- values: pawn 1, knight 3, bishop 3, rook 5, queen 9
"""
from __future__ import annotations

import json
import pathlib
import random
import sys

import chess

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT = ROOT / "fixtures" / "coach"
SEED = 20261204
VALUES = {chess.PAWN: 1, chess.KNIGHT: 3, chess.BISHOP: 3, chess.ROOK: 5, chess.QUEEN: 9, chess.KING: 0}
NAMES = {chess.PAWN: "pawn", chess.KNIGHT: "knight", chess.BISHOP: "bishop", chess.ROOK: "rook", chess.QUEEN: "queen", chess.KING: "king"}
SIDE = {chess.WHITE: "White", chess.BLACK: "Black"}


def sq(s: int) -> str:
    return chess.square_name(s)


def piece_facts(b: chess.Board) -> list[dict]:
    out = []
    for s, p in sorted(b.piece_map().items()):
        att = sorted(sq(a) for a in b.attackers(not p.color, s))
        dfn = sorted(sq(a) for a in b.attackers(p.color, s))
        hanging = False
        if p.piece_type != chess.KING and att:
            cheapest = min(VALUES[b.piece_type_at(a)] if b.piece_type_at(a) != chess.KING else 100 for a in b.attackers(not p.color, s))
            hanging = not dfn or cheapest < VALUES[p.piece_type]
        out.append({"square": sq(s), "piece": p.symbol().upper(), "color": "w" if p.color else "b", "attackers": att, "defenders": dfn, "hanging": hanging})
    return out


def facts(b: chess.Board, last: chess.Move | None, before: chess.Board | None) -> dict:
    legal = list(b.legal_moves)
    checks, captures, mates = [], [], []
    for m in legal:
        san = b.san(m)
        if b.is_capture(m):
            captures.append(san)
        b.push(m)
        if b.is_check():
            checks.append(san)
        if b.is_checkmate():
            mates.append(san)
        b.pop()
    mat = {"w": 0, "b": 0}
    for p in b.piece_map().values():
        mat["w" if p.color else "b"] += VALUES[p.piece_type]
    f = {
        "turn": "w" if b.turn else "b",
        "in_check": b.is_check(),
        "checks": sorted(checks), "captures": sorted(captures), "mates": sorted(mates),
        "material": mat, "pieces": piece_facts(b), "last_move": None,
    }
    if last is not None and before is not None:
        moved_to = last.to_square
        threats = sorted(sq(t) for t in b.attacks(moved_to) if b.piece_at(t) is not None and b.piece_at(t).color == b.turn)
        f["last_move"] = {"uci": last.uci(), "san": before.san(last), "threats": threats}
    return f


def owner(color: chess.Color, you: chess.Color) -> str:
    return "Your" if color == you else f"{SIDE[color]}'s"


def true_hints(b: chess.Board, f: dict, rng: random.Random) -> list[dict]:
    """Hints whose every square, piece, move and claim is true (several phrasings)."""
    you = b.turn
    hints: list[dict] = []
    pieces = {p["square"]: p for p in f["pieces"]}
    mine = [p for p in f["pieces"] if (p["color"] == "w") == you and p["piece"] != "K"]
    theirs = [p for p in f["pieces"] if (p["color"] == "w") != you and p["piece"] != "K"]
    name = lambda p: NAMES[chess.Piece.from_symbol(p["piece"]).piece_type]  # noqa: E731
    # level 1: what to look at (no move)
    if f["in_check"]:
        hints.append({"level": 1, "text": "You are in check."})
    if f["checks"]:
        hints.append({"level": 1, "text": rng.choice(["Look for a check.", "There is a check available."])})
    for p in mine:
        if p["hanging"]:
            hints.append({"level": 1, "text": rng.choice([f"Your {name(p)} on {p['square']} is hanging.", f"Your {name(p)} on {p['square']} is in danger."])})
            break
    for p in theirs:
        if p["hanging"]:
            col = chess.WHITE if p["color"] == "w" else chess.BLACK
            if not p["defenders"]:
                hints.append({"level": 1, "text": f"{owner(col, you)} {name(p)} on {p['square']} is not defended."})
            else:
                hints.append({"level": 1, "text": f"{owner(col, you)} {name(p)} on {p['square']} is hanging."})
            break
    for p in mine:
        if p["attackers"] and not p["hanging"] and p["defenders"]:
            hints.append({"level": 1, "text": f"Your {name(p)} on {p['square']} is attacked, but it is defended."})
            break
    # level 2: which piece (no move)
    legal = list(b.legal_moves)
    caps = [m for m in legal if b.is_capture(m) and not b.is_en_passant(m)]
    if caps:
        m = rng.choice(caps)
        p = pieces[sq(m.from_square)]
        hints.append({"level": 2, "text": f"Think about your {name(p)} on {p['square']}. It can capture on {sq(m.to_square)}."})
    elif legal:
        m = rng.choice(legal)
        p = pieces[sq(m.from_square)]
        hints.append({"level": 2, "text": f"Look at your {name(p)} on {p['square']}."})
    # level 3: the move and why
    if f["mates"]:
        san = f["mates"][0]
        hints.append({"level": 3, "move": san, "text": f"{san} is checkmate."})
    if caps:
        m = rng.choice(caps)
        san = b.san(m)
        victim = pieces[sq(m.to_square)]
        col = chess.WHITE if victim["color"] == "w" else chess.BLACK
        hints.append({"level": 3, "move": san, "text": f"Play {san}. It captures {owner(col, you)} {name(victim)} on {sq(m.to_square)}."})
    nonmate_checks = [c for c in f["checks"] if c not in f["mates"]]
    if nonmate_checks:
        san = rng.choice(nonmate_checks)
        hints.append({"level": 3, "move": san, "text": f"{san} gives check."})
    if legal:
        m = rng.choice(legal)
        san = b.san(m)
        hints.append({"level": 3, "move": san, "text": f"Try {san}."})
    defended = [p for p in mine if p["defenders"]]
    if defended and legal:
        p = rng.choice(defended)
        d = pieces[p["defenders"][0]]
        m = rng.choice(legal)
        san = b.san(m)
        hints.append({"level": 3, "move": san, "text": f"Play {san}. Your {name(p)} on {p['square']} is defended by your {name(d)} on {d['square']}."})
    return hints


def false_hints(pid: str, b: chess.Board, f: dict, rng: random.Random) -> list[dict]:
    """Hints with exactly one false claim, and the kind of falsehood (checked by the oracle)."""
    you = b.turn
    out: list[dict] = []
    legal = list(b.legal_moves)
    occupied = {p["square"]: p for p in f["pieces"]}
    mine = [p for p in f["pieces"] if (p["color"] == "w") == you and p["piece"] != "K"]
    name = lambda sym: NAMES[chess.Piece.from_symbol(sym).piece_type]  # noqa: E731
    empty = [chess.square_name(s) for s in chess.SQUARES if chess.square_name(s) not in occupied]
    # wrong square: a real piece type placed on an empty square
    if mine and empty:
        p = rng.choice(mine)
        s = rng.choice(empty)
        out.append({"kind": "wrong_square", "level": 1, "text": f"Your {name(p['piece'])} on {s} is hanging."})
    # wrong piece: a real square, the wrong piece type
    if mine:
        p = rng.choice(mine)
        wrong = rng.choice([t for t in "NBRQ" if t != p["piece"]])
        out.append({"kind": "wrong_piece", "level": 2, "text": f"Think about your {name(wrong)} on {p['square']}."})
    # imaginary check: a legal non-checking move called check
    quiet = [m for m in legal if b.san(m) not in f["checks"]]
    if quiet:
        m = rng.choice(quiet)
        san = b.san(m)
        out.append({"kind": "imaginary_check", "level": 3, "move": san, "text": f"{san} gives check."})
    # imaginary capture: a non-capturing legal move said to capture on its (empty) target square
    noncap = [m for m in legal if not b.is_capture(m) and not m.promotion]
    if noncap:
        m = rng.choice(noncap)
        san = b.san(m)
        p = occupied[sq(m.from_square)]
        out.append({"kind": "imaginary_capture", "level": 3, "move": san, "text": f"Play {san}. Your {name(p['piece'])} captures on {sq(m.to_square)}."})
    # illegal move suggested
    pseudo = [m for m in b.pseudo_legal_moves if m not in b.legal_moves]
    if pseudo:
        m = rng.choice(pseudo)
        p = occupied[sq(m.from_square)]
        bad = (p["piece"] if p["piece"] != "P" else "") + sq(m.to_square)
        out.append({"kind": "illegal_move", "level": 3, "move": bad, "text": f"Play {bad}."})
    else:
        for p in mine:
            if p["piece"] == "P":
                continue
            frm = chess.parse_square(p["square"])
            for t in chess.SQUARES:
                mv = chess.Move(frm, t)
                if t != frm and mv not in b.legal_moves and b.piece_at(t) is None:
                    bad = p["piece"] + sq(t)
                    if not any(b.san(x).rstrip("+#") == bad for x in legal):
                        out.append({"kind": "illegal_move", "level": 3, "move": bad, "text": f"Play {bad}."})
                        break
            else:
                continue
            break
    # false hanging: a defended, unattacked piece called undefended
    safe = [p for p in mine if p["defenders"] and not p["attackers"]]
    if safe:
        p = rng.choice(safe)
        out.append({"kind": "false_undefended", "level": 1, "text": f"Your {name(p['piece'])} on {p['square']} is not defended."})
    # false attack: an unattacked piece called attacked
    unatt = [p for p in mine if not p["attackers"]]
    if unatt:
        p = rng.choice(unatt)
        out.append({"kind": "false_attacked", "level": 1, "text": f"Your {name(p['piece'])} on {p['square']} is under attack."})
    # level leak: a level-1 hint that names the move
    if legal:
        m = rng.choice(legal)
        san = b.san(m)
        if any(c.isupper() for c in san[:1]) or "x" in san:
            out.append({"kind": "level_leak", "level": 1, "text": f"Look at {san}."})
    # false mate: a check that is not mate called checkmate
    nm = [c for c in f["checks"] if c not in f["mates"]]
    if nm:
        san = rng.choice(nm)
        out.append({"kind": "false_mate", "level": 3, "move": san, "text": f"{san} is checkmate."})
    for i, h in enumerate(out):
        h["id"] = f"{pid}-false-{i}"
        h["position_id"] = pid
    return out


def random_game(rng: random.Random) -> tuple[chess.Board, chess.Move | None, chess.Board | None]:
    b = chess.Board()
    plies = rng.randint(8, 70)
    last = before = None
    for _ in range(plies):
        if b.is_game_over():
            break
        moves = list(b.legal_moves)
        caps = [m for m in moves if b.is_capture(m)]
        m = rng.choice(caps) if caps and rng.random() < 0.4 else rng.choice(moves)
        before = b.copy(stack=False)
        last = m
        b.push(m)
    return chess.Board(b.fen()), last, before


CRAFTED = [
    # a mate in one, a hanging queen, a fork, a pin, a back-rank, in check
    ("mate-scholar", "r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR w KQkq - 4 4", "b8c6"),
    ("hanging-queen", "rnb1kbnr/pppp1ppp/8/4p3/4P2q/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3", "d8h4"),
    ("knight-fork", "r3k3/8/8/3N4/8/8/8/4K3 w q - 0 1", None),
    ("back-rank", "6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1", None),
    ("in-check", "rnb1kbnr/pppp1ppp/8/4p3/5P1q/8/PPPPP1PP/RNBQKBNR w KQkq - 1 3", "d8h4"),
    ("pinned-knight", "r1bqk1nr/pppp1ppp/2n5/4p3/1b2P3/2NP4/PPP2PPP/R1BQKBNR w KQkq - 1 4", "f8b4"),
]


def entry(pid: str, b: chess.Board, last: chess.Move | None, before: chess.Board | None, rng: random.Random) -> dict:
    f = facts(b, last, before)
    return {"id": pid, "fen": b.fen(), "last_move": f["last_move"], "facts": f, "true_hints": true_hints(b, f, rng)}


def main(argv: list[str]) -> int:
    check = "--check" in argv
    rng = random.Random(SEED)
    positions, falses = [], []
    for pid, fen, last_uci in CRAFTED:
        b = chess.Board(fen)
        last = before = None
        if last_uci:
            # rebuild the position before the last move so its SAN is known
            last = chess.Move.from_uci(last_uci)
            before = None
            # the crafted FENs are the positions after last_uci; recover `before` by un-moving
            tmp = chess.Board(fen)
            piece = tmp.piece_at(last.to_square)
            tmp.remove_piece_at(last.to_square)
            tmp.set_piece_at(last.from_square, piece)
            tmp.turn = not tmp.turn
            before = tmp
        positions.append(entry(pid, b, last, before, rng))
    g = 0
    while len(positions) < 112:
        b, last, before = random_game(rng)
        if b.is_game_over():
            continue
        g += 1
        positions.append(entry(f"game-{g:03d}", b, last, before, rng))
    for p in positions:
        falses += false_hints(p["id"], chess.Board(p["fen"]), p["facts"], rng)
    meta = {"generator": "tools/gen_coach_fixtures.py", "oracle": f"python-chess {chess.__version__} (host-only, GPL-3, never bundled)", "seed": SEED, "spec": "fixtures/coach/README.md"}
    files = {
        OUT / "positions.json": {"meta": meta, "positions": positions},
        OUT / "false_hints.json": {"meta": meta, "hints": falses},
    }
    ok = True
    for path, data in files.items():
        text = json.dumps(data, indent=1, ensure_ascii=False) + "\n"
        if check:
            ok = ok and path.exists() and path.read_text(encoding="utf-8") == text
        else:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text, encoding="utf-8")
    kinds: dict[str, int] = {}
    for h in falses:
        kinds[h["kind"]] = kinds.get(h["kind"], 0) + 1
    print(f"positions={len(positions)} true_hints={sum(len(p['true_hints']) for p in positions)} false_hints={len(falses)} {kinds}")
    if check and not ok:
        print("coach fixtures differ from the generator output")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
