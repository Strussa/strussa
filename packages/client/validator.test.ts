// Every vector, sealed and raised on a real local validator through the TypeScript client. Needs `anchor build` and the Solana tools.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { generateKeyPairSigner } from "@solana/kit";
import type { BuildOrder, Challenge, Link, Point } from "@strussa/core";
import { claimCredits, closeChallenge, commitEntry, createChallenge, encodeProof, entryAddress, getChallenge, getCredits, getSeal, getStructures, newSecret, ProgramError, raiseStructure, seal, structureAddress } from "./index.ts";
import { clock, fund, localNetwork, run, until } from "./local.ts";

type Vector = { name: string; challenge: Challenge; points: Point[]; links: Link[]; forces: string[]; order: BuildOrder; expect: { code: string; score_mm: number; design_id: string | null } };
const V: Vector[] = JSON.parse(readFileSync(new URL("../../vectors/bridge.json", import.meta.url), "utf8"));
const PLAYERS = 20, BATCH = 10;

test("1,000 vectors on a local validator", { timeout: 300_000 }, async () => {
  const { rpc, admin, stop } = await localNetwork();
  try {
    // Two vectors cannot be written as a proof at all. The client refuses them before anything is sent.
    const sendable = V.flatMap((v) => { try { return [{ v, proof: encodeProof(v.points, v.links, v.forces.map(BigInt), v.order), secret: newSecret() }]; } catch { return []; } });
    const refused = V.filter((v) => !sendable.some((s) => s.v === v)).map((v) => v.name);
    assert.deepEqual(refused, ["force_count", "force_overflow"]);

    const now = await clock(rpc), rules = { name: "Vectors", statics: V[0].challenge, commitUntil: now + 35, revealUntil: now + 3600, creditsPerPlayer: 100 };
    await run(rpc, admin, [await createChallenge(admin.address, 1, rules)]);
    const open = (await getChallenge(rpc, admin.address, 1))!;
    assert.deepEqual({ ...open.statics }, V[0].challenge);

    const players = await Promise.all(Array.from({ length: PLAYERS }, async () => { const p = await generateKeyPairSigner(); await fund(rpc, p); return p; }));
    const jobs = sendable.map((s, i) => ({ ...s, player: players[i % PLAYERS], index: Math.floor(i / PLAYERS) }));
    await Promise.all(players.map(async (p) => {
      await run(rpc, p, [await claimCredits(p.address, open.address)]);
      const mine = jobs.filter((j) => j.player === p);
      for (let i = 0; i < mine.length; i += BATCH) {
        await run(rpc, p, await Promise.all(mine.slice(i, i + BATCH).map(async (j) => commitEntry(p.address, open.address, j.index, await seal(p.address, open.address, j.proof, j.secret)))));
      }
    }));
    assert.equal((await getChallenge(rpc, admin.address, 1))!.entries, 998);
    assert.deepEqual(await getCredits(rpc, open.address, players[0].address), { left: 50, used: 50 });
    await until(rpc, rules.commitUntil);

    await Promise.all(players.map(async (p) => {
      for (const { v, proof, secret, index } of jobs.filter((j) => j.player === p)) {
        const code = await run(rpc, p, [await raiseStructure(p.address, open.address, index, proof, secret, { project: admin.address })], true).then(() => "OK", (e) => { if (e instanceof ProgramError) return e.code; throw e; });
        assert.equal(code.toUpperCase(), v.expect.code.replace("_", ""), v.name);
      }
    }));

    const board = await getStructures(rpc, open.address), passed = jobs.filter((j) => j.v.expect.code === "OK");
    assert.equal(board.length, passed.length);
    for (const { v, player, index } of passed) {
      const at = await structureAddress(await entryAddress(open.address, player.address, index)), s = board.find((b) => b.address === at)!;
      assert.deepEqual([s.score, s.designId, s.points, s.links, s.player, s.project], [v.expect.score_mm, v.expect.design_id, v.points, v.links, player.address, admin.address], v.name);
    }
    const end = (await getChallenge(rpc, admin.address, 1))!;
    assert.deepEqual([end.best, end.bestScore], [board[0].address, board[0].score]);
    const failed = jobs.find((j) => j.v.expect.code !== "OK")!;
    assert.ok(await getSeal(rpc, open.address, failed.player.address, failed.index), "a failed design leaves its entry in place");
    await assert.rejects(run(rpc, admin, [await closeChallenge(open.address)]), { code: "StillRunning" });
    console.log(`${jobs.length} vectors checked on the validator, ${board.length} structures raised, 2 refused by the client`);
  } finally { await stop(); }
});
