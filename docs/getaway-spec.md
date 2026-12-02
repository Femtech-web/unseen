# Getaway rules specification (version 1)

This document is normative for Getaway, the two-player mode. The production contract, [`GetawayArena`](../contracts/evm/contracts/GetawayArena.sol), was written to it and is deployed on Sepolia at [`0xd443F20568719b44D112621E8c2144fAa51d828C`](https://sepolia.etherscan.io/address/0xd443F20568719b44D112621E8c2144fAa51d828C). The Getaway examiner is written from this document alone and shares no code with the contract or with `packages/rules`. Where this document and an implementation disagree, the implementation is wrong.

The design behind these rules, and why each one exists, is in [getaway-design.md](getaway-design.md). Solo Hunt's rules are in [spec.md](spec.md).

## 1. The board

- 8 × 8 cells. Cell `i` is at row `⌊i / 8⌋`, column `i mod 8`. Row 0 is the top (north), column 0 the left (west). On screen, cell `i` is labelled with column letter `A`–`H` and row number `1`–`8`. For example, 36 is E5.
- A **mask** is a 64-bit integer whose bit `i` stands for cell `i`.
- The district is fixed when the contract is deployed and can be read from it:
  - `walk`: the street mask. Cells not in it are buildings.
  - `hunterStart`: the hunter's starting cell.
  - `hideouts`: a mask of the cells a route may start on. These are Solo Hunt's eight spawn cells, all of them streets.
- Two cells are **neighbours** if they share an edge: same column and rows differing by 1, or same row and columns differing by 1. Cells 7 and 8 are not neighbours: they are in different rows.
- **Distance** is Manhattan distance, `|Δrow| + |Δcol|`, straight across the grid. Buildings do not matter.
- `ring(c, r)` is the set of all cells at distance ≤ `r` from `c`, buildings included.

## 2. Constants

| Name | Value | Meaning |
|---|---|---|
| `STEPS` | 8 | Cells in a route, and the most turns a chase can have |
| `MOVE_RANGE` | 2 | The hunter's steps per turn |
| `NETS` | 3 | Nets per chase |
| `HOT`, `WARM`, `COOL` | 1, 3, 5 | Scan ring radii |
| `NET_RADIUS` | 1 | A net covers `ring(dest, 1)`: the cell and its four neighbours |
| `JOIN_WINDOW` | 604 800 s (7 days) | The time after the seal in which the first turn must be played |
| `TURN_WINDOW` | 86 400 s (24 hours) | The time after each turn in which the next turn must be played |

The two windows may be changed before deployment, and in no other way. The deployed values can be read from the contract and must match this table.

**Actions:** 0 = scan (step and listen), 1 = net.

**Statuses:**

| Value | Status | Meaning |
|---|---|---|
| 0 | None | No chase with this ID |
| 1 | Sealed | Waiting for the first turn |
| 2 | Active | At least one turn played, not ended |
| 3 | Caught | A turn hit |
| 4 | Escaped | 8 turns, all misses |
| 5 | GaveUp | The hunter stopped after a miss |
| 6 | TimedOut | No turn within `TURN_WINDOW` after a miss |
| 7 | Closed | Never played: withdrawn by the hider, or `JOIN_WINDOW` passed |

## 3. The route

- The hider submits 8 encrypted 8-bit values `v₀ … v₇`. Value `v` stands for cell `v mod 64`.
  - This follows from FHE shift semantics: the contract computes `1 << v` on a 64-bit value.
  - Confirmed on both: the mock test "a value of 64 or more stands for its cell mod 64", and on Sepolia the worked example below sealed with 100 for E5 and was decrypted as legal ([results](results/getaway-sepolia-2026-12-02.json)).
- The route is `r₀ … r₇` with `rₖ = vₖ mod 64`. It is **legal** if and only if:
  1. `r₀` is in `hideouts`, and
  2. for each `k` from 1 to 7: `rₖ = rₖ₋₁`, or `rₖ` is a neighbour of `rₖ₋₁` and is in `walk`.
- Every cell of a legal route is therefore a street.
- The contract computes `legal` under encryption when the route is sealed and makes that single bit publicly decryptable. An illegal route can be sealed, but it can never be played (section 4, step 4 of a turn).
- During the hunter's turn `k` (1 to 8), the hider is on `rₖ₋₁`.

## 4. A chase

**Seal**, called by the hider with a seat address `seat` and the 8 encrypted values:
1. `seat` must not be the zero address.
2. The chase ID is `uint64(keccak256(abi.encode(hider, seat)) >> 192)`, the hash's first 8 bytes. No chase with that ID may exist.
3. The chase is recorded with:
   - the hider and the seat;
   - `sealedAt` = the block's timestamp;
   - status Sealed;
   - the hunter on `hunterStart`, 0 turns played and 3 nets.

**Claiming the seat.** The first turn names the hunter. Its caller must present `seatSig`:
- an Ethereum signed message (EIP-191, `"\x19Ethereum Signed Message:\n32"` followed by the 32-byte hash);
- the hash is `keccak256(abi.encode(chainId, arena, chaseId, caller))`;
- it must be signed by the seat's key, using standard ECDSA recovery (high-`s` signatures rejected).

The signature names the caller, so it cannot be reused by another address.

**A turn** `k` (1 to 8), called with a destination `d`, an action `a` and a decryption proof:
1. **Status:** Sealed if `k = 1`. Otherwise Active, with fewer than 8 turns played.
2. **In time:**
   - `k = 1`: `block.timestamp < sealedAt + JOIN_WINDOW`;
   - otherwise: `block.timestamp < lastTurnAt + TURN_WINDOW`.
3. **Caller:**
   - `k = 1`: the caller is not the hider and presents a valid `seatSig`. The caller becomes the hunter.
   - otherwise: the caller is the hunter.
4. **Ready:** a valid KMS decryption proof that
   - `k = 1`: `legal` = 1;
   - otherwise: turn `k − 1`'s hit = 0.
5. **Legal destination:** `d` must be reachable from the hunter's cell in at most 2 orthogonal steps, each onto a street. Standing still is legal.
6. **Action:** scan or net. A net needs one left, and uses it.
7. **Hit**, with `t = rₖ₋₁`:
   - scan: `hit = (t = d)`;
   - net: `hit = t ∈ ring(d, 1)`.
8. **Result:**
   - scan: `band = [t ∈ ring(d,1)] + [t ∈ ring(d,3)] + [t ∈ ring(d,5)]`, where 3 = hot, 2 = warm, 1 = cool and 0 = cold. A scan hit is always band 3.
   - net: `result = hit ? 1 : 0`.
9. **Update:** the hunter is now on `d`, turns played = `k`, `lastTurnAt` = the block's timestamp, and the status is Active.
10. **If `k = 8`:** the record opens (section 5) in this same transaction.

**Finish**, callable by anyone with a valid KMS decryption proof of the last played turn's hit bit:
- hit = 1 → Caught, after any turn.
- hit = 0 and 8 turns played → Escaped.
- hit = 0, fewer than 8 turns, and the caller is the hunter → GaveUp.
- hit = 0, fewer than 8 turns, and `block.timestamp ≥ lastTurnAt + TURN_WINDOW` → TimedOut.
- Anything else is refused.

The status must be Active. The record opens, unless the 8th turn already opened it.

**Close** a Sealed chase:
- the hider may close it at any time;
- anyone may close it once `block.timestamp ≥ sealedAt + JOIN_WINDOW`.

The status becomes Closed. **Nothing is opened:** no clue was ever given, so there is nothing to check.

**Refusals.** Every rule above that fails reverts the call with a named error:

| Error | The rule it enforces |
|---|---|
| `ZeroSeat()` | Seal, rule 1 |
| `ChaseExists(chaseId)` | Seal, rule 2 |
| `WrongStatus(status)` | Turn rule 1; finish and close need Active and Sealed |
| `NoTurnsLeft()` | Turn rule 1: 8 turns already played |
| `TooLate()` | Turn rule 2 |
| `SelfChase()` | Turn rule 3: the hider takes their own seat |
| `BadSeatSignature()` | Turn rule 3: `seatSig` is missing, malformed, high-`s`, or not by the seat for this caller and chase |
| `NotHunter()` | Turn rule 3, after turn 1 |
| `OutOfReach(from, dest)` | Turn rule 5 |
| `UnknownAction(action)` | Turn rule 6 |
| `NoNetsLeft()` | Turn rule 6 |
| `TooEarly()` | Finish, when no outcome applies; close by anyone but the hider before `JOIN_WINDOW` |
| `NotOpen()`, `AlreadyAudited()` | Audit: the record is not open yet, or was already audited |

A proof that fails turn rule 4, `finish` or `audit` is refused inside Zama's KMS verifier, so it reverts without one of these names.

**What is public, and when.**
- **At the seal:** the hider, the seat, the chase ID, `sealedAt` and the `legal` bit.
- **Each turn, at once:** the hunter, `d`, `a` and the hit bit.
- **To the hunter alone, during the chase:** the scan band.
- **When the record opens:** every route cell and every result.
- **For a Closed chase:** the route, never.

**Who knows the route all along:** the hider chose it. From the route and the public moves, the hider can work out every clue the hunter receives. No rule can prevent that.

## 5. The record

The record opens either in the 8th turn or in `finish`. The contract then emits `RecordOpened(chaseId, turns, handles)` and makes every handle publicly decryptable. Handles and their cleartexts are in this order:

| Word | Value |
|---|---|
| 0 | `legal` (0 or 1) |
| 1 + k, for k = 0…7 | route cell `rₖ`, as the mask `1 << rₖ` |
| 9 + 2(k−1) | turn k: result (band, or net result) |
| 10 + 2(k−1) | turn k: hit (0 or 1) |

The record has `9 + 2 × turns` words.

## 6. Onchain evidence

| Function | Who |
|---|---|
| `seal(address seat, externalEuint8[8] cells, bytes inputProof) returns (uint64 chaseId)` | The hider |
| `play(uint64 chaseId, uint8 dest, uint8 action, bytes proof, bytes seatSig)` | The hunter (`seatSig` is empty after turn 1) |
| `finish(uint64 chaseId, bool hit, bytes proof)` | Anyone |
| `close(uint64 chaseId)` | The hider, or anyone after `JOIN_WINDOW` |
| `audit(uint64 chaseId, bytes cleartexts, bytes proof)` | Anyone, once the record is open; once per chase |

| View | Returns |
|---|---|
| `walk()`, `hunterStart()`, `hideouts()` | The district (section 1) |
| `JOIN_WINDOW()`, `TURN_WINDOW()` | The windows (section 2) |
| `chaseIdOf(address hider, address seat)` | The chase ID (section 4, seal rule 2) |
| `seatDigest(uint64 chaseId, address hunter)` | The EIP-191 hash the seat key signs for `hunter` |
| `chaseOf(uint64 chaseId)` | `(hider, seat, hunter, sealedAt, lastTurnAt, hunterAt, turn, netsUsed, status, verdict, opened, legal)`. `verdict`: 0 not audited, 1 consistent, 2 inconsistent. `legal` is a handle |
| `turnOf(uint64 chaseId, uint256 index)` | Turn `index + 1`: `(destination, action, result handle, hit handle)` |
| `routeHandles(uint64 chaseId)` | The 8 route handles, `r₀` first |
| `recordHandles(uint64 chaseId)` | The handles of section 5, in its order, for the turns played so far |

| Event | When |
|---|---|
| `ChaseSealed(uint64 indexed chaseId, address indexed hider, address seat, bytes32 legal)` | `seal` |
| `SeatTaken(uint64 indexed chaseId, address indexed hunter)` | turn 1 |
| `TurnPlayed(uint64 indexed chaseId, uint8 turn, uint8 hunter, uint8 action, bytes32 result, bytes32 hit)` | each `play` |
| `RecordOpened(uint64 indexed chaseId, uint8 turns, bytes32[] record)` | turn 8, or `finish` |
| `ChaseEnded(uint64 indexed chaseId, uint8 status)` | `finish` or `close` |
| `ChaseAudited(uint64 indexed chaseId, bool consistent, uint256 firstMismatch)` | `audit` |

**What cryptography establishes:**
- `play`, `finish` and `audit` call `FHE.checkSignatures`, which verifies Zama's threshold KMS signatures over the exact handles and cleartexts.
- A successful first turn proves `legal` = 1.
- Each later turn, or `finish`, proves the previous turn's hit bit.
- A successful `audit` proves that its cleartexts are what the record's handles hold.

**What only replay establishes:** that those values obey sections 3 and 4.
- `audit` replays them onchain and records a verdict instead of reverting, so an inconsistent record is itself public evidence. `firstMismatch` is the first word that fails, checked in this order:
  - a route word that is not a single bit of the 64-bit board: `1 + k`;
  - `legal` disagreeing with the route: `0`;
  - turn `k`'s result, then its hit: `9 + 2(k−1)`, then `10 + 2(k−1)`;
  - `2²⁵⁶ − 1` when every word is consistent.
- The examiner replays them again, offchain, from this document.

**Who may decrypt, during a chase** (Zama's ACL):

| Value | Who may decrypt |
|---|---|
| Route cells | Only the arena contract. Not the hider, not the hunter, not the public |
| `legal` | Everyone |
| A scan's result | The arena and the hunter |
| A net's result | The arena |
| Each hit bit | Everyone |

## 7. Worked examples

Computed by hand from this document, on District One:

```
row 1  S..#S..S
row 2  .#.#.##.
row 3  .#S..S#.
row 4  ..##.#S.
row 5  #...S..#
row 6  ..#.##..
row 7  ..#..#.S
row 8  H...#...
```

`#` is a building, `S` a hideout and `H` the hunter's start (cell 56, A8).

**A capture: live Sepolia chase 1 on the `GetawaySpike` experiment.** The spike used an earlier interface (a named hunter, no windows, a shorter record). Its turns follow sections 3 and 4.
- **Route:** E5 F5 G5 G6 G7 H7 H8 H8, which is cells 36 37 38 46 54 55 63 63. It is legal:
  - 36 is a hideout;
  - each step is east or south onto a street;
  - the last turn stays put.
- **The hunter's turns (all scans):**

| Turn | Hunter to | Hider on | Distance | Band | Hit |
|---|---|---|---|---|---|
| 1 | 40 (A6) | 36 (E5) | 5 | 1 cool | 0 |
| 2 | 33 (B5) | 37 (F5) | 4 | 1 cool | 0 |
| 3 | 35 (D5) | 38 (G5) | 3 | 2 warm | 0 |
| 4 | 37 (F5) | 46 (G6) | 2 | 2 warm | 0 |
| 5 | 46 (G6) | 54 (G7) | 1 | 3 hot | 0 |
| 6 | 55 (H7) | 55 (H7) | 0 | 3 hot | 1 |

- **Outcome:** Caught on turn 6.
- **Record (section 5 layout):**
  - `legal` = 1;
  - the 8 route masks;
  - then the (result, hit) pairs (1,0) (1,0) (2,0) (2,0) (3,0) (3,1).
- That is 21 words.

On Sepolia all six clues matched what `packages/rules` computed (see [`getaway-spike-sepolia-2026-12-01.json`](results/getaway-spike-sepolia-2026-12-01.json)). The bands above were computed separately, by hand.

**Illegal routes.** Each of these must give `legal` = 0:

| Route starts | Why |
|---|---|
| 37, … | 37 is not a hideout |
| 36, 38, … | Two steps in one turn |
| 36, 45, … | Diagonal |
| 36, 44, … | 44 (E6) is a building |
| 7, 8, … | 7 (H1) is a hideout, but 7 and 8 are in different rows |

**Wrapped values.** A submitted value of 100 stands for cell 36, because 100 mod 64 = 36. The route 100, 37, 38, 46, 54, 55, 63, 63 is therefore the legal route above.

**A net.** The hunter nets at 46 (G6) and the hider is on 38 (G5): 38 ∈ ring(46, 1), so the result is 1 and the hit is 1. With the hider on 54 (G7) the result is the same. On 55 (H7), at distance 2, the hit is 0.

## 8. How Getaway differs from Solo Hunt (informative)

- **The hider is a player.**
  - The secret is chosen, not drawn, and the hider knows it.
  - In Solo Hunt nobody knows the target.
- **No randomness.** There are no draws, so replay checks every value that affected play.
  - The one gap: route cells after a capture were never asked about. Replay checks only that they keep the route legal; the KMS signature vouches for the rest.
- **The hider cannot react.** The route is fixed at the seal, and there is no danger radius: the hider may walk next to the hunter, or onto them.
- **The hider moves at most one street per turn.** Standing still is allowed. Solo Hunt's courier moves exactly one street whenever it can.
