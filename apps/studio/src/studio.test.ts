import test from "node:test";
import assert from "node:assert/strict";
import { addBeam, addPoint, decode, encode, linkBetween, MAX_POINTS, movePoint, removeBeam, removePoint, snap, tidy, type Change } from "./design.ts";
import { evaluate } from "./evaluate.ts";
import { findFix } from "./hint.ts";
import { LEVELS, RIVER, type Design, type Level } from "./levels.ts";
import { createReplay } from "./replay.ts";

const START = RIVER.start;
const ok = (c: Change): Design => { assert.notEqual(typeof c, "string", String(c)); return c as Design; };
function king(h: number): Design {
  let d = ok(addBeam(START, 0, [50, h]));
  d = ok(addBeam(d, 2, [50, h]));
  return ok(addBeam(d, 1, [50, h]));
}
const play = (d: Design, lv: Level = RIVER) => {
  const r = createReplay(lv, d, evaluate(lv, d)), seen = new Set<string>();
  let steps = 0;
  while (!r.done) { r.step(); seen.add(r.state); assert.ok(++steps < 2000, "replay never ends"); }
  for (const p of r.pieces) assert.ok([p.ax, p.ay, p.bx, p.by].every(Number.isFinite));
  return { end: r, seen };
};

test("every challenge has an example that holds, explained beam by beam", () => {
  assert.equal(new Set(LEVELS.map((l) => l.number)).size, LEVELS.length);
  for (const lv of LEVELS) {
    assert.equal(evaluate(lv, lv.example).code, "OK", lv.id);
    assert.notEqual(evaluate(lv, lv.start).code, "OK", lv.id);
    assert.equal(lv.why.length, lv.example.links.length - lv.start.links.length, lv.id);
    assert.ok(lv.example.points.every((p) => String(snap(lv, ...p)) === String(p)), lv.id);
    assert.equal(play(lv.example, lv).end.state, "held");
    assert.equal(play(lv.start, lv).end.state, "fell");
    assert.deepEqual(decode(encode(lv, lv.example)), { level: lv, design: lv.example });
  }
});

test("every beam in an example is needed", () => {
  for (const lv of LEVELS) for (let k = lv.start.links.length; k < lv.example.links.length; k++) {
    assert.notEqual(evaluate(lv, ok(removeBeam(lv, lv.example, k))).code, "OK", `${lv.id} beam ${k}`);
  }
});

test("the obvious first try fails on the crane and the tower, so they teach something new", () => {
  const two = (lv: Level, a: number, b: number) => evaluate(lv, ok(addBeam(ok(addBeam(lv.start, a, lv.start.points[2])), b, lv.start.points[2]))).code;
  for (const id of ["crane", "tower"]) assert.equal(two(LEVELS.find((l) => l.id === id)!, 0, 1), "BUCKLING", id);
});

test("a fix always holds, and is the beam that is missing", () => {
  for (const lv of LEVELS) for (let k = lv.start.links.length; k < lv.example.links.length; k++) {
    const broken: Design = { points: lv.example.points, links: lv.example.links.filter((_, i) => i !== k) };
    const fix = findFix(lv, broken, 5000);
    if (tidy(lv, broken).points.length < lv.example.points.length) continue;
    assert.ok(fix, `${lv.id} beam ${k}`);
    assert.equal(evaluate(lv, fix.next).code, "OK");
  }
  const fix = findFix(RIVER, king(10), 5000);
  assert.equal(fix?.kind, "move");
  assert.deepEqual(fix!.to, [50, 20], "the smallest move, not the lightest bridge");
  assert.equal(evaluate(RIVER, fix!.next).code, "OK");
  assert.equal(findFix(RIVER, START, 5000), null);
});

test("points at the joint that can swing", () => {
  const noHanger = ok(addBeam(ok(addBeam(START, 0, [50, 30])), 2, [50, 30]));
  assert.deepEqual(evaluate(RIVER, noHanger).loose, [[50, 0]]);
  assert.deepEqual(evaluate(RIVER, king(30)).loose, []);
});

test("verdicts match the shared vectors for the king bridge", () => {
  const good = evaluate(RIVER, king(20));
  assert.equal(good.code, "OK");
  assert.equal(good.percent!.length, 5);
  assert.deepEqual(good.squeezed, [false, false, true, true, false]);
  assert.match(good.id!, /^[0-9a-f]{64}$/);
  assert.equal(evaluate(RIVER, king(-20)).code, "OK");
  for (const h of [15, 70]) assert.equal(evaluate(RIVER, king(h)).code, "BUCKLING");
  assert.equal(evaluate(RIVER, START).percent, null);
});

test("a joint no beam uses changes nothing", () => {
  const loose = ok(addPoint(king(20), [10, 40]));
  assert.deepEqual(evaluate(RIVER, loose), evaluate(RIVER, king(20)));
});

test("fixed parts cannot be changed, and edits never alter the old design", () => {
  const d = king(20), before = structuredClone(d);
  for (const c of [movePoint(RIVER, d, 1, [50, 5]), removePoint(RIVER, d, 0), removeBeam(RIVER, d, 1)]) assert.equal(typeof c, "string");
  ok(movePoint(RIVER, d, 3, [40, 30])); ok(removePoint(RIVER, d, 3)); ok(removeBeam(RIVER, d, 2));
  assert.deepEqual(d, before);
});

test("refuses overlaps, repeats and too many joints", () => {
  const d = ok(addBeam(king(20), 0, [20, 20]));
  assert.equal(typeof addBeam(d, 0, [50, 20]), "string");
  assert.equal(typeof addBeam(d, 0, [0, 0]), "string");
  assert.equal(typeof movePoint(RIVER, d, 4, [50, 20]), "string");
  let full = d;
  while (full.points.length < MAX_POINTS) full = ok(addPoint(full, [full.points.length, 50]));
  assert.equal(typeof addPoint(full, [0, 60]), "string");
  assert.equal(typeof addBeam(full, 0, [0, 60]), "string");
});

test("deleting tidies up and keeps the remaining beams joined to the same places", () => {
  const d = ok(addBeam(ok(addBeam(king(20), 3, [80, 30])), 2, [80, 30]));
  const without = ok(removePoint(RIVER, d, 3));
  assert.deepEqual(without.points, [...START.points, [80, 30]]);
  assert.deepEqual(without.links, [[0, 1], [1, 2], [2, 3]]);
  assert.deepEqual(ok(removeBeam(RIVER, ok(addBeam(START, 0, [20, 20])), 2)), START);
  assert.equal(linkBetween(without, 3, 2), 2);
});

test("snap stays on the grid and inside the area", () => {
  assert.deepEqual(snap(RIVER, 12.4, -7.6), [12, -8]);
  assert.deepEqual(snap(RIVER, 999, -999), [130, -50]);
  assert.ok(Object.is(snap(RIVER, -0.2, 0)[0], 0));
});

test("shared links round-trip, and damaged ones are refused", () => {
  for (const d of [START, king(20), king(-50)]) assert.deepEqual(decode(encode(RIVER, d))?.design, d);
  const text = encode(RIVER, king(20));
  assert.equal(text, "AQQFAAAAADIAAABkAAAAMgAUAAABAQIAAwIDAQM", "links already sent must keep opening");
  for (const bad of ["", "!", "AAAA", text.slice(2), text.slice(0, -3), text + "AAAA", "A".repeat(5000)]) assert.equal(decode(bad), null, bad);
  const bytes = (f: (b: Uint8Array) => void) => {
    const b = Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
    f(b);
    return btoa(String.fromCharCode(...b)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
  };
  assert.equal(decode(bytes((b) => { b[0] = 2; })), null, "wrong challenge");
  assert.equal(decode(bytes((b) => { b[0] = 9; })), null, "unknown version");
  assert.equal(decode(bytes((b) => { b[3] = 1; })), null, "moved support");
  assert.equal(decode(bytes((b) => { b[b.length - 1] = 31; })), null, "beam to nowhere");
  assert.equal(decode(bytes((b) => { b[b.length - 2] = b[b.length - 1]; })), null, "beam to itself");
});

test("the replay follows the verdict, and pauses on what broke", () => {
  for (const h of [70, 60, 40, 30, 20, 15, 10, 3, -10, -30, -50]) {
    const d = king(h), r = evaluate(RIVER, d), { end, seen } = play(d);
    assert.equal(end.state, r.code === "OK" ? "held" : "fell", `height ${h}`);
    assert.equal(seen.has("breaking"), r.code !== "OK");
    if (r.code === "OK") assert.equal(end.load, 1);
    else {
      assert.ok(end.load < 1);
      assert.equal(new Set(end.pieces.filter((p) => p.snapped).map((p) => p.beam)).size, 1);
      assert.ok(end.pieces.every((p) => Math.max(p.ay, p.by) < -20), "every piece falls");
      assert.ok(end.weights[0].y < -20);
    }
  }
  const loose = play(START).end;
  assert.ok(loose.pieces.every((p) => !p.snapped));
  const tower = LEVELS.find((l) => l.id === "tower")!;
  const felled = play(ok(removeBeam(tower, tower.example, 6)), tower).end;
  assert.ok(felled.pieces.every((p) => Math.min(p.ay, p.by) >= 0), "stays above ground");
  assert.ok(felled.weights[0].y < 20);
});
