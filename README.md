# Strussa

**Open-source developer tooling for Solana apps that accept work from strangers: check it against public rules, record who made it, and link it to the work it improves.**

Strussa is a Solana program, a TypeScript library and client, and a browser studio. You set the rules in a few lines of code. Anyone can send an answer with a proof. The program repeats the check with whole numbers only, then either stores the answer under the sender's wallet or rejects it with a reason. The next person can build on any stored answer, and the link back to the original stays on-chain.

**Status: the studio is live. The Solana program runs on a local validator, and devnet is next.** Nothing is audited and nothing runs on mainnet. Strussa has no token, payments or prizes. Bridges are the first checker, using simplified models: **a design that passes is not safe to build.**

| | |
|---|---|
| Live studio | [strussa.vercel.app](https://strussa.vercel.app) (no wallet needed) |
| Demo video | [Strussa in 79 seconds](https://youtu.be/mzXssxaCzSQ) |
| Docs | [Protocol](docs/PROTOCOL.md) · [Measurements](docs/MEASUREMENTS.md) · [Build plan](docs/BUILD_PLAN.md) |
| Tests | [GitHub Actions](https://github.com/Strussa/strussa/actions/workflows/test.yml), on every change to `main` |
| Source | [github.com/Strussa/strussa](https://github.com/Strussa/strussa), Apache-2.0 |

**Contents:** [Problem](#the-problem) · [Result](#the-headline-result) · [What it does](#what-it-does) · [Check it yourself](#check-it-yourself) · [Use it in your app](#use-it-in-your-app) · [How it works](#how-it-works) · [Proof](#proof) · [Run it](#run-it) · [Status](#status-what-is-real-and-what-is-not-yet) · [Limitations](#limitations) · [Next](#next) · [Layout](#layout) · [Disclosure](#disclosure)

New here? Start at [Check it yourself](#check-it-yourself). It needs no keys and no funds.

---

## The problem

A stranger sends work to your Solana app. Is it valid? Who made it? Whose work did they build on?

Today you answer those questions alone. You write the checker, the accounts, the browser client and the tests, and then you make sure the browser and the program never disagree.

Many useful problems are hard to solve but cheap to check. Strussa packages that pattern: the search for an answer happens off-chain, and only the check runs on Solana.

## The headline result

**A full check fits comfortably in one ordinary Solana transaction.** The largest entry we tested has 60 links and names both a parent design and a project. Revealing, checking and storing it used **78,690 compute units**, against Solana's default limit of 200,000 per instruction, in a **1,042-byte** transaction, against the 1,232-byte limit. This was measured on 1 January 2027 in LiteSVM, a local copy of Solana's virtual machine ([docs/MEASUREMENTS.md](docs/MEASUREMENTS.md)).

**Four separate checkers agree.** Python, TypeScript, Rust and Solidity give the same verdict, score and design ID on the same **1,000 test designs** ([vectors/bridge.json](vectors/bridge.json)).

## What it does

| Tool | What it does for you | Code | State |
|---|---|---|---|
| **StrussaKit** | Solves and checks an answer in the browser, before anyone pays a fee | [`packages/core`](packages/core), [`packages/client`](packages/client) | Works from this repository. npm is next |
| **StrussaTest** | Runs the same check in a Solana program, then records the answer or rejects it with a reason | [`programs/strussa`](programs/strussa) | Local validator. Devnet is next |
| **StrussaGit** | Links each improvement to the design it came from, so credit stays on-chain | [`programs/strussa`](programs/strussa) | Local validator. Devnet is next |
| **Strussa Studio** | Lets anyone draw a bridge, load it and see why it holds or falls | [`apps/studio`](apps/studio) | [Live](https://strussa.vercel.app) |

StrussaJoin (connect two networks), StrussaBounty (real problems to solve) and StrussaWorld (every record on one map) are planned. None of them is built.

## Check it yourself

About five minutes. No keys, no wallet, no funds. You need Node 24, and Python 3 for step 4.

**1. See it work.** Open [strussa.vercel.app](https://strussa.vercel.app), choose the demo and draw a bridge. A weak one falls, and the studio tells you what failed.

**2. Don't trust our site.** Run the same 1,000 designs on your own computer:

```bash
git clone https://github.com/Strussa/strussa && cd strussa
npm ci
npm test
```

You should see `tests 24`, `pass 24`, `fail 0`, including `matches the reference on all 1000 vectors`.

**3. Watch it refuse.** This checks a good design, then changes one number in its proof:

```bash
node --input-type=module <<'JS'
import { canonicalize, check, findBuildOrder, solve } from "./packages/core/index.ts";

const rules = {
  supports: [[0, 0], [100, 0]],                         // decimetres
  loads: [[50, 0, 0, -10000]],                          // newtons
  required_links: [[0, 0, 50, 0], [50, 0, 100, 0]],     // the deck
};
const { points, links } = canonicalize(
  [[0, 0], [50, 0], [100, 0], [50, 40]],
  [[0, 1], [1, 2], [0, 3], [2, 3], [1, 3]],
);
const forces = solve(rules, points, links);
const order = findBuildOrder(points, links);

console.log("honest proof  ", check(rules, points, links, forces, order));
forces[0] += 1000000n;
console.log("tampered proof", check(rules, points, links, forces, order));
JS
# honest proof   { code: 'OK', score: 26806 }
# tampered proof { code: 'BALANCE', score: 0 }
```

**4. Ask a different implementation.** `npm run test:reference` runs the Python version and prints `reference: 1000 vectors match`. `npm run test:rust` does the same in Rust.

## Use it in your app

There are three ways in. The packages are not on npm or crates.io yet, so for now you use them from a clone of this repository.

| You want to | Use | Main calls |
|---|---|---|
| Tell users an answer will fail before they pay | `@strussa/core` | `solve`, `findBuildOrder`, `check`, `designId` |
| Accept and record answers without writing a program | `@strussa/client` | `createChallenge`, `commitEntry`, `raiseStructure`, `getStructures` |
| Run the check inside your own program | [`ports/rust`](ports/rust) (`strussa-bridge-check`) | `check`, `design_bytes` |

Anyone can create a challenge. No permission is needed:

```ts
import { createChallenge } from "@strussa/client";

const instruction = await createChallenge(you, 1, {
  name: "River bridge",
  statics: rules,          // what every answer must satisfy
  commitUntil, revealUntil, // deadlines, in Unix seconds
  creditsPerPlayer: 3,     // entries per wallet
});
```

The client returns ordinary Solana instructions, which your user's wallet signs.

## How it works

```
 your app                            another developer
    |  createChallenge (the rules)          |
    |                                       |  solve + check in the browser, no fee
    v                                       v
 +--------------------- Strussa program (Solana) ---------------------+
 |  commit_entry      a hash only, so nobody can copy the answer      |
 |  raise_structure   reveal -> check again -> record or reject       |
 +--------------------------------------------------------------------+
              |                                   |
        passes: stored                      fails: error code,
        design, ID, score,                  nothing stored
        player, parent, project
              |
              v
     any app or program can read it, and the next person can build on it
```

1. **Set the rules.** A challenge stores what an answer must satisfy and its deadlines. Its address comes from its creator and a number they choose. [`lib.rs`](programs/strussa/src/lib.rs)
2. **Solve off-chain.** The library works out the force in every link and an order to build in. Together these form the proof. Solvers may use decimals, because the checker repeats the work. [`solve.ts`](packages/core/solve.ts)
3. **Seal.** The player publishes a hash tied to their wallet, the challenge, the proof and a secret. [`proof.rs`](programs/strussa/src/proof.rs)
4. **Reveal and check.** After sealing ends, the program checks size, strength, buckling, balance and rigidity. A failure returns a code such as `BUCKLING` and saves nothing. [`bridge.ts`](packages/core/bridge.ts) is the same check in TypeScript.
5. **Build on it.** Each record keeps the full design, and the ID of the design it improves if the player named one.

A design has the same ID however its parts were drawn or listed. The exact bytes and rules are in [docs/PROTOCOL.md](docs/PROTOCOL.md).

## Proof

Every row was run again on 1 January 2027, except the two measurement rows, which were recorded that day.

| What | Result | Check it |
|---|---|---|
| TypeScript checker, solver and studio logic | 24 of 24 tests, including all 1,000 designs | `npm test` |
| Python reference | 1,000 of 1,000 match | `npm run test:reference` |
| Rust checker | 1,000 of 1,000 match, and extreme inputs do not overflow | `npm run test:rust` |
| Solidity checker, in a local EVM | 1,000 match, 0 differ | `npm run test:evm` |
| Solana program in a local virtual machine | 13 of 13 tests | `npm run test:program` |
| Solana program on a local validator | 998 designs gave the expected result and 272 were recorded. The client refused the other 2, which cannot be written as a proof | `npm run test:validator` |
| Seal, reveal and appear in the list, in a browser against a local validator | 1 of 1 | `npm run test:contest` |
| Studio in Chromium, phone and desktop sizes | 31 passed, 1 skipped (pinch zoom on desktop) | `npm run test:studio` |
| Largest entry, full program | 78,690 compute units, 1,042 bytes | [Measurements](docs/MEASUREMENTS.md#the-full-program-task-4) |
| Heaviest design, checker alone | 64,730 compute units | `npm run measure` |

### What the program refuses

Each row is a test in [`programs/strussa/tests/program.rs`](programs/strussa/tests/program.rs).

| Attempt | Test |
|---|---|
| Reveal someone else's sealed entry, or change the design after sealing | `a_seal_belongs_to_one_wallet_challenge_design_and_secret` |
| Use an entry twice, or enter more times than allowed | `an_entry_works_once_and_credits_run_out` |
| Seal or reveal outside the deadlines | `deadlines_hold` |
| Swap in a different account | `accounts_cannot_be_swapped` |
| Send damaged or extreme proofs | `damaged_and_extreme_proofs_fail_cleanly` |
| Create a challenge with impossible rules | `refuses_challenges_that_make_no_sense` |

## Run it

**Only Node 24 needed:**

```bash
npm ci                 # once
npm test               # TypeScript, including the 1,000 designs
npm run typecheck
npm run dev            # landing page, with the studio at /play/
```

**With more tools:**

```bash
npx playwright install chromium   # once, for the browser tests
npm run test:studio               # studio in a real browser
npm run test:rust                 # needs Rust
npm run test:evm                  # Solidity in a local EVM

npm run build:program             # needs Rust, the Solana tools (4.1.2) and Anchor (1.2.2)
npm run test:program              # the program in a local virtual machine
npm run test:validator            # every design on a local validator
npm run test:contest              # the full flow in a browser
```

None of these commands needs a real wallet or a paid service.

## Status: what is real and what is not yet

| Part | State |
|---|---|
| Strussa Studio | Live, with five challenges, hints, sharing and replay clips |
| Bridge checker in Python, TypeScript, Rust and Solidity | Built. All four agree on the shared designs |
| Browser library and Solana client | Built and tested. Not on npm |
| Solana program | Built and tested on a local validator. Not on devnet or mainnet |
| Solidity checker | Prototype, tested in a local EVM. Not deployed |
| Delivery checker | Small Python prototype ([`flow_check.py`](reference/flow_check.py)) |
| StrussaJoin, StrussaBounty, StrussaWorld | Planned |
| Security audit | None |

## Limitations

- **Never safe to build from.** The model ignores beam weight, joints, wind, vibration and sideways movement. It is for games, teaching and software tests.
- **Bridges only.** Each new kind of work needs its own checker and its own rules.
- **Some good designs are rejected.** The checker needs a design that can be built up one point at a time.
- **Size limits.** A design can have up to 32 points and 60 links.
- **The project address is a claim.** An app can add its address to a record, but the program does not verify it.
- **A lost secret means a lost entry.** Without the proof and the secret, a sealed entry can never be revealed.
- **Local results only.** Costs on devnet may differ. We will publish them after the release.

## Next

1. Fuzz test every instruction and release the program on devnet, with the costs measured there.
2. Publish the browser library on npm and the Rust checker on crates.io.
3. Build a shared bridge that many people can work on at once.
4. Add a second checker, for delivery plans.

The full list is in [docs/BUILD_PLAN.md](docs/BUILD_PLAN.md). Mainnet waits for an independent security review.

## Layout

| Folder | What it is |
|---|---|
| [`packages/core`](packages/core) | TypeScript solver and checker, used by the studio |
| [`packages/client`](packages/client) | TypeScript client for the Solana program |
| [`programs/strussa`](programs/strussa) | Solana program (Rust, Anchor) and its tests |
| [`apps/studio`](apps/studio) | The website: landing page at `/`, studio at `/play/` |
| [`ports`](ports) | Rust and Solidity checkers, and the compute cost measurements |
| [`reference`](reference) | Python source of truth for every verdict |
| [`vectors`](vectors) | The 1,000 shared test designs |
| [`docs`](docs) | Protocol, measurements and build plan |

Changing a checker? Every version must match [`vectors/bridge.json`](vectors/bridge.json) exactly. If one disagrees, fix the code and never the test design.

## Disclosure

- **Team:** solo project by Onyewuchi Emmanuel Emeka ([@EmekaManuel](https://github.com/EmekaManuel), [@marrnueldev](https://x.com/marrnueldev) on X).
- **Main tools:** Anchor, Solana Kit, LiteSVM, Mollusk, Vite and Playwright.

## License

Apache-2.0. See [LICENSE](LICENSE).
