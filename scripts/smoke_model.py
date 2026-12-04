#!/usr/bin/env python3
"""Print the preset id the real-model smoke runs: the shipped default opponent (config/models.json
"defaultOpponent", D1) when it is a model, otherwise the first manifest preset marked "ci"."""
import json
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
cfg = json.loads((ROOT / "config/models.json").read_text())
default = cfg.get("defaultOpponent", "")
if default.startswith("preset:"):
    print(default.split(":", 1)[1])
else:
    print(next(m["id"] for m in json.loads((ROOT / "scripts/model_manifest.json").read_text())["models"] if m["ci"]))
