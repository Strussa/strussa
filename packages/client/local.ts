// For tests: a throwaway local Solana network with the compiled program on it.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { generateKeyPairSigner, lamports, signTransaction, type Instruction, type KeyPairSigner } from "@solana/kit";
import { connect, createNetworkType, initialize, prepare, PROGRAM, send, wire, type Rpc } from "./index.ts";

export async function localNetwork(port = 8999) {
  const admin = await generateKeyPairSigner(), ledger = mkdtempSync(join(tmpdir(), "strussa-"));
  const program = fileURLToPath(new URL("../../target/deploy/strussa.so", import.meta.url));
  const child = spawn("solana-test-validator", ["--ledger", ledger, "--reset", "--quiet", "--bind-address", "127.0.0.1", "--rpc-port", String(port), "--faucet-port", String(port + 1000),
    "--upgradeable-program", PROGRAM, program, admin.address], { stdio: "ignore" });
  let gone = false;
  child.on("exit", () => { gone = true; });
  const url = `http://127.0.0.1:${port}`, rpc = connect(url);
  const stop = async () => { child.kill(); while (!gone) await new Promise((r) => setTimeout(r, 50)); rmSync(ledger, { recursive: true, force: true }); };
  for (let i = 0; ; i++) {
    try { await rpc.getHealth().send(); if (await rpc.getSlot().send() > 2n) break; } catch { /* still starting */ }
    if (gone || i > 200) { await stop(); throw new Error("the local validator did not start"); }
    await new Promise((r) => setTimeout(r, 200));
  }
  await fund(rpc, admin);
  await run(rpc, admin, [await initialize(admin.address)]);
  await run(rpc, admin, [await createNetworkType(admin.address, "Bridge")]);
  return { url, rpc, admin, stop };
}
export async function fund(rpc: Rpc, who: KeyPairSigner, sol = 100) {
  await (rpc as unknown as { requestAirdrop(a: string, n: bigint): { send(): Promise<string> } }).requestAirdrop(who.address, lamports(BigInt(sol) * 1_000_000_000n)).send();
  while ((await rpc.getBalance(who.address, { commitment: "confirmed" }).send()).value === 0n) await new Promise((r) => setTimeout(r, 200));
}
export async function run(rpc: Rpc, who: KeyPairSigner, instructions: Instruction[], skipPreflight = false) {
  return send(rpc, wire(await signTransaction([who.keyPair], await prepare(rpc, who.address, instructions))), { skipPreflight });
}
/** The network's own clock, in Unix seconds. */
export const clock = async (rpc: Rpc) => Number(await rpc.getBlockTime(await rpc.getSlot({ commitment: "confirmed" }).send()).send());
export async function until(rpc: Rpc, time: number) { while ((await clock(rpc).catch(() => 0)) <= time) await new Promise((r) => setTimeout(r, 400)); }
