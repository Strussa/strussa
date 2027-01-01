// Opens an official river bridge round. The first run also sets the program up. Use the key that can upgrade the program.
//   node apps/studio/contest/open-round.ts <keypair file outside the repo> <days to seal> <days to reveal> [credits] [rpc url]
import { readFileSync } from "node:fs";
import { createKeyPairSignerFromBytes } from "@solana/kit";
import { challengeAddress, connect, createChallenge, createNetworkType, getAuthority, getChallenge, initialize, ProgramError } from "@strussa/client";
import { clock, run } from "@strussa/client/local";
import { RIVER } from "../src/levels.ts";

const [file, seal, reveal, credits = "5", url = "https://api.devnet.solana.com"] = process.argv.slice(2);
if (!file || !(Number(seal) > 0) || !(Number(reveal) > 0)) throw new Error("usage: open-round.ts <keypair file> <days to seal> <days to reveal> [credits] [rpc url]");
const rpc = connect(url), genesis = await rpc.getGenesisHash().send();
if (genesis === "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d") throw new Error("This is mainnet. Nothing here may run on mainnet.");
const admin = await createKeyPairSignerFromBytes(Uint8Array.from(JSON.parse(readFileSync(file, "utf8"))));

let id = 1;
while (await getChallenge(rpc, admin.address, id)) id++;
if (id === 1) {
  for (const step of [await initialize(admin.address), await createNetworkType(admin.address, "Bridge")]) {
    try { await run(rpc, admin, [step]); } catch (e) { if (!(e instanceof ProgramError && e.code === "AlreadyExists")) throw e; }   // done by an earlier run
  }
}
if (await getAuthority(rpc) !== admin.address) throw new Error("This key did not set the program up, so its rounds would not be official.");
const now = await clock(rpc), day = 86_400, commitUntil = now + Math.round(Number(seal) * day), revealUntil = commitUntil + Math.round(Number(reveal) * day);
await run(rpc, admin, [await createChallenge(admin.address, id, { name: `River bridge, round ${id}`, statics: RIVER.challenge, commitUntil, revealUntil, creditsPerPlayer: Number(credits) })]);
console.log(`Round ${id} is open at ${await challengeAddress(admin.address, id)}. Seal by ${new Date(commitUntil * 1000).toISOString()}, reveal by ${new Date(revealUntil * 1000).toISOString()}.`);
