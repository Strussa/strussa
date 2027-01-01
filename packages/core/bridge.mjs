// Independent port of reference/bridge_check.py. Integer-only (BigInt).
import { createHash } from "node:crypto";
const S = 10n ** 6n, T = 100000n, K = 40000000n, TOL_PPM = 100n, MAX_COORD = 1000, MAX_Q = 10n ** 11n;
const abs = (v) => (v < 0n ? -v : v), max = (a, b) => (a > b ? a : b);
const cmp = (a, b) => a[0] - b[0] || a[1] - b[1];
export function isqrt(n) { if (n < 2n) return n; let x = n, y = (x + 1n) / 2n; while (y < x) { x = y; y = (x + n / x) / 2n; } return x; }
export function designId(points, links) {
  const head = Buffer.concat([Buffer.from("strussa:design:v1"), Buffer.from([1, points.length, links.length])]);
  const p = Buffer.alloc(points.length * 4);
  points.forEach(([x, y], i) => { p.writeInt16LE(x, i * 4); p.writeInt16LE(y, i * 4 + 2); });
  return createHash("sha256").update(Buffer.concat([head, p, Buffer.from(links.flat())])).digest("hex");
}
export function check(ch, points, links, forces, order) {
  const no = (code) => ({ code, score: 0 }), N = points.length;
  if (N < 2 || N > 32 || links.length < 1 || links.length > 60) return no("SIZE");
  if (points.flat().some((v) => Math.abs(v) > MAX_COORD)) return no("RANGE");
  for (let i = 1; i < N; i++) if (cmp(points[i - 1], points[i]) >= 0) return no("NOT_CANONICAL");
  if (links.some(([a, b]) => !(a >= 0 && a < b && b < N))) return no("NOT_CANONICAL");
  for (let i = 1; i < links.length; i++) if (cmp(links[i - 1], links[i]) >= 0) return no("NOT_CANONICAL");
  const at = new Map(points.map((p, i) => [p.join(), i])), key = (a, b) => `${Math.min(a, b)}-${Math.max(a, b)}`;
  const set = new Set(links.map(([a, b]) => key(a, b))), idx = (x, y) => at.get(`${x},${y}`);
  if (ch.supports.some(([x, y]) => idx(x, y) === undefined) || ch.loads.some(([x, y]) => idx(x, y) === undefined)) return no("MISSING_POINT");
  for (const [x1, y1, x2, y2] of ch.required_links) { const a = idx(x1, y1), b = idx(x2, y2); if (a === undefined || b === undefined || !set.has(key(a, b))) return no("MISSING_LINK"); }
  const fixed = new Set(ch.supports.map(([x, y]) => idx(x, y)));
  if (forces.length !== links.length || forces.some((q) => abs(q) > MAX_Q)) return no("FORCES");
  const r = points.map(() => [0n, 0n]); let total = 0n, score = 0n;
  for (const [x, y, fx, fy] of ch.loads) { const i = idx(x, y); r[i][0] += BigInt(fx) * S; r[i][1] += BigInt(fy) * S; total += abs(BigInt(fx)) + abs(BigInt(fy)); }
  for (let k = 0; k < links.length; k++) {
    const [a, b] = links[k], q = forces[k], dx = BigInt(points[b][0] - points[a][0]), dy = BigInt(points[b][1] - points[a][1]), L2 = dx * dx + dy * dy;
    r[a][0] += q * dx; r[a][1] += q * dy; r[b][0] -= q * dx; r[b][1] -= q * dy;
    const n2 = q * q * L2;
    if (n2 > (T * S) ** 2n) return no("STRENGTH");
    if (q < 0n && n2 * L2 * L2 > (K * S) ** 2n) return no("BUCKLING");
    score += isqrt(L2 * 10000n);
  }
  for (let i = 0; i < N; i++) if (!fixed.has(i) && max(abs(r[i][0]), abs(r[i][1])) * 1000000n > TOL_PPM * total * S) return no("BALANCE");
  if (!order.steps.length && N > 2) return no("RIGIDITY");
  if (!(order.start[0] < order.start[1]) || !set.has(key(...order.start))) return no("RIGIDITY");
  const seen = new Set(order.start);
  for (const [n, p, o] of order.steps) {
    if ([n, p, o].some((v) => !(v >= 0 && v < N)) || seen.has(n) || !seen.has(p) || !seen.has(o) || !set.has(key(n, p)) || !set.has(key(n, o))) return no("RIGIDITY");
    const u = [points[p][0] - points[n][0], points[p][1] - points[n][1]], w = [points[o][0] - points[n][0], points[o][1] - points[n][1]];
    if (u[0] * w[1] === u[1] * w[0]) return no("RIGIDITY");
    seen.add(n);
  }
  return seen.size === N ? { code: "OK", score: Number(score) } : no("RIGIDITY");
}
