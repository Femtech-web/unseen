# The verified reveal

When a hunt ends, the player sees where the courier really was and that every clue was true. Anyone who wants more can follow the evidence from the first random draw to the final verdict. Nobody needs the evidence to enjoy the game.

**Status:**
- **Done and live (rules v3, 2026-11-29):**
  - the contract side (`finish` opens the record; `audit` emits `HuntAudited`);
  - the browser's own replay ([`checkTranscript`](../packages/rules/src/transcript.ts)) and the reveal screen in `apps/web`.
  - At the end of every live hunt, the game closes the hunt, opens the record, checks every clue, and submits the onchain audit itself, about 30 s after the last turn. 17 hunts on Sepolia were audited consistent (12 on rules v1/v2, 5 on v3), onchain and offchain ([speed.md](speed.md)).
- **Planned:** the standalone command-line verifier below.

## What the player sees

1. **"Here is where it really was."** The courier's path plays over the map turn by turn, with your clue beside each of your steps.
2. **"Every clue you heard was true."** The app compares the clues your browser decrypted during the hunt with the revealed transcript.
3. **"✓ Checked onchain."** This appears only after `HuntAudited(consistent = true)`, and links to the audit transaction.
4. **"See the evidence"** is a single link to the table below, filled in for this hunt.

## The evidence chain

| Step | Onchain record | What it establishes |
|---|---|---|
| 1. Start | `startHunt` tx. Spawn handle in `transcriptHandles(id)[0]`. Seed in the executor's `FheRand` event | The spawn came from encrypted randomness, not from anyone's choice |
| 2. Each turn | `play` tx and `TurnPlayed`. `turnOf(id, t)` gives the draw, result and position handles. `ACL.isAllowed` shows who may decrypt each one | Every value is derived onchain from public moves. Only the player may decrypt their own clue. No account may decrypt the courier |
| 3. Each turn's outcome | The next `play`, or `finish`, carries the KMS proof of the turn's public hit, checked by `FHE.checkSignatures` | Whether it was found or netted is exactly what the ciphertext held |
| 4. Finish | `finish` tx, then `HuntEnded(id, status, turns, handles)` | The whole transcript becomes publicly decryptable, and only now |
| 5. Decrypt | Threshold-signed cleartexts from the KMS, via the relayer | Each revealed value is what its handle held |
| 6. Audit | `audit` tx, then `HuntAudited(id, consistent, firstMismatch)` | The contract checked the signatures and re-ran `HuntRules`: spawn cell, every clue, every net, every move |
| 7. Replay | `make verify HUNT=<id>` (planned) | The same check from public Sepolia data alone. It uses `packages/rules`, which shares no code with the contract |

**What this proves**, given an honest KMS threshold:
- the revealed values are exactly what the ciphertexts held;
- from spawn to end, they obey the published rules: every clue, every net and every move.

**What it cannot prove:**
- That nobody decrypted early. That rests on the KMS assumption ([trust model](trust-model.md#trust-assumptions)), and no after-the-fact evidence can show it.
- That the random draws were unbiased. The rules hold for any draw. Frequencies across audited hunts are the check.

## The standalone verifier (planned)

`make verify HUNT=<id>` (Sepolia, read-only, no key):
1. reads `huntOf`, every `turnOf` and the `HuntEnded` handles;
2. asks the relayer for the public decryption, independently of whoever submitted the audit;
3. runs `checkTranscript`, prints the courier's path, and compares the result with the onchain `HuntAudited` verdict;
4. checks the ACL: while a hunt is live, no account other than the arena is allowed on the courier.

It exits non-zero on any disagreement, so a judge can run it on any hunt in our results files, or on their own.
