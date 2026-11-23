# Speed: what a player waits for on Sepolia, and how we remove it

## Measured (live Sepolia, 2026-11-22, `make bench-sepolia`)

Three runs, twelve complete hunts. **Every onchain audit and every independent offchain replay was consistent.**

- **Run 1** (rules v1 arena `0x2894…56EB`): hunts 2–5, 27 transactions. Only the log survived: the script crashed in hunt 6, incident 1 below.
- **Run 2** (same arena): hunts 7–11, all captured. Recorded in [`sepolia-latency-2026-11-22T171628.json`](results/sepolia-latency-2026-11-22T171628.json) with every transaction hash. It cost 0.000075 ETH in total with explicit fees.
- **Run 3** (rules v2 arena `0x90C4…F24A`: four bands, 8 turns): hunts 2–4, one capture and two escapes, so more nets were thrown. Recorded in [`sepolia-latency-2026-11-22T184451.json`](results/sepolia-latency-2026-11-22T184451.json).

| Wait | Run 1 p50 / p90 | Run 2 p50 / p90 | Run 3 (v2) p50 / p90 |
|---|---|---|---|
| Scan: send until the band is readable | 12.3 s / 18.8 s | 13.1 s / 19.5 s* | 12.5 s / 19.6 s |
| Net: send until settled onchain | 18.7 s / 21.0 s | 17.2 s / 29.2 s | 21.4 s / 36.1 s |
| Decryption after mining | 6.8 s / 7.6 s | 6.7 s / 8.2 s | 7.1 s / 7.6 s |
| Transcript decryption at the end | 8.7–38.2 s | 8.1–17.7 s | 13.9–15.2 s |

\* Run 2's maximum, 58 minutes, is incident 2: the transaction mined in the normal time and our client never saw the receipt.

Breakdown of run 1:

| Wait | p50 | p90 | What dominates |
|---|---|---|---|
| Scan: send until the band is readable | **12.3 s** | 18.8 s | One block slot (12 s) |
| First turn after `startHunt` | 18.5 s | 18.8 s | Sent just after a block, so it waits a whole slot |
| Net: send until the result is settled onchain | **18.7 s** | 21.0 s | Slot, plus public decryption, plus a second transaction |
| Decryption after mining | 6.8 s | 7.6 s | Coprocessor publishing the ciphertext; 18 of 27 first tries were too early |
| End of hunt: conclude + transcript decryption + audit | 8.5–11.8 s + 8.7–38.2 s + 3.8–14.2 s | | Two transactions and one large batch decryption |

**The floor is one Ethereum slot (12 s) per player action.** A scan turn already lands close to it: the decryption fits inside the next slot. Everything above the floor is ours to remove.

## Plan (ordered by seconds saved per hunt)

| # | Change | Saves | How |
|---|---|---|---|
| 1 | No wallet prompts | Human seconds on every turn: the largest real wait | Sponsored gas with a session key ([ADR 002](adr/002-gasless-play.md)) |
| 2 | Start and move in one transaction | ~12 s per hunt | `startHunt(dest, action)` plays turn 1. No dead slot |
| 3 | Settle nets without their own transaction | 4–9 s per net | The client checks the KMS signatures and shows the verified result immediately. The proof rides in the next `play`, or in the final transaction |
| 4 | Conclude automatically | ~10 s per hunt | The transaction that ends the hunt opens the transcript itself |
| 5 | Faster transcript reveal | Up to ~30 s at the end | Decrypt per turn in parallel requests instead of one batch; animate the replay turn by turn as values arrive |
| 6 | Decryption fired from the receipt | ~1–2 s per turn | Poll every 250 ms (not 1 s); one keypair and one EIP-712 authorization per session |
| 7 | Next-block inclusion | Variance | Explicit fees from the base fee; the transaction is sent the instant the player confirms |
| 8 | No RPC estimation on the hot path | One round trip per transaction, plus robustness | Explicit gas limits (also fixes the stale-node revert below) |
| 9 | Plan while waiting | Perceived time | The board stays live for the next move; the stage list explains every second |

**Target after 2–8:** every action ≈ one slot (≈ 12 s p50, nets included). Hunt start and the end reveal lose their extra ~20–50 s.

## Incident 3: a decryption request that never answered

Rules v2 arena, hunt 1, turn 1: the scan was mined normally. The user-decryption request then got no HTTP response, and the process failed after undici's 300-second headers timeout. The same decryption succeeded minutes later in 3.2 s.

**Fix:** every relayer request gets its own timeout (20 s in the bench) and a retry. Late failures are swallowed, so a stalled request can't crash the client.

## Incident 2: a receipt that never came back

Run 2, hunt 7, turn 4: tx `0x4e02adf9…5cd3` was mined in block 12190131, four blocks after the hunt started. That is normal inclusion. The client's receipt polling against the load-balanced public RPC did not return it for 57 minutes.

**Fix:** clients and the relayer race receipt detection across two independent RPCs (or a WebSocket subscription) with a timeout, then re-query. The chain was fine; the read path was not.

## Incident 1: a stale RPC node reverted a valid net

Run 1 hunt 6: `resolveCatch` was rejected at `eth_estimateGas` right after its `play` transaction mined. The load-balanced public RPC answered from a node that had not yet seen that block. The same call succeeded minutes later (`scripts/resolve-pending.ts`, tx `0xf79a2550…4c525`).

**Fix:** never estimate or read state after a transaction. Results come from receipts, nonces are local, gas limits and fees are explicit. The same rule applies to the game client and the relayer.
