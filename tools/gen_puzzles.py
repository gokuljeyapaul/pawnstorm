#!/usr/bin/env python3
"""Puzzle fixtures (D10): a fixed subset of the Lichess puzzle database (CC0), plus gold scoring
cases from an independent oracle (python-chess, host only, never bundled).

Source: the Lichess/chess-puzzles dataset on Hugging Face (published by Lichess, CC0-1.0), pinned
by revision and file sha256. The parquet file is downloaded to .cache/puzzles/ (never committed).

  .cache/pyenv/bin/python tools/gen_puzzles.py          # rewrite fixtures/puzzles.jsonl, fixtures/puzzles/
  .cache/pyenv/bin/python tools/gen_puzzles.py --check  # exit 1 if the committed files differ

Selection (deterministic): well-established puzzles (rating deviation <= 90, popularity >= 80,
>= 1000 plays), 10 themes x 32 puzzles, 8 per rating band (600-1000, 1000-1400, 1400-1800,
1800-2200), ordered by sha256(seed + id). The CI subset is 2 per theme (the two lowest-rated).

Scoring (the Lichess rule): `moves[0]` is the opponent's move that sets the puzzle; the solver
plays moves[1], moves[3], ... A solver move is correct if it equals the solution move or it
checkmates. First move correct: the first solver move is correct. Full line correct: every solver
move is correct (the opponent's replies come from the solution).
"""
import hashlib
import json
import os
import sys
import urllib.request

import chess
import pyarrow.parquet as pq

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATASET = "Lichess/chess-puzzles"
REVISION = "461725966ea46898ec6481372a6326de3281bfbd"
FILE = "data/train-00000-of-00003.parquet"
FILE_SHA256 = "5352e3bff4d6163851c07a0cc922b1ff72875cc6f75d994bdfc3272a37ca9e87"
CACHE = os.path.join(ROOT, ".cache/puzzles", os.path.basename(FILE))
SEED = "pawnstorm-puzzles-1"
THEMES = ["mateIn1", "mateIn2", "hangingPiece", "fork", "pin", "skewer", "discoveredAttack", "backRankMate", "promotion", "trappedPiece"]
BANDS = [(600, 1000), (1000, 1400), (1400, 1800), (1800, 2200)]
PER_BAND = 8
CI_PER_THEME = 2


def fetch():
    if not os.path.exists(CACHE):
        os.makedirs(os.path.dirname(CACHE), exist_ok=True)
        url = f"https://huggingface.co/datasets/{DATASET}/resolve/{REVISION}/{FILE}"
        urllib.request.urlretrieve(url, CACHE + ".part")
        os.replace(CACHE + ".part", CACHE)
    h = hashlib.sha256()
    with open(CACHE, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    if h.hexdigest() != FILE_SHA256:
        sys.exit(f"puzzle file sha256 {h.hexdigest()} != pinned {FILE_SHA256}")


def key(pid):
    return hashlib.sha256((SEED + pid).encode()).hexdigest()


def select():
    t = pq.read_table(CACHE, columns=["PuzzleId", "FEN", "Moves", "Rating", "RatingDeviation", "Popularity", "NbPlays", "Themes"])
    rows = [r for r in t.to_pylist() if r["RatingDeviation"] <= 90 and r["Popularity"] >= 80 and r["NbPlays"] >= 1000]
    rows.sort(key=lambda r: key(r["PuzzleId"]))
    used, out = set(), []
    for theme in THEMES:
        for lo, hi in BANDS:
            n = 0
            for r in rows:
                if n == PER_BAND:
                    break
                if r["PuzzleId"] in used or theme not in r["Themes"] or not (lo <= r["Rating"] < hi):
                    continue
                used.add(r["PuzzleId"])
                out.append((theme, r))
                n += 1
            if n < PER_BAND:
                sys.exit(f"not enough puzzles for {theme} {lo}-{hi}")
    puzzles = []
    for theme, r in out:
        moves = r["Moves"].split()
        b = chess.Board(r["FEN"])
        for u in moves:  # every move of the solution is legal
            m = chess.Move.from_uci(u)
            assert m in b.legal_moves, (r["PuzzleId"], u)
            b.push(m)
        puzzles.append({"id": r["PuzzleId"], "theme": theme, "themes": sorted(r["Themes"]), "rating": r["Rating"], "fen": r["FEN"], "moves": moves})
    for theme in THEMES:
        for p in sorted((p for p in puzzles if p["theme"] == theme), key=lambda p: (p["rating"], p["id"]))[:CI_PER_THEME]:
            p["ci"] = True
    for p in puzzles:
        p.setdefault("ci", False)
    return puzzles


def correct(board, uci, want):
    if uci == want:
        return True
    try:
        m = chess.Move.from_uci(uci)
    except ValueError:
        return False
    if m not in board.legal_moves:
        return False
    board = board.copy()
    board.push(m)
    return board.is_checkmate()


def score(p, answers):
    """answers: the solver's moves in order (it stops at the first wrong one)."""
    b = chess.Board(p["fen"])
    b.push_uci(p["moves"][0])
    first, ok, n = None, True, 0
    for i in range(1, len(p["moves"]), 2):
        a = answers[n] if n < len(answers) else None
        good = a is not None and correct(b, a, p["moves"][i])
        if first is None:
            first = good
        if not good:
            ok = False
            break
        n += 1
        # a mating answer ends the puzzle
        b.push_uci(a)
        if b.is_checkmate():
            break
        if i + 1 < len(p["moves"]):
            b.push_uci(p["moves"][i + 1])
    return {"first": bool(first), "full": ok}


def scoring_cases(puzzles):
    cases = []
    for p in puzzles[::8]:  # 40 puzzles across every theme and band
        b = chess.Board(p["fen"])
        b.push_uci(p["moves"][0])
        sol = p["moves"][1::2]
        legal = sorted(m.uci() for m in b.legal_moves)
        wrong = next(u for u in legal if not correct(b, u, sol[0]))
        cases.append({"puzzle": p["id"], "case": "solution", "answers": sol})
        cases.append({"puzzle": p["id"], "case": "wrong_first", "answers": [wrong] + sol[1:]})
        cases.append({"puzzle": p["id"], "case": "no_answer", "answers": []})
        cases.append({"puzzle": p["id"], "case": "illegal_first", "answers": ["a1a1"] + sol[1:]})
        if len(sol) > 1:
            # right first move, then a wrong one
            bb = b.copy()
            bb.push_uci(sol[0])
            bb.push_uci(p["moves"][2])
            w2 = next(u for u in sorted(m.uci() for m in bb.legal_moves) if not correct(bb, u, sol[1]))
            cases.append({"puzzle": p["id"], "case": "wrong_second", "answers": [sol[0], w2] + sol[2:]})
            cases.append({"puzzle": p["id"], "case": "first_only", "answers": sol[:1]})
    # an alternative mate counts (Lichess accepts any checkmate): the first solver position, in any
    # puzzle, where a different move also mates
    for p in puzzles:
        b = chess.Board(p["fen"])
        b.push_uci(p["moves"][0])
        found = None
        for i in range(1, len(p["moves"]), 2):
            for m in sorted(b.legal_moves, key=lambda m: m.uci()):
                if m.uci() == p["moves"][i]:
                    continue
                bb = b.copy()
                bb.push(m)
                if bb.is_checkmate():
                    found = p["moves"][1:i:2] + [m.uci()]
                    break
            if found or i + 1 >= len(p["moves"]):
                break
            b.push_uci(p["moves"][i])
            b.push_uci(p["moves"][i + 1])
        if found:
            cases.append({"puzzle": p["id"], "case": "alternative_mate", "answers": found})
    by = {p["id"]: p for p in puzzles}
    for c in cases:
        c["expected"] = score(by[c["puzzle"]], c["answers"])
    return cases


def render():
    fetch()
    puzzles = select()
    jsonl = "".join(json.dumps(p, separators=(",", ":")) + "\n" for p in puzzles)
    source = {
        "source": f"https://huggingface.co/datasets/{DATASET}",
        "publisher": "Lichess (lichess.org open database, puzzles)",
        "license": "CC0-1.0",
        "revision": REVISION,
        "file": FILE,
        "file_sha256": FILE_SHA256,
        "dataset_last_modified": "2026-10-07",
        "selected_by": "tools/gen_puzzles.py",
        "seed": SEED,
        "filter": "rating deviation <= 90, popularity >= 80, plays >= 1000",
        "themes": THEMES,
        "bands": BANDS,
        "per_theme_per_band": PER_BAND,
        "count": len(puzzles),
        "ci_count": sum(p["ci"] for p in puzzles),
        "puzzle_url": "https://lichess.org/training/<id>",
    }
    scoring = {"rule": "moves[0] sets the puzzle; the solver plays moves[1], moves[3], ...; a solver move is correct if it is the solution move or checkmates; first = first solver move correct; full = every solver move correct", "cases": scoring_cases(puzzles)}
    return {
        "fixtures/puzzles.jsonl": jsonl,
        "fixtures/puzzles/source.json": json.dumps(source, indent=1) + "\n",
        "fixtures/puzzles/scoring.json": json.dumps(scoring, indent=1) + "\n",
    }


def main():
    files = render()
    if "--check" in sys.argv:
        bad = [f for f, s in files.items() if not os.path.exists(os.path.join(ROOT, f)) or open(os.path.join(ROOT, f)).read() != s]
        if bad:
            sys.exit(f"differ: {bad}")
        print("puzzle fixtures OK")
        return
    os.makedirs(os.path.join(ROOT, "fixtures/puzzles"), exist_ok=True)
    for f, s in files.items():
        with open(os.path.join(ROOT, f), "w") as fh:
            fh.write(s)
    print({f: len(s) for f, s in files.items()})


if __name__ == "__main__":
    main()
