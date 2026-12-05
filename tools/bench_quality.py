#!/usr/bin/env python3
"""A23 move quality (building host only): average centipawn loss and blunder rate per player
from the reference engine, over the S4 bench tournament's games.

The reference engine is Stockfish (GPL-3), installed on the building host (apt) and run through
python-chess. It is never bundled into the product or added to package.json.

  .cache/pyenv/bin/python tools/bench_quality.py [--games artifacts/bench/S4/tournament.json] [--depth 12]

Every position of every game is analysed once at a fixed depth. A move's loss is the engine's
evaluation of the position before it (the best play) minus its evaluation after it, from the
mover's side, with evaluations clamped to +/- 1000 centipawns (mate counts as 1000) and losses
at least 0. A blunder is a loss of at least 300 centipawns. Opening-suite moves are not counted.
"""
import argparse
import json
import os
import shutil
import sys
import time

import chess
import chess.engine

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CAP, BLUNDER = 1000, 300


def clamp(score: chess.engine.PovScore, pov: chess.Color) -> int:
    s = score.pov(pov).score(mate_score=CAP)
    return max(-CAP, min(CAP, s))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--games", default="artifacts/bench/S4/tournament.json")
    ap.add_argument("--depth", type=int, default=12)
    ap.add_argument("--out", default="docs/evidence/S4/eval/move_quality.json")
    a = ap.parse_args()
    path = shutil.which("stockfish") or "/usr/games/stockfish"
    if not os.path.exists(path):
        sys.exit("stockfish is not installed on this host (bench only): apt-get install stockfish")
    t = json.load(open(os.path.join(ROOT, a.games)))
    players = {}
    engine = chess.engine.SimpleEngine.popen_uci(path)
    engine.configure({"Threads": 1, "Hash": 64})
    name = engine.id.get("name", "Stockfish")
    t0 = time.time()
    try:
        for gi, g in enumerate(t["games"]):
            board = chess.Board(g["startFen"])
            seat = {"white": g["white"].replace("model:", "preset:"), "black": g["black"].replace("model:", "preset:")}
            for side in seat.values():
                players.setdefault(side, {"player": side, "games": 0, "moves": 0, "loss": 0, "blunders": 0})
                players[side]["games"] += 1
            info = engine.analyse(board, chess.engine.Limit(depth=a.depth))
            for m in g["moves"]:
                mover = board.turn
                before = clamp(info["score"], mover)
                board.push_uci(m["uci"])
                if board.is_game_over():
                    after = CAP if board.is_checkmate() else 0
                    info = None
                else:
                    info = engine.analyse(board, chess.engine.Limit(depth=a.depth))
                    after = clamp(info["score"], mover)
                if m["by"] == "opening":
                    continue
                loss = max(0, before - after)
                p = players[seat[m["by"]]]
                p["moves"] += 1
                p["loss"] += loss
                p["blunders"] += loss >= BLUNDER
                if info is None:
                    break
            print(f"game {gi + 1}/{len(t['games'])} analysed ({time.time() - t0:.0f} s)", file=sys.stderr)
    finally:
        engine.quit()
    rows = []
    for p in sorted(players.values(), key=lambda r: r["player"]):
        if not p["moves"]:
            continue
        rows.append({"player": p["player"], "games": p["games"], "moves": p["moves"], "acpl": p["loss"] / p["moves"], "blunders": p["blunders"], "blunder_rate": p["blunders"] / p["moves"]})
    version = name.replace("Stockfish", "").strip() or "unknown"
    out = {
        "engine": {"name": "Stockfish", "version": version, "depth": a.depth, "license": "GPL-3.0 (host only, never bundled)", "binary": "Ubuntu package stockfish (apt), building host"},
        "blunder_cp": BLUNDER, "cap_cp": CAP,
        "source": a.games, "tournament_fingerprint": t.get("fingerprint"),
        "method": "each position analysed once at fixed depth; loss = eval before (best play) - eval after, mover's side, evaluations clamped to +/-1000 cp (mate = 1000), loss >= 0; opening-suite moves not counted",
        "seconds": round(time.time() - t0),
        "players": rows,
    }
    os.makedirs(os.path.dirname(os.path.join(ROOT, a.out)), exist_ok=True)
    with open(os.path.join(ROOT, a.out), "w") as f:
        f.write(json.dumps(out, indent=1) + "\n")
    for r in rows:
        print(f"{r['player']:28} {r['moves']:5} moves  ACPL {r['acpl']:6.1f}  blunders {r['blunders']} ({r['blunder_rate']:.1%})")


if __name__ == "__main__":
    main()
