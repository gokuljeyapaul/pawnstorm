#!/usr/bin/env python3
"""Generate pawnstorm's rules, reply, mate and opening fixtures from an independent oracle.

python-chess (GPL-3) is used here ONLY as a host-side oracle that computes the expected
values the product's own rules wrapper (chess.js) is tested against, so the product is
never checked against itself. It is installed in the gitignored .cache/pyenv by
`bash scripts/setup.sh --fixtures`, never bundled, and never imported by the product.
The generated JSON is plain data (facts about chess positions).

  .cache/pyenv/bin/python tools/gen_fixtures.py         # rewrites fixtures/
  .cache/pyenv/bin/python tools/gen_fixtures.py --check # exit 1 if fixtures/ differ
"""
from __future__ import annotations

import json
import pathlib
import random
import sys

import chess

ROOT = pathlib.Path(__file__).resolve().parents[1]
FIX = ROOT / "fixtures"
SEED = 20261203


def outcome(board: chess.Board) -> dict:
    """Expected outcome with pawnstorm's precedence: mate > stalemate > insufficient > threefold > fifty."""
    if board.is_checkmate():
        return {"over": True, "result": "0-1" if board.turn == chess.WHITE else "1-0", "termination": "checkmate"}
    if board.is_stalemate():
        return {"over": True, "result": "1/2-1/2", "termination": "stalemate"}
    if insufficient(board):
        return {"over": True, "result": "1/2-1/2", "termination": "insufficient_material"}
    if board.is_repetition(3):
        return {"over": True, "result": "1/2-1/2", "termination": "threefold_repetition"}
    if board.halfmove_clock >= 100:
        return {"over": True, "result": "1/2-1/2", "termination": "fifty_move_rule"}
    return {"over": False, "result": "*", "termination": "none"}


def insufficient(board: chess.Board) -> bool:
    """Dead-draw material as chess.js defines it: K v K, K+minor v K, KB v KB with all bishops on one colour."""
    pieces = board.piece_map()
    non_kings = [p for p in pieces.values() if p.piece_type != chess.KING]
    if not non_kings:
        return True
    if len(non_kings) == 1 and non_kings[0].piece_type in (chess.BISHOP, chess.KNIGHT):
        return True
    if all(p.piece_type == chess.BISHOP for p in non_kings):
        colours = {(chess.square_file(s) + chess.square_rank(s)) % 2 for s, p in pieces.items() if p.piece_type == chess.BISHOP}
        return len(colours) == 1
    return False


def pos_entry(pid: str, tags: list[str], board: chess.Board, moves: list[str] | None = None, start: str | None = None) -> dict:
    e = {"id": pid, "tags": tags}
    if moves:
        e["start_fen"] = start or chess.STARTING_FEN
        e["moves"] = moves
    e["fen"] = board.fen()
    e["legal_uci"] = sorted(m.uci() for m in board.legal_moves)
    e["legal_san"] = sorted(board.san(m) for m in board.legal_moves)
    e["outcome"] = outcome(board)
    e["greedy_best_uci"] = greedy_best(board)
    return e


VALUES = {chess.PAWN: 1, chess.KNIGHT: 3, chess.BISHOP: 3, chess.ROOK: 5, chess.QUEEN: 9, chess.KING: 0}


def immediate_gain(board: chess.Board, m: chess.Move) -> int:
    gain = 0
    if board.is_en_passant(m):
        gain += 1
    elif board.piece_at(m.to_square) is not None:
        gain += VALUES[board.piece_type_at(m.to_square)]
    if m.promotion:
        gain += VALUES[m.promotion] - 1
    return gain


def greedy_best(board: chess.Board) -> list[str]:
    """L1 oracle: every move with the best immediate material gain (captures + promotion)."""
    moves = list(board.legal_moves)
    if not moves:
        return []
    best = max(immediate_gain(board, m) for m in moves)
    return sorted(m.uci() for m in moves if immediate_gain(board, m) == best)


CRAFTED = [
    # castling rights, every case
    ("castle-all", ["castling"], "r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1"),
    ("castle-all-black", ["castling"], "r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R b KQkq - 0 1"),
    ("castle-K-only", ["castling"], "r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w K - 0 1"),
    ("castle-Q-only", ["castling"], "r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w Q - 0 1"),
    ("castle-none", ["castling"], "r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w - - 0 1"),
    ("castle-kq-black", ["castling"], "r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R b kq - 0 1"),
    ("castle-through-check", ["castling"], "r3k2r/8/8/8/8/5r2/8/R3K2R w KQkq - 0 1"),
    ("castle-in-check", ["castling", "check"], "r3k2r/8/8/8/8/8/4r3/R3K2R w KQkq - 0 1"),
    ("castle-into-check", ["castling"], "r3k2r/8/8/8/8/6r1/8/R3K2R w KQkq - 0 1"),
    ("castle-blocked-b1", ["castling"], "r3k2r/8/8/8/8/8/8/RN2K2R w KQkq - 0 1"),
    ("castle-b1-attacked-ok", ["castling"], "r3k2r/8/8/8/8/8/1r6/R3K2R w KQkq - 0 1"),
    ("castle-rook-attacked-ok", ["castling"], "r3k2r/8/8/8/8/8/7r/R3K2R w KQkq - 0 1"),
    # en passant
    ("ep-available", ["en_passant"], "rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3"),
    ("ep-black", ["en_passant"], "rnbqkbnr/pppp1ppp/8/8/3Pp3/8/PPP1PPPP/RNBQKBNR b KQkq d3 0 2"),
    ("ep-pinned-illegal", ["en_passant"], "8/8/8/K2pP2r/8/8/8/7k w - d6 0 1"),
    ("ep-gives-check-evasion", ["en_passant", "check"], "8/8/8/2k5/3Pp3/8/8/4K3 b - d3 0 1"),
    # promotion incl. under-promotion and capture-promotion
    ("promo-simple", ["promotion"], "8/4P3/8/8/8/8/k7/4K3 w - - 0 1"),
    ("promo-capture", ["promotion"], "3r4/4P3/8/8/8/8/k7/4K3 w - - 0 1"),
    ("promo-black", ["promotion"], "4k3/8/8/8/8/8/p7/4K3 b - - 0 1"),
    ("promo-knight-mate", ["promotion", "underpromotion"], "5bnr/4P1pk/7p/8/8/8/8/4K3 w - - 0 1"),
    # check, checkmate, stalemate
    ("check-evasions", ["check"], "4k3/8/8/8/8/8/4q3/4K3 w - - 0 1"),
    ("double-check", ["check"], "4k3/8/8/8/1b6/8/4r3/4K3 w - - 0 1"),
    ("mate-fools", ["checkmate"], "rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3"),
    ("mate-back-rank", ["checkmate"], "3R2k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1"),
    ("mate-smothered", ["checkmate"], "6rk/5Npp/8/8/8/8/8/6K1 b - - 0 1"),
    ("mate-white-mated", ["checkmate"], "8/8/8/8/8/5k2/6q1/7K w - - 0 1"),
    ("stalemate-k-q", ["stalemate"], "7k/5Q2/6K1/8/8/8/8/8 b - - 0 1"),
    ("stalemate-pawn", ["stalemate"], "8/8/8/8/8/2k5/2p5/2K5 w - - 0 1"),
    ("stalemate-white", ["stalemate"], "8/8/8/8/8/1q6/2k5/K7 w - - 0 1"),
    # insufficient material
    ("insufficient-kk", ["insufficient"], "8/8/8/4k3/8/8/8/4K3 w - - 0 1"),
    ("insufficient-kbk", ["insufficient"], "8/8/8/4k3/8/8/8/2B1K3 w - - 0 1"),
    ("insufficient-knk", ["insufficient"], "8/8/8/4k3/8/8/8/1N2K3 b - - 0 1"),
    ("insufficient-kbkb-same", ["insufficient"], "8/8/8/4k3/8/2b5/8/2B1K3 w - - 0 1"),
    ("sufficient-kbkb-opposite", ["insufficient"], "8/8/8/4k3/8/3b4/8/2B1K3 w - - 0 1"),
    ("sufficient-knnk", ["insufficient"], "8/8/8/4k3/8/8/8/1NN1K3 w - - 0 1"),
    ("sufficient-kpk", ["insufficient"], "8/8/8/4k3/8/8/4P3/4K3 w - - 0 1"),
    # fifty-move rule
    ("fifty-100", ["fifty_move"], "8/8/8/4k3/8/8/4R3/4K3 w - - 100 120"),
    ("fifty-99", ["fifty_move"], "8/8/8/4k3/8/8/4R3/4K3 w - - 99 120"),
    ("fifty-mate-wins", ["fifty_move", "checkmate"], "7k/7Q/6K1/8/8/8/8/8 b - - 100 120"),
]

REPETITIONS = [
    ("rep-knights", ["repetition"], ["Nf3", "Nf6", "Ng1", "Ng8", "Nf3", "Nf6", "Ng1", "Ng8"]),
    ("rep-twice-not-yet", ["repetition"], ["Nf3", "Nf6", "Ng1", "Ng8", "Nf3", "Nf6", "Ng1"]),
    ("rep-kings", ["repetition"], ["e4", "e5", "Ke2", "Ke7", "Ke1", "Ke8", "Ke2", "Ke7", "Ke1", "Ke8"]),
]

PERFT = [
    {"id": "perft-start", "fen": chess.STARTING_FEN, "counts": {"1": 20, "2": 400, "3": 8902, "4": 197281}},
    {"id": "perft-kiwipete", "fen": "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1", "counts": {"1": 48, "2": 2039, "3": 97862}},
    {"id": "perft-pos3", "fen": "8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1", "counts": {"1": 14, "2": 191, "3": 2812, "4": 43238}},
    {"id": "perft-pos4", "fen": "r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1", "counts": {"1": 6, "2": 264, "3": 9467}},
    {"id": "perft-pos5", "fen": "rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8", "counts": {"1": 44, "2": 1486, "3": 62379}},
    {"id": "perft-pos6", "fen": "r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10", "counts": {"1": 46, "2": 2079, "3": 89890}},
]


def perft(board: chess.Board, depth: int) -> int:
    if depth == 0:
        return 1
    n = 0
    for m in board.legal_moves:
        board.push(m)
        n += perft(board, depth - 1)
        board.pop()
    return n


def random_positions(rng: random.Random, count: int) -> list[dict]:
    out = []
    g = 0
    while len(out) < count:
        b = chess.Board()
        plies = rng.randint(6, 80)
        for _ in range(plies):
            if b.is_game_over():
                break
            moves = list(b.legal_moves)
            caps = [m for m in moves if b.is_capture(m)]
            b.push(rng.choice(caps) if caps and rng.random() < 0.5 else rng.choice(moves))
        g += 1
        fen_board = chess.Board(b.fen())  # positions are tested from FEN alone (no history)
        out.append(pos_entry(f"random-{g:03d}", ["random"], fen_board))
    return out


def mate_in_1(board: chess.Board) -> list[str]:
    res = []
    for m in board.legal_moves:
        board.push(m)
        if board.is_checkmate():
            res.append(m.uci())
        board.pop()
    return res


def forced_mate_in_2(board: chess.Board) -> list[str]:
    """Moves after which every reply allows mate in 1 (and there is no mate in 1)."""
    if mate_in_1(board):
        return []
    res = []
    for m in board.legal_moves:
        board.push(m)
        replies = list(board.legal_moves)
        ok = bool(replies) and all(_has_m1(board, r) for r in replies)
        board.pop()
        if ok:
            res.append(m.uci())
    return res


def _has_m1(board: chess.Board, r: chess.Move) -> bool:
    board.push(r)
    ok = bool(mate_in_1(board))
    board.pop()
    return ok


def mate_fixtures(rng: random.Random) -> list[dict]:
    m1, m2 = [], []
    tries = 0
    while (len(m1) < 20 or len(m2) < 12) and tries < 20000:
        tries += 1
        b = chess.Board()
        for _ in range(rng.randint(20, 120)):
            if b.is_game_over():
                break
            moves = list(b.legal_moves)
            caps = [m for m in moves if b.is_capture(m)]
            b.push(rng.choice(caps) if caps and rng.random() < 0.7 else rng.choice(moves))
        if b.is_game_over():
            continue
        fb = chess.Board(b.fen())
        if len(m1) < 20:
            s = mate_in_1(fb)
            if s:
                m1.append({"id": f"m1-{len(m1)+1:02d}", "fen": fb.fen(), "mate_in": 1, "solutions_uci": sorted(s)})
                continue
        if len(m2) < 12 and len(list(fb.legal_moves)) <= 30 and len(fb.piece_map()) <= 14:
            s = forced_mate_in_2(fb)
            if s:
                m2.append({"id": f"m2-{len(m2)+1:02d}", "fen": fb.fen(), "mate_in": 2, "solutions_uci": sorted(s)})
    return m1 + m2


OPENINGS = [
    ("Ruy Lopez", "e4 e5 Nf3 Nc6 Bb5 a6"), ("Italian Game", "e4 e5 Nf3 Nc6 Bc4 Bc5"),
    ("Two Knights", "e4 e5 Nf3 Nc6 Bc4 Nf6"), ("Scotch", "e4 e5 Nf3 Nc6 d4 exd4"),
    ("Four Knights", "e4 e5 Nf3 Nc6 Nc3 Nf6"), ("Petrov", "e4 e5 Nf3 Nf6 Nxe5 d6"),
    ("Philidor", "e4 e5 Nf3 d6 d4 Nf6"), ("Vienna", "e4 e5 Nc3 Nf6 f4 d5"),
    ("King's Gambit Accepted", "e4 e5 f4 exf4 Nf3 g5"), ("Bishop's Opening", "e4 e5 Bc4 Nf6 d3 c6"),
    ("Sicilian Najdorf", "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6"), ("Sicilian Dragon", "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6"),
    ("Sicilian Taimanov", "e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nc6"), ("Sicilian Alapin", "e4 c5 c3 Nf6 e5 Nd5"),
    ("Closed Sicilian", "e4 c5 Nc3 Nc6 g3 g6"), ("Sicilian Kan", "e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6"),
    ("French Winawer", "e4 e6 d4 d5 Nc3 Bb4"), ("French Tarrasch", "e4 e6 d4 d5 Nd2 Nf6"),
    ("French Advance", "e4 e6 d4 d5 e5 c5"), ("Caro-Kann Classical", "e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5"),
    ("Caro-Kann Advance", "e4 c6 d4 d5 e5 Bf5"), ("Pirc", "e4 d6 d4 Nf6 Nc3 g6"),
    ("Modern", "e4 g6 d4 Bg7 Nc3 d6"), ("Scandinavian", "e4 d5 exd5 Qxd5 Nc3 Qa5"),
    ("Alekhine", "e4 Nf6 e5 Nd5 d4 d6"), ("Queen's Gambit Declined", "d4 d5 c4 e6 Nc3 Nf6"),
    ("Queen's Gambit Accepted", "d4 d5 c4 dxc4 Nf3 Nf6"), ("Slav", "d4 d5 c4 c6 Nf3 Nf6"),
    ("Semi-Slav", "d4 d5 c4 c6 Nf3 Nf6 Nc3 e6"), ("Tarrasch Defence", "d4 d5 c4 e6 Nc3 c5"),
    ("King's Indian", "d4 Nf6 c4 g6 Nc3 Bg7 e4 d6"), ("Grunfeld", "d4 Nf6 c4 g6 Nc3 d5"),
    ("Nimzo-Indian", "d4 Nf6 c4 e6 Nc3 Bb4"), ("Queen's Indian", "d4 Nf6 c4 e6 Nf3 b6"),
    ("Bogo-Indian", "d4 Nf6 c4 e6 Nf3 Bb4+"), ("Catalan", "d4 Nf6 c4 e6 g3 d5"),
    ("Benoni", "d4 Nf6 c4 c5 d5 e6"), ("Benko Gambit", "d4 Nf6 c4 c5 d5 b5"),
    ("Dutch Leningrad", "d4 f5 g3 Nf6 Bg2 g6"), ("Dutch Stonewall", "d4 f5 c4 Nf6 g3 e6"),
    ("London System", "d4 d5 Bf4 Nf6 e3 c5"), ("Trompowsky", "d4 Nf6 Bg5 e6 e4 h6"),
    ("Colle", "d4 d5 Nf3 Nf6 e3 e6"), ("English Symmetrical", "c4 c5 Nc3 Nc6 g3 g6"),
    ("English Reversed Sicilian", "c4 e5 Nc3 Nf6 g3 d5"), ("Reti", "Nf3 d5 c4 e6 g3 Nf6"),
    ("King's Indian Attack", "Nf3 d5 g3 Nf6 Bg2 c6"), ("Bird", "f4 d5 Nf3 Nf6 e3 g6"),
    ("Larsen", "b3 e5 Bb2 Nc6 e3 d5"), ("Ponziani", "e4 e5 Nf3 Nc6 c3 Nf6"),
    ("Center Game", "e4 e5 d4 exd4 Qxd4 Nc6"), ("Owen", "e4 b6 d4 Bb7 Bd3 e6"),
]


def openings() -> list[dict]:
    res = []
    for i, (name, line) in enumerate(OPENINGS, 1):
        b = chess.Board()
        sans = line.split()
        for s in sans:
            b.push_san(s)  # raises on an illegal line
        res.append({"id": f"op-{i:02d}", "name": name, "moves": sans, "fen": b.fen()})
    return res


# ---------------------------------------------------------------- replies
SAN_PIECES = "KQRBN"


def flip_side(board: chess.Board) -> chess.Board | None:
    b = board.copy(stack=False)
    b.turn = not b.turn
    b.ep_square = None
    if not b.is_valid():
        return None
    return b


def plain_san(board: chess.Board, m: chess.Move) -> str:
    return board.san(m).rstrip("+#")


def reply_cases(rng: random.Random) -> list[dict]:
    cases: list[dict] = []
    positions = []
    while len(positions) < 24:
        b = chess.Board()
        for _ in range(rng.randint(4, 50)):
            if b.is_game_over():
                break
            b.push(rng.choice(list(b.legal_moves)))
        if not b.is_game_over() and len(list(b.legal_moves)) >= 4:
            positions.append(chess.Board(b.fen()))
    n = 0

    def add(board, text, expect, kind, reason_contains=None):
        nonlocal n
        n += 1
        c = {"id": f"r{n:03d}", "kind": kind, "fen": board.fen(), "reply": text, "expect": expect}
        if reason_contains:
            c["reason_contains"] = reason_contains
        cases.append(c)

    for b in positions:
        legal = list(b.legal_moves)
        pieces = [m for m in legal if b.piece_type_at(m.from_square) != chess.PAWN and not m.promotion]
        m = rng.choice(pieces or legal)
        san, uci = plain_san(b, m), m.uci()
        ok = {"ok": True, "san": b.san(m)}
        add(b, san, ok, "clean_san")
        add(b, uci, ok, "uci")
        add(b, uci.upper(), ok, "uci_upper")
        add(b, f"Move: {san}\nReason: it improves my position.", ok, "labelled", "improves my position")
        add(b, f"I will play {san} because it puts pressure on the centre.", ok, "san_with_chatter")
        add(b, json.dumps({"move": san, "reason": "keeps the king safe"}), ok, "json", "keeps the king safe")
        add(b, f"**{san}** - develops with tempo.", ok, "markdown")
        mvno = b.fullmove_number
        add(b, f"{mvno}{'.' if b.turn == chess.WHITE else '...'} {san}!", ok, "move_number_annotated")
        others = [x for x in legal if x != m]
        if others:
            o = rng.choice(others)
            add(b, f"{san} or {plain_san(b, o)}", {"ok": False, "error": "multiple_moves"}, "two_moves")
        # illegal for both sides, unambiguous syntax
        flipped = flip_side(b)
        legal_tokens = {plain_san(b, x) for x in legal}
        other_tokens = {plain_san(flipped, x) for x in flipped.legal_moves} if flipped else set()
        for _ in range(200):
            piece = rng.choice(SAN_PIECES)
            sq = chess.square_name(rng.randrange(64))
            tok = piece + sq
            if piece == "K" or not any(b.piece_type_at(x.from_square) == chess.Piece.from_symbol(piece).piece_type and x.to_square == chess.parse_square(sq) for x in legal):
                if tok not in legal_tokens and tok not in other_tokens and ("x" + tok[1:]) and not _matches_other(flipped, piece, sq) and not _matches_other(b, piece, sq):
                    add(b, tok, {"ok": False, "error": "illegal"}, "illegal")
                    break
        # wrong side: a move legal for the opponent only
        if flipped:
            opp = [x for x in flipped.legal_moves if flipped.piece_type_at(x.from_square) != chess.PAWN and plain_san(flipped, x) not in legal_tokens and x.uci() not in {y.uci() for y in legal}]
            opp = [x for x in opp if not _matches_other(b, chess.piece_symbol(flipped.piece_type_at(x.from_square)).upper(), chess.square_name(x.to_square))]
            if opp:
                x = rng.choice(opp)
                add(b, plain_san(flipped, x), {"ok": False, "error": "wrong_side"}, "wrong_side")

    blank = positions[0]
    for text in ["", "   ", "\n\n"]:
        add(blank, text, {"ok": False, "error": "empty"}, "empty")
    for text in [
        "As an AI language model, I cannot play chess. Please make your own move.",
        "Let me think about the position carefully before I decide.",
        "You should consider the safety of your king first.",
        "I resign.",
        "Your move!",
        "Good luck, have fun.",
    ]:
        for b in positions[:3]:
            add(b, text, {"ok": False, "error": "no_move"}, "instructions")

    # crafted special-move and ambiguity cases
    specials = [
        ("r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1", [("O-O", "O-O"), ("0-0", "O-O"), ("e1g1", "O-O"), ("O-O-O", "O-O-O"), ("0-0-0", "O-O-O"), ("Castle: O-O", None)]),
        ("8/4P3/8/8/8/8/k7/4K3 w - - 0 1", [("e8=Q", "e8=Q+"), ("e8Q", "e8=Q+"), ("e7e8q", "e8=Q+"), ("e8=N", "e8=N"), ("e7e8n", "e8=N"), ("e7-e8=R", None)]),
        ("rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3", [("exf6", "exf6"), ("e5f6", "exf6"), ("exf6 e.p.", "exf6")]),
        ("4k3/8/8/8/8/8/8/1N2KN2 w - - 0 1", [("Nd2", "ambiguous"), ("Nbd2", "Nbd2"), ("Nfd2", "Nfd2"), ("b1d2", "Nbd2")]),
        ("4k3/8/8/8/8/8/8/R3K2R w - - 0 1", [("Rd1", "Rd1"), ("Rf1", "Rf1"), ("Rg1", "Rg1")]),
        ("4k3/8/8/R7/8/8/8/R3K3 w - - 0 1", [("Ra3", "ambiguous"), ("R5a3", "R5a3"), ("R1a3", "R1a3"), ("a5a3", "R5a3")]),
        ("rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R b KQkq - 1 1", [("Nf6", "Nf6"), ("g8f6", "Nf6"), ("Nf3", "wrong_side_or_illegal")]),
    ]
    for fen, items in specials:
        b = chess.Board(fen)
        for text, exp in items:
            if exp == "ambiguous":
                pt = chess.Piece.from_symbol(text[0]).piece_type
                hits = [m for m in b.legal_moves if b.piece_type_at(m.from_square) == pt and chess.square_name(m.to_square) == text[-2:]]
                assert len(hits) >= 2, f"oracle: {text} is not ambiguous in {fen}"
                add(b, text, {"ok": False, "error": "ambiguous"}, "ambiguous")
            elif exp in ("ambiguous_or_illegal", "wrong_side_or_illegal"):
                continue  # deliberately not asserted: depends on interpretation
            elif exp is None:
                # labelled castle / long algebraic promotion: still exactly one move
                mv = "O-O" if "O-O" in text else "e8=R"
                add(b, text, {"ok": True, "san": b.san(b.parse_san(mv))}, "special_labelled")
            else:
                add(b, text, {"ok": True, "san": b.san(b.parse_san(exp.rstrip('+#')))}, "special")
    return cases


def _matches_other(board: chess.Board | None, piece: str, sq: str) -> bool:
    """True if `piece`+`sq` names a legal move (any disambiguation) in `board`."""
    if board is None:
        return False
    pt = chess.Piece.from_symbol(piece).piece_type
    to = chess.parse_square(sq)
    return any(board.piece_type_at(m.from_square) == pt and m.to_square == to for m in board.legal_moves)


def write(path: pathlib.Path, data, check: bool) -> bool:
    text = json.dumps(data, indent=1, ensure_ascii=False) + "\n"
    if check:
        return path.exists() and path.read_text(encoding="utf-8") == text
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
    return True


def main(argv: list[str]) -> int:
    check = "--check" in argv
    rng = random.Random(SEED)
    positions = []
    for pid, tags, fen in CRAFTED:
        positions.append(pos_entry(pid, tags, chess.Board(fen)))
    for pid, tags, moves in REPETITIONS:
        b = chess.Board()
        for s in moves:
            b.push_san(s)
        positions.append(pos_entry(pid, tags, b, moves))
    positions += random_positions(rng, 120)
    for p in PERFT:
        b = chess.Board(p["fen"])
        for d, c in p["counts"].items():
            got = perft(b, int(d))
            assert got == c, f"oracle perft mismatch {p['id']} d{d}: {got} != {c}"
    mates = mate_fixtures(random.Random(SEED + 1))
    ops = openings()
    replies = reply_cases(random.Random(SEED + 2))
    meta = {"generator": "tools/gen_fixtures.py", "oracle": f"python-chess {chess.__version__} (host-only, GPL-3, never bundled)", "seed": SEED}
    results = [
        write(FIX / "positions" / "positions.json", {"meta": meta, "positions": positions}, check),
        write(FIX / "positions" / "perft.json", {"meta": {**meta, "source": "published perft values (chessprogramming.org), re-verified by the oracle"}, "positions": PERFT}, check),
        write(FIX / "positions" / "mates.json", {"meta": meta, "positions": mates}, check),
        write(FIX / "openings.json", {"meta": {**meta, "note": "opening suite written for this project (D10); move lists are facts, verified legal by the oracle"}, "openings": ops}, check),
        write(FIX / "replies" / "replies.json", {"meta": {**meta, "spec": "fixtures/replies/README.md"}, "cases": replies}, check),
    ]
    print(f"positions={len(positions)} perft={len(PERFT)} mates={len(mates)} openings={len(ops)} replies={len(replies)}")
    if check and not all(results):
        print("fixtures differ from the generator output")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
