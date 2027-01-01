# Protocol, version 1

## Core idea
A design carries what anyone needs to check it. The same design and proof can be checked on any chain with a Strussa checker. No bridge has to be trusted for the verdict.

| Object | Contents | Same on every chain? |
| --- | --- | --- |
| Design | Points and links, in a fixed order | Yes |
| Design ID | SHA-256 of the design's bytes | Yes |
| Proof | What each link carries, plus the build order | Yes |
| Verdict and score | Output of the checker | Yes |
| Owner, date, parent, ranking | Record created by each chain | **No** |

Solana is the home chain. Official rankings and design history live there. A record on another chain proves that the design passes, not who made it first. Apps must show ownership on other chains as a separate claim.

## Design bytes (bridge type 1)
1. ASCII `strussa:design:v1`
2. One byte each: network type (`1`), number of points, number of links
3. Each point: x then y, signed 16-bit, little-endian, in decimetres
4. Each link: two one-byte point numbers, smaller first

Sort points by x, then y. Sort links by first point, then second. Duplicates are invalid. The challenge, loads and proof are not part of the design ID.

## Limits
32 points, 60 links, coordinates from -1000 to 1000, force values within +/-100,000,000,000.

Links carry force per decimetre multiplied by 1,000,000. Positive is tension and negative is compression.

## Checks, in this order
| Code | Rule |
| --- | --- |
| `SIZE`, `RANGE`, `NOT_CANONICAL` | Within limits, sorted, no duplicates |
| `MISSING_POINT`, `MISSING_LINK` | Supports, loads and required deck links are present |
| `FORCES` | One value for each link, within limits |
| `STRENGTH` | Force is at most 100 kN |
| `BUCKLING` | Compression is at most 400 / L^2 kN, with L in metres |
| `BALANCE` | Each free point balances within 0.01% of total load |
| `RIGIDITY` | The build order reaches every point |
| `OK` | Score is total link length in millimetres, each link rounded down |

Strength and buckling are checked link by link, so the first failing link decides the code.

**Build order:** start from one link. Each new point must join two points already included, and the three must not lie in one line.

## Contest entries on Solana
A contest has two phases. Players first publish a seal, which hides the design. When sealing ends they reveal the design and proof, and the program checks them.

**Proof bytes**
1. The design bytes above, without the `strussa:design:v1` prefix
2. One force for each link: signed 40-bit, little-endian
3. The build order: two bytes for the first link, then three for each step (the new point and the two it joins)

**Seal:** SHA-256 of ASCII `strussa:entry:v1`, the player's address (32 bytes), the challenge's address (32 bytes), the proof bytes, and a random 32-byte secret.

- Anyone can create a challenge. Its address comes from its creator and a number they choose. Official challenges are the ones created by the key that set the program up.
- A seal works for one player, one challenge and one reveal.
- Without the proof and the secret, an entry can never be revealed.
- The lowest score leads. A tie goes to whoever sealed first.
- Each raised structure stores the full design, its design ID, and the design ID of the structure it improves on, if the player named one. Designs stay hidden while sealing is open, so that one comes from an earlier round.
- An app can add its own address to the structures sent through it. The program stores this claim and does not verify it.

## Known limits of the model
- Ignores beam weight, joints, wind, vibration and sideways movement.
- Rejects some valid designs that cannot be built up one point at a time.
- Spare links can make a real structure share load differently from the submitted proof.

## Open decisions
- [ ] How to prove the same author across Solana and EVM wallets
- [ ] Delivery network byte format, signs and scoring
- [ ] Who may approve new network types
- [ ] Final licence (Apache-2.0 is suggested)
