# Check any hunt yourself

[`examiner/examine.mjs`](../examiner/examine.mjs) re-checks hunts from public Sepolia data alone.
- It is written from the [rules specification](spec.md) and shares no code with the contracts or with `packages/rules`.
- It needs Node 18 or newer. No install, no keys, no dependencies.

```
node examiner/examine.mjs --hunt 8        # one hunt
node examiner/examine.mjs --all           # every hunt, plus randomness frequencies
node examiner/examine.mjs --self-test 6   # does it catch a forged record?
```

## What it checks

**Every hunt:**
- it exists, and was started by the recorded player at the recorded level;
- there is one `TurnPlayed` event per turn, numbered from 1, matching the turns the contract stores;
- every move is legal (at most 2 street steps) with a known action, and there are at most 3 nets and 8 turns.

**A hunt still in play:** Zama's ACL contract is asked who may decrypt what.
- The player may not decrypt the target.
- Nobody may publicly decrypt it.
- Only the arena may compute with it.
- Each clue is readable by the player alone.
- Positions and draws stay sealed.

**A finished hunt:**
- The record (`HuntEnded`) lists exactly the stored handles, in the specified order, with the recorded status and turn count.
- The cleartexts are taken from the `audit` transaction.
- The examiner replays the hunt from the spawn using its own implementation of the rules. Every clue, hit and position must match.
- The status (captured, escaped or abandoned) must be what the record implies.
- The contract's own `HuntAudited` verdict must agree.

## What is cryptography, and what is replay

| Claim | Established by |
|---|---|
| The record's values are what the ciphertexts held | Zama's threshold KMS signatures. The `audit` transaction only succeeds if `FHE.checkSignatures` accepts them. The examiner relies on that onchain check; it does not re-verify the signatures itself |
| Each turn's hit bit is genuine | The same check, inside the next `play` or the `finish` |
| The values follow the rules | Replay: the examiner's own code, from the spec |
| Nobody could read the secret mid-hunt | The ACL state (checked live) plus the KMS threshold assumption ([trust model](trust-model.md)) |
| The draws were not biased | **Not provable by replay.** The examiner reports frequencies across hunts; a chi-square far above the 5% line would be a red flag |

## Does it catch cheating?

`--self-test <id>` takes a real audited hunt and forges one signed value at a time.

Results on 2026-11-30, across 4 hunts and all 3 levels (88 single-value forgeries):

| Hunt | Level | Caught by replay | Changed nothing the hunt depended on | Missed |
|---|---|---|---|---|
| 8 | Package | 14 / 18 | 4 | 0 |
| 4 | Lookout | 11 / 14 | 3 | 0 |
| 5 | Courier | 20 / 22 | 2 | 0 |
| 6 | Package (escaped) | 26 / 34 | 8 | 0 |

Every forged spawn, start, clue, hit and position was caught, and a truncated record was caught too. The forgeries it could not flag are all draws the hunt never used:
- the Package never moves;
- the target does not move on the turn it is caught;
- sometimes two draws lead to the same exit.

No replay can tell those apart, because they change nothing. Only the KMS signature vouches for them.

## Results

`node examiner/examine.mjs --all --json docs/results/examiner-<date>.json` writes everything it found.

On 2026-11-30 ([`examiner-2026-11-30.json`](results/examiner-2026-11-30.json)), on HuntArena v3:
- 11 hunts, 0 failed checks: 7 finished hunts replayed from their signed records, and 4 live hunts that passed every confidentiality check.
- Randomness across the 7 audited hunts:
  - spawn index chi² = 5.57 (5% line: 14.07);
  - draws chi² = 3.33 (5% line: 7.81).
- Too few hunts to say much, and nothing alarming.

## Attacks on the live contract

`make attack-sepolia` runs [`attack-sepolia.ts`](../contracts/evm/scripts/attack-sepolia.ts) against the deployed arena. Each attempt is first simulated, to read the contract's refusal, then sent anyway so it is mined as a reverted transaction anyone can look up.

On 2026-11-29 (UTC), on hunt 11 ([`sepolia-rejections-2026-11-29.json`](results/sepolia-rejections-2026-11-29.json)): **17 attempts, 0 got through.**

| Attack | Refusal |
|---|---|
| Play someone else's hunt; abandon someone else's hunt | `NotPlayer` |
| Move further than 2 streets | `OutOfReach(56, 7)` |
| An action or a level that does not exist | `UnknownAction(2)`, `UnknownLevel(3)` |
| Skip the proof that the last turn missed | KMS signature check |
| Claim a capture with a miss's proof | KMS signature check |
| Replay turn 1's proof for turn 3 | KMS signature check |
| End the hunt early as an escape | `NotFinalTurn` |
| Audit a running hunt; play after the end | `WrongStatus` |
| A fourth net | `NoNetsLeft` |
| Audit with a tampered record | KMS signature check |
| Audit twice | `AlreadyAudited` |
| Publicly decrypt the live target | Relayer: "not allowed for public decryption" |
| The player decrypts their own target | Relayer: "not authorized to user decrypt" |
| A stranger reads the player's clue | Relayer: "not authorized to user decrypt" |

Each row's transaction hash is in the results file. Hunts 9 and 10 are left open from interrupted runs of this script.

## Getaway chases

[`examiner/getaway.mjs`](../examiner/getaway.mjs) does the same for [`GetawayArena`](getaway-spec.md), the two-player mode.
- It is written from the [Getaway spec](getaway-spec.md) alone and shares no code with `examine.mjs`, the contracts or `packages/rules`.
- Like `examine.mjs`, it needs Node 18 or newer and nothing else.
- It carries its own keccak-256, checked against the published test vectors when it starts, so it can recompute what the spec defines as hashes. Signatures are recovered by Ethereum's `ecrecover` precompile through `eth_call`, so no elliptic-curve code is needed.

```
node examiner/getaway.mjs --chase 6255531982d9eadb   # one chase (its ID, in hex, is in the link)
node examiner/getaway.mjs --all                      # every chase
node examiner/getaway.mjs --self-test 9ad96cbc02b78783
```

**Every chase:**
- one `ChaseSealed` event, naming the stored hider, seat and legality handle; the chase ID recomputed from `keccak256(hider, seat)`;
- sealed by the hider, at the recorded time;
- one `TurnPlayed` per turn, numbered from 1 and matching storage. Every move is within 2 street steps with a known action, there are at most 3 nets and 8 turns, and the hunter ends where the moves say;
- the seat: taken by turn 1's caller, who is not the hider. Turn 1 carried a low-`s` EIP-191 signature by the seat key, naming this hunter and chase, recovered independently;
- every later turn was sent by the hunter. Turn 1 came within `JOIN_WINDOW` of the seal, and each later turn within `TURN_WINDOW` of the one before.

**A chase still in play** (Zama's ACL contract is asked):
- only the arena may compute with the route; neither player may decrypt it, and nobody publicly;
- the legality bit is public;
- each scan's clue is the hunter's alone, each net's result the arena's alone, and each hit bit is public.

**A closed chase:** it was closed before any turn, by the hider or after `JOIN_WINDOW`. No record was opened, and its route is not open to public decryption.

**A finished chase:**
- the record opened once and lists exactly the stored handles in the spec's order, all publicly decryptable;
- the `finish` call is one the spec allows for the recorded status: a catch with a hit; an escape after 8 turns; giving up from the hunter; a time-out from anyone else after `TURN_WINDOW`;
- the cleartexts are taken from the `audit` transaction and replayed from the spec: every route cell, the legality bit, every clue and every hit;
- the status is what the record implies, and `finish`'s hit bit is the record's last;
- the contract's `ChaseAudited` verdict agrees, down to the first mismatching word.

**Self-test.** `--self-test <id>` forges an audited record one value at a time:
- the legality bit;
- every other value of every clue and hit;
- every other cell for every route word;
- a route word naming two cells;
- a truncated record.

Results on 2026-12-02, on the three scripted chases:

| Chase | Ended | Legality, clues and hits caught | Route cells caught (turns played / after) |
|---|---|---|---|
| `9ad96cbc02b78783` | Caught on turn 6 | 25 / 25 | 377 / 378, 123 / 126 |
| `5345ab9e2c5b150a` | Escaped | 27 / 27 | 500 / 504, none after |
| `ec22f8d27b3588ab` | Gave up after turn 4 | 11 / 11 | 243 / 252, 240 / 252 |

Two-cell route words and truncated records were caught every time.

**What it cannot catch, by design.** A route cell swapped for another can only be caught if a clue, a hit or the legality bit depended on it. The 29 swaps it did not flag explain every clue and keep the route legal, so no replay can tell them apart. For those cells, only the KMS signature checked by the audit vouches for the record.

**Every chase, 2026-12-02:** [48 chases](results/examiner-getaway-2026-12-02.json) (3 caught, 3 escaped, 4 given up, 37 closed, 1 still in play), 0 failed checks; the 7 audited records were replayed from their signed values. `make examine` reruns it.
