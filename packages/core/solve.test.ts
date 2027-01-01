import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { canonicalize, check, designId, findBuildOrder, linkUse, solve, type Challenge, type Link, type Point } from "./index.ts";
import type { Vector } from "./vectors.test.ts";

const V: Vector[] = JSON.parse(readFileSync(new URL("../../vectors/bridge.json", import.meta.url), "utf8"));
const OK = V.filter((v) => v.expect.code === "OK");
const king = V.find((v) => v.name === "king_30")!;

test(`solve then check accepts all ${OK.length} OK designs`, () => {
  assert.ok(OK.length > 200);
  for (const v of OK) {
    const forces = solve(v.challenge, v.points, v.links), order = findBuildOrder(v.points, v.links);
    assert.ok(forces && order, v.name);
    assert.deepEqual(check(v.challenge, v.points, v.links, forces, order), { code: "OK", score: v.expect.score_mm }, v.name);
    forces.forEach((q, k) => assert.ok(Math.abs(Number(q - BigInt(v.forces[k]))) <= 2, `${v.name} link ${k}`));
  }
});

test("canonicalize gives one ID whatever order the player drew in", () => {
  for (const v of OK) {
    const n = v.points.length, points = [...v.points].reverse();
    const links = [...v.links].reverse().map(([a, b]): Link => [n - 1 - a, n - 1 - b]);
    const c = canonicalize(points, links);
    assert.deepEqual([c.points, c.links], [v.points, v.links], v.name);
    assert.equal(designId(c.points, c.links), v.expect.design_id, v.name);
    points.forEach((p, i) => assert.deepEqual(c.points[c.newIndex[i]], p));
  }
});

test("canonicalize copies its input and leaves duplicates for check to reject", () => {
  const points: Point[] = [[5, 0], [0, 0], [5, 0]], links: Link[] = [[1, 0], [0, 1]];
  const c = canonicalize(points, links);
  assert.deepEqual(points, [[5, 0], [0, 0], [5, 0]]);
  assert.deepEqual(links, [[1, 0], [0, 1]]);
  assert.equal(c.points.length, 3);
  assert.equal(c.links.length, 2);
  assert.equal(check({ supports: [], loads: [], required_links: [] }, c.points, c.links, [0n, 0n], { start: [0, 1], steps: [] }).code, "NOT_CANONICAL");
});

test("solve returns null when nothing can carry the load", () => {
  const deck: Point[] = [[0, 0], [50, 0], [100, 0]];
  assert.equal(solve(king.challenge, deck, [[0, 1], [1, 2]]), null, "flat deck");
  assert.equal(solve(king.challenge, deck, []), null, "no links");
  assert.equal(solve(king.challenge, [[0, 0], [100, 0]], [[0, 1]]), null, "load point missing");
  assert.equal(solve(king.challenge, [[0, 0], [50, 0]], [[0, 1]]), null, "support missing");
});

test("findBuildOrder finds no order for loose or flat designs", () => {
  assert.equal(findBuildOrder([[0, 0], [50, 0], [100, 0]], [[0, 1], [0, 2], [1, 2]]), null, "three in a line");
  assert.equal(findBuildOrder([[0, 0], [0, 50], [50, 0], [50, 50]], [[0, 1], [0, 2], [1, 3], [2, 3]]), null, "square without brace");
  assert.equal(findBuildOrder([[0, 0], [1, 0]], []), null, "no links");
  assert.deepEqual(findBuildOrder([[0, 0], [1, 0]], [[0, 1]]), { start: [0, 1], steps: [] });
});

test("findBuildOrder tries other starts when the first link leads nowhere", () => {
  // Point 0 joins 1 and 3, which are not linked, so link 0-1 is in no triangle.
  const points: Point[] = [[0, 0], [10, 20], [20, 30], [10, -20], [20, -10]];
  const links: Link[] = [[0, 1], [0, 3], [1, 2], [1, 4], [2, 3], [2, 4], [3, 4]];
  const order = findBuildOrder(points, links);
  assert.ok(order);
  assert.deepEqual(order.start, [1, 2]);
  assert.deepEqual(order.steps.map((s) => s[0]).sort(), [0, 3, 4]);
});

test("a full-size bridge still balances", () => {
  // 31 points, 59 links: a long truss at the protocol's size limit.
  const pts: Point[] = [], raw: Link[] = [];
  for (let i = 0; i < 31; i++) pts.push([i * 30 - 450, i % 2 ? 40 : 0]);
  for (let i = 0; i < 30; i++) raw.push([i, i + 1]);
  for (let i = 0; i < 29; i++) raw.push([i, i + 2]);
  const ch: Challenge = { supports: [[-450, 0], [450, 0]], loads: [[-30, 0, 0, -50]], required_links: [] };
  const d = canonicalize(pts, raw), forces = solve(ch, d.points, d.links), order = findBuildOrder(d.points, d.links);
  assert.ok(forces && order);
  assert.equal(d.links.length, 59);
  assert.equal(check(ch, d.points, d.links, forces, order).code, "OK");
});

test("linkUse agrees with the verdict on strength and buckling", () => {
  for (const v of V.filter((v) => ["OK", "STRENGTH", "BUCKLING"].includes(v.expect.code))) {
    const use = linkUse(v.points, v.links, v.forces.map(BigInt));
    assert.equal(use.percent.length, v.links.length);
    assert.equal(use.percent[use.busiest], Math.max(...use.percent));
    if (v.expect.code === "OK") assert.ok(use.percent[use.busiest] <= 100.0001, v.name);
    else assert.ok(use.percent[use.busiest] > 99.9999, v.name);
  }
  const use = linkUse([[0, 0], [10, 0]], [[0, 1]], [1_000_000_000n]);   // 10 kN of tension on a 1 m link
  assert.deepEqual(use, { busiest: 0, percent: [10] });
  assert.deepEqual(linkUse([[0, 0], [20, 0]], [[0, 1]], [-2_500_000_000n]).percent, [50]);   // 50 kN, limit 100
  assert.deepEqual(linkUse([[0, 0], [40, 0]], [[0, 1]], [-312_500_000n]).percent, [50]);     // 12.5 kN, limit 25
  assert.equal(linkUse([], [], []).busiest, -1);
});
