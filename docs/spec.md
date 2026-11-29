# Rules specification (rules v3)

This document is normative. [`examiner/`](../examiner/) is written from it alone and shares no code with the contracts or `packages/rules`. Where this document and an implementation disagree, the implementation is wrong.

## 1. The board

- 8 × 8 cells. Cell `i` is at row `⌊i / 8⌋`, column `i mod 8`. Row 0 is the top (north), column 0 the left (west).
- A **mask** is a 64-bit integer whose bit `i` stands for cell `i`.
- The district is fixed when the contract is deployed and readable from it:
  - `walk`: the street mask. Cells not in it are buildings.
  - `hunterStart`: the hunter's starting cell.
  - `spawns`: eight spawn cells, byte `k` holding spawn `k` (`(spawns >> 8k) & 0xff`).
- **Distance** is Manhattan distance, `|Δrow| + |Δcol|`, straight across the grid; buildings do not matter.
- `ring(c, r)` is the set of all cells at distance ≤ `r` from `c`, buildings included.

## 2. Constants

| Name | Value | Meaning |
|---|---|---|
| `MAX_TURNS` | 8 | Turns per hunt |
| `MOVE_RANGE` | 2 | Steps per turn |
| `NETS` | 3 | Nets per hunt |
| `HOT`, `WARM`, `COOL` | 1, 3, 5 | Scan ring radii |
| `NET_RADIUS` | 1 | A net covers `ring(dest, 1)`: the cell and its four neighbours |
| `DANGER_RADIUS` | 1 | The target never steps into `ring(hunter, 1)` |
| `HEAR_RADIUS` | 3 | The Lookout runs only if the target is in `ring(hunter, 3)` |
| `DRAW_BOUND` | 4 | Each turn's random draw is uniform in 0–3 |
| `SPAWN_COUNT` | 8 | The spawn index is uniform in 0–7 |

**Levels:** 0 = Package (never moves), 1 = Lookout (moves only when it hears the hunter), 2 = Courier (moves every turn).

**Actions:** 0 = scan (step and listen), 1 = net.

## 3. A hunt

**Start.**
1. The spawn index `s` is drawn uniformly from 0–7 under encryption.
2. The target starts on `spawns[s]`.
3. The hunter starts on `hunterStart`, with 0 turns played and 3 nets.

**A turn** (given the hunter's cell `h`, a destination `d`, an action `a`, and the target's cell `t`):
1. **Legal destination:** `d` must be reachable from `h` in at most 2 orthogonal steps, each onto a street. Standing still is legal.
2. If `a` is a net, a net must be left; one is used.
3. **Hit:**
   - scan: `hit = (t == d)`;
   - net: `hit = t ∈ ring(d, 1)`.
4. **Result:**
   - scan: `band = [t ∈ ring(d,1)] + [t ∈ ring(d,3)] + [t ∈ ring(d,5)]`, where 3 = hot, 2 = warm, 1 = cool, 0 = cold. Standing on it is distance 0, so a scan hit is always band 3.
   - net: `result = hit ? 1 : 0`.
5. **Draw:** `r` is drawn uniformly from 0–3 under encryption, on every turn of every level.
6. **Target moves:** if `hit`, it stays. Otherwise it moves if the level says so: never for the Package, only if `t ∈ ring(d, 3)` for the Lookout, always for the Courier. A move is:
   - try directions `(r + k) mod 4` for `k = 0, 1, 2, 3`, where 0 = north (row − 1), 1 = east (column + 1), 2 = south (row + 1), 3 = west (column − 1);
   - take the first direction whose neighbouring cell exists on the board, is a street, and is **not** in `ring(d, 1)`;
   - if no direction qualifies, stay.
7. The hunter is now on `d`, and the turn count goes up by one.

**End.**
- **Captured:** the hit turn. Only the last turn can be a hit; every earlier turn is proved a miss before the next turn is accepted.
- **Escaped:** 8 turns, all misses.
- **Abandoned:** the player gave up, after any number of misses.

**What is public, and when.**
- **At once:** the hunter's cell, the action and each turn's hit bit.
- **To the player alone, during the hunt:** the scan band.
- **When the hunt ends:** everything else (the spawn index, the start, and every draw, result and position).

## 4. The record (transcript)

When a hunt ends, the contract emits `HuntEnded(huntId, status, turns, handles)` and makes every handle publicly decryptable. Handles and their cleartexts are in this order:

| Word | Value |
|---|---|
| 0 | spawn index `s` |
| 1 | start mask `1 << spawns[s]` |
| 2 + 4k | turn k+1: draw `r` |
| 3 + 4k | turn k+1: result (band, or net result) |
| 4 + 4k | turn k+1: hit (0 or 1) |
| 5 + 4k | turn k+1: target mask after the turn, `1 << t'` |

## 5. Onchain evidence

**Contract:** `HuntArena` on Sepolia, `0xdf6B3f81C81c6172d836050Ce8C39efb4681eD11`.

| Event | When |
|---|---|
| `HuntStarted(uint256 indexed huntId, address indexed player, uint8 level)` | `startHunt` |
| `TurnPlayed(uint256 indexed huntId, uint8 turn, uint8 hunter, uint8 action, bytes32 result, bytes32 hit)` | each `play` |
| `HuntEnded(uint256 indexed huntId, uint8 status, uint8 turns, bytes32[] transcript)` | `finish` or `abandon`. Status 2 = captured, 3 = escaped, 4 = abandoned |
| `HuntAudited(uint256 indexed huntId, bool consistent, uint256 firstMismatch)` | `audit` |

**What cryptography establishes:**
- `play`, `finish` and `audit` call `FHE.checkSignatures`, which verifies Zama's threshold KMS signatures over the exact handles and cleartexts.
- So a successful `audit(huntId, cleartexts, proof)` transaction proves that `cleartexts` are what the record's handles hold.
- A successful `play`, or a successful `finish`, proves the previous turn's hit bit.

**What only replay establishes:** that those values obey sections 3 and 4. A decryption proof says nothing about whether a value was computed by the rules.

**Who may decrypt, during a hunt** (ACL `0xf0Ffdc93b7E186bC2f8CB3dAA75D86d1930A433D`):
- the target, spawn, start and draws: only the arena contract;
- the scan result: the arena and the player;
- the hit bit: everyone.
