# Instructions for Claude Code

Strussa is an open protocol for designing networks and proving they work. Bridges are first. The bridge challenge is an app built on the protocol.

Read `docs/PROTOCOL.md` before touching a checker. Work through `docs/BUILD_PLAN.md` one task at a time.

## Commands
- `npm ci`: install, once after cloning
- `npm test`: TypeScript core, including the shared vectors
- `npm run typecheck`: types, and no Node-only APIs in the core
- `npm run dev`: studio on this computer and the local network
- `npm run test:studio`: build the studio and test it in a browser (once: `npx playwright install chromium`)
- `npm run test:reference`: Python reference against the saved vectors
- `npm run test:rust`: Rust port
- `npm run build:program`: build the Solana program and refresh the client's IDL (needs the Solana tools and Anchor)
- `npm run test:program`: the program in a local virtual machine, including the shared vectors (build it first)
- `npm run test:validator`: every vector through the client on a local validator
- `npm run test:contest`: a player seals, reveals and ranks, in a browser against a local validator
- `npm run measure`: compute units and transaction sizes on a local Solana virtual machine
- `npm run test:evm`: Solidity port
- `npm run vectors`: rebuild vectors (needs Python and numpy)

## Rules that must not be broken
1. **Checkers use whole numbers only.** No floating point in any pass/fail decision. Solvers may use floats, because the checker re-checks their answer.
2. **Every checker matches `vectors/bridge.json` exactly:** verdict, score and design ID. If one disagrees, fix the code. Never edit a vector to make a test pass.
3. **Changing a rule means a new version.** Update `docs/PROTOCOL.md`, the reference and the version byte together, and ask the owner first.
4. **Test strength before buckling.** That order keeps the multiplication inside 128 bits.
5. **No transferable token, paid credits, prize escrow or mainnet deployment** without the owner's explicit approval. These wait for legal advice and an audit.
6. **Never commit keys.** Use devnet keypairs kept outside the repository.
7. **Never describe a design as safe to build.** Keep the warning visible in the studio.
8. Use no TapeOut code, names or artwork.

## How to work
- Take the next unchecked task. State the plan in a few lines, then build it.
- Write the failing test first for checker and program work.
- Run every affected test before saying a task is finished. Report failures plainly.
- Tick the task in `docs/BUILD_PLAN.md` in the same commit.
- Stop at every line marked **GATE** and ask the owner.
- Keep commits small. Do not add a dependency to `packages/core` without asking.
- Check current Solana and Anchor documentation before using an API. Do not rely on memory for versions or limits.

## Code layout
| Path | Purpose |
| --- | --- |
| `reference/` | Python source of truth for verdicts |
| `vectors/` | Shared test cases |
| `packages/core/` | TypeScript solver and checker, used by the studio |
| `packages/client/` | TypeScript client for the Solana program |
| `ports/` | Prototype Rust and Solidity checkers |
| `apps/studio/` | The website: landing page at `/`, the game at `/play/` |
| `programs/strussa/` | Solana program (task 4) |
| `contracts/` | Production Solidity (task 8) |
