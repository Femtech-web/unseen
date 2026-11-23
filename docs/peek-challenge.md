# Peek challenge: find the courier from public data

**Status: planned.** It opens once the final arena is deployed. Nothing on this page has run yet, and the rules are fixed before it opens.

The skeptic's question is fair: *if everything is on a public chain, surely you can work out where it is?* This challenge makes that testable.

## The setup

- A dedicated challenge account starts **16 hunts** on the live `HuntArena` and plays **no turns**. It does nothing else, and its hunt IDs are published here when the challenge opens.
- Each courier sits on one of the **8 spawn squares** (listed, with indexes 0–7), drawn by `FHE.randEuint8(8)`.
- With no turns played, there are no clues, no nets and no hunter behaviour to read. Whatever you learn has to come from the chain itself.

## What you may use

Anything public:
- Sepolia state, storage slots, calldata and events, including the FHEVM executor's `FheRand` seeds;
- ciphertext handles, and the ciphertexts themselves from Zama's public infrastructure;
- gas, HCU and timing;
- this repository's source;
- the relayer's public endpoints.

## Out of scope

These are the assumptions the challenge does not test ([trust model](trust-model.md#trust-assumptions)):
- breaking TFHE itself;
- compromising KMS nodes or coprocessors;
- social engineering;
- denial of service.

## How to enter

Before the reveal block, publish **one spawn index (0–7) for each of the 16 hunts**, in a way that is timestamped:
- a Sepolia transaction to yourself with the 16 numbers as calldata;
- a GitHub issue on this repository;
- or a reply to the launch post on X.

Include a short description of your method.

## Scoring

Guessing gets about **2 of 16** right.

| Correct | Chance of doing this well by luck |
|---|---|
| 5+ | 4.1% |
| 6+ | 1.0% |
| **7+** | **0.19%** |
| 8+ | 0.03% |

**7 or more counts as a candidate break.** With many entrants someone could get lucky, so a candidate is confirmed only when the same method, run on a fresh set of 16 hunts that we open afterwards, scores 7+ again. A confirmed break is published here with credit, and fixing it comes before anything else.

## The reveal

At the published reveal block, the challenge account abandons each hunt. Then anyone can call `conclude` and `audit`:
- the KMS-signed spawns become public;
- the contract checks each spawn against its encrypted start position;
- every entry is scored in `docs/results/peek-challenge-<date>.json`.

A hunt cannot be concluded while it is live, by anyone.

## What a result means

**If nobody beats chance:** nobody found a leak in this setup, in this window. It does not prove that none exists, and it says nothing about KMS collusion. That is the honest size of the claim.

**If someone beats chance:** the claim is wrong for this contract, and we say so.

## What we tried first

These results are published before the challenge opens, so you start where we stopped.

| Attempt | Result | Where |
|---|---|---|
| Read storage and every event | Opaque handles only | Tested on the mock; Sepolia rerun to do |
| Ask the ACL who may decrypt the courier | Only the arena; `isAllowedForDecryption` is false while the hunt is live | Tested on the mock ([`HuntArena.ts`](../contracts/evm/test/HuntArena.ts)); Sepolia rerun to do |
| Ask the relayer to publicly decrypt a live courier | Refused | Tested on the mock; Sepolia rerun to do |
| Use the public `FheRand` seed to predict the draw | Needs the network key (oblivious PRNG) | Source-verified, not attacked |
| Compare gas and HCU across hidden states | Identical for identical public moves | Tested on the mock (6 hunts, [`Measurements.ts`](../contracts/evm/test/Measurements.ts)) |

## Later: the moving courier (optional)

This variant tests whether the courier's **movement** leaks, not just its spawn:
- Hunts play a fixed, pre-published path of scans, from a key we publish straight afterwards, so every clue is public.
- The baseline is the exact public-information odds from `packages/rules` (`Belief`): the best any honest guesser can do.
- A method that beats those odds over many hunts has found a leak.

It runs only if the core game ships with time to spare.
