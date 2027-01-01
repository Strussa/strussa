// Finds the proof for a design. Floats are allowed here because check() re-checks the answer in whole numbers.
import type { BuildOrder, Challenge, Link, Point } from "./bridge.ts";

const SCALE = 1e6, MAX_TENSION = 100_000, BUCKLING = 40_000_000;   // same limits as bridge.ts, in newtons and decimetres
const dot = (a: Float64Array, b: Float64Array) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

/**
 * What each link carries, ready for check(). Returns null if a support or load point is absent, or if the links cannot carry the load.
 * With spare links many answers balance. This one has the smallest sum of squares, like reference/make_vectors.py.
 */
export function solve(ch: Challenge, points: readonly Point[], links: readonly Link[]): bigint[] | null {
  const find = (x: number, y: number) => points.findIndex((p) => p[0] === x && p[1] === y);
  const supports = ch.supports.map(([x, y]) => find(x, y)), loaded = ch.loads.map(([x, y]) => find(x, y));
  if (supports.includes(-1) || loaded.includes(-1)) return null;

  // One equation per free point and direction: link forces plus load equal zero.
  const need = points.map(() => [0, 0]), q = new Float64Array(links.length);
  ch.loads.forEach(([, , fx, fy], i) => { need[loaded[i]][0] -= fx; need[loaded[i]][1] -= fy; });
  const biggest = Math.max(0, ...need.flat().map(Math.abs));

  // Make the equations perpendicular one by one (Gram-Schmidt). The answer is then a plain sum.
  const basis: { row: Float64Array; value: number }[] = [];
  for (let i = 0; i < points.length; i++) {
    if (supports.includes(i)) continue;
    for (const d of [0, 1]) {
      const row = new Float64Array(links.length);
      links.forEach(([a, b], k) => { if (a === i || b === i) row[k] = points[a === i ? b : a][d] - points[i][d]; });
      const before = Math.sqrt(dot(row, row));
      let value = need[i][d];
      for (let pass = 0; pass < 2; pass++) {                        // the second pass removes rounding error
        for (const e of basis) {
          const c = dot(row, e.row);
          for (let k = 0; k < row.length; k++) row[k] -= c * e.row[k];
          value -= c * e.value;
        }
      }
      const size = Math.sqrt(dot(row, row));
      if (size <= 1e-9 * before) {                                  // repeats earlier equations, so the load must agree with them
        if (Math.abs(value) > 1e-6 * biggest) return null;
        continue;
      }
      for (let k = 0; k < row.length; k++) row[k] /= size;
      value /= size;
      basis.push({ row, value });
      for (let k = 0; k < q.length; k++) q[k] += value * row[k];
    }
  }
  return Array.from(q, (v) => BigInt(Math.round(v * SCALE)));
}

/** An order that builds the design one point at a time, or null. Null can also mean a sound design the protocol cannot accept. */
export function findBuildOrder(points: readonly Point[], links: readonly Link[]): BuildOrder | null {
  const near: number[][] = points.map(() => []);
  for (const [a, b] of links) { near[a].push(b); near[b].push(a); }
  const inLine = (n: number, p: number, o: number) =>
    (points[p][0] - points[n][0]) * (points[o][1] - points[n][1]) === (points[p][1] - points[n][1]) * (points[o][0] - points[n][0]);

  // Adding a point never blocks another, so taking any available point is enough. Only the starting link matters.
  for (const [a, b] of links) {
    const seen = new Set([a, b]), steps: BuildOrder["steps"] = [];
    for (let grew = true; grew;) {
      grew = false;
      for (let n = 0; n < points.length; n++) {
        if (seen.has(n)) continue;
        const known = near[n].filter((p) => seen.has(p));
        // If any two known neighbours work, one of them works with the first.
        const o = known.find((p) => !inLine(n, known[0], p));
        if (o === undefined) continue;
        steps.push([n, known[0], o]);
        seen.add(n);
        grew = true;
      }
    }
    if (seen.size === points.length) return { start: [Math.min(a, b), Math.max(a, b)], steps };
  }
  return null;
}

/** For display only, never for a verdict. Each link's load as a percentage of its limit, and the busiest link (-1 if there are none). */
export function linkUse(points: readonly Point[], links: readonly Link[], forces: readonly bigint[]): { busiest: number; percent: number[] } {
  const percent = links.map(([a, b], k) => {
    const length2 = (points[b][0] - points[a][0]) ** 2 + (points[b][1] - points[a][1]) ** 2, q = Number(forces[k]);
    const newtons = (Math.abs(q) * Math.sqrt(length2)) / SCALE;
    return (100 * newtons) / (q < 0 ? Math.min(MAX_TENSION, BUCKLING / length2) : MAX_TENSION);
  });
  return { busiest: percent.reduce((best, p, k) => (best < 0 || p > percent[best] ? k : best), -1), percent };
}
