# What the bridge checker costs on Solana

Measured 1 January 2027 with the Rust checker compiled as a minimal Solana program.

**Result: 60 links fits comfortably.** The heaviest design we could construct uses 64,730 compute units. Our ceiling is 1,000,000 and Solana's is 1,400,000 per transaction. The limit of 60 links can stay, and the check does not need splitting.

| Case | Links | Points | Read input | Check | Design ID | Total compute units | Instruction bytes | Transaction bytes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `king_20` | 5 | 4 | 556 | 4,976 | 489 | **6,021** | 62 | 304 |
| `arch_20` | 20 | 10 | 1,009 | 17,964 | 1,116 | **20,089** | 209 | 452 |
| `arch_60` | 60 | 30 | 2,249 | 52,978 | 2,896 | **58,123** | 629 | 872 |
| `longest_60` | 60 | 31 | 2,238 | 59,569 | 2,923 | **64,730** | 636 | 879 |

The first three pass the real 10 m, 10 kN challenge. `longest_60` is artificial: the longest links allowed, all in compression, so every step of the arithmetic runs.

The compiled program gave the expected verdict, score and design ID on 998 of the 1,000 vectors. The other two, `force_count` and `force_overflow`, cannot be written in this instruction layout, which has one 5-byte force for each link.

## Transaction size
- The transaction bytes above include one signature, a compute limit instruction, and one account besides the payer.
- The largest design that can pass takes 636 bytes of instruction data. With 6 accounts besides the payer, a 32-byte secret and a 32-byte parent ID, the transaction is 1,108 bytes. That leaves 124 bytes under the older 1,232-byte limit, or room for 3 more accounts.
- The newer v1 transaction format allows 4,096 bytes, so there is a way out if Task 4 needs more. Check wallet support first.

## What this does not cover
- **The rest of the program.** Creating accounts, storing the design, checking the sealed entry and Anchor's own overhead all come on top. The Task 4 figures are below.
- **A live network.** This ran in Mollusk, a local copy of Solana's virtual machine (Agave runtime 4.1.2), not on devnet.
- **Other challenges.** More supports, loads or required links add some cost. This program accepts up to 8 of each.

## The full program (Task 4)
Measured 1 January 2027 in LiteSVM, a local copy of Solana's virtual machine. Revealing a design includes the seal, the check, storing the design and Anchor's overhead.

| Reveal | Compute units | Transaction bytes |
| --- | --- | --- |
| Costliest of the 272 passing vectors | 40,816 | not recorded |
| 60 links, naming a parent and a project | **78,690** | **1,042** |

Both fit the older 1,232-byte limit and the default 200,000 units. On a real local validator, 998 vectors gave the expected verdict, score and design ID. The client refuses the other two, because they cannot be written as a proof.

## Noticed along the way
A design that passes needs at least two links for each point after the first two, plus one. With 60 links, that allows 31 points at most, so the limit of 32 points can never be reached. It does no harm, and changing it would need a new protocol version.

## Measure again
`npm run measure` builds the program and prints this table. It needs the Solana tools and Rust 1.95. The program in `ports/solana-measure` is for measuring only and must never be deployed.
