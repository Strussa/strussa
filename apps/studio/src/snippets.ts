// The code shown on the landing page. Values inside « » follow the live example.
export type Live = { joint: [number, number]; newtons: number };

const check = ({ joint, newtons }: Live) => `import {
  canonicalize, check, designId, findBuildOrder, solve,
} from "@strussa/core";

// The rules. You set these.
const challenge = {
  supports: [[0, 0], [100, 0]],
  loads: [[50, 0, 0, «-${newtons}»]],
  required_links: [[0, 0, 50, 0], [50, 0, 100, 0]],
};

// What a user submitted.
const { points, links } = canonicalize(
  [[0, 0], [50, 0], [100, 0], «[${joint.join(", ")}]»],
  [[0, 1], [1, 2], [0, 3], [2, 3], [1, 3]],
);

// Solve it, then check the answer with whole numbers only.
const forces = solve(challenge, points, links)!;
const order = findBuildOrder(points, links)!;

const result = check(challenge, points, links, forces, order);
const id = designId(points, links);`;

const enter = () => `import {
  claimCredits, commitEntry, encodeProof, newSecret, raiseStructure, seal,
} from "@strussa/client";

const proof = encodeProof(points, links, forces, order);
const secret = newSecret();

// Before the deadline: publish only a hash, so nobody can copy.
const hash = await seal(player, contest, proof, secret);
const enter = [
  await claimCredits(player, contest),
  await commitEntry(player, contest, 0, hash),
];

// After the deadline: reveal. The program checks it and records it.
const reveal = await raiseStructure(
  player, contest, 0, proof, secret,
  { project: yourApp, parent: earlierDesign },
);

// These are ordinary Solana instructions. Your user's wallet signs them.`;

const contest = () => `import {
  challengeAddress, connect, createChallenge, getStructures,
} from "@strussa/client";

// Anyone can run a contest. No permission needed.
const create = await createChallenge(you, 1, {
  name: "Campus cup",
  statics: challenge,
  commitUntil: friday,
  revealUntil: sunday,
  creditsPerPlayer: 5,
});

// Read the results back, best first.
const rpc = connect("https://api.devnet.solana.com");
const board = await getStructures(rpc, await challengeAddress(you, 1));

for (const entry of board) {
  console.log(entry.score, entry.player, entry.designId, entry.parent);
}`;

const program = () => `use strussa_bridge_check::{check, Challenge, Code};

// Inside your own Solana program. No dependencies, no floats.
let rules = Challenge {
    supports: &[[0, 0], [100, 0]],
    loads: &[([50, 0], [0, -10_000])],
    required: &[[[0, 0], [50, 0]], [[50, 0], [100, 0]]],
};

let (code, score) = check(&rules, &points, &links, &forces, start, &steps);

require!(code == Code::Ok, MyError::Rejected);
msg!("accepted with score {}", score);`;

export const SNIPPETS: { id: string; file: string; note: string; code(live: Live): string }[] = [
  { id: "check", file: "check.ts", note: "Check in a browser", code: check },
  { id: "enter", file: "enter.ts", note: "Submit on Solana", code: enter },
  { id: "contest", file: "contest.ts", note: "Run a contest", code: contest },
  { id: "program", file: "program.rs", note: "Use it in your program", code: program },
];

const safe = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
/** Colours comments, strings, keywords and live values. */
export const paint = (code: string) => code.split(/(\/\/.*|"[^"\n]*"|«[^»]*»|\b(?:import|from|const|await|for|of|use|let)\b)/).map((t, i) => {
  if (i % 2 === 0) return safe(t);
  if (t[0] === "«") return `<mark>${safe(t.slice(1, -1))}</mark>`;
  return `<i class="${t[0] === "/" ? "c" : t[0] === '"' ? "s" : "k"}">${safe(t)}</i>`;
}).join("");
