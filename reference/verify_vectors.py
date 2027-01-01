"""Runs the reference checker against vectors/bridge.json. Needs no packages."""
import json, pathlib
from bridge_check import check, design_id
V = json.loads(pathlib.Path(__file__).parent.parent.joinpath("vectors/bridge.json").read_text())
for v in V:
    code, score = check(v["challenge"], v["points"], v["links"], [int(q) for q in v["forces"]], v["order"])
    did = design_id(v["points"], v["links"]) if code == "OK" else None
    if {"code": code, "score_mm": score, "design_id": did} != v["expect"]: raise SystemExit(f"{v['name']}: got {code} {score} {did}")
if len(V) != 1000: raise SystemExit(f"expected 1000 vectors, found {len(V)}")
print(f"reference: {len(V)} vectors match")
