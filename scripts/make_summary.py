#!/usr/bin/env python3
"""Write docs/evidence/<slice>/summary.json from the committed JUnit files (stdlib only).

Each acceptance ID maps to testcase-name prefixes in a JUnit file. The ID is PASS only if at
least one testcase matches and every matching testcase passed; it is PARTIAL if some failed or
were skipped, NOT_RUN if none matched. An explicit status (BLOCKED / NOT_RUN / PARTIAL) with a
note can be forced for IDs that cannot be backed by a test here (e.g. owner device runs).

  python3 scripts/make_summary.py docs/evidence/S0/summary_spec.json
"""
from __future__ import annotations

import json
import pathlib
import platform
import subprocess
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from verify_evidence import ROOT, junit_cases, source_digest  # noqa: E402


def main(spec_path: str) -> int:
    spec = json.loads(pathlib.Path(spec_path).read_text())
    sl = spec["slice"]
    acc = {}
    for aid, a in spec["acceptance"].items():
        if "force" in a:
            acc[aid] = {"status": a["force"], "tests": [], "notes": a.get("notes", "")}
            continue
        tests, states = [], []
        for ref in a["junit"]:
            path, prefix = ref.split("::", 1)
            cases = junit_cases(ROOT / path)
            for name, st in sorted(cases.items()):
                if name.startswith(prefix):
                    tests.append(f"junit:{path}::{name}")
                    states.append(st)
        if not states:
            status = "NOT_RUN"
        elif all(s == "pass" for s in states):
            status = "PASS"
        else:
            status = "PARTIAL"
        acc[aid] = {"status": status, "tests": tests if status == "PASS" else [t for t, s in zip(tests, states) if s == "pass"],
                    "notes": a.get("notes", "") + ("" if status == "PASS" else f" ({states.count('pass')}/{len(states)} matching testcases passed)")}
    chromium = "unknown"
    vpath = ROOT / f"docs/evidence/{sl}/versions.json"
    if vpath.is_file():
        chromium = json.loads(vpath.read_text()).get("chromium", "unknown")
    node = subprocess.run(["node", "-v"], capture_output=True, text=True).stdout.strip()
    cpu = next((l.split(":", 1)[1].strip() for l in pathlib.Path("/proc/cpuinfo").read_text().splitlines() if l.startswith("model name")), platform.processor())
    ram = round(int(next(l.split()[1] for l in pathlib.Path("/proc/meminfo").read_text().splitlines() if l.startswith("MemTotal"))) / 1048576, 1)
    out = {
        "slice": sl,
        "source_digest": source_digest(),
        "tested_on": {"os": f"{platform.system()} {platform.release()}", "node": node, "chromium": chromium, "cpu": f"{cpu} x{__import__('os').cpu_count()}", "ram_gb": ram, "runner": spec.get("runner", "claude-cloud")},
        "models": spec.get("models", {}),
        "acceptance": acc,
        "commands": spec.get("commands", {}),
        "limitations": spec.get("limitations", []),
    }
    dest = ROOT / f"docs/evidence/{sl}/summary.json"
    dest.write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n")
    for aid, a in acc.items():
        print(f"{aid}: {a['status']} ({len(a['tests'])} testcases)")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
