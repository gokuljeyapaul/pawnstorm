#!/usr/bin/env python3
"""License inventory and audit (A27).

Inputs (all committed): package-lock.json (npm packages; `dev` ones never reach the product),
scripts/model_manifest.json (models, downloaded by the browser at runtime, never bundled),
config/licenses.json (the hand-kept half: what is inside the build, artwork, data, bench-only tools),
fixtures/puzzles/source.json, and the production build in dist/.

  python3 scripts/license_audit.py            # check; exit 1 and print each VIOLATION
  python3 scripts/license_audit.py --write    # rewrite docs/LICENSES.md, then check
  python3 scripts/license_audit.py --root DIR # audit another tree (the seeded-violation tests)

Fails when: a package that is bundled has no license or one outside the allowlist; anything bundled,
any artwork or data is copyleft; a model has no license or no recorded license check; a bench-only
tool (the reference engine, python-chess) is a dependency or shows up in dist/; a dist/ file is not
explained by the inventory; or docs/LICENSES.md is not what this script writes.
"""
import argparse
import fnmatch
import json
import sys
from pathlib import Path


def load(root: Path, rel: str):
    return json.loads((root / rel).read_text())


def is_copyleft(lic: str, cfg) -> bool:
    return any(lic.upper().startswith(c.upper()) or f" {c.upper()}" in lic.upper() for c in cfg["copyleft"])


def collect(root: Path):
    cfg = load(root, "config/licenses.json")
    cfg["model_notice"] = load(root, "src/copy.json")["how"]["model_notice"] if (root / "src/copy.json").exists() else {}
    lock = load(root, "package-lock.json")["packages"]
    pkg = load(root, "package.json")
    models = load(root, "scripts/model_manifest.json")["models"]
    puzzles = load(root, "fixtures/puzzles/source.json")
    packages = []
    for key, meta in sorted(lock.items()):
        if not key:
            continue
        name = key.removeprefix("node_modules/")  # nested copies keep their path
        packages.append({"key": key, "name": name, "version": meta.get("version", ""), "license": meta.get("license"),
                         "dev": bool(meta.get("dev") or meta.get("devOptional")), "optional": bool(meta.get("optional"))})
    dist = sorted(str(p.relative_to(root / "dist")).replace("\\", "/") for p in (root / "dist").rglob("*") if p.is_file()) \
        if (root / "dist").exists() else []
    return cfg, packages, pkg, models, puzzles, dist


def violations(root: Path, cfg, packages, pkg, models, puzzles, dist) -> list[str]:
    out = []
    allowed = set(cfg["allowed_in_product"])
    for p in packages:
        if not p["license"]:
            out.append(f"{p['name']} {p['version']}: no license recorded in package-lock.json")
        elif not p["dev"] and (p["license"] not in allowed or is_copyleft(p["license"], cfg)):
            out.append(f"{p['name']} {p['version']}: {p['license']} is bundled in the app but not on the allowlist")
    want = cfg["app"]["license"]
    lic = root / "LICENSE"
    first = lic.read_text().lstrip().splitlines()[0].strip() if lic.exists() and lic.read_text().strip() else ""
    if not lic.exists():
        out.append(f"LICENSE file is missing, but config/licenses.json says pawnstorm is {want}")
    elif first != f"{want} License":
        out.append(f"LICENSE file starts with {first!r}, but config/licenses.json says pawnstorm is {want}")
    for e in cfg["embedded"]:
        if e["license"] not in allowed:
            out.append(f"{e['name']} (inside {e['inside']}): {e['license']} is bundled but not on the allowlist")
    for m in models:
        if not m.get("license"):
            out.append(f"model {m['id']}: no license")
        if not m.get("license_check"):
            out.append(f"model {m['id']}: no license_check (where and when the license was checked)")
        elif is_copyleft(m.get("license", ""), cfg):
            out.append(f"model {m['id']}: {m['license']} is copyleft")
    for a in cfg["artwork"]:
        if a["license"] != "none needed" and (a["license"] not in allowed or is_copyleft(a["license"], cfg)):
            out.append(f"artwork {a['name']}: {a['license']} is not allowed in the product")
    for d in cfg["data"]:
        lic = puzzles.get("license") if d.get("license_from") == "fixtures/puzzles/source.json" else d.get("license", "")
        if d.get("license_from") and lic not in allowed:
            out.append(f"data {d['name']} (puzzle source): license {lic!r} is not on the allowlist")
        if not (root / d["file"]).exists() and d["file"] != "fixtures/puzzles.jsonl":
            out.append(f"data {d['name']}: {d['file']} does not exist")
    deps = {**pkg.get("dependencies", {}), **pkg.get("devDependencies", {})}
    for b in cfg["bench_only"]:
        for word in b["match"]:
            for dep in deps:
                if word in dep.lower():
                    out.append(f"{dep}: {b['name']} ({b['license']}) is bench-only and must not be a package dependency")
            for f in dist:
                if word in f.lower():
                    out.append(f"dist/{f}: {b['name']} ({b['license']}) is bench-only and must not be in the build")
    for f in dist:
        if not any(fnmatch.fnmatch(f, r["pattern"]) for r in cfg["dist_files"]):
            out.append(f"dist/{f}: not in the inventory (config/licenses.json dist_files)")
    bundled = {p["name"] for p in packages if not p["dev"]} | {"app"} | {e["name"] for e in cfg["embedded"]}
    for r in cfg["dist_files"]:
        for src in r["from"]:
            if src not in bundled:
                out.append(f"dist_files {r['pattern']}: comes from {src}, which is not a bundled package")
    return out


def render(cfg, packages, models, puzzles, dist) -> str:
    L = ["# Licenses", "",
         "Generated by `python3 scripts/license_audit.py --write` from `package-lock.json`, `scripts/model_manifest.json`,",
         "`config/licenses.json`, `fixtures/puzzles/source.json` and the production build (`dist/`). Do not edit by hand;",
         "`scripts/test.sh` fails when this file is out of date.", "",
         f"pawnstorm itself: {cfg['app']['license']}. {cfg['app']['note']}", "",
         "## Bundled in the app", "",
         "These end up in `dist/`, the only thing a visitor's browser loads from this site.", "",
         "| Package | Version | License |", "|---|---|---|"]
    for p in packages:
        if not p["dev"]:
            L.append(f"| `{p['name']}` | {p['version']} | {p['license']} |")
    for e in cfg["embedded"]:
        L.append(f"| {e['name']} (inside `{e['inside']}`) | | {e['license']} |")
    L += ["", "Files in `dist/` (names carry a content hash) and where they come from:", "", "| File | From |", "|---|---|"]
    for r in cfg["dist_files"]:
        L.append(f"| `{r['pattern']}` | {', '.join(r['from'])} |")
    L += ["", "## Development only", "",
          "Build and test tools. They never reach `dist/`.", "", "| Package | Version | License |", "|---|---|---|"]
    for p in packages:
        if p["dev"]:
            L.append(f"| `{p['name']}` | {p['version']} | {p['license'] or '**none**'} |")
    L += ["", "## Models", "",
          "Bundled presets are pinned by repository, revision and sha256. Their weights are never part of `dist/`:",
          "the browser downloads them from Hugging Face when you first use one. Models you add yourself are yours",
          "to check, and the app says so.", "",
          "| Model | Repository | License | Notice | Checked |", "|---|---|---|---|---|"]
    for m in models:
        L.append(f"| {m['name']} (`{m['id']}`) | [{m['repo']}](https://huggingface.co/{m['repo']}/tree/{m['revision']}) | {m['license']} | "
                 f"{cfg['model_notice'].get(m['id'], '')} | {m.get('license_check', '').replace('|', '/')} |")
    L += ["", "## Pieces, fonts and artwork", "", "| Item | License | Source | Note |", "|---|---|---|---|"]
    for a in cfg["artwork"]:
        L.append(f"| {a['name']} | {a['license']} | {a['source']} | {a.get('note', '')} |")
    L += ["", "## Opening suite and puzzle data", "", "| Data | File | License | Source |", "|---|---|---|---|"]
    for d in cfg["data"]:
        if d.get("license_from"):
            lic = puzzles["license"]
            src = f"{d['source']}, revision `{puzzles['revision']}`, file sha256 `{puzzles['file_sha256']}`"
        else:
            lic, src = d["license"], d["source"]
        L.append(f"| {d['name']} | `{d['file']}` | {lic} | {src} |")
    L += ["", "## Bench-only (never bundled)", "",
          "Used on the building host for fixtures and benchmarks. Never a package dependency, never in `dist/`;",
          "the audit and the A26 build audit both check this.", "", "| Tool | License | Use |", "|---|---|---|"]
    for b in cfg["bench_only"]:
        L.append(f"| {b['name']} | {b['license']} | {b['use']} |")
    return "\n".join(L) + "\n"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", default=str(Path(__file__).resolve().parents[1]))
    ap.add_argument("--write", action="store_true")
    a = ap.parse_args()
    root = Path(a.root)
    data = collect(root)
    if not data[5]:
        print("VIOLATION: dist/ is empty or missing: build the app first (npm run build)")
        return 1
    text = render(data[0], data[1], data[3], data[4], data[5])
    md = root / "docs/LICENSES.md"
    if a.write:
        md.parent.mkdir(parents=True, exist_ok=True)
        md.write_text(text)
    bad = violations(root, *data)
    if not md.exists() or md.read_text() != text:
        bad.append("docs/LICENSES.md is out of date: run python3 scripts/license_audit.py --write")
    for v in bad:
        print(f"VIOLATION: {v}")
    if bad:
        print(f"license audit FAILED ({len(bad)} violations)")
        return 1
    n = len(data[1])
    print(f"license audit OK: {n} packages ({sum(not p['dev'] for p in data[1])} bundled), {len(data[3])} models, "
          f"{len(data[5])} dist files, {len(data[0]['bench_only'])} bench-only tools")
    return 0


if __name__ == "__main__":
    sys.exit(main())
