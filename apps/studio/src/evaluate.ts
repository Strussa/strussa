// Turns a drawing into a verdict. The verdict is always the core checker's, never the studio's.
import { canonicalize, check, designId, findBuildOrder, linkUse, solve, type Code } from "@strussa/core";
import { CHALLENGE, tidy, type Design } from "./design.ts";

export type Result = {
  code: Code;
  /** Total beam length in millimetres, counted as the protocol counts it, whether or not the bridge passes. */
  length: number;
  /** Load on each beam of the drawing as a percentage of its limit. Null if the beams cannot carry the load at all. Display only. */
  percent: number[] | null;
  busiest: number;
  id: string | null;
};

export function evaluate(drawing: Design): Result {
  const d = tidy(drawing);                                           // keeps beam order, so beam numbers still match the drawing
  const c = canonicalize(d.points, d.links);
  const forces = solve(CHALLENGE, c.points, c.links), order = findBuildOrder(c.points, c.links);
  const verdict = check(CHALLENGE, c.points, c.links, forces ?? c.links.map(() => 0n), order ?? { start: [0, 0], steps: [] });
  const length = d.links.reduce((sum, [a, b]) => sum + Math.floor(100 * Math.hypot(d.points[a][0] - d.points[b][0], d.points[a][1] - d.points[b][1])), 0);
  let percent: number[] | null = null;
  if (forces) {
    const use = linkUse(c.points, c.links, forces).percent, at = new Map(c.links.map((l, k) => [l.join(), k]));
    percent = d.links.map(([a, b]) => {
      const [p, q] = [c.newIndex[a], c.newIndex[b]];
      return use[at.get([Math.min(p, q), Math.max(p, q)].join())!];
    });
  }
  return {
    code: verdict.code,
    length: verdict.code === "OK" ? verdict.score : length,
    percent,
    busiest: percent ? percent.indexOf(Math.max(...percent)) : -1,
    id: verdict.code === "OK" ? designId(c.points, c.links) : null,
  };
}

const metres = (mm: number) => (mm / 1000).toFixed(3);
export const formatLength = (mm: number) => `${metres(mm)} m`;

/** One sentence that tells the player what to do next. */
export function advice(r: Result, beams: number): string {
  if (beams <= 2) return "Drag from a joint to draw a beam. Start by making a triangle.";
  if (r.code === "OK") return "Looks strong. Run the load test.";
  if (r.code === "STRENGTH") return "The red beam carries too much. Give the load another path.";
  if (r.code === "BUCKLING") return "The red beam is squeezed until it bends. Make it shorter, or share its load.";
  return "Part of the bridge can still swing. Brace every joint with triangles.";
}
