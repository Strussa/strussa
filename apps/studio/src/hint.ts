// Finds the smallest change that makes a failing design hold, by trying changes and asking the checker.
import type { Point } from "@strussa/core";
import { addBeam, linkBetween, movePoint, snap, tidy } from "./design.ts";
import { evaluate, type Result } from "./evaluate.ts";
import type { Design, Level } from "./levels.ts";

export type Fix = { text: string; from: Point; to: Point; kind: "beam" | "move"; next: Design };

export function findFix(lv: Level, drawing: Design, budgetMs = 300): Fix | null {
  const d = tidy(lv, drawing), stop = performance.now() + budgetMs, n = d.points.length;
  let best: Fix | null = null, lowest = Infinity;
  const attempt = (next: Design | string, fix: Omit<Fix, "next">, cost: (r: Result) => number) => {
    if (typeof next === "string" || performance.now() > stop) return;
    const r = evaluate(lv, next);
    if (r.code === "OK" && cost(r) < lowest) { lowest = cost(r); best = { ...fix, next }; }
  };
  // One more beam is the easiest change to understand, so try that first.
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
    if (linkBetween(d, a, b) < 0) attempt(addBeam(d, a, d.points[b]), { kind: "beam", from: d.points[a], to: d.points[b], text: "Add this beam and it will hold." }, (r) => r.length);
  }
  if (best) return best;
  // Otherwise move one joint, starting with those on the busiest beam.
  const r = evaluate(lv, d), busy: number[] = r.busiest >= 0 ? d.links[r.busiest] : [];
  const movable = d.points.map((_, i) => i).filter((i) => i >= lv.start.points.length).sort((i, j) => Number(busy.includes(j)) - Number(busy.includes(i)));
  for (const far of [3, 6, 10, 15, 20, 30]) {
    for (const i of movable) {
      for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        const from = d.points[i], to = snap(lv, from[0] + dx * far, from[1] + dy * far);
        attempt(movePoint(lv, d, i, to), { kind: "move", from, to, text: "Move this joint here and it will hold." }, (r) => Math.max(...r.percent!));
      }
    }
    if (best) return best;                                           // the smallest move that works, and the strongest of those
  }
  return best;
}
