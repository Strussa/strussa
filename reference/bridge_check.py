"""Reference bridge checker. Integer-only. Every port (TypeScript, Rust, Solidity) must match it."""
import hashlib, struct
from math import isqrt
S = 10**6                 # force-density scale
T = 100_000               # newtons: tension limit, and upper limit in compression
K = 40_000_000            # newton-decimetres^2: compression limit is K / length^2
TOL_PPM = 100             # allowed imbalance per point, parts per million of total load
MAX_COORD, MAX_Q = 1000, 10**11
MAX_POINTS, MAX_LINKS = 32, 60

def canonical(points, links):
    """Sort points, renumber links, sort links. Returns (points, links, old->new map)."""
    idx = sorted(range(len(points)), key=lambda i: tuple(points[i]))
    new = {o: n for n, o in enumerate(idx)}
    return [list(points[i]) for i in idx], sorted(sorted((new[a], new[b])) for a, b in links), new

def design_id(points, links):
    """Same bytes, same ID, on every chain. Input must be canonical. Integers are little-endian."""
    b = b"strussa:design:v1" + bytes([1, len(points), len(links)])      # 1 = bridge network type
    for x, y in points: b += struct.pack("<hh", x, y)
    for a, c in links: b += bytes([a, c])
    return hashlib.sha256(b).hexdigest()

def check(ch, points, links, forces, order):
    """ch: supports, loads [[x,y,fx,fy]], required_links [[x1,y1,x2,y2]]. Returns (code, score_mm)."""
    if not (2 <= len(points) <= MAX_POINTS and 1 <= len(links) <= MAX_LINKS): return "SIZE", 0
    if any(abs(v) > MAX_COORD for p in points for v in p): return "RANGE", 0
    if any(tuple(points[i]) >= tuple(points[i+1]) for i in range(len(points)-1)): return "NOT_CANONICAL", 0
    if any(not (0 <= a < b < len(points)) for a, b in links): return "NOT_CANONICAL", 0
    if any(tuple(links[i]) >= tuple(links[i+1]) for i in range(len(links)-1)): return "NOT_CANONICAL", 0
    at = {tuple(p): i for i, p in enumerate(points)}; L = {tuple(l) for l in links}
    if any(tuple(s) not in at for s in ch["supports"]) or any((x, y) not in at for x, y, _, _ in ch["loads"]): return "MISSING_POINT", 0
    for x1, y1, x2, y2 in ch["required_links"]:
        a, b = at.get((x1, y1)), at.get((x2, y2))
        if a is None or b is None or (min(a, b), max(a, b)) not in L: return "MISSING_LINK", 0
    fixed = {at[tuple(s)] for s in ch["supports"]}
    if len(forces) != len(links) or any(abs(q) > MAX_Q for q in forces): return "FORCES", 0
    r = [[0, 0] for _ in points]; total = 0; score = 0
    for x, y, fx, fy in ch["loads"]:
        i = at[(x, y)]; r[i][0] += fx*S; r[i][1] += fy*S; total += abs(fx) + abs(fy)
    for (a, b), q in zip(links, forces):
        dx, dy = points[b][0]-points[a][0], points[b][1]-points[a][1]; L2 = dx*dx + dy*dy
        r[a][0] += q*dx; r[a][1] += q*dy; r[b][0] -= q*dx; r[b][1] -= q*dy
        n2 = q*q*L2                                     # strength first: keeps the next product inside 128 bits
        if n2 > (T*S)**2: return "STRENGTH", 0
        if q < 0 and n2*L2*L2 > (K*S)**2: return "BUCKLING", 0
        score += isqrt(L2*10_000)
    for i, (x, y) in enumerate(r):
        if i not in fixed and max(abs(x), abs(y))*10**6 > TOL_PPM*total*S: return "BALANCE", 0
    if not order["steps"] and len(points) > 2: return "RIGIDITY", 0
    s = tuple(order["start"])
    if s not in L: return "RIGIDITY", 0
    seen = set(s)
    for n, p, o in order["steps"]:
        if not all(0 <= v < len(points) for v in (n, p, o)): return "RIGIDITY", 0
        if n in seen or p not in seen or o not in seen: return "RIGIDITY", 0
        if (min(n, p), max(n, p)) not in L or (min(n, o), max(n, o)) not in L: return "RIGIDITY", 0
        ux, uy = points[p][0]-points[n][0], points[p][1]-points[n][1]
        wx, wy = points[o][0]-points[n][0], points[o][1]-points[n][1]
        if ux*wy == uy*wx: return "RIGIDITY", 0
        seen.add(n)
    if len(seen) != len(points): return "RIGIDITY", 0
    return "OK", score
