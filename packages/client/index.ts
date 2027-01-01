// Talks to the Strussa program on Solana. Works in browsers and Node, and never holds a private key.
import {
  AccountRole, address, appendTransactionMessageInstructions, compileTransaction, createSolanaRpc, createTransactionMessage, getBase64EncodedWireTransaction,
  getAddressEncoder, getProgramDerivedAddress, pipe, setTransactionMessageFeePayer, setTransactionMessageLifetimeUsingBlockhash,
  SOLANA_ERROR__INSTRUCTION_ERROR__CUSTOM as CUSTOM, SOLANA_ERROR__TRANSACTION_ERROR__ACCOUNT_NOT_FOUND as NO_PAYER,
  SOLANA_ERROR__TRANSACTION_ERROR__INSUFFICIENT_FUNDS_FOR_FEE as NO_FEE, SOLANA_ERROR__TRANSACTION_ERROR__INSUFFICIENT_FUNDS_FOR_RENT as NO_RENT,
  type Address, type Base64EncodedWireTransaction, type Instruction, type Signature,
} from "@solana/kit";
import type { BuildOrder, Challenge as Statics, Link, Point } from "@strussa/core";
import { base64, hex, Reader, unbase64, Writer } from "./bytes.ts";
import idl from "./idl.json" with { type: "json" };

export { base64, hex, unbase64, unhex } from "./bytes.ts";
export type Rpc = ReturnType<typeof createSolanaRpc>;
export const connect = (url: string): Rpc => createSolanaRpc(url);
export const PROGRAM = address(idl.address);
const SYSTEM = address("11111111111111111111111111111111"), LOADER = address("BPFLoaderUpgradeab1e11111111111111111111111");
const BRIDGE = 1;

// ---- Designs and seals

/** What `raise_structure` takes: the design's bytes, then a 5-byte force for each link, then the build order. The design must be canonical. */
export function encodeProof(points: readonly Point[], links: readonly Link[], forces: readonly bigint[], order: BuildOrder): Uint8Array {
  if (forces.length !== links.length) throw new Error("one force is needed for each link");
  const w = new Writer().raw([BRIDGE, points.length, links.length]);
  for (const v of points.flat()) w.int(v, 2);
  w.raw(links.flat());
  for (const q of forces) {
    if (BigInt.asIntN(40, q) !== q) throw new Error("a force is too large to send");
    w.int(q, 5);
  }
  return w.raw(order.start).raw(order.steps.flat()).done();
}

/** The design in the first bytes of a proof, or the whole of a stored design. */
export function decodeDesign(bytes: Uint8Array): { points: Point[]; links: Link[] } {
  const r = new Reader(bytes), [, n, m] = r.raw(3);
  return { points: Array.from({ length: n }, (): Point => [r.sint(2), r.sint(2)]), links: Array.from({ length: m }, (): Link => [r.uint(1), r.uint(1)]) };
}

const addressBytes = getAddressEncoder();
/** The hash a player publishes before revealing. Keep `proof` and `secret`: without both, the entry can never be revealed. */
export async function seal(player: Address, challenge: Address, proof: Uint8Array, secret: Uint8Array): Promise<Uint8Array> {
  if (secret.length !== 32) throw new Error("the secret must be 32 bytes");
  const all = new Writer().raw(new TextEncoder().encode("strussa:entry:v1")).raw(addressBytes.encode(player)).raw(addressBytes.encode(challenge)).raw(proof).raw(secret).done();
  return new Uint8Array(await crypto.subtle.digest("SHA-256", all));
}
export const newSecret = () => crypto.getRandomValues(new Uint8Array(32));

// ---- Addresses

const find = async (...seeds: (string | Uint8Array | Address)[]) =>
  (await getProgramDerivedAddress({ programAddress: PROGRAM, seeds: seeds.map((s, i) => (typeof s === "string" && i > 0 ? addressBytes.encode(s as Address) : s)) }))[0];
const int = (v: number, size: number) => new Writer().int(v, size).done();
export const configAddress = () => find("config");
export const typeAddress = (id: number) => find("type", int(id, 1));
/** Each creator numbers their own challenges. */
export const challengeAddress = (creator: Address, id: number) => find("challenge", creator, int(id, 4));
export const creditsAddress = (challenge: Address, player: Address) => find("credits", challenge, player);
export const entryAddress = (challenge: Address, player: Address, index: number) => find("entry", challenge, player, int(index, 2));
export const structureAddress = (entry: Address) => find("structure", entry);

// ---- Instructions

const start = (name: string) => new Writer().raw(idl.instructions.find((i) => i.name === name)!.discriminator);
const { READONLY, WRITABLE, WRITABLE_SIGNER } = AccountRole;
const make = (data: Writer, accounts: [Address, AccountRole][]): Instruction =>
  ({ programAddress: PROGRAM, data: data.done(), accounts: accounts.map(([address, role]) => ({ address, role })) });

export type Rules = { name: string; statics: Statics; commitUntil: number; revealUntil: number; creditsPerPlayer: number };

export async function initialize(authority: Address) {
  const [programData] = await getProgramDerivedAddress({ programAddress: LOADER, seeds: [addressBytes.encode(PROGRAM)] });
  return make(start("initialize"), [[authority, WRITABLE_SIGNER], [await configAddress(), WRITABLE], [PROGRAM, READONLY], [programData, READONLY], [SYSTEM, READONLY]]);
}
export const createNetworkType = async (authority: Address, name: string) =>
  make(start("create_network_type").int(BRIDGE, 1).text(name), [[authority, WRITABLE_SIGNER], [await configAddress(), READONLY], [await typeAddress(BRIDGE), WRITABLE], [SYSTEM, READONLY]]);
/** Anyone may create one. The reveal deadline can be at most 366 days away. */
export async function createChallenge(creator: Address, id: number, { name, statics, commitUntil, revealUntil, creditsPerPlayer }: Rules) {
  const w = start("create_challenge").int(id, 4).int(BRIDGE, 1).text(name);
  w.list(statics.supports, (p) => p.forEach((v) => w.int(v, 2)));
  w.list(statics.loads, ([x, y, fx, fy]) => w.int(x, 2).int(y, 2).int(fx, 4).int(fy, 4));
  w.list(statics.required_links, (l) => l.forEach((v) => w.int(v, 2)));
  w.int(commitUntil, 8).int(revealUntil, 8).int(creditsPerPlayer, 2);
  return make(w, [[creator, WRITABLE_SIGNER], [await typeAddress(BRIDGE), READONLY], [await challengeAddress(creator, id), WRITABLE], [SYSTEM, READONLY]]);
}
export const claimCredits = async (player: Address, challenge: Address) =>
  make(start("claim_credits"), [[player, WRITABLE_SIGNER], [challenge, READONLY], [await creditsAddress(challenge, player), WRITABLE], [SYSTEM, READONLY]]);
/** `index` is how many credits the player has used in this challenge. */
export const commitEntry = async (player: Address, challenge: Address, index: number, sealed: Uint8Array) =>
  make(start("commit_entry").raw(sealed), [[player, WRITABLE_SIGNER], [challenge, WRITABLE], [await creditsAddress(challenge, player), WRITABLE], [await entryAddress(challenge, player, index), WRITABLE], [SYSTEM, READONLY]]);
/** `parent` is the structure this one improves on. `project` is your app's own address, so that entries sent through it can be counted. */
export async function raiseStructure(player: Address, challenge: Address, index: number, proof: Uint8Array, secret: Uint8Array, { parent, project }: { parent?: Address | null; project?: Address | null } = {}) {
  const entry = await entryAddress(challenge, player, index);
  const w = start("raise_structure").int(proof.length, 4).raw(proof).raw(secret).int(project ? 1 : 0, 1);
  return make(project ? w.address(project) : w,
    [[player, WRITABLE_SIGNER], [challenge, WRITABLE], [entry, WRITABLE], [await structureAddress(entry), WRITABLE], [parent ?? PROGRAM, READONLY], [SYSTEM, READONLY]]);   // the program's own address means "none"
}
export const closeChallenge = async (challenge: Address) => make(start("close_challenge"), [[challenge, WRITABLE]]);
export const reclaimEntry = async (player: Address, challenge: Address, index: number) =>
  make(start("reclaim_entry"), [[player, WRITABLE_SIGNER], [challenge, READONLY], [await entryAddress(challenge, player, index), WRITABLE]]);

// ---- Accounts

const discriminator = (name: string) => Uint8Array.from(idl.accounts.find((a) => a.name === name)!.discriminator);
function open(name: string, data: Uint8Array): Reader {
  const r = new Reader(data);
  if (hex(r.raw(8)) !== hex(discriminator(name))) throw new Error(`this account is not a ${name}`);
  return r;
}
async function load(rpc: Rpc, at: Address): Promise<Uint8Array | null> {
  const { value } = await rpc.getAccountInfo(at, { encoding: "base64", commitment: "confirmed" }).send();
  return value && value.owner === PROGRAM ? unbase64(value.data[0]) : null;
}

export type OnchainChallenge = Rules & { address: Address; creator: Address; id: number; closed: boolean; entries: number; structures: number; bestScore: number; best: Address | null };
/** The key that set the program up. Challenges it creates are the official ones. Null if the program is not set up. */
export async function getAuthority(rpc: Rpc): Promise<Address | null> {
  const data = await load(rpc, await configAddress());
  return data && open("Config", data).address();
}
export async function getChallenge(rpc: Rpc, creator: Address, id: number): Promise<OnchainChallenge | null> {
  const at = await challengeAddress(creator, id), data = await load(rpc, at);
  if (!data) return null;
  const r = open("Challenge", data);
  const head = { address: at, creator: r.address(), id: r.uint(4), closed: !!r.uint(1), bump: r.uint(1), entries: r.uint(4), structures: r.uint(4), bestScore: r.uint(4), sequence: r.uint(4), best: r.option(() => r.address()) };
  r.uint(1);                                                         // network type
  const name = r.text(), pair = (): Point => [r.sint(2), r.sint(2)];
  const supports = r.list(pair), loads = r.list((): Statics["loads"][0] => [r.sint(2), r.sint(2), r.sint(4), r.sint(4)]), required_links = r.list((): Statics["required_links"][0] => [...pair(), ...pair()]);
  return { ...head, name, statics: { supports, loads, required_links }, commitUntil: r.sint(8), revealUntil: r.sint(8), creditsPerPlayer: r.uint(2) };
}

export async function getCredits(rpc: Rpc, challenge: Address, player: Address): Promise<{ left: number; used: number } | null> {
  const data = await load(rpc, await creditsAddress(challenge, player));
  if (!data) return null;
  const r = open("Credits", data);
  r.raw(64);
  return { left: r.uint(2), used: r.uint(2) };
}
/** Hex of the seal, or null if there is no such entry or it has been raised. */
export async function getSeal(rpc: Rpc, challenge: Address, player: Address, index: number): Promise<string | null> {
  const data = await load(rpc, await entryAddress(challenge, player, index));
  return data && hex(open("Entry", data).raw(96).slice(64));
}

export type Structure = { address: Address; challenge: Address; player: Address; designId: string; parent: string | null; project: Address | null; score: number; sequence: number; raisedAt: number; points: Point[]; links: Link[] };
export function decodeStructure(at: Address, data: Uint8Array): Structure {
  const r = open("Structure", data);
  const s = { address: at, challenge: r.address(), player: r.address(), designId: hex(r.raw(32)), parent: r.option(() => hex(r.raw(32))), project: r.option(() => r.address()), score: r.uint(4), sequence: r.uint(4), raisedAt: r.sint(8) };
  r.uint(1);
  return { ...s, ...decodeDesign(r.raw(r.uint(4))) };
}
/** The leaderboard: lightest first, and the earliest seal first among equals. */
export async function getStructures(rpc: Rpc, challenge: Address): Promise<Structure[]> {
  const match = new Writer().raw(discriminator("Structure")).address(challenge).done();
  const found = await rpc.getProgramAccounts(PROGRAM, { encoding: "base64", commitment: "confirmed", filters: [{ memcmp: { offset: 0n, encoding: "base64", bytes: base64(match) as never } }] }).send();
  return found.map((a) => decodeStructure(a.pubkey, unbase64(a.account.data[0]))).sort((a, b) => a.score - b.score || a.sequence - b.sequence);
}

// ---- Transactions

export async function prepare(rpc: Rpc, payer: Address, instructions: Instruction[]) {
  const { value: blockhash } = await rpc.getLatestBlockhash({ commitment: "confirmed" }).send();
  return compileTransaction(pipe(createTransactionMessage({ version: 0 }), (m) => setTransactionMessageFeePayer(payer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(blockhash, m), (m) => appendTransactionMessageInstructions(instructions, m)));
}
export const wire = (t: Parameters<typeof getBase64EncodedWireTransaction>[0]) => unbase64(getBase64EncodedWireTransaction(t));

export class ProgramError extends Error {
  readonly code: string;
  constructor(code: string, message: string) { super(message); this.code = code; }
}
/** Turns an error from Solana into one of the program's own where possible. */
export function explain(err: unknown): Error {
  const text = JSON.stringify(err, (_, v) => (typeof v === "bigint" ? Number(v) : v)) ?? String(err);
  // Errors come in two shapes: numbered by the library before sending, and named by the network afterwards.
  const custom = /"Custom":(\d+)/.exec(text) ?? (text.includes(`"__code":${CUSTOM}`) ? /"code":(\d+)/.exec(text) : null), code = custom && Number(custom[1]);
  // 0 and 1 are the system program's own: the account exists, and the payer cannot afford it.
  if (code === 0) return new ProgramError("AlreadyExists", "That is already on the network.");
  if (code === 1 || /"AccountNotFound"|"InsufficientFundsFor/.test(text) || [NO_PAYER, NO_FEE, NO_RENT].some((c) => text.includes(`"__code":${c}`))) return new ProgramError("NoFunds", "This wallet does not have enough SOL on this network.");
  const known = idl.errors.find((e) => e.code === code);
  return known ? new ProgramError(known.name, known.msg) : new Error(`Solana refused the transaction: ${text.slice(0, 200)}`);
}

/** Sends a signed transaction and waits until the network confirms it. */
export async function send(rpc: Rpc, signed: Uint8Array, { skipPreflight = false, tries = 60 } = {}): Promise<Signature> {
  const body = base64(signed) as Base64EncodedWireTransaction;
  const post = () => rpc.sendTransaction(body, { encoding: "base64", skipPreflight, preflightCommitment: "confirmed" }).send();
  let signature: Signature;
  try { signature = await post(); } catch (e) {
    const cause = (e as { cause?: { context?: unknown } }).cause;
    throw cause ? explain({ ...cause, context: cause.context }) : e;
  }
  for (let i = 0; i < tries; i++) {
    const { value: [s] } = await rpc.getSignatureStatuses([signature]).send();
    if (s?.err) throw explain(s.err);
    if (s && s.confirmationStatus !== "processed") return signature;
    if (i % 8 === 7) await post().catch(() => {});                   // public servers drop some transactions
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("The network did not confirm this in time. Check again before retrying.");
}
