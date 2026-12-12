#!/usr/bin/env python3
"""Plan lint for this project's docs/BUILD_PLAN.md (stdlib only, Python >= 3.9).

Checks that the plan is internally consistent so the building agent and
tools/gen_issues.py can trust it:
  - required sections exist
  - use-case IDs (UC..) are unique; acceptance rows reference known UCs or '-'
  - acceptance IDs (A..) are unique and each is owned by exactly one slice
  - every slice has an '**Acceptance IDs:**' line and an 'Observable result:' line
  - owner-visual rows (O..) reference known slices and known UCs
  - model candidates table exists and every candidate row names a license-check column
  - milestone-status.json phase is a known value and PLAN_ONLY claims no PASS
  - a plan with web/device rows has a 'UI/UX' slice second-to-last (capability
    first, polish last) and a docs/personality.json in the standard shape

  python3 scripts/plan_lint.py            # lint, exit 0 on success
  python3 scripts/plan_lint.py --self-test
"""
from __future__ import annotations

import json
import pathlib
import re
import sys

PROJECT_DIR = pathlib.Path(__file__).resolve().parents[1]
PLAN = PROJECT_DIR / "docs" / "BUILD_PLAN.md"
MILESTONE = PROJECT_DIR / "milestone-status.json"
PERSONALITY = PROJECT_DIR / "docs" / "personality.json"
REQUIRED = [
    "Purpose and honesty statement",
    "Owner decisions and defaults",
    "Use cases",
    "Architecture",
    "The SLM showcase",
    "Fixtures and metrics",
    "Acceptance criteria",
    "Conformance",
    "Slices",
    "Toolchain and preflight",
    "CI and evidence strategy",
    "Autonomy and merge policy",
    "Risks",
]
PHASES = {"PLAN_ONLY", "BUILDING", "COMPLETE"}
PALETTE_KEYS = {"bg", "surface", "surface-2", "text", "muted", "border", "accent", "accent-text",
                "accent-soft", "danger", "danger-soft", "success"}
PERSONALITY_KEYS = {"project", "promise", "tone", "voice", "words", "leak_allow", "palette", "type", "radius",
                    "space_unit", "density", "motion", "limits", "screens", "copy_file", "required_copy"}


def personality_errors(p: dict | None) -> list[str]:
    if p is None:
        return ["UI project: docs/personality.json is missing (see docs/PERSONALITY.md / ui-build)"]
    errs = [f"personality.json: missing key {k}" for k in sorted(PERSONALITY_KEYS - set(p))]
    for theme in ("light", "dark"):
        pal = (p.get("palette") or {}).get(theme) or {}
        if set(pal) != PALETTE_KEYS:
            errs.append(f"personality.json: palette.{theme} keys must be exactly {sorted(PALETTE_KEYS)}")
        for k, v in pal.items():
            if not re.fullmatch(r"#[0-9a-fA-F]{6}", str(v)):
                errs.append(f"personality.json: palette.{theme}.{k} must be #rrggbb")
    for t in p.get("themes") or []:  # optional extra themes: the same palette keys, plus board colours
        for scheme in ("light", "dark"):
            pal = (t.get("palette") or {}).get(scheme) or {}
            if set(pal) != PALETTE_KEYS or not all(re.fullmatch(r"#[0-9a-fA-F]{6}", str(v)) for v in pal.values()):
                errs.append(f"personality.json: theme {t.get('id')} palette.{scheme} must have exactly the palette keys, as #rrggbb")
        if set(t.get("art") or {}) != {"sq-light", "sq-dark", "last"}:
            errs.append(f"personality.json: theme {t.get('id')} art must be sq-light, sq-dark and last")
    if (p.get("type") or {}).get("scale") != [12, 14, 16, 20, 24, 32, 40]:
        errs.append("personality.json: type.scale must be [12, 14, 16, 20, 24, 32, 40]")
    if p.get("space_unit") != 4:
        errs.append("personality.json: space_unit must be 4")
    screens = p.get("screens") or []
    if not screens:
        errs.append("personality.json: no screens")
    for s in screens:
        if not s.get("id") or not s.get("path") or "primary" not in s or not s.get("states"):
            errs.append(f"personality.json: screen {s.get('id')} needs id, path, primary (or null), states")
    return errs


def sections(text: str) -> dict[str, str]:
    out, cur, buf = {}, None, []
    for line in text.splitlines():
        if line.startswith("## "):
            if cur is not None:
                out[cur] = "\n".join(buf)
            cur, buf = line[3:].strip(), []
        elif cur is not None:
            buf.append(line)
    if cur is not None:
        out[cur] = "\n".join(buf)
    return out


def rows(body: str, prefix: str) -> list[list[str]]:
    res = []
    for line in body.splitlines():
        if line.startswith("|"):
            cells = [c.strip() for c in line.strip().strip("|").split("|")]
            if cells and re.fullmatch(prefix + r"\d{2}", cells[0]):
                res.append(cells)
    return res


def lint(text: str, milestone: dict | None = None, personality: dict | None = None) -> list[str]:
    errs: list[str] = []
    sec = sections(text)
    for name in REQUIRED:
        if name not in sec:
            errs.append(f"missing section: ## {name}")
    ucs = [r[0] for r in rows(sec.get("Use cases", ""), "UC")]
    if len(ucs) != len(set(ucs)):
        errs.append("duplicate UC IDs")
    if not ucs:
        errs.append("no use cases")
    acc = rows(sec.get("Acceptance criteria", ""), "A")
    aids = [r[0] for r in acc]
    if len(aids) != len(set(aids)):
        errs.append("duplicate acceptance IDs")
    for r in acc:
        if len(r) < 6:
            errs.append(f"{r[0]}: acceptance row needs ID|Pri|Plat|UC|Criterion|Verification")
            continue
        for uc in re.split(r"[ ,]+", r[3]):
            if uc and uc != "-" and uc not in ucs:
                errs.append(f"{r[0]}: unknown use case {uc}")
        if r[2] not in {"host", "web", "live", "device"}:
            errs.append(f"{r[0]}: unknown platform {r[2]}")
    owned: dict[str, str] = {}
    slice_ids = []
    slice_titles = []
    for block in re.split(r"(?m)^### ", sec.get("Slices", ""))[1:]:
        title = block.splitlines()[0]
        m = re.match(r"(S\d+)\s*[—–-]+\s*(.+)", title)
        if not m:
            continue
        sid = m.group(1)
        slice_ids.append(sid)
        slice_titles.append(m.group(2))
        ids_line = re.search(r"\*\*Acceptance IDs:\*\*\s*(.+)", block)
        if not ids_line:
            errs.append(f"{sid}: missing **Acceptance IDs:** line")
            continue
        if not re.search(r"Observable result:\s*\S", block):
            errs.append(f"{sid}: missing Observable result")
        for a in re.findall(r"A\d{2}", ids_line.group(1)):
            if a not in aids:
                errs.append(f"{sid}: acceptance ID {a} not in the table")
            if a in owned:
                errs.append(f"{a}: owned by both {owned[a]} and {sid}")
            owned[a] = sid
    if not slice_ids:
        errs.append("no slices")
    for a in aids:
        if a not in owned:
            errs.append(f"{a}: not owned by any slice")
    for r in rows(sec.get("Conformance", ""), "O"):
        if len(r) < 5:
            errs.append(f"{r[0]}: owner-visual row needs ID|Slice|Refs|Artifact|Owner confirms")
            continue
        if r[1] not in slice_ids:
            errs.append(f"{r[0]}: unknown slice {r[1]}")
        for uc in re.split(r"[ ,]+", r[2]):
            if uc.startswith("UC") and uc not in ucs:
                errs.append(f"{r[0]}: unknown use case {uc}")
    if any(len(r) >= 6 and r[2] in {"web", "device"} for r in acc):
        ui = [i for i, title in enumerate(slice_titles) if "UI/UX" in title]
        if not ui:
            errs.append("UI project: no slice titled 'UI/UX' (capability first, polish last)")
        elif ui[-1] != len(slice_titles) - 2:
            errs.append("UI project: the UI/UX slice must be second-to-last, right before conformance/demo")
        errs.extend(personality_errors(personality))
    show = sec.get("The SLM showcase", "")
    if "| Candidate" not in show or "License" not in show:
        errs.append("SLM showcase needs a candidate table with a License column")
    if milestone is not None:
        phase = milestone.get("phase")
        if phase not in PHASES:
            errs.append(f"milestone-status.json: unknown phase {phase}")
        if phase == "PLAN_ONLY" and "PASS" in json.dumps(milestone.get("acceptance", {})):
            errs.append("milestone-status.json: PLAN_ONLY may not claim PASS")
    return errs


GOOD = """# p
## Purpose and honesty statement
x
## Owner decisions and defaults
x
## Use cases
| ID | Title | Description |
|---|---|---|
| UC01 | a | b |
## Architecture
x
## The SLM showcase
| Candidate | Role | License (verify at build) |
|---|---|---|
| m | r | l |
## Fixtures and metrics
x
## Acceptance criteria
| ID | Pri | Plat | UC | Criterion | Verification |
|---|---|---|---|---|---|
| A01 | P0 | host | UC01 | c | v |
## Conformance
| ID | Slice | Refs | Artifact | The owner confirms |
|---|---|---|---|---|
| O01 | S0 | UC01 | a | b |
## Slices
### S0 — First
**Acceptance IDs:** A01
Observable result: it works.
## Toolchain and preflight
x
## CI and evidence strategy
x
## Autonomy and merge policy
x
## Risks
x
"""


def self_test() -> int:
    assert lint(GOOD, {"phase": "PLAN_ONLY"}) == [], lint(GOOD)
    bad = GOOD.replace("**Acceptance IDs:** A01", "**Acceptance IDs:** A02")
    e = lint(bad)
    assert any("A02" in x for x in e) and any("A01: not owned" in x for x in e), e
    assert any("unknown use case UC09" in x for x in lint(GOOD.replace("| A01 | P0 | host | UC01", "| A01 | P0 | host | UC09")))
    assert any("unknown platform" in x for x in lint(GOOD.replace("| P0 | host |", "| P0 | cloud |")))
    assert any("Observable" in x for x in lint(GOOD.replace("Observable result: it works.", "")))
    assert any("O01: unknown slice" in x for x in lint(GOOD.replace("| O01 | S0 |", "| O01 | S9 |")))
    assert any("may not claim PASS" in x for x in lint(GOOD, {"phase": "PLAN_ONLY", "acceptance": {"A01": "PASS"}}))
    assert any("missing section: ## Risks" in x for x in lint(GOOD.replace("## Risks", "## Riskz")))
    web = GOOD.replace("| A01 | P0 | host |", "| A01 | P0 | web |")
    assert any("UI/UX" in x for x in lint(web, None, {})), lint(web, None, {})
    ok_p = {k: None for k in PERSONALITY_KEYS}
    ok_p.update(palette={t: {k: "#000000" for k in PALETTE_KEYS} for t in ("light", "dark")},
                type={"scale": [12, 14, 16, 20, 24, 32, 40]}, space_unit=4,
                screens=[{"id": "a", "path": "/", "primary": None, "states": ["empty"]}])
    ui_plan = web.replace("### S0 — First", "### S0 — UI/UX: polish\n**Acceptance IDs:** \nObservable result: ok.\n### S1 — Demo")
    assert not [x for x in lint(ui_plan, None, ok_p) if "UI" in x or "personality" in x], lint(ui_plan, None, ok_p)
    assert any("personality.json is missing" in x for x in lint(ui_plan, None, None))
    late = web.replace("### S0 — First", "### S0 — Demo\n**Acceptance IDs:** \nObservable result: ok.\n### S1 — UI/UX: polish")
    assert any("second-to-last" in x for x in lint(late, None, ok_p))
    print("plan_lint self-test: 12 checks passed")
    return 0


def main(argv: list[str]) -> int:
    if "--self-test" in argv:
        return self_test()
    milestone = json.loads(MILESTONE.read_text()) if MILESTONE.exists() else None
    personality = json.loads(PERSONALITY.read_text()) if PERSONALITY.exists() else None
    errs = lint(PLAN.read_text(encoding="utf-8"), milestone, personality)
    for e in errs:
        print(f"PLAN_LINT FAIL: {e}")
    if errs:
        return 1
    text = PLAN.read_text(encoding="utf-8")
    sec = sections(text)
    print(
        "plan_lint OK: %d use cases, %d acceptance IDs, %d slices, %d owner-visual items"
        % (
            len(rows(sec["Use cases"], "UC")),
            len(rows(sec["Acceptance criteria"], "A")),
            len(re.findall(r"(?m)^### S\d+", sec["Slices"])),
            len(rows(sec["Conformance"], "O")),
        )
    )
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
