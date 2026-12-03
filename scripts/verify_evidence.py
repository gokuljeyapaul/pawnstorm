#!/usr/bin/env python3
"""Evidence integrity for pawnstorm (stdlib only, Python >= 3.9).

  python3 scripts/verify_evidence.py                # verify the ledger and every slice's evidence
  python3 scripts/verify_evidence.py --print-digest # print the source digest of the current tree
  python3 scripts/verify_evidence.py --self-test    # seeded violations must be caught

Rules (AGENTS.md "Hard rules", plan "CI and evidence strategy"):
  - statuses are PASS | PARTIAL | NOT_RUN | BLOCKED
  - every PASS (in a slice summary.json or in milestone-status.json) is backed by a passing
    testcase in a committed JUnit file: "junit:<path>::<exact testcase name>"
  - the current slice's summary.json source_digest matches the tree (src/, tests/, fixtures/,
    config/, the lockfile, the model manifest)
  - a slice with a summary has red.log, green.log, e2e.log, negative.log committed
  - milestone-status.json and each summary.json agree on the statuses they share
"""
from __future__ import annotations

import hashlib
import json
import pathlib
import sys
import xml.etree.ElementTree as ET

ROOT = pathlib.Path(__file__).resolve().parents[1]
STATUSES = {"PASS", "PARTIAL", "NOT_RUN", "BLOCKED"}
DIGEST_DIRS = ["src", "tests", "fixtures", "config"]
DIGEST_FILES = ["package-lock.json", "scripts/model_manifest.json"]
REQUIRED_LOGS = ["red.log", "green.log", "e2e.log", "negative.log"]


def source_digest(root: pathlib.Path = ROOT) -> str:
    h = hashlib.sha256()
    files = []
    for d in DIGEST_DIRS:
        p = root / d
        if p.is_dir():
            files += [f for f in p.rglob("*") if f.is_file() and "__pycache__" not in f.parts]
    files += [root / f for f in DIGEST_FILES if (root / f).is_file()]
    for f in sorted(files, key=lambda x: x.relative_to(root).as_posix()):
        rel = f.relative_to(root).as_posix()
        h.update(rel.encode() + b"\0" + hashlib.sha256(f.read_bytes()).hexdigest().encode() + b"\n")
    return h.hexdigest()


def junit_cases(path: pathlib.Path) -> dict[str, str]:
    """testcase name -> 'pass' | 'fail' | 'skip' (a name seen twice keeps the worst outcome)."""
    out: dict[str, str] = {}
    rank = {"pass": 0, "skip": 1, "fail": 2}
    for tc in ET.parse(path).getroot().iter("testcase"):
        name = tc.get("name", "")
        state = "pass"
        if tc.find("failure") is not None or tc.find("error") is not None:
            state = "fail"
        elif tc.find("skipped") is not None:
            state = "skip"
        if name not in out or rank[state] > rank[out[name]]:
            out[name] = state
    return out


def check_test_ref(ref: str, root: pathlib.Path, cache: dict) -> str | None:
    if not ref.startswith("junit:") or "::" not in ref:
        return f"test reference must be junit:<path>::<testcase>: {ref}"
    path, name = ref[len("junit:"):].split("::", 1)
    p = root / path
    if not p.is_file():
        return f"JUnit file missing: {path}"
    if path not in cache:
        cache[path] = junit_cases(p)
    state = cache[path].get(name)
    if state is None:
        return f"testcase not found in {path}: {name}"
    if state != "pass":
        return f"testcase did not pass ({state}) in {path}: {name}"
    return None


def verify(root: pathlib.Path = ROOT) -> list[str]:
    errs: list[str] = []
    ms_path = root / "milestone-status.json"
    ms = json.loads(ms_path.read_text())
    if ms.get("phase") not in {"PLAN_ONLY", "BUILDING", "COMPLETE"}:
        errs.append(f"milestone: unknown phase {ms.get('phase')}")
    cache: dict = {}
    backed: set[str] = set()
    summaries: dict[str, dict] = {}
    ev = root / "docs" / "evidence"
    for sp in sorted(ev.glob("S*/summary.json")):
        sid = sp.parent.name
        try:
            s = json.loads(sp.read_text())
        except json.JSONDecodeError as e:
            errs.append(f"{sid}/summary.json: not JSON ({e})")
            continue
        summaries[sid] = s
        for log in REQUIRED_LOGS:
            if not (sp.parent / log).is_file():
                errs.append(f"{sid}: missing evidence {log}")
        for aid, a in (s.get("acceptance") or {}).items():
            st = a.get("status")
            if st not in STATUSES:
                errs.append(f"{sid} {aid}: status {st!r} is not one of {sorted(STATUSES)}")
            if st == "PASS":
                tests = a.get("tests") or []
                if not tests:
                    errs.append(f"{sid} {aid}: PASS without a JUnit testcase")
                for t in tests:
                    e = check_test_ref(t, root, cache)
                    if e:
                        errs.append(f"{sid} {aid}: {e}")
                if tests and not any(check_test_ref(t, root, cache) for t in tests):
                    backed.add(aid)
    for aid, a in (ms.get("acceptance") or {}).items():
        st = a.get("status") if isinstance(a, dict) else a
        if st not in STATUSES:
            errs.append(f"milestone {aid}: status {st!r} is not one of {sorted(STATUSES)}")
        if st == "PASS" and aid not in backed:
            errs.append(f"milestone {aid}: PASS is not backed by a passing JUnit testcase in any slice summary")
        sl = a.get("slice") if isinstance(a, dict) else None
        if sl and sl in summaries:
            sst = (summaries[sl].get("acceptance") or {}).get(aid, {}).get("status")
            if sst and sst != st:
                errs.append(f"milestone {aid}: {st} disagrees with {sl}/summary.json ({sst})")
    if ms.get("phase") == "PLAN_ONLY" and "PASS" in json.dumps(ms.get("acceptance", {})):
        errs.append("milestone: PLAN_ONLY may not claim PASS")
    cur = ms.get("current_slice")
    if cur and cur in summaries:
        want = summaries[cur].get("source_digest")
        have = source_digest(root)
        if want != have:
            errs.append(f"{cur}/summary.json source_digest {want} does not match the tree ({have}); re-run the evidence")
    return errs


def self_test() -> int:
    import shutil
    import tempfile

    tmp = pathlib.Path(tempfile.mkdtemp())
    try:
        (tmp / "src").mkdir()
        (tmp / "src" / "a.ts").write_text("x")
        ev = tmp / "docs" / "evidence" / "S0"
        (ev / "junit").mkdir(parents=True)
        for log in REQUIRED_LOGS:
            (ev / log).write_text("ok")
        (ev / "junit" / "host.xml").write_text(
            '<testsuites><testsuite><testcase name="good"/><testcase name="bad"><failure/></testcase>'
            '<testcase name="skipped"><skipped/></testcase></testsuite></testsuites>')
        def run(acc, ms_acc, digest=None):
            summary = {"slice": "S0", "source_digest": digest or source_digest(tmp), "acceptance": acc}
            (ev / "summary.json").write_text(json.dumps(summary))
            (tmp / "milestone-status.json").write_text(json.dumps({"phase": "BUILDING", "current_slice": "S0", "acceptance": ms_acc}))
            return verify(tmp)
        ok = {"A01": {"status": "PASS", "tests": ["junit:docs/evidence/S0/junit/host.xml::good"]}}
        assert run(ok, {"A01": {"status": "PASS", "slice": "S0"}}) == [], run(ok, {"A01": {"status": "PASS", "slice": "S0"}})
        assert any("without a JUnit" in e for e in run({"A01": {"status": "PASS", "tests": []}}, {}))
        assert any("did not pass" in e for e in run({"A01": {"status": "PASS", "tests": ["junit:docs/evidence/S0/junit/host.xml::bad"]}}, {}))
        assert any("did not pass (skip)" in e for e in run({"A01": {"status": "PASS", "tests": ["junit:docs/evidence/S0/junit/host.xml::skipped"]}}, {}))
        assert any("not found" in e for e in run({"A01": {"status": "PASS", "tests": ["junit:docs/evidence/S0/junit/host.xml::nope"]}}, {}))
        assert any("not backed" in e for e in run({}, {"A02": {"status": "PASS"}}))
        assert any("disagrees" in e for e in run(ok, {"A01": {"status": "PARTIAL", "slice": "S0"}}))
        assert any("source_digest" in e for e in run(ok, {}, digest="0" * 64))
        assert any("is not one of" in e for e in run({"A01": {"status": "DONE"}}, {}))
        (ev / "red.log").unlink()
        assert any("missing evidence red.log" in e for e in run(ok, {}))
    finally:
        shutil.rmtree(tmp)
    print("verify_evidence self-test: 10 seeded violations caught")
    return 0


def main(argv: list[str]) -> int:
    if "--print-digest" in argv:
        print(source_digest())
        return 0
    if "--self-test" in argv:
        return self_test()
    errs = verify()
    for e in errs:
        print(f"EVIDENCE FAIL: {e}")
    if errs:
        return 1
    print("evidence OK")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
