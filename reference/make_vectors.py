"""Writes vectors/bridge.json. Needs numpy. Deterministic."""
import json, random, pathlib, numpy as np
from collections import Counter
from bridge_check import *
random.seed(7)
CH = {"supports": [[0,0],[100,0]], "loads": [[50,0,0,-10000]], "required_links": [[0,0,50,0],[50,0,100,0]]}
def solve(ch, pts, links):
    at = {tuple(p): i for i, p in enumerate(pts)}; fixed = {at[tuple(s)] for s in ch["supports"]}
    free = [i for i in range(len(pts)) if i not in fixed]; row = {p: k for k, p in enumerate(free)}
    A = np.zeros((2*len(free), len(links))); b = np.zeros(2*len(free))
    for k, (a, c) in enumerate(links):
        for p, o in ((a, c), (c, a)):
            if p in row:
                for d in (0, 1): A[2*row[p]+d, k] = pts[o][d]-pts[p][d]
    for x, y, fx, fy in ch["loads"]:
        b[2*row[at[(x, y)]]] -= fx; b[2*row[at[(x, y)]]+1] -= fy
    return [int(round(v*S)) for v in np.linalg.lstsq(A, b, rcond=None)[0]]
def make(name, pts, links, start, steps, mutate=None):
    P, L, m = canonical(pts, links); q = solve(CH, P, L)
    order = {"start": sorted(m[i] for i in start), "steps": [[m[i] for i in s] for s in steps]}
    v = {"name": name, "challenge": CH, "points": P, "links": [list(l) for l in L], "forces": q, "order": order}
    if mutate: mutate(v)
    code, score = check(v["challenge"], v["points"], v["links"], v["forces"], v["order"])
    v["forces"] = [str(x) for x in v["forces"]]
    v["expect"] = {"code": code, "score_mm": score, "design_id": design_id(v["points"], v["links"]) if code == "OK" else None}
    return v
V = []
def king(h, x=50): return [[0,0],[100,0],[50,0],[x,h]]
KL = [(0,3),(3,1),(3,2),(0,2),(2,1)]; KO = ((0,2), [(3,0,2),(1,3,2)])
for h in (40,30,25,20,19,-20,-10): V.append(make(f"king_{h}", king(h), KL, *KO))
V.append(make("king_shuffled_input", [[50,20],[50,0],[100,0],[0,0]], [(0,3),(0,2),(0,1),(3,1),(1,2)], (3,1), [(0,3,1),(2,0,1)]))
V.append(make("warren", [[0,0],[100,0],[50,0],[25,25],[75,25]], [(0,3),(3,4),(4,1),(3,2),(2,4),(0,2),(2,1)], (0,3), [(2,0,3),(4,3,2),(1,4,2)]))
def mut(n, f): V.append(make(n, king(30), KL, *KO, mutate=f))
mut("bad_force", lambda v: v["forces"].__setitem__(1, v["forces"][1]//2))
mut("duplicate_link", lambda v: (v["links"].insert(1, v["links"][0]), v["forces"].insert(1, 0)))
mut("unsorted_points", lambda v: v["points"].reverse())
mut("missing_deck", lambda v: (v["links"].pop(0), v["forces"].pop(0)))
mut("force_count", lambda v: v["forces"].pop())
mut("force_overflow", lambda v: v["forces"].__setitem__(0, 10**30))
mut("strength", lambda v: v["forces"].__setitem__(0, 10**10))
mut("order_gap", lambda v: v["order"]["steps"].pop())
mut("order_bad_index", lambda v: v["order"]["steps"].__setitem__(0, [99,0,1]))
mut("out_of_range", lambda v: v["points"].__setitem__(0, [-5000,0]))
while len(V) < 1000:
    pts = [[0,0],[50,0]]; links = {(0,1)}; steps = []
    n = random.randint(1, 5)
    for _ in range(n):
        p = [random.randint(0,100), random.randint(-60,60)]
        i, j = random.sample(range(len(pts)), 2); k = len(pts)
        if p in pts or p == [100,0]: break
        pts.append(p); links |= {(i,k),(j,k)}; steps.append((k,i,j))
    k = len(pts); pts.append([100,0]); j = random.randrange(2, k) if k > 2 else 0
    links |= {(1,k),(j,k)}; steps.append((k,1,j))
    V.append(make(f"random_{len(V)}", pts, sorted(links), (0,1), steps))
pathlib.Path(__file__).parent.parent.joinpath("vectors/bridge.json").write_text(json.dumps(V, separators=(",", ":")))
print(len(V), Counter(v["expect"]["code"] for v in V))
