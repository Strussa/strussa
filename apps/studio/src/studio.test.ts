import test from "node:test";
import assert from "node:assert/strict";
import { addBeam, addPoint, decode, encode, MAX_POINTS, movePoint, removeBeam, removePoint, snap, START, type Change, type Design } from "./design.ts";
import { evaluate } from "./evaluate.ts";
import { createReplay } from "./replay.ts";

const ok = (c: Change): Design => { assert.notEqual(typeof c, "string", String(c)); return c as Design; };
function king(h: number): Design {
  let d = ok(addBeam(START, 0, [50, h]));
  d = ok(addBeam(d, 2, [50, h]));
  return ok(addBeam(d, 1, [50, h]));
}
const play = (d: Design) => {
  const r = createReplay(d, evaluate(d));
  let steps = 0;
  while (!r.done) { r.step(); assert.ok(++steps < 2000, "replay never ends"); }
  for (const p of r.pieces) assert.ok([p.ax, p.ay, p.bx, p.by].every(Number.isFinite));
  return r;
};

test("verdicts match the shared vectors for the king bridge", () => {
  const good = evaluate(king(20));
  assert.equal(good.code, "OK");
  assert.equal(good.percent!.length, 5);
  assert.match(good.id!, /^[0-9a-f]{64}$/);
  assert.equal(evaluate(king(-20)).code, "OK");
  for (const h of [15, 70]) assert.equal(evaluate(king(h)).code, "BUCKLING");
  assert.equal(evaluate(START).percent, null);
  assert.notEqual(evaluate(START).code, "OK");
});

test("a joint no beam uses changes nothing", () => {
  const loose = ok(addPoint(king(20), [10, 40]));
  assert.deepEqual(evaluate(loose), evaluate(king(20)));
});

test("the deck cannot be changed, and edits never alter the old design", () => {
  const d = king(20), before = structuredClone(d);
  for (const c of [movePoint(d, 1, [50, 5]), removePoint(d, 0), removeBeam(d, 1)]) assert.equal(typeof c, "string");
  ok(movePoint(d, 3, [40, 30])); ok(removePoint(d, 3)); ok(removeBeam(d, 2));
  assert.deepEqual(d, before);
});

test("refuses overlaps, repeats and too many joints", () => {
  const d = ok(addBeam(king(20), 0, [20, 20]));
  assert.equal(typeof addBeam(d, 0, [50, 20]), "string");
  assert.equal(typeof addBeam(d, 0, [0, 0]), "string");
  assert.equal(typeof movePoint(d, 4, [50, 20]), "string");
  let full = d;
  while (full.points.length < MAX_POINTS) full = ok(addPoint(full, [full.points.length, 50]));
  assert.equal(typeof addPoint(full, [0, 60]), "string");
  assert.equal(typeof addBeam(full, 0, [0, 60]), "string");
});

test("deleting tidies up and keeps the remaining beams joined to the same places", () => {
  const d = ok(addBeam(ok(addBeam(king(20), 3, [80, 30])), 2, [80, 30]));
  const without = ok(removePoint(d, 3));
  assert.deepEqual(without.points, [...START.points, [80, 30]]);
  assert.deepEqual(without.links, [[0, 1], [1, 2], [2, 3]]);
  assert.deepEqual(ok(removeBeam(ok(addBeam(START, 0, [20, 20])), 2)), START);
});

test("snap stays on the grid and inside the area", () => {
  assert.deepEqual(snap(12.4, -7.6), [12, -8]);
  assert.deepEqual(snap(999, -999), [130, -50]);
  assert.ok(Object.is(snap(-0.2, 0)[0], 0));
});

test("shared links round-trip, and damaged ones are refused", () => {
  for (const d of [START, king(20), king(-50)]) assert.deepEqual(decode(encode(d)), d);
  const text = encode(king(20));
  for (const bad of ["", "!", "AAAA", text.slice(2), text.slice(0, -3), text + "AAAA", "A".repeat(5000)]) assert.equal(decode(bad), null, bad);
  const bytes = (f: (b: Uint8Array) => void) => {
    const b = Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
    f(b);
    return btoa(String.fromCharCode(...b)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
  };
  assert.equal(decode(bytes((b) => { b[0] = 2; })), null, "unknown version");
  assert.equal(decode(bytes((b) => { b[3] = 1; })), null, "moved support");
  assert.equal(decode(bytes((b) => { b[b.length - 1] = 31; })), null, "beam to nowhere");
  assert.equal(decode(bytes((b) => { b[b.length - 2] = b[b.length - 1]; })), null, "beam to itself");
});

test("the replay follows the verdict", () => {
  for (const h of [70, 60, 40, 30, 20, 15, 10, 3, -10, -30, -50]) {
    const d = king(h), r = evaluate(d), end = play(d);
    assert.equal(end.state, r.code === "OK" ? "held" : "fell", `height ${h}`);
    if (r.code === "OK") assert.equal(end.load, 1);
    else {
      assert.ok(end.load < 1);
      assert.equal(new Set(end.pieces.filter((p) => p.snapped).map((p) => p.beam)).size, 1);
      assert.ok(end.pieces.every((p) => Math.max(p.ay, p.by) < -20), "every piece falls");
      assert.ok(end.weight.y < -20);
    }
  }
  const loose = play(START);
  assert.equal(loose.state, "fell");
  assert.ok(loose.pieces.every((p) => !p.snapped));
});
