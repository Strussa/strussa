// The river bridge contest on Solana. Loaded only when a player opens it, so the game itself needs no wallet.
import {
  claimCredits, commitEntry, connect, encodeProof, entryAddress, getAuthority, getChallenge, getCredits, getSeal, getStructures, hex, newSecret, prepare, ProgramError, raiseStructure, reclaimEntry, seal, send, structureAddress, unhex, wire,
  type OnchainChallenge, type Structure,
} from "@strussa/client";
import { canonicalize, check, designId, findBuildOrder, solve, type Link, type Point } from "@strussa/core";
import type { SolanaSignTransactionFeature } from "@solana/wallet-standard-features";
import { getWallets } from "@wallet-standard/app";
import { decode, encode, tidy } from "./design.ts";
import { formatLength } from "./evaluate.ts";
import { RIVER, type Design } from "./levels.ts";

const CHAIN = "solana:devnet", RPC_URL: string = import.meta.env.VITE_RPC_URL ?? "https://api.devnet.solana.com";
type Wallet = ReturnType<ReturnType<typeof getWallets>["get"]>[number];
type WalletAccount = Wallet["accounts"][number];
type Address = OnchainChallenge["address"];
export type Parent = { address: string; designId: string };
type Studio = { design(): Design; parent(): Parent | null; open(d: Design, parent: Parent): void };
/** Everything needed to reveal an entry. It exists only in this browser and in the player's backup file. */
type Sealed = { challenge: string; player: string; index: number; proof: string; secret: string; seal: string; score: number; parent: string | null };

const $ = <T extends HTMLElement = HTMLButtonElement>(id: string) => document.getElementById(id) as T;
const STORE = "strussa:sealed:v1", rpc = connect(RPC_URL);
const isSealed = (v: unknown): v is Sealed => {
  const s = v as Sealed;
  return !!s && [s.challenge, s.player].every((t) => typeof t === "string" && /^\w{32,44}$/.test(t)) && Number.isInteger(s.index) && Number.isInteger(s.score)
    && [s.proof, s.secret, s.seal].every((t) => typeof t === "string" && /^([0-9a-f]{2})+$/.test(t)) && s.secret.length === 64 && (s.parent === null || /^\w{32,44}$/.test(s.parent));
};
function saved(): Sealed[] { try { const v = JSON.parse(localStorage.getItem(STORE) ?? "[]"); return Array.isArray(v) ? v.filter(isSealed) : []; } catch { return []; } }
/** False if this browser will not remember it. */
function remember(list: Sealed[]): boolean { try { localStorage.setItem(STORE, JSON.stringify(list)); return saved().length === list.length; } catch { return false; } }

let studio: Studio, wallet: Wallet | null = null, account: WalletAccount | null = null;
/** `old` is true while sealing: nothing in this round can be seen yet, so the board shows the round before. */
let challenge: OnchainChallenge | null = null, old = false, board: Structure[] = [], mine: { entry: Sealed; state: "sealed" | "raised" }[] = [], left = 0, busy = false;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "", props: Partial<HTMLElementTagNameMap[K]> = {}) => Object.assign(document.createElement(tag), { textContent: text, ...props });
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const when = (t: number) => new Date(t * 1000).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const note = (text: string) => { $("contest-note").textContent = text; };
const phase = (c: OnchainChallenge) => { const now = Date.now() / 1000; return now < c.commitUntil ? "seal" : now < c.revealUntil ? "reveal" : "over"; };

/** The design and proof as the program wants them, or null if it does not pass. */
function proofOf(drawing: Design) {
  const d = tidy(RIVER, drawing), c = canonicalize(d.points, d.links), forces = solve(RIVER.challenge, c.points, c.links), order = findBuildOrder(c.points, c.links);
  if (!forces || !order) return null;
  const r = check(RIVER.challenge, c.points, c.links, forces, order);
  return r.code === "OK" ? { bytes: encodeProof(c.points, c.links, forces, order), score: r.score, id: designId(c.points, c.links) } : null;
}
/** A design from the chain, with the deck first as the studio expects. Null if it does not fit the drawing area. */
function toDrawing(points: Point[], links: Link[]): Design | null {
  const same = (a: Point, b: Point) => a[0] === b[0] && a[1] === b[1], deck = RIVER.start.points;
  const order = [...deck, ...points.filter((p) => !deck.some((q) => same(p, q)))], to = points.map((p) => order.findIndex((q) => same(p, q)));
  const moved = links.map(([a, b]): Link => [to[a], to[b]]), fixed = RIVER.start.links, isDeck = ([a, b]: Link) => fixed.some(([x, y]) => (a === x && b === y) || (a === y && b === x));
  return decode(encode(RIVER, { points: order, links: [...fixed, ...moved.filter((l) => !isDeck(l))] }))?.design ?? null;
}

async function submit(instructions: Parameters<typeof prepare>[2]) {
  const feature = (wallet!.features as Partial<SolanaSignTransactionFeature>)["solana:signTransaction"]!;
  const unsigned = wire(await prepare(rpc, account!.address as Address, instructions));
  const [{ signedTransaction }] = await feature.signTransaction({ account: account!, transaction: unsigned, chain: CHAIN });
  return send(rpc, new Uint8Array(signedTransaction));
}

async function refresh() {
  // Anyone can run a challenge, so show only the official ones. Rounds are numbered in order, and only those with the same rules as this level count, or a design that holds here might never be revealed there.
  const rules = JSON.stringify(RIVER.challenge), rounds: OnchainChallenge[] = [], official = await getAuthority(rpc);
  for (let id = 1; official; id++) {
    const c = await getChallenge(rpc, official, id);
    if (!c) break;
    const { supports, loads, required_links } = c.statics;
    if (JSON.stringify({ supports, loads, required_links }) === rules) rounds.push(c);
  }
  challenge = rounds.at(-1) ?? null;
  if (!challenge) { board = []; mine = []; return; }
  old = phase(challenge) === "seal" && rounds.length > 1;
  board = await getStructures(rpc, old ? rounds.at(-2)!.address : challenge.address);
  mine = []; left = 0;
  if (!account) return;
  const player = account.address as Address, credits = await getCredits(rpc, challenge.address, player);
  left = credits ? credits.left : challenge.creditsPerPlayer;
  const kept = saved().filter((s) => s.challenge === challenge!.address && s.player === player);
  for (const entry of kept) {
    if (await getSeal(rpc, challenge.address, player, entry.index) === entry.seal) mine.push({ entry, state: "sealed" });
    else {
      if (kept.findLast((k) => k.index === entry.index) !== entry) continue;   // an earlier try that never went through
      const at = await structureAddress(await entryAddress(challenge.address, player, entry.index));
      if (board.some((s) => s.address === at && s.score === entry.score)) mine.push({ entry, state: "raised" });
    }
  }
}

function render() {
  const c = challenge, now = c && phase(c), design = studio.design(), proof = proofOf(design);
  $("contest-phase").textContent = !c ? "The contest is not open right now." : now === "seal" ? `Seal your design by ${when(c.commitUntil)}. Then come back to reveal it by ${when(c.revealUntil)}.`
    : now === "reveal" ? `Sealing is over. Reveal your sealed designs by ${when(c.revealUntil)}.` : "This contest is over.";

  const names = $("contest-wallets"), options = wallets();
  names.replaceChildren(...(account ? [el("span", `Wallet ${short(account.address)}`)] : options.map((w) => el("button", `Connect ${w.name}`, { onclick: () => act(() => join(w)) }))));
  if (!account && !options.length) names.append(el("p", "To take part you need a Solana wallet such as Phantom or Solflare. On a phone, open this page inside the wallet app's browser. You can see the leaderboard without one."));

  const sealable = !!c && now === "seal" && !!account;
  $("contest-seal").hidden = !sealable;
  $("contest-seal").disabled = busy || !proof || left < 1;
  $("contest-seal").textContent = proof ? `Seal my ${formatLength(proof.score)} bridge` : "Your bridge has to hold first";
  $("contest-left").textContent = sealable ? `${left} of ${c.creditsPerPlayer} free entries left.` : "";

  $("contest-mine").replaceChildren(...mine.map(({ entry, state }) => {
    const row = el("li");
    row.append(el("span", `Entry ${entry.index + 1}: ${formatLength(entry.score)}`), el("small", state === "raised" ? "Raised" : now === "over" ? "Not revealed in time" : "Sealed"));
    if (state === "sealed" && now === "reveal") row.append(el("button", "Reveal", { className: "primary", disabled: busy, onclick: () => act(() => reveal(entry)) }));
    if (state === "sealed" && now === "over") row.append(el("button", "Get deposit back", { disabled: busy, onclick: () => act(() => reclaim(entry)) }));
    return row;
  }));
  $("contest-entries").hidden = !account;
  $("contest-backup").hidden = !mine.some((m) => m.state === "sealed");

  $("contest-board").replaceChildren(...board.slice(0, 20).map((s) => {
    const row = el("li"), from = s.parent && board.find((b) => b.designId === s.parent);
    row.append(el("span", `${formatLength(s.score)} by ${s.player === account?.address ? "you" : short(s.player)}`), el("small", s.parent ? `Improves on ${from ? `${short(from.player)}'s design` : "an earlier design"}` : "New design"));
    row.append(el("button", "Open", { onclick: () => {
      const d = toDrawing(s.points, s.links);
      if (!d) return note("That design does not fit the drawing area.");
      $<HTMLDialogElement>("contest-box").close();
      studio.open(d, { address: s.address, designId: s.designId });
    } }));
    return row;
  }));
  $("contest-board-title").textContent = old ? "Last round" : "Leaderboard";
  $("contest-empty").hidden = !c || board.length > 0;
}

/** Runs steps one after another, so a press while something is loading is not lost. Each says how it ended. */
let last = Promise.resolve();
const act = (step: () => Promise<string | void>) => (last = last.then(() => take(step)));
async function take(step: () => Promise<string | void>) {
  busy = true; render();
  let said = "";
  try { said = (await step()) ?? ""; } catch (e) {
    const text = (e as Error).message ?? String(e);
    said = e instanceof ProgramError ? (e.code === "NoFunds" ? "Your wallet needs free test SOL first. Get some at faucet.solana.com, and choose devnet." : e.message)
      : /reject|denied|cancel/i.test(text) ? "You cancelled that in your wallet. Nothing was sent."
      : `That did not work. ${text}`;
  }
  try { await refresh(); } catch { said ||= "Solana's test network is not answering. Try again in a minute."; }
  busy = false; render(); note(said);
}

const wallets = () => getWallets().get().filter((w) => w.chains.includes(CHAIN) && "standard:connect" in w.features && "solana:signTransaction" in w.features);
async function join(w: Wallet) {
  const { accounts } = await (w.features["standard:connect"] as { connect(): Promise<{ accounts: readonly WalletAccount[] }> }).connect();
  const usable = accounts.find((a) => a.chains.includes(CHAIN)) ?? accounts[0];
  if (!usable) throw new Error("The wallet did not share an account.");
  wallet = w; account = usable;
}

async function sealIt() {
  const c = challenge!, player = account!.address as Address, proof = proofOf(studio.design()), secret = newSecret();
  if (!proof) return "Your bridge has to hold first.";
  const credits = await getCredits(rpc, c.address, player), index = credits?.used ?? 0, sealed = await seal(player, c.address, proof.bytes, secret);
  const parent = studio.parent(), entry: Sealed = {
    challenge: c.address, player, index, proof: hex(proof.bytes), secret: hex(secret), seal: hex(sealed), score: proof.score, parent: parent && parent.designId !== proof.id ? parent.address : null,
  };
  // Save first. An entry on the chain without its secret could never be revealed.
  if (!remember([...saved(), entry])) return "This browser will not save the secret that reveals your entry, so nothing was sent. Turn off private browsing and try again.";
  const claim = credits ? [] : [await claimCredits(player, c.address)];
  await submit([...claim, await commitEntry(player, c.address, index, sealed)]);
  return `Sealed. Come back after ${when(c.commitUntil)}, in this browser, to reveal it. Save a backup in case you lose this one.`;
}
async function reveal(e: Sealed) {
  await submit([await raiseStructure(e.player as Address, e.challenge as Address, e.index, unhex(e.proof), unhex(e.secret), { parent: e.parent as Address | null })]);
  return "Your bridge is raised, and it is on the leaderboard.";
}
async function reclaim(e: Sealed) {
  await submit([await reclaimEntry(e.player as Address, e.challenge as Address, e.index)]);
  return "Your deposit is back in your wallet.";
}

function backup() {
  const link = el("a", "", { href: URL.createObjectURL(new Blob([JSON.stringify(saved(), null, 1)], { type: "application/json" })), download: "strussa-sealed-entries.json" });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  return "Backup saved. Keep it private: anyone who has it can see your design.";
}
async function restore(file: File) {
  let list: unknown;
  try { list = file.size < 1_000_000 ? JSON.parse(await file.text()) : null; } catch { /* handled below */ }
  const good = Array.isArray(list) ? list.filter(isSealed) : [], now = saved(), fresh = good.filter((g) => !now.some((s) => s.seal === g.seal));
  if (!good.length) return "That file has no sealed entries in it.";
  return remember([...now, ...fresh]) ? `Restored ${fresh.length} ${fresh.length === 1 ? "entry" : "entries"}.` : "This browser would not save them.";
}

let ready = false;
export function openContest(s: Studio) {
  studio = s;
  if (!ready) {
    ready = true;
    $("contest-seal").onclick = () => act(sealIt);
    $("contest-backup").onclick = () => note(backup());
    const file = $<HTMLInputElement>("contest-restore");
    file.onchange = () => { const f = file.files?.[0]; file.value = ""; if (f) void act(() => restore(f)); };
    getWallets().on("register", () => render());
  }
  render();
  $("contest-phase").textContent = "Reading the contest from Solana's test network.";
  $<HTMLDialogElement>("contest-box").showModal();
  void act(async () => {});
}
