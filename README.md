# Strussa

An open protocol for designing networks, proving they work, and building on other people's designs. Bridges are the first network type. Solana is the home chain.

Built by Morain.

**Status:** prototype. Nothing is audited, and nothing runs on a main network. Models are simplified. A passing design is never safe to build.

## What works today
The bridge checker exists in Python (reference), TypeScript, Rust and Solidity. All four give the same verdict, score and design ID on the 1,000 cases in `vectors/bridge.json`. `packages/core` also has the solver and runs in browsers. `apps/studio` is the browser game: five challenges with hints and worked examples, sharing and replay clips. The Rust version also runs as a Solana program in a local virtual machine; costs are in `docs/MEASUREMENTS.md`.

The Solana program in `programs/strussa` runs sealed contests: anyone can create a challenge, players publish a hash, reveal the design later, and the program checks it and records its history. The studio connects to it for the river bridge. It is tested on a local validator. It has no token, payments or prizes.

```
npm ci              # once
npm test            # TypeScript, needs Node 24
npm run dev         # landing page and game, live at https://strussa.vercel.app
npm run test:studio # studio in a real browser
npm run test:reference  # Python
npm run test:rust   # needs Rust
npm run test:program    # Solana program, after npm run build:program
npm run test:evm    # Solidity in a local EVM
```

Start with `CLAUDE.md`, then `docs/BUILD_PLAN.md`. The rules are in `docs/PROTOCOL.md`.

## Licence
Apache-2.0. See `LICENSE`.
