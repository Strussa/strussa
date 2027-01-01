# Strussa

An open protocol for designing networks, proving they work, and building on other people's designs. Bridges are the first network type. Solana is the home chain.

Built by Morain.

**Status:** prototype. Nothing is deployed or audited. Models are simplified. A passing design is never safe to build.

## What works today
The bridge checker exists in Python (reference), JavaScript, Rust and Solidity. All four give the same verdict, score and design ID on the 1,000 cases in `vectors/bridge.json`. The Rust version runs natively and has not been run as a Solana program.

```
npm test            # JavaScript
npm run test:rust   # needs Rust
npm run test:evm    # Solidity in a local EVM
```

Start with `CLAUDE.md`, then `docs/BUILD_PLAN.md`. The rules are in `docs/PROTOCOL.md`.
