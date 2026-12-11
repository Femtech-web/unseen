# Minimum viable Sepolia architecture

```
 player (browser wallet; session key later)
   │  startHunt(level) · play(huntId, dest, action, previousMiss) · finish(huntId, hit, proof)   ← 1 tx per turn
   ▼
 HuntArena.sol  (Sepolia, @fhevm/solidity 0.11.1)
   ├─ courier: one-hot euint64 bitboard          ← ACL: the arena only
   ├─ FHE.randEuint8(8) spawn, FHE.randEuint8(4) per turn
   ├─ scan  → euint8 band, FHE.allow(player)      → user decryption (EIP-712) via the Zama relayer
   ├─ every turn → ebool hit (stood on it, or under the net), makePubliclyDecryptable
   │               its KMS proof rides in the next play (a miss) or in finish (a hit, or turn 8)
   ├─ level      → Package never moves; Lookout moves only if it hears you (encrypted ring check + select); Courier always
   └─ finish  → ends the hunt and opens the transcript → audit(cleartexts, proof): checkSignatures + HuntRules re-execution
 HuntRules.sol / Bitboard.sol   plaintext rules (audit, GlassArena)
 GlassArena.sol                 the same game, plaintext: the transparent baseline
 packages/rules                 TS rules, exact belief, bots: client overlay, simulator, offchain verifier
```

No backend decides anything. An optional gas relayer only sponsors transactions: it can neither see the courier nor change it.

## The courier on ciphertext

The courier is a single set bit in an encrypted 64-bit board. Every operation is scalar against public masks, so a full turn costs at most **2.37M HCU**, with sequential depth at most **0.59M**. That is about 11% of Sepolia's live per-transaction limits of 20M and 5M ([`hcu-local.json`](results/hcu-local.json)).

| Step | How it is computed |
|---|---|
| Moves | Shift by 8 or 1, then AND with the street mask, the edge mask and the "not next to the hunter" mask |
| Choosing a move | All four exits are evaluated. The encrypted draw selects a clockwise priority order through `FHE.select` chains, so the operation graph never branches on hidden data |
| Scan | `(board & ring(dest, r)) ≠ 0` for r = 1, 3, 5, each cast to euint8 and summed: the band (0–3) |
| Net | `(board & ring(dest, 1)) ≠ 0`. On a hit the board is frozen with `select` |

## How we establish that the rules were followed

A valid decryption proof only says which plaintext a handle holds. Rule-following needs more, so there are four layers:

1. **By construction.** No party submits a position. The contract computes every move from the previous ciphertext, the public hunter cell and the encrypted draw, and its source is verified.
2. **A public, data-independent operation graph.** Handles are derived onchain from public inputs before any ciphertext exists. Tests show the same public moves always cost the same execution gas and HCU, whatever is hidden.
3. **KMS-signed transcript.** `finish` (or `abandon`) opens the spawn, the start position, and every draw, result, hit and position. `audit` checks the threshold signatures over all of them with `FHE.checkSignatures`.
4. **Re-execution, twice and independently.** The contract replays `HuntRules` over the transcript and records `HuntAudited(consistent, firstMismatch)`. `checkTranscript` replays `packages/rules` offchain; it shares no code with the contract. The two must agree. Separately, a parity test diffs the two rule implementations across all 8,464 cases of target, hunter and draw.

**Residual trust:** an honest threshold majority in Zama's KMS. Coprocessor correctness is checked by layer 4: a miscomputed step shows up as a mismatch. A biased draw would still obey the rules, so draw frequencies are the check there. The full list is in [trust-model.md](trust-model.md); the player-facing side is in [verified-reveal.md](verified-reveal.md).

## Information leakage

| Channel | What it exposes | Status |
|---|---|---|
| Storage and handles | Opaque handles; the ACL lists only the arena | Tested |
| Live courier | Public decryption is refused while the hunt is live | Tested |
| Scan bands | Decryptable by the scanner only; a stranger is rejected | Tested |
| Net results | Public by design: "not in these 5 cells" | Intended |
| Execution gas, HCU | Identical for identical public moves, whatever is hidden | Tested (6 hunts) |
| Total gas | Calldata varies only with the zero bytes of public KMS signatures | Explained in test |
| Reverts | No validity check reads hidden data (hidden values cannot branch Solidity) | By construction |
| Random seed | Public in the `FheRand` event. The value comes from TFHE's oblivious PRNG (`generate_oblivious_pseudo_random_bounded`, coprocessor `tfhe_ops.rs`), so it is unreadable without the threshold key | Source-verified |
| Relayer, coprocessor timing | Request metadata and latency | Latency measured on Sepolia ([speed.md](speed.md)); not yet analysed for any link to hidden values. The public [Peek challenge](peek-challenge.md) that would test this is planned, not built |
| Player behaviour | A hunter's moves reveal what they learned | Irrelevant solo; part of play in multiplayer |
