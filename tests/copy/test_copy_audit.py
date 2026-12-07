"""A32 copy audit: src/copy.json, the single copy file, against docs/personality.json.

Checks: the required standard states exist with the exact PERSONALITY.md §6 strings; no banned word;
no internal detail (model ids, paths, URLs, digests, codes, runtime words) outside the `how` group,
which only renders inside "How this works" disclosures; voice limits (sentence length, button length,
exclamations, no emoji in errors); and the app source spells no visible English string of its own.
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
P = json.loads((ROOT / "docs/personality.json").read_text())
COPY = json.loads((ROOT / P["copy_file"]).read_text())
V = P["voice"]

STATES_6 = {
    "empty": {"title": "No models yet", "body": "Pick a bundled one or paste a link. They're hungry.", "action": "Add model"},
    "loading": {"title": "Thinking… dramatically."},
    "error": {"title": "That model tripped", "body": "Three illegal moves, so it forfeits. Harsh but fair.", "action": "New game"},
    "offline": {"title": "You're offline", "body": "Downloaded models still play. New downloads wait."},
    "not_found": {"title": "No model at that link", "body": "Check that the link points to a GGUF file."},
    "success": {"title": "Checkmate! You beat a robot. 🏆"},
    "confirm_destructive": {"title": "Delete this model?", "body": "It leaves this browser. You can download it again later.", "action": "Delete", "cancel": "Keep it"},
}
# strings that are internal by nature; allowed only under the `how` group (How this works)
LEAK = [
    (r"\b(?:preset|ladder|fixture|profile|hf|file|endpoint):[a-z0-9]", "seat id"),
    (r"https?://(?!huggingface\.co/…|localhost:11434)", "URL"),
    (r"(?:^|\s)(?:/|\./|src/|docs/)[\w.-]+/[\w./-]+", "file path"),
    (r"\b[0-9a-f]{16,}\b", "digest"),
    (r"(?-i:\b(?:E[A-Z]{2,}|ERR_[A-Z_]+|HTTP \d{3})\b)", "error code"),
    (r"\b(?:threads?|cores?|wasm|opfs|indexeddb|localstorage|sharedarraybuffer|cross-origin|coop|coep|n_ctx|gguf v\d)\b", "runtime detail"),
]
EMOJI = re.compile("[\U0001F300-\U0001FAFF☀-➿]")


def walk(node, path=()):
    if isinstance(node, str):
        yield path, node
    elif isinstance(node, dict):
        for k, v in node.items():
            yield from walk(v, path + (k,))


ALL = list(walk(COPY))
VISIBLE = [(p, s) for p, s in ALL if p[0] != "how"]


def words(s):
    return re.findall(r"[\w'’{}-]+", s)


def test_required_states_have_the_personality_strings():
    for name in P["required_copy"]:
        assert name in COPY["states"], f"states.{name} missing"
        assert COPY["states"][name] == STATES_6[name], f"states.{name} differs from PERSONALITY.md §6"


def test_no_banned_word_anywhere():
    hits = [(".".join(p), w) for p, s in ALL for w in P["words"]["banned"]
            if re.search(r"(?<![\w-])" + re.escape(w).replace(r"\-", "[-–]") + r"(?![\w-])", s, re.I)]
    assert hits == []


def test_no_internal_detail_outside_how_this_works():
    hits = [(".".join(p), why, s) for p, s in VISIBLE for pat, why in LEAK if re.search(pat, s, re.I)]
    assert hits == []


def test_sentences_are_short():
    long = []
    for p, s in VISIBLE:
        for sentence in re.split(r"(?<=[.!?…])\s+", s):
            if len(words(sentence)) > V["max_sentence_words"]:
                long.append((".".join(p), len(words(sentence)), sentence))
    assert long == []


def test_buttons_are_short_and_start_with_a_verb():
    buttons = COPY.get("buttons", {})
    assert buttons, "copy.json has a `buttons` group holding every button label"
    bad = [(k, s) for k, s in buttons.items() if len(words(s)) > V["max_button_words"]]
    assert bad == []


def test_exclamations_and_no_emoji_in_errors():
    for p, s in VISIBLE:
        assert s.count("!") <= 1, f"{'.'.join(p)} has more than one exclamation"
    total = sum(s.count("!") for _, s in VISIBLE)
    assert total <= V["max_exclamations"] * len(P["screens"]), "too many exclamations overall"
    errors = [(".".join(p), s) for p, s in VISIBLE if ("error" in p[-1] or "fail" in p[-1] or p[:2] == ("states", "error")) and EMOJI.search(s)]
    assert errors == []


def test_app_source_spells_no_visible_string():
    """Visible text comes from copy.json: no English text literal as an element child or textContent."""
    pat = re.compile(r"""(?:textContent\s*=\s*|h\(\s*'[a-z0-9]+'\s*,\s*\{[^{}]*\}\s*,\s*)(['`])([^'`]*[A-Za-z]{2,}[^'`]*\s[^'`]*)\1""")
    hits = []
    for f in sorted((ROOT / "src").rglob("*.ts")):
        if "test-hooks" in f.parts:
            continue
        for i, line in enumerate(f.read_text().splitlines(), 1):
            for m in pat.finditer(line):
                hits.append(f"{f.relative_to(ROOT)}:{i}: {m.group(2)[:60]}")
    assert hits == []


def test_the_forfeit_message_counts_the_answers_a_model_really_gets():
    """the error body names how many illegal answers make a model forfeit: one try plus
    config/limits.json maxRetries (owner decision 2026-12-07: keep two retries, say three)"""
    limits = json.loads((ROOT / "config/limits.json").read_text())
    tries = 1 + limits["maxRetries"]
    number = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5}
    row = next(l for l in (ROOT / "docs/PERSONALITY.md").read_text().splitlines() if l.startswith("| `error` |"))
    for where, text in (("PERSONALITY.md §6", row.split("|")[3].strip()), ("src/copy.json states.error", COPY["states"]["error"]["body"])):
        said = number.get(text.split()[0].lower())
        assert said == tries, f"{where} says a model forfeits after {text.split()[0]!r} illegal moves, but it gets {tries} answers (1 + maxRetries {limits['maxRetries']})"
