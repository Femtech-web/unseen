# Speed: what a player waits for on Sepolia, and how we remove it

## Getaway turns, measured in the browser (live Sepolia, 2026-12-11)

The app now records every wait a player sits through (`engine/live/waits.ts`): each transaction, each gas top-up, the
SDK start-up, and every relayer call with each attempt's length and ending (answered, refused, or cut off at 20 s).
"Copy my results" and the Getaway playtest answers carry them, so testers' phones report where their time went.

Three full chases on the production build (24 turns, two fresh browsers each):

| Wait | Median | Notes |
|---|---|---|
| Turn transaction, send to receipt | 3.0 s | 1.7–14 s: a turn sometimes misses a block |
| Receipt to the private clue | 6.2 s | 3.5–6.5 s; the hit proof runs alongside (6.0 s) |
| A first-time hunter, link to "Start the hunt" | 14–26 s | Mostly the gas top-up (12 s) |
| A first-time sender, "Seal" to link | 6–19 s | 19 s when the gas top-up was still under way |

No relayer attempt hung or was cut off in these chases. The 78 s turn seen earlier the same day on the dev server did
not recur; the records will show the next one.

**The relayer polls.** A decryption is a relayer job, and the SDK asks for its result when the relayer says to
(`Retry-After`, about 3 s apart). Asked for the moment the receipt arrives, the job often misses the first poll,
because Zama's coprocessors are still computing the turn's ciphertexts, and the answer comes a poll later.
[`decrypt-timing.ts`](../contracts/evm/scripts/experiments/decrypt-timing.ts) played 24 live turns that alternated
asking at once and asking 1.2 s later, with the app's exact relayer calls
([results](results/decrypt-timing-sepolia-2026-12-11.json)):

| Asked | Clue, receipt to answer | Hit proof, receipt to answer |
|---|---|---|
| At once | median 5.7 s (3.5 or 5.7 s) | median 5.5 s |
| 1.2 s later | median 4.7 s (4.65–4.91 s, 12 of 12) | median 4.5 s |

A second run raced the receipt across both of the app's RPC nodes, exactly as the browser does, over 16 turns
([results](results/decrypt-timing-sepolia-2026-12-11-raced.json)): asked at once, the clue came a median 5.3 s after
the receipt; asked 1.2 s later, 4.4 s. Two of the eight delayed turns still missed the first poll (6.6 s).

So both modes now wait 1.2 s before asking (`afterCompute` in `engine/live/fhe.ts`): about a second off a typical
turn, not a guarantee. One full chase in the browser afterwards, while Sepolia was slow (turns took 13–21 s to
land), showed no gain: its clues split between 4.6 and 7.3 s after the receipt. The wait records from playtests
will show which holds. Asking sooner than the relayer says would only load Zama's service, so we do not.

**A first visit loads Zama's tools.** On production (2026-12-11, a fresh browser) the relayer SDK took 18–21 s to
start: 13.2 s of it downloading the CRS (the public parameters for proving encrypted inputs) from Zama's S3 bucket,
4.9 s the FHE WebAssembly module (1.1 MB), and about 2 s each for the key URL and the public key. Browsers cache all
of it, so it is paid once. A friend opening a challenge pays it while reading the rules (ready 25.7 s after opening the
link in the production chase); the hunter never encrypts, but the SDK fetches the CRS when it starts. The app now
says what is loading instead of only counting seconds.

**Waits nobody needs to sit through.** Gas top-ups now start when the waiting is free: when a sender opens the
planner, when a first-time player starts the guided hunt, and in the background while a friend reads the chase's
rules (only their first turn waits for it). While a Getaway turn confirms, the hunter can mark where they will go
next, as in Solo Hunt.

## Rules v3 (live Sepolia, 2026-11-29)

v3 changes:
- Each turn's public outcome travels with the next turn, so nets no longer cost a transaction of their own.
- `finish` opens the record, so there is no separate `conclude`.

Four bench hunts ([`sepolia-latency-2026-11-29T172901.json`](results/sepolia-latency-2026-11-29T172901.json), [`…T173512.json`](results/sepolia-latency-2026-11-29T173512.json)) and one full hunt played in the browser by a guest key funded by the drip. All five were audited consistent, onchain and offchain.

| Wait | p50 | p90 | Notes |
|---|---|---|---|
| Step: send until the clue is readable | 16.8 s | 27.7 s | Mined p50 10.7 s, then user decryption p50 7.0 s |
| Net: send until the outcome is known | 18.0 s | | One sample. There is no settlement transaction any more |
| End of hunt: finish, open the record, audit | 4–15 s, 6–34 s, 5–15 s | | One record took 100 s once (a relayer stall). The browser hunt took 32 s in total |

In the browser the waits looked the same: sealed in 12–16 s, the clue 5 s later. One turn stalled for over 80 s, and the cause was not known then; the client retries each relayer call after 20 s. Since 2026-12-11 every relayer attempt is recorded (see the top of this page).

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
| 1 | No wallet prompts | Human seconds on every turn: the largest real wait | **Done (v3):** a guest key plus a gas drip ([ADR 002](adr/002-gasless-play.md)) |
| 2 | Start and move in one transaction | ~12 s per hunt | `startHunt(dest, action)` plays turn 1. No dead slot |
| 3 | Settle nets without their own transaction | 4–9 s per net | **Done (v3):** the proof rides in the next `play`, or in `finish` |
| 4 | Conclude automatically | ~10 s per hunt | **Done (v3):** `finish` opens the transcript itself |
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
