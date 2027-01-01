import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { check, designId, type BuildOrder, type Challenge, type Link, type Point } from "./index.ts";

export type Vector = {
  name: string; challenge: Challenge; points: Point[]; links: Link[]; forces: string[]; order: BuildOrder;
  expect: { code: string; score_mm: number; design_id: string | null };
};
const V: Vector[] = JSON.parse(readFileSync(new URL("../../vectors/bridge.json", import.meta.url), "utf8"));

test(`matches the reference on all ${V.length} vectors`, () => {
  assert.equal(V.length, 1000);
  for (const v of V) {
    const r = check(v.challenge, v.points, v.links, v.forces.map(BigInt), v.order);
    assert.equal(r.code, v.expect.code, v.name);
    assert.equal(r.score, v.expect.score_mm, v.name);
    if (r.code === "OK") assert.equal(designId(v.points, v.links), v.expect.design_id, v.name);
  }
});

test("rejects numbers a design's bytes cannot hold", () => {
  const v = V.find((v) => v.name === "king_30")!;
  const run = (points: Point[], links = v.links) => check(v.challenge, points, links, v.forces.map(BigInt), v.order).code;
  assert.equal(run(v.points), "OK");
  for (const bad of [0.5, NaN]) assert.equal(run(v.points.map((p, i): Point => (i === 1 ? [p[0], bad] : p))), "RANGE");
  assert.equal(run(v.points, v.links.map((l, i): Link => (i === 0 ? [0, 0.5] : l))), "NOT_CANONICAL");
});
