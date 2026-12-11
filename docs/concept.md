# Concept (codename BLACKOPS)

> **Something is hiding in the city, and nobody knows where: not you, not us, not the blockchain.** Every step gives you a private clue (hot, warm, cool or cold) until you find it. Afterwards, the chain proves every clue was true.

The clue words come from the childhood game Hot and Cold, so anyone understands a turn in seconds. That is the vocabulary, not the identity. What is new is who holds the answer: nobody. See the [trust model](trust-model.md).

**Three levels, the same 8 turns and 3 nets, all implemented by `HuntArena` (rules v3, 2026-11-29):**

| Level | How it moves | Careful play | Clues ignored | Random |
|---|---|---|---|---|
| 1, The Package | Stands still. Pure Hot and Cold | 100% | 38% | 1% |
| 2, The Lookout | Runs only when it hears you: after a WARM or HOT clue it slips one street away | 89% | 34% | 1% |
| 3, The Courier | Moves one street every turn, never next to you | 73% | 37% | 2% |

2,000 simulated hunts per cell ([`reactive-courier-experiment.ts`](../scripts/sim/reactive-courier-experiment.ts)).
- **Why the Lookout exists:** the first outside testers found the jump from "still" to "moves every turn" too steep.
- **Why its rule is "WARM or HOT":** hearing is exactly a WARM or HOT clue, so the player always knows it just moved. Its decision runs on the encrypted distance, so nobody watching can tell.

**Stepping onto its square finds it.** This came from the owner's playtest on 2026-11-23: they heard HOT three times and never threw a net. Careful play barely changes in simulation (Courier: 74.7% → 73.4%, [`step-finds-experiment.ts`](../scripts/sim/step-finds-experiment.ts)).

**A turn is one tap:**
- **Step** moves you and gives you a private clue.
- **Net** moves you and throws the net.

Each turn's public outcome is whether it was found or netted. Its proof rides along with the next turn, so it never costs a transaction of its own.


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

| Policy | Level 2 (moves) | Level 1 (still) |
|---|---|---|
| Random play | 0.8% | 0.8% |
| Same play as below, private scans ignored ("deaf") | 35.2% | 39.3% |
| Deduction from private scans | 76.7% | 100% |

Level 1 figures come from 2,000 hunts per policy ([`scripts/sim/level-one-experiment.ts`](../scripts/sim/level-one-experiment.ts), seed 11). The deduction bot walks by street distance. Before that fix, straight-line distance stranded it behind walls, and its rate understated good play (73.0%).

The rules v2 change (four bands, 8 turns, 2026-11-22) followed the first AI playtest: with three bands every first scan read COLD. Four bands cut COLD readings from 71% to 43% of scans, and each hunt is two blocks shorter.

Private information more than doubles the capture rate. Luck alone almost never wins.

### Rules v3, all three levels, paired runs (2026-12-11)

[`scripts/sim/skill.ts`](../scripts/sim/skill.ts) (`make skill`, [results](results/skill-2026-12-11.json)) plays 2,000
hunts per policy per level with the real rules package. The runs are paired: hunt `i` gets the same hideout (`i` mod 8)
and the same stream of target draws whichever policy plays it, and a policy's own randomness comes from a separate
stream. Two policies therefore differ only in how they play.

| Policy | Package | Lookout | Courier | Net hits |
|---|---|---|---|---|
| Random | 1.3% | 1.2% | 1.8% | under 1% |
| Clues ignored ("deaf", deduction's moves) | 37.5% | 36.1% | 35.4% | 11% |
| Follows the yellow squares and the in-game hints | 87.5% | 84.6% | 86.2% | 85–100% |
| Deduction (expected information, nets at 50% odds) | 100% | 89.6% | 75.8% | 36–73% |
| Deduction, nets at 80% odds | 87.5% | 86.7% | 76.1% | 35–64% |

- **No bot is optimal.** On the Courier the simple yellow-follower beats deduction: over the same 2,000 hunts it
  catches 428 that deduction misses, and misses 219 that deduction catches. Deduction throws its remaining nets
  whenever it runs out of turns to spend them, and those nets land 35% of the time; the follower nets only when one
  net covers every yellow square (85%) and otherwise steps onto the likeliest yellow square, which can find it. The best
  of the bots is a lower bound on careful play, not a ceiling.
- **G4 is the hard hideout.** It sits behind buildings and is reached only through G5 or H4. The follower never
  catches the Package there (deduction always does: it is solvable, but walking straight at the yellow strands you on
  the wrong side). The Lookout at G4 is caught 12–24% of the time against about 90% elsewhere, because every way in
  passes within its hearing. Every hunt draws the hideout uniformly from encrypted randomness, so every player faces the
  same 1-in-8 chance of it; it is harsh, not unfair. Changing it means changing the map in HuntArena, which would
  invalidate the Sepolia evidence, so it stays as it is for Season 5.
- **The first step matters.** With strong play afterwards, the six possible first steps catch the Package 50–100% of
  the time, the Lookout 45–90%, the Courier 55–85%.
- **Getaway.** A random hunter catches 0–6% of routes; careful hunters 40–78%, depending on how the route was planned.
  No hiding style wins against both careful hunters: the best, a route that keeps moving, is still caught 40–60% of the
  time. Over all 35,423 legal routes the deduction hunter catches 56%.

## Why it needs FHE

Who knows where the courier is?

| Design | Who knows |
|---|---|
| Transparent chain | Everyone. [`GlassArena`](../contracts/evm/contracts/GlassArena.sol) is the same game with plaintext state, and a storage-reading bot catches it in 25/25 hunts (mean 5.0 turns) |
| Server-run game | The operator. It can prove fairness afterwards by committing to its seed, but nobody can check that it kept the secret |
| Commit-reveal | Whoever committed, and they can refuse to reveal |
| ZK hider (e.g. zkTable Blackout) | The hider's controller: a human, or the server running the AI hider |
| **FHE (this game)** | **Nobody.** The only ACL entry on the courier's ciphertexts is the arena contract; the threshold KMS decrypts it only after the hunt |

The game also depends on things only FHE gives here:
- private answers computed from a secret that no player holds (scans);
- capture checked against hidden state without anyone's cooperation;
- random draws that nobody, including the courier's own logic, can predict or bias.

Assumptions and limits (threshold KMS, coprocessors, what stays public) are in [trust-model.md](trust-model.md). [peek-challenge.md](peek-challenge.md) invites anyone to break the claim.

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
