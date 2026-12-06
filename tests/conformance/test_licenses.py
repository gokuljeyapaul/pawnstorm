"""A27 license inventory: `scripts/license_audit.py` inventories every dependency, model, artwork,
font, opening suite and puzzle data source; the reference engine and the other GPL host tools are
listed as bench-only and must stay out of the product; `docs/LICENSES.md` is generated from it.

Each seeded violation runs the real audit on a copy of the inputs with one thing broken and expects
it to fail with a message naming that thing.
"""
import json
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
AUDIT = ROOT / "scripts/license_audit.py"
INPUTS = ["package.json", "package-lock.json", "scripts/model_manifest.json", "config/licenses.json",
          "fixtures/openings.json", "fixtures/puzzles/source.json", "docs/personality.json", "docs/LICENSES.md", "src/copy.json", "LICENSE"]


def run(root: Path, *args: str):
    p = subprocess.run([sys.executable, str(AUDIT), "--root", str(root), *args], capture_output=True, text=True)
    return p.returncode, p.stdout + p.stderr


@pytest.fixture
def tree(tmp_path: Path) -> Path:
    """a copy of the audit's inputs plus the real production build listing"""
    for rel in INPUTS:
        src = ROOT / rel
        if src.exists():
            (tmp_path / rel).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy(src, tmp_path / rel)
    if (ROOT / "dist").exists():
        shutil.copytree(ROOT / "dist", tmp_path / "dist")
    return tmp_path


def edit_json(path: Path, fn):
    data = json.loads(path.read_text())
    fn(data)
    path.write_text(json.dumps(data, indent=1))


def test_audit_passes_on_this_repository():
    code, out = run(ROOT)
    assert code == 0, out
    assert "license audit OK" in out


def test_inventory_lists_every_kind_of_thing_the_plan_names():
    text = (ROOT / "docs/LICENSES.md").read_text() if (ROOT / "docs/LICENSES.md").exists() else ""
    for heading in ["Bundled in the app", "Development only", "Models", "Pieces, fonts and artwork",
                    "Opening suite and puzzle data", "Bench-only (never bundled)"]:
        assert f"## {heading}" in text, f"docs/LICENSES.md has no '{heading}' section"
    lock = json.loads((ROOT / "package-lock.json").read_text())["packages"]
    for key, meta in lock.items():
        if key:
            assert f"`{key.removeprefix('node_modules/')}`" in text, f"{key} is not in the inventory"
    for m in json.loads((ROOT / "scripts/model_manifest.json").read_text())["models"]:
        assert m["repo"] in text and m["license"] in text, f"model {m['id']} is not in the inventory"
    assert "Stockfish" in text and "GPL-3.0" in text
    assert "CC0-1.0" in text  # the Lichess puzzle data


def test_reference_engine_is_listed_as_bench_only():
    inv = json.loads((ROOT / "config/licenses.json").read_text()) if (ROOT / "config/licenses.json").exists() else {}
    bench = {e["name"]: e for e in inv.get("bench_only", [])}
    assert "Stockfish" in bench, "the reference engine is not inventoried"
    assert bench["Stockfish"]["license"] == "GPL-3.0-or-later"


def test_the_untouched_copy_passes_so_each_seed_is_what_fails(tree: Path):
    code, out = run(tree)
    assert code == 0, out


def test_inventory_file_is_current(tree: Path):
    md = tree / "docs/LICENSES.md"
    md.write_text(md.read_text().replace("chess.js", "chess.jz", 1) if md.exists() else "")
    code, out = run(tree)
    assert code == 1 and "docs/LICENSES.md is out of date" in out, out


def test_seeded_copyleft_dependency_in_the_bundle_is_caught(tree: Path):
    edit_json(tree / "package-lock.json", lambda d: d["packages"]["node_modules/chess.js"].update(license="GPL-3.0"))
    code, out = run(tree)
    assert code == 1, out
    assert "chess.js" in out and "GPL-3.0" in out and "bundled" in out


def test_seeded_dependency_without_a_license_is_caught(tree: Path):
    edit_json(tree / "package-lock.json", lambda d: d["packages"]["node_modules/@wllama/wllama"].pop("license"))
    code, out = run(tree)
    assert code == 1 and "@wllama/wllama" in out and "no license" in out, out


def test_seeded_reference_engine_in_the_build_is_caught(tree: Path):
    (tree / "dist/assets").mkdir(parents=True, exist_ok=True)
    (tree / "dist/assets/stockfish-17.wasm").write_bytes(b"\0asm")
    code, out = run(tree)
    assert code == 1 and "Stockfish" in out and "dist/assets/stockfish-17.wasm" in out, out


def test_seeded_reference_engine_as_a_dependency_is_caught(tree: Path):
    edit_json(tree / "package.json", lambda d: d["dependencies"].update(stockfish="17.0.0"))
    code, out = run(tree)
    assert code == 1 and "stockfish" in out and "bench-only" in out, out


def test_seeded_model_without_a_checked_license_is_caught(tree: Path):
    def drop(d):
        d["models"][0].pop("license_check")
    edit_json(tree / "scripts/model_manifest.json", drop)
    code, out = run(tree)
    assert code == 1 and "license_check" in out, out


def test_seeded_share_alike_artwork_is_caught(tree: Path):
    edit_json(tree / "config/licenses.json", lambda d: d["artwork"].append(
        {"name": "Fancy pieces", "kind": "piece set", "license": "CC-BY-SA-4.0", "source": "seeded", "files": ["pieces.svg"]}))
    code, out = run(tree)
    assert code == 1 and "Fancy pieces" in out and "CC-BY-SA-4.0" in out, out


def test_seeded_unattributed_build_file_is_caught(tree: Path):
    (tree / "dist/assets/mystery-1234.woff2").write_bytes(b"wOF2")
    code, out = run(tree)
    assert code == 1 and "dist/assets/mystery-1234.woff2" in out and "not in the inventory" in out, out


def test_seeded_puzzle_source_with_an_unknown_license_is_caught(tree: Path):
    edit_json(tree / "fixtures/puzzles/source.json", lambda d: d.update(license="proprietary"))
    code, out = run(tree)
    assert code == 1 and "puzzle" in out.lower() and "proprietary" in out, out


def test_project_license_is_mit_with_a_license_file():
    """the owner chose MIT (issue #11): the LICENSE file holds the MIT text and the inventory says so"""
    lic = ROOT / "LICENSE"
    assert lic.exists(), "no LICENSE file: the project's own code is all rights reserved"
    text = lic.read_text()
    assert text.startswith("MIT License"), text[:40]
    assert "Copyright (c) 2026 gokuljeyapaul" in text
    assert "Permission is hereby granted, free of charge" in text and 'THE SOFTWARE IS PROVIDED "AS IS"' in text
    app = json.loads((ROOT / "config/licenses.json").read_text())["app"]
    assert app["license"] == "MIT", app
    assert "pawnstorm itself: MIT" in (ROOT / "docs/LICENSES.md").read_text()


def test_seeded_missing_license_file_is_caught(tree: Path):
    (tree / "LICENSE").unlink(missing_ok=True)
    code, out = run(tree)
    assert code == 1 and "LICENSE" in out and "MIT" in out, out


def test_seeded_license_file_that_disagrees_with_the_inventory_is_caught(tree: Path):
    (tree / "LICENSE").write_text("Apache License\nVersion 2.0, January 2004\n")
    code, out = run(tree)
    assert code == 1 and "LICENSE" in out and "MIT" in out, out
