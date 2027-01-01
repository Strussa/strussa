# Build plan for Claude Code

Dates follow the company plan. Each task is done only when its "Done when" line is true.

## Task 0: set up (4 January)
- [ ] Finish the name checks for Strussa and Morain: CAC, trademarks, domains, X and GitHub
- [x] Create the GitHub organisation and one private repository
- [x] Confirm the design prefix `strussa:design:v1`. **After launch it cannot change without a new version**
- [x] Add CI that runs the JavaScript, Rust and Solidity tests on every pull request

Done when: a pull request fails if any checker disagrees with the vectors.

## Task 1: core package (by 10 January)
- [x] Convert `packages/core/bridge.mjs` to TypeScript
- [x] Replace `node:crypto` with a small audited hashing library that runs in browsers
- [x] Add `canonicalize`, `solve` and `findBuildOrder`
- [x] Return the busiest link and its percentage of limit, for the display only

Done when: 1,000 vectors pass, and `solve` followed by `check` accepts every `OK` design in the vectors.

## Task 2: browser studio (by 24 January)
- [x] Draw, move and delete points and beams on a 10 cm grid, with mouse and touch
- [x] Load the 10 m, 10 kN challenge with its fixed deck
- [x] Colour beams by how close they are to their limit
- [x] Play the load test. A failing beam snaps and the bridge falls. The animation never decides the verdict
- [x] Show total length, best local score and the safety warning
- [x] Share a design by link and export a replay clip
- [x] No wallet, login or server

Still to confirm: the "Done when" line, on a real Android phone and with a new player.

Done when: it works on a mid-range Android phone, and a new player finishes in under 5 minutes without help.

## **GATE: 31 January**
Do not start task 4 until the owner confirms that 8 of 20 outside players returned within a week and 5 shared a replay.

**Owner's decision, 1 January 2027:** build all of task 4 now, before the playtest. The playtest has not been run, so its question is still open. Mainnet, paid credits, tokens and prizes stay off.

## Task 3: measure before designing accounts (1 to 3 February)
- [x] Run the Rust checker as a minimal Solana program
- [x] Record compute units and transaction bytes for 5, 20 and 60 links
- [x] If 60 links uses more than 1 million units, lower the limit or split the check, and ask the owner which

Done when: results are in `docs/MEASUREMENTS.md`.

## Task 4: Solana program on devnet (by 21 February)
- [x] Accounts: network type, challenge, credits, entry, structure
- [x] `create_challenge`, `claim_credits`, `commit_entry`, `raise_structure`, `close_challenge`
- [x] Seal entries with a hash of wallet, challenge, design, proof and a random secret
- [x] Store design ID and parent design ID in each structure
- [x] Tests for late reveal, reuse, wrong wallet, wrong challenge, overflow and account substitution
- [ ] Connect the studio to devnet (built and tested on a local network; the devnet deployment is left)

Done when: 1,000 vectors match on a local validator, and a player can commit, reveal and appear on the leaderboard.

## Task 5: second network type (by 7 March)
- [ ] Write the delivery rules in `docs/PROTOCOL.md` and get owner approval
- [ ] Build vectors from `reference/flow_check.py`
- [ ] Add the checker in TypeScript and on Solana devnet
- [ ] Show one delivery example on a simple page

Done when: deliveries use the same record and history system as bridges.

## Task 6: StrussaKit and contest entry (by 21 March)
- [ ] Publish the core package, program client and `check_load` example
- [ ] Write a guide that takes an outside developer from install to a checked design
- [ ] Add the second bridge challenge and design history view
- [ ] Prepare the demo, video and weekly Colosseum updates

Done when: someone outside the team completes the guide without help.

## Task 7: safety work (22 March to 2 May)
- [ ] Fuzz every instruction and compare the program with the reference
- [ ] Outside audit, then fix and retest
- [ ] Apply the lawyer's written answers

## **GATE: 2 May**
No mainnet deployment until the owner confirms the audit, legal answers and key holders.

## Task 8: the same design on a second chain (after the Solana beta)
- [ ] Turn `ports/evm/BridgeCheck.sol` into a production contract
- [ ] Store design ID, home-chain reference and verdict
- [ ] Deploy to the Base test network first, then BSC or X Layer if users ask
- [ ] Studio button: "Check this design on another chain"
- [ ] Audit it separately

Done when: one shared link shows the same design ID and verdict on Solana devnet and Base's test network.

## First message to give Claude Code
> Read CLAUDE.md, docs/PROTOCOL.md and docs/BUILD_PLAN.md. Run all three test suites and report the results. Then plan Task 1 and wait for my approval before writing code.
