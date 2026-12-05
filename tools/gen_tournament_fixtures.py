#!/usr/bin/env python3
"""Tournament fixtures (A19): seeded round-robin results and a reference computation of the
standings and Bradley-Terry ratings, independent of src/bench/ (numpy, Newton's method on the
log-likelihood; the product's code uses minorise-maximise iterations).

  .cache/pyenv/bin/python tools/gen_tournament_fixtures.py          # rewrite fixtures/tournament/
  .cache/pyenv/bin/python tools/gen_tournament_fixtures.py --check  # exit 1 if they differ

Rating model (D9): P(i beats j) = 1 / (1 + 10^((Rj - Ri) / 400)); a draw is half a win each.
The anchor (ladder:L0 when it plays, else the first player by name that has neither every point
nor no point) is fixed at 0. Players with every point or no point have no finite maximum-
likelihood rating: they are reported unbounded and their games are left out of the fit (the
limit of the fit as their strength goes to +/- infinity). 95% intervals are 1.96 standard errors
from the inverse observed Fisher information, anchor removed. A rating is shown only with >= 40
games against >= 2 opponents.
"""
import json
import math
import os
import random
import sys

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "fixtures/tournament/reference.json")
SCALE = 400 / math.log(10)
MIN_GAMES, MIN_OPP = 40, 2


def simulate(players, strengths, per_pair, draw, seed):
    rng = random.Random(seed)
    games = []
    for a in range(len(players)):
        for b in range(a + 1, len(players)):
            for g in range(per_pair):
                w, k = (a, b) if g % 2 == 0 else (b, a)
                p = 1 / (1 + 10 ** ((strengths[k] - strengths[w]) / 400))
                u = rng.random()
                score = 0.5 if u < draw else (1.0 if rng.random() < p else 0.0)
                games.append({"white": players[w], "black": players[k], "score": score})
    return games


def standings(games):
    s = {}
    for g in games:
        for side, other, pts in ((g["white"], g["black"], g["score"]), (g["black"], g["white"], 1 - g["score"])):
            r = s.setdefault(side, {"player": side, "games": 0, "points": 0.0, "wins": 0, "draws": 0, "losses": 0, "opponents": set()})
            r["games"] += 1
            r["points"] += pts
            r["wins" if pts == 1 else "draws" if pts == 0.5 else "losses"] += 1
            r["opponents"].add(other)
    rows = []
    for r in s.values():
        r["opponents"] = len(r["opponents"])
        rows.append(r)
    rows.sort(key=lambda r: (-r["points"], r["player"]))
    return rows


def fit(games, anchor="ladder:L0"):
    players = sorted({g["white"] for g in games} | {g["black"] for g in games})
    st = {r["player"]: r for r in standings(games)}
    bounded = [p for p in players if 0 < st[p]["points"] < st[p]["games"]]
    if anchor not in bounded:
        anchor = bounded[0] if bounded else None
    free = [p for p in bounded if p != anchor]
    ix = {p: i for i, p in enumerate(free)}
    fit_games = [g for g in games if g["white"] in bounded and g["black"] in bounded]
    theta = np.zeros(len(free))

    def t(p):
        return 0.0 if p == anchor else theta[ix[p]]

    for _ in range(200):
        grad = np.zeros(len(free))
        hess = np.zeros((len(free), len(free)))
        for g in fit_games:
            a, b, s = g["white"], g["black"], g["score"]
            pa = 1 / (1 + math.exp(t(b) - t(a)))
            w = pa * (1 - pa)
            if a in ix:
                grad[ix[a]] += s - pa
                hess[ix[a], ix[a]] += w
            if b in ix:
                grad[ix[b]] += (1 - s) - (1 - pa)
                hess[ix[b], ix[b]] += w
            if a in ix and b in ix:
                hess[ix[a], ix[b]] -= w
                hess[ix[b], ix[a]] -= w
        step = np.linalg.solve(hess, grad) if len(free) else np.zeros(0)
        theta = theta + step
        if len(free) == 0 or np.max(np.abs(step)) < 1e-12:
            break
    cov = np.linalg.inv(hess) if len(free) else np.zeros((0, 0))
    out = []
    for p in players:
        r = st[p]
        shown = r["games"] >= MIN_GAMES and r["opponents"] >= MIN_OPP
        row = {"player": p, "games": r["games"], "score": r["points"] / r["games"], "shown": shown}
        if p not in bounded:
            row.update({"rating": None, "ci95": None, "unbounded": "won every game" if r["points"] == r["games"] else "lost every game"})
        elif p == anchor:
            row.update({"rating": 0.0, "ci95": [0.0, 0.0], "anchor": True})
        else:
            v = theta[ix[p]] * SCALE
            half = 1.96 * math.sqrt(cov[ix[p], ix[p]]) * SCALE
            row.update({"rating": v, "ci95": [v - half, v + half]})
        out.append(row)
    return {"anchor": anchor, "ratings": out}


CASES = [
    # name, players, true strengths, games per pair, draw rate, seed
    ("ladder-and-models", ["ladder:L0", "ladder:L1", "ladder:L2", "preset:a", "preset:b"], [0, 250, 600, 150, 400], 20, 0.15, 11),
    ("no-ladder-anchor", ["preset:x", "preset:y", "preset:z"], [0, 100, 300], 24, 0.1, 12),
    ("one-player-wins-everything", ["ladder:L0", "ladder:L1", "preset:strong", "preset:c"], [0, 200, 3000, 300], 20, 0.0, 13),
    ("too-few-games", ["ladder:L0", "ladder:L1", "preset:d"], [0, 200, 100], 4, 0.2, 14),
]


def render():
    cases = []
    for name, players, strengths, per_pair, draw, seed in CASES:
        games = simulate(players, strengths, per_pair, draw, seed)
        st = standings(games)
        f = fit(games)
        cases.append({"name": name, "games_per_pair": per_pair, "games": games,
                      "standings": [{k: r[k] for k in ("player", "games", "points", "wins", "draws", "losses")} for r in st],
                      "anchor": f["anchor"], "ratings": f["ratings"]})
    doc = {"model": "Bradley-Terry, 400-point logistic scale, draws = half a win, anchor fixed at 0, 95% CI from the observed Fisher information",
           "min_games": MIN_GAMES, "min_opponents": MIN_OPP, "generator": "tools/gen_tournament_fixtures.py (numpy Newton; independent of src/bench/)", "cases": cases}
    return json.dumps(doc, indent=1) + "\n"


def main():
    s = render()
    if "--check" in sys.argv:
        if not os.path.exists(OUT) or open(OUT).read() != s:
            sys.exit("fixtures/tournament/reference.json differs")
        print("tournament fixtures OK")
        return
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    open(OUT, "w").write(s)
    for c in json.loads(s)["cases"]:
        print(c["name"], c["anchor"], [(r["player"], None if r["rating"] is None else round(r["rating"]), r["shown"]) for r in c["ratings"]])


if __name__ == "__main__":
    main()
