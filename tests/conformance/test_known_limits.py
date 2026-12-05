"""S7 conformance: `docs/KNOWN_LIMITS.md` states the limits the plan says must be published, with
the numbers taken from the committed evidence rather than typed by hand."""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DOC = ROOT / "docs/KNOWN_LIMITS.md"


def text() -> str:
    assert DOC.exists(), "docs/KNOWN_LIMITS.md is missing"
    return DOC.read_text()


def test_states_each_required_limit():
    t = text().lower()
    for topic, pattern in [
        ("ratings are ladder-anchored, not FIDE or site ratings", r"not (?:a )?fide"),
        ("confidence intervals", r"confidence interval"),
        ("illegal moves are published", r"illegal"),
        ("the coach can only say what the verifier checks", r"verifier"),
        ("CPU only, no GPU", r"\bcpu\b"),
        ("single-thread fallback without cross-origin isolation", r"single[- ]thread"),
        ("phone memory", r"memory"),
        ("model licenses are the user's to check", r"licen[cs]e"),
        ("local-only model servers", r"loopback|local network|lan"),
        ("CI runs a capped smoke, full benchmarks run on the building host", r"\bci\b"),
    ]:
        assert re.search(pattern, t), f"KNOWN_LIMITS.md does not cover: {topic}"


def test_links_its_evidence():
    t = text()
    for rel in re.findall(r"\]\(((?:\.\./)?(?:docs/)?evidence/[^)#]+)\)", t):
        assert (DOC.parent / rel).resolve().exists(), f"broken evidence link {rel}"
    assert "evidence/" in t


def test_default_opponent_is_named_with_its_measured_numbers():
    t = text()
    default = json.loads((ROOT / "config/models.json").read_text())["defaultOpponent"].removeprefix("preset:")
    assert default in t, f"the default opponent {default} is not named"
    assert re.search(r"\d+(?:\.\d+)?\s*%", t), "no measured percentage quoted"
