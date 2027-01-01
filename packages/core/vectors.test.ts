import test from "node:test"; import assert from "node:assert/strict"; import { readFileSync } from "node:fs";
import { check, designId } from "./bridge.mjs";
const V = JSON.parse(readFileSync(new URL("../../vectors/bridge.json", import.meta.url)));
test(`matches the reference on all ${V.length} vectors`, () => {
  for (const v of V) {
    const r = check(v.challenge, v.points, v.links, v.forces.map(BigInt), v.order);
    assert.equal(r.code, v.expect.code, v.name); assert.equal(r.score, v.expect.score_mm, v.name);
    if (r.code === "OK") assert.equal(designId(v.points, v.links), v.expect.design_id, v.name);
  }
});
