// Writes cases.json: bridges for the real challenge with 20 and 60 links, solved by @strussa/core. Run: node ports/solana-measure/make-cases.ts
import { writeFileSync } from "node:fs";
import { canonicalize, check, designId, findBuildOrder, solve, type Challenge, type Link, type Point } from "../../packages/core/index.ts";

const challenge: Challenge = { supports: [[0, 0], [100, 0]], loads: [[50, 0, 0, -10000]], required_links: [[0, 0, 50, 0], [50, 0, 100, 0]] };

/** An arch of triangles from bank to bank, with the middle of the deck hung from its top. One spare link. */
function arch(joints: number, rise: number, depth: number): { points: Point[]; links: Link[] } {
  const strip = joints - 1, points: Point[] = [], links: Link[] = [];
  for (let i = 0; i < strip; i++) {
    const x = Math.round((100 * i) / (strip - 1)), end = i === 0 || i === strip - 1;
    points.push([x, end ? 0 : Math.round(rise * (1 - Math.abs(x - 50) / 50)) + (i % 2 ? depth : 0)]);
    if (i > 0) links.push([i - 1, i]);
    if (i > 1) links.push([i - 2, i]);
  }
  const middle = points.push([50, 0]) - 1, top = strip >> 1;
  links.push([0, middle], [middle, strip - 1], [top - 1, middle], [top, middle], [top + 1, middle]);
  return { points, links };
}

const cases = [[10, 20], [30, 60]].map(([joints, want]) => {
  for (let rise = 15; rise <= 60; rise++) for (let depth = 3; depth <= 20; depth++) {
    const raw = arch(joints, rise, depth), d = canonicalize(raw.points, raw.links);
    if (d.links.length !== want) throw new Error(`expected ${want} links, got ${d.links.length}`);
    const forces = solve(challenge, d.points, d.links), order = findBuildOrder(d.points, d.links);
    if (!forces || !order) continue;
    const r = check(challenge, d.points, d.links, forces, order);
    if (r.code !== "OK") continue;
    return { name: `arch_${want}`, challenge, points: d.points, links: d.links, forces: forces.map(String), order,
      expect: { code: r.code, score_mm: r.score, design_id: designId(d.points, d.links) } };
  }
  throw new Error(`no passing bridge with ${want} links`);
});

// The most work a passing design can ask for: the most joints, spread to the corners, so every square root is long.
// Every link is slightly squeezed, so the buckling sum runs too. A huge load resting on a support widens the balance
// tolerance enough to allow that. It is not a real challenge.
{
  const raw: Point[] = [[-1000, -1000], [1000, 1000]], links: Link[] = [[0, 1]];
  for (let i = 0; raw.length < 31; i++) {
    raw.push(i % 2 ? [-1000 + i, 1000 - i] : [1000 - i, -1000 + i]);
    links.push([0, raw.length - 1], [1, raw.length - 1]);
  }
  links.push([2, 3]);
  const d = canonicalize(raw, links), idle: Challenge = { supports: [[-1000, -1000], [1000, 1000]], loads: [[-1000, -1000, 0, -2_000_000_000]], required_links: [] };
  const forces = d.links.map(() => -1000n), order = findBuildOrder(d.points, d.links)!, r = check(idle, d.points, d.links, forces, order);
  if (r.code !== "OK" || d.links.length !== 60) throw new Error(`longest case: ${r.code}, ${d.links.length} links`);
  cases.push({ name: "longest_60", challenge: idle, points: d.points, links: d.links, forces: forces.map(String), order,
    expect: { code: r.code, score_mm: r.score, design_id: designId(d.points, d.links) } });
}
writeFileSync(new URL("cases.json", import.meta.url), JSON.stringify(cases) + "\n");
for (const c of cases) console.log(c.name, c.points.length, "points", c.links.length, "links", c.expect.score_mm, "mm", c.forces.filter((q) => q !== "0").length, "loaded");
