# Concept (codename BLACKOPS)

> **Hunt a target nobody can see — not the players, not the developers, not the chain — and prove afterwards that it never cheated.**

Codename only. The public title is undecided: not *Black Ops* (Activision's franchise) and not *Phantom* (zkTable's Blackout uses it). Below, the hidden character is **the courier** (a placeholder).

## The first game: one map, three verbs

**The Underpass** is an 8×8 district with 46 streets and 18 buildings ([`map.ts`](../packages/rules/src/map.ts)). The courier spawns on one of 8 far spawn points, chosen by encrypted onchain randomness. You start bottom-left with 8 turns and 3 nets.

Each turn is one transaction: **Move** up to 2 streets, then **Scan** or **Net**.

| Verb | What happens | Who learns the result |
|---|---|---|
| Move | Walk up to 2 streets; buildings block you | Public |
| Scan | A reading from where you stand: **hot** (within 1), **warm** (2–3), **cool** (4–5) or **cold** (6+). Distance is counted straight across the grid, through buildings | **Only you** (user decryption) |
| Net | Covers your cell and its 4 neighbours | Public, verified onchain with the KMS proof |

**How the courier moves:** it takes one encrypted random direction and, if that is blocked, tries the others clockwise. It never steps next to you. If every exit is next to you, it holds still. Scans and nets read where it was when you acted; then it moves.

**Win / lose:** net it within 8 turns or it escapes.

**After every hunt:** the whole hidden trail is opened (spawn, every random draw, every scan answer, every position). It is KMS-verified and re-executed by the contract. The replay shows where the courier really was each turn and proves every scan told the truth.

## Why it is a game of skill

- **Deduction:** scan bands intersect, and buildings constrain where the courier can have gone.
- **Herding:** the courier runs from you, so you can drive it into dead ends.
- **Scarcity:** 3 nets, and each one is public, so it is a decision rather than spam.

Evidence: simulation over 3,000 hunts per policy ([`balance-district-1.json`](results/balance-district-1.json)).

| Policy | Capture rate |
|---|---|
| Random play | 0.8% |
| Same play as below, private scans ignored ("deaf") | 35.2% |
| Deduction from private scans | 73.0% |

The rules v2 change (four bands, 8 turns, 2026-11-22) followed the first AI playtest: with three bands every first scan read COLD. Four bands cut COLD readings from 71% to 43% of scans, and each hunt is two blocks shorter.

Private information more than doubles the capture rate. Luck alone almost never wins.

## Why it needs FHE

Who knows where the courier is?

| Design | Who knows |
|---|---|
| Transparent chain | Everyone. [`GlassArena`](../contracts/evm/contracts/GlassArena.sol) is the same game with plaintext state, and a storage-reading bot catches it in 25/25 hunts (mean 5.0 turns) |
| Server-run game | The operator |
| Commit-reveal | Whoever committed, and they can refuse to reveal |
| ZK hider (e.g. zkTable Blackout) | The hider's controller: a human, or the server running the AI hider |
| **FHE (this game)** | **Nobody.** The only ACL entry on the courier's ciphertexts is the arena contract; the threshold KMS decrypts it only after the hunt |

The game also depends on things only FHE gives here:
- private answers computed from a secret that no player holds (scans);
- capture checked against hidden state without anyone's cooperation;
- random draws that nobody, including the courier's own logic, can predict or bias.

## Later (only after the core loop is proven fun)

Tools that are real Zama capabilities, introduced one per district:
- **Share:** ACL delegation; hand a teammate your scan, verifiably genuine.
- **Flare:** a proven public partial reveal.
- **Trap:** your encrypted trap against its encrypted position.
- **Bounty:** stakes in cUSDT from the official Sepolia confidential token registry, where shielding is the buy-in.

Also later:
- co-op and competitive hunts with private scans;
- a human-controlled courier whose choices are encrypted inputs, legal by construction.

Partner products (Morpho, Zerion, Yield.xyz) run on mainnet only and are not simulated in the game.
