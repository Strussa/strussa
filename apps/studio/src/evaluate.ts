// Turns a drawing into a verdict. The verdict is always the core checker's, never the studio's.
import { canonicalize, check, designId, findBuildOrder, linkUse, solve, type Code, type Point } from "@strussa/core";
import { tidy } from "./design.ts";
import type { Design, Level } from "./levels.ts";

export type Result = {
  code: Code;
  /** Total beam length in millimetres, counted as the protocol counts it, whether or not the bridge passes. */
  length: number;
  /** Load on each beam of the drawing as a percentage of its limit. Null if the beams cannot carry the load at all. Display only. */
  percent: number[] | null;
  busiest: number;
  /** Which beams are squeezed rather than pulled. */
  squeezed: boolean[];
  /** Joints that nothing holds still. A hint for the player, not part of the verdict. */
  loose: Point[];
  id: string | null;
};

export function evaluate(lv: Level, drawing: Design): Result {
  const d = tidy(lv, drawing), ch = lv.challenge;                                           // keeps beam order, so beam numbers still match the drawing
  const c = canonicalize(d.points, d.links);
  const forces = solve(ch, c.points, c.links), order = findBuildOrder(c.points, c.links);
  const verdict = check(ch, c.points, c.links, forces ?? c.links.map(() => 0n), order ?? { start: [0, 0], steps: [] });
  const length = d.links.reduce((sum, [a, b]) => sum + Math.floor(100 * Math.hypot(d.points[a][0] - d.points[b][0], d.points[a][1] - d.points[b][1])), 0);
  let percent: number[] | null = null, squeezed = d.links.map(() => false);
  if (forces) {
    const use = linkUse(c.points, c.links, forces).percent, at = new Map(c.links.map((l, k) => [l.join(), k]));
    const place = d.links.map(([a, b]) => {
      const [p, q] = [c.newIndex[a], c.newIndex[b]];
      return at.get([Math.min(p, q), Math.max(p, q)].join())!;
    });
    percent = place.map((k) => use[k]);
    squeezed = place.map((k) => forces[k] < 0n);
  }
  return {
    code: verdict.code,
    length: verdict.code === "OK" ? verdict.score : length,
    percent,
    squeezed,
    loose: verdict.code === "OK" ? [] : looseJoints(lv, d),
    busiest: percent ? percent.indexOf(Math.max(...percent)) : -1,
    id: verdict.code === "OK" ? designId(c.points, c.links) : null,
  };
}

/** Grows outwards from the supports: a joint is held once two beams in different directions tie it to held joints. */
function looseJoints(lv: Level, d: Design): Point[] {
  const held = new Set(d.points.flatMap((p, i) => (lv.challenge.supports.some((s) => String(s) === String(p)) ? [i] : [])));
  for (let grew = true; grew;) {
    grew = false;
    d.points.forEach(([x, y], i) => {
      if (held.has(i)) return;
      const arms = d.links.flatMap(([a, b]) => (a === i && held.has(b) ? [d.points[b]] : b === i && held.has(a) ? [d.points[a]] : []));
      if (arms.some(([u, v]) => (arms[0][0] - x) * (v - y) !== (arms[0][1] - y) * (u - x))) { held.add(i); grew = true; }
    });
  }
  return d.points.filter((_, i) => !held.has(i));
}

export const formatLength = (mm: number) => `${(mm / 1000).toFixed(3)} m`;

/** One sentence that tells the player what to do next. */
export function advice(r: Result, added: number): string {
  if (added === 0) return "Drag from a joint to draw a beam. Triangles are strong.";
  if (r.code === "OK") return "Looks strong. Run the load test.";
  if (r.code === "STRENGTH") return "The red beam is pulled too hard. Give the load another path.";
  if (r.code === "BUCKLING") return "The red beam is squeezed until it bends. Make it shorter or less flat.";
  return r.loose.length ? "The circled joint can still swing. Tie it to two others." : "Something can still swing. Add a beam to make triangles.";
}
