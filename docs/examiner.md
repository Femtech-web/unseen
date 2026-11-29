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
