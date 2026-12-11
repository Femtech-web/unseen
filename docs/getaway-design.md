# Getaway: production design

**Status:** built, deployed and played live, 2026-12-02. Proposed on 2026-12-01; the sections below are the design as built, with measurements where they replaced projections.
- **Rules:** [getaway-spec.md](getaway-spec.md), version 1. That document is normative; this one explains it.
- **Contract:** [`GetawayArena`](../contracts/evm/contracts/GetawayArena.sol) on Sepolia at [`0xd443F20568719b44D112621E8c2144fAa51d828C`](https://sepolia.etherscan.io/address/0xd443F20568719b44D112621E8c2144fAa51d828C) (block 12254945). 25 mock tests in [`test/GetawayArena.ts`](../contracts/evm/test/GetawayArena.ts).
- **Live evidence** ([`getaway-sepolia-2026-12-02.json`](results/getaway-sepolia-2026-12-02.json), from [`getaway-sepolia.ts`](../contracts/evm/scripts/getaway-sepolia.ts)):
  - 3 chases, ending caught, escaped and given up. All 18 clues matched the spec, and every record opened and was audited consistent onchain;
  - 25 attacks sent as real transactions and 6 decryption requests that the ACL forbids. None got through;
  - the spec's mod-64 reading confirmed on Sepolia: the worked example sealed with 100 for E5 decrypted as legal.
- **Seal gas and the route** ([`getaway-seal-gas-sepolia-2026-12-02.json`](results/getaway-seal-gas-sepolia-2026-12-02.json)): the same routes sealed repeatedly, under fresh seats and fresh encryptions. See [side channels](#verification-plan).
- **In the app:** `/getaway` plans, seals and shares; `/getaway/<chaseId>` is the friend's hunt, the sender's watch view, a spectator view and the reveal. Each ending was played in the browser, including by a second device and a spectator.
- **Gate change.** The plan gated the contract on browser pair tests (G1). On 2026-12-02 the owner chose to build it straight away and be its first tester; pair tests with other players follow on the live build.
- **Retired:** the browser prototype, which carried the route in the link's `#fragment`. Its links now open the Getaway home and are never decoded.
- **The `GetawaySpike` experiment** stays on Sepolia at `0x92e6…2620` as evidence only:
  - it sealed a route and checked that it was legal under encryption;
  - it answered 22 live turns, all of them correct (live chase 1, then two latency-probe chases);
  - it opened the route at the end, and the replay matched;
  - see [`getaway-spike-sepolia-2026-12-01.json`](results/getaway-spike-sepolia-2026-12-01.json) and [`getaway-latency-sepolia-2026-12-01.json`](results/getaway-latency-sepolia-2026-12-01.json).

Solo Hunt's contracts, records and evidence are not touched. Getaway gets its own contract.

## What Getaway is, and what it claims

One player plans an 8-turn escape across Solo Hunt's map, seals it, sends a link, and can close the app. Their friend hunts it with Solo Hunt's moves, clues and nets.

**The claim, worded for players:** "Your route is sealed on Ethereum. The contract answers your friend's clues from it, so you can close the app. Nobody else can read it until the chase ends."

| | Solo Hunt | Getaway |
|---|---|---|
| Who chooses the secret | The contract, from an encrypted random draw | The friend who sends the challenge |
| Who knows it during play | Nobody | **The sender, and nobody else** |
| Must the secret's owner stay online | There is no owner | No: the sender can leave once the seal is broadcast |
| Who can read each clue | The player alone | The hunter alone. The sender can work every clue out from the route and the public moves |
| Randomness | Encrypted onchain draws; frequencies are published | None. Replay can check every value that affected play |

**Limits we state, and don't hide:**
- The sender knows the route. They can compute the hunter's clues, and they could simply tell the hunter the route.
  - This is a friendly game with no stakes and no leaderboard, so collusion only spoils it for the two players.
  - Any future scoring across players would have to deal with this first.
- "Nobody else" rests on the same assumptions as Solo Hunt: Zama's threshold KMS and coprocessors ([trust model](trust-model.md#trust-assumptions)).
- Hidden is not anonymous: both players' addresses and every move are public.

### Other ways to build it

FHE is not the only way to build Getaway. Here is where each approach stands, for this game specifically:

| Built as | Can the sender go offline after sealing? | Who could read the route mid-chase | What you trust |
|---|---|---|---|
| **Commit-reveal** | No. Someone who holds the route must answer every turn | The sender, and whoever answers | The answerer's honesty until the reveal, and that they reveal at all |
| **ZK proofs** (the sender answers each turn with a proof) | No. Each new question needs a new proof from someone who holds the route | The sender, or the prover they hand it to | Sound circuits; the prover's discretion |
| **Precomputed answers** (every possible clue prepared in advance) | Yes | Whoever receives the answers. Giving the hunter only the ones they ask for needs a third party or heavier cryptography | That party, or that cryptography |
| **Trusted server** | Yes | The operator | The operator |
| **TEE** (an enclave or confidential-compute chain) | Yes | Nobody outside the enclave, if the hardware holds | The hardware vendor, attestation, side-channel resistance |
| **MPC network** (the route held in shares) | Yes | Nobody, unless a threshold of nodes collude | The node operators' threshold |
| **FHE on Ethereum** (this design) | Yes | Nobody, unless a threshold of Zama's KMS nodes collude | Zama's threshold KMS and coprocessors |

A TEE or an MPC network could also host Getaway, under their own assumptions. We build it with FHE because:
- the route lives in an ordinary Ethereum contract, next to the rules that use it and the ACL that guards it;
- it shares Solo Hunt's whole verification stack: KMS-signed records, onchain audit and an independent examiner.

We do not claim the other approaches cannot do it.

## The chase, end to end

Timings below are either measured on Sepolia (cited) or **projected**, which means not yet measured.

**The sender:**
1. **Plans** 8 squares on the map. When the 8th is placed, the browser starts encrypting in the background, and does it again if the plan changes.
   - Measured: 9.4 s single-threaded, 4.4 s with threads on a 10-core laptop. Phones are not measured yet.
   - Encryption only produces ciphertexts and a proof that they are well formed. The relayer verifies them; nothing about the route leaves the browser.
2. **Taps "Seal and send".**
   - The seat key was generated with the plan.
   - The seal transaction is signed and broadcast.
   - The link appears as soon as the transaction is broadcast. The chase ID depends only on the sender and the seat, so it is known before the transaction is mined.
   - Measured in the browser: 1 s when encryption had finished while the sender reviewed the plan; 4 s on a first seal, which includes topping up the guest pass.
3. **Can close the app.** If they stay, the page shows:
   - "Sealed": the transaction was mined, measured at 12.7 s;
   - "Checked: your route follows the rules": the `legal` bit was decrypted, measured at 11.2 s after mining.
   - In the browser, both were done 24 s after the link appeared.
   - None of this needs the sender.

**The hunter:**
1. **Opens the link.** The page loads the chase by its ID and shows who sent it and the rules. In the background it:
   - starts Zama's SDK: about 20 s on a first visit, mostly downloading keys;
   - asks the gas drip to fund the guest key;
   - asks for the `legal` bit's public decryption.
2. **Starts** once all three are done: 35 s after opening the link on a first visit, 9 s on a later one (measured in the browser). Turn 1 claims the seat and carries the proof that the route is legal.
3. **Plays turns.** Measured on `GetawayArena`: median 13.2 s per turn across 18 scripted turns (7.4–23.4 s), of which 7.7 s lands the move and 5.5 s reads the clue. In the browser: median 13 s across 13 turns (8–34 s).
   - The spike's breakdown: broadcast 0.7 s + waiting for the next block 4.9 s + receipt 1.8 s + clue 3.6 s.
   - A turn that misses a block takes about 10 s longer.
4. **The end:**
   - **On turn 8** the record opens in the same transaction, so the reveal starts straight after the last clue. This saves one transaction compared with the spike.
   - **A capture before turn 8:** the hunter's page calls `finish` with the public hit proof.
   - Measured in the browser, from the last tap to the replayed reveal: 34 s after a catch, 35 s after turn 8, 20 s after giving up.
5. **The reveal** animates the sealed route against the hunter's path. Anyone can submit `audit` to put the KMS-verified record onchain, with an onchain replay.

**Afterwards, the sender** opens their link or the app and sees the result. During the chase they can watch the hunter's public moves over their own plan, from the plan their browser kept.

## The link

```
https://<site>/getaway/<chaseId>#s=<seatKey>&n=<name>
```

| Part | What it is | Who sees it |
|---|---|---|
| `chaseId` | 16 hex digits: the first 8 bytes of `keccak256(sender, seat)` | Public anyway: it is in every event |
| `seatKey` | 32 random bytes, the private key of the seat address | Whoever holds the link. It is in the `#fragment`, so browsers never send it to our server, and link-preview bots that fetch the page never see it |
| `name` | The sender's display name | Display only, unverified |

**Not in the link:** the route, any part of it, any ciphertext or handle.

**Why a seat key.**
- A link with only the chase ID would leave the hunter's seat open to anyone.
- A bot watching `ChaseSealed` events could take every seat before the friend opens the link.
- The first turn must therefore carry a signature from the seat key. That signature names the caller's own address, so copying it out of a pending transaction gets an attacker nothing.

**What a leaked link allows:**
- Before the seat is taken: someone else can take it and play the chase. They still cannot read the route.
- After the seat is taken: the key is useless.

**Why the ID comes from the sender and the seat.**
- It can be computed before broadcast, so the link can be shown at once.
- A front-runner cannot claim it first: from their own address, the same seat gives a different ID.
- Accidental collisions need about 2³² chases.

## Sharing before the seal is confirmed

The sender sees the link at broadcast, before anything is confirmed. The friend still **cannot begin an unready or invalid chase**, because the contract enforces it:

| What the hunter's page finds | What it shows | Can a turn be played? |
|---|---|---|
| No chase with this ID yet | "Your friend's route is being sealed…" (polls every block) | No: `play` reverts, because the status is None |
| Sealed, `legal` not decrypted yet | "Checking the route follows the rules…" | No: turn 1 needs a KMS proof that `legal` = 1, and none exists yet |
| Sealed, `legal` = 0 | "This route breaks the rules. Ask your friend to plan again." | Never: no proof that `legal` = 1 can exist |
| Sealed, `legal` = 1, seat free | "Start" | Yes |
| Seat taken by someone else | "This chase has already started on another device." | No: the caller is not the hunter |
| No chase after 10 minutes | "This route was never sealed. Ask your friend to send it again." | No |

The page only explains these states; the contract enforces every one of them.

The one thing sharing early can cost: the seal transaction fails or is dropped after the link has gone out. As built:
- The sender's page waits on the same transaction and offers "Check again"; the link stays valid because the ID does not depend on the transaction. Rebroadcasting with a higher fee is not built: the guest's fees are already set at three times the base fee.
- The hunter's page says plainly that it is still waiting, and after 10 minutes that the route was never sealed.

## Timeouts and abandonment

| Situation | What happens | The record |
|---|---|---|
| The hunter never starts | After `JOIN_WINDOW` (7 days), anyone can `close` the chase | Stays sealed. No clue was given, so there is nothing to check, and opening it would publish the sender's plan for no reason |
| The sender changes their mind before turn 1 | The sender can `close` it at any time | Stays sealed |
| The sender wants out after turn 1 | Not possible. The sender has no actions once the chase starts, so a losing sender cannot pull the plug | — |
| The hunter stops mid-chase and comes back | They continue, like Solo Hunt's "Continue the hunt" | — |
| The hunter gives up | `finish` from the hunter, with the last turn's miss proof → GaveUp | Opens: clues were given, so they must be checkable |
| The hunter disappears | After `TURN_WINDOW` (24 hours) since the last turn, anyone can call `finish` with the miss proof → TimedOut | Opens |
| A capture nobody finishes | Anyone can call `finish`: the hit proof is public | Opens |
| Turn 8 played, nobody finishes | The record is already open; anyone can record Caught or Escaped | Open |

Every one of these needs only a public proof and the clock. None needs the sender, and none needs us.

**The windows and the demo.** Live evidence of a time-out needs a chase left idle for 24 hours on the deployed contract. Live evidence of a join expiry needs 7 days. If the contract lands too late for that, both paths are shown on the FHEVM mock with time travel, and the documentation says so.

## What is publicly observable

The full map, channel by channel. "Route?" asks whether the channel reveals anything about the route beyond the public-by-design bits listed below.

| Channel | What it shows | Route? |
|---|---|---|
| Seal calldata | The sender's and seat addresses, 8 ciphertext handles and the input proof | No. The proof only shows the ciphertexts are well formed, and binds them to the sender and this contract |
| Seal gas and HCU | Cost of a code path that never branches on the route | No. Tested: identical gas for different routes |
| Storage | Addresses, cells the hunter visited, turn counts, nets, timestamps, status, ciphertext handles | No plaintext route |
| Events | Section 6 of the spec: IDs, addresses, moves, handles | No |
| Play calldata | Destination, action, the previous hit proof (a public value), and the seat signature on turn 1 | No |
| Play gas | Depends on the action and destination, which are public | No. Tested: identical gas whatever the hidden position |
| Transaction metadata | Who sent what, and when | No. It does show how long each player took |
| Zama relayer | The input ciphertexts at the seal; who asks to decrypt which handle, and when. A user decryption comes back encrypted to the requester's key | No |
| KMS and coprocessors | Compute and decrypt only what the ACL allows | Only if a threshold of KMS nodes collude: the [trust assumption](trust-model.md#trust-assumptions) |
| The sender's browser | Holds the plan in memory, and stored for the watch view | Yes, by design: the sender chose it. It is never sent in plaintext |
| The hunter's browser | The seat key, its guest key and its own clues | No. The route arrives only when the record opens |
| The link | Chase ID, seat key and name | No |
| Link previews | The path only, never the fragment | No |
| Our server (Vercel) | Page requests, with chase IDs in the paths; the drip sees a guest address and an IP | No. The route never reaches us |
| A shared device | The sender's stored plan is on that device | The hunter's view must never read it |

**Public by design, during a chase:**
- the `legal` bit, which is 1 for every chase that can be played;
- every hit bit: "caught or not", needed so each turn can be gated without trusting anyone;
- every net miss: "not in these 5 squares";
- the hunter's path, which reflects what their private clues told them.

These are the same as in Solo Hunt. Anyone can work out where the hider could still be from them, and so can the hunter.

**One attack the design must stop: cloning a route.** If someone could reuse a sealed route's ciphertexts in a chase of their own, they could take its seat, play one turn and give up, and the clone's record would then publish the route. Two defences stop it, and both are tested:
- input proofs are bound to the sender and the contract;
- the ACL forbids using handles the caller is not allowed to use.

## Contract changes from the spike

`GetawayArena` is a new contract.
- It reuses the board libraries (`Bitboard`, `HuntRules`) and `@fhevm/solidity` 0.11.1 ([ADR 001](adr/001-fhevm-toolchain.md)).
- `HuntArena` and `GlassArena` are untouched.

| Spike | Production | Why |
|---|---|---|
| Chase ID from a counter | From `keccak256(sender, seat)` | So the link can be shown at broadcast, and nobody can squat the ID |
| The hunter named at the seal | A seat key, claimed by the first turn with a signature | The friend doesn't need an address in advance; nobody can take the seat first |
| The sender can decrypt the route | Only the arena can | The sender knows it anyway. A smaller ACL is easier to verify: "only the contract can compute on it" |
| No rule against chasing yourself | The hunter cannot be the sender | Stops a sender from opening their own link and taking the seat by accident |
| No deadlines | `JOIN_WINDOW`, `TURN_WINDOW`, `close`, give-up and time-out | No chase is stuck forever, and the sender never has to come back |
| `finish` opens the route | Turn 8 opens it in the same transaction; `finish` only records the status | One less transaction before the reveal |
| The record is route + results | `legal` + route + (result, hit) per turn, plus an onchain `audit` | An authenticated reveal to Solo Hunt's standard |

**Cost.**
- Live Sepolia gas for the spike: seal 5.85M, each turn 1.37M, finish 2.07M. A full chase across both players is about 19M gas, which the drip has to fund.
- Deploying the spike took 16.05M gas.

## Verification plan

Nothing ships into the app until all of these pass. Where each case is checked:
- **Mock:** Hardhat tests on the FHEVM mock.
- **Live:** an attack script against the deployed contract, like [`attack-sepolia.ts`](../contracts/evm/scripts/attack-sepolia.ts).
- **Examiner:** the independent replay.

| Area | Cases | Where |
|---|---|---|
| **Outcomes** | Capture by scan on turn 1, a middle turn and turn 8. Capture by net with the hider on the centre and on each neighbour. A net miss at distance 2. Escape after 8 misses | Mock, live, examiner |
| **Legal routes** | Stays all 8 turns; moves every turn; each hideout as a start; along the board's edges | Mock |
| **Illegal routes** | Every row of the spec's illegal-route table, including 7 → 8 (no wrap across rows) | Mock, live (one) |
| **Wrapped values** | A value ≥ 64 is read as `v mod 64` | Mock, **and live on Sepolia**: the spec depends on it |
| **Invalid moves** | Beyond 2 streets; into a building; an unknown action; a 4th net; playing after the end | Mock, live |
| **Seat** | A bad signature; a signature made for another address (front-run copy); for another chase; claiming twice; the sender claiming their own chase | Mock, live |
| **Replays** | Turn 1's legality proof on turn 2; a miss proof from another turn or another chase; a miss proof used to claim a capture; a seal with an existing ID; **cloning another sender's ciphertexts or input proof** | Mock, live |
| **Repeated finalization** | `finish` twice; `finish` claiming an escape before turn 8 (by a stranger, inside the window); `audit` twice; `audit` before the record opens; `close` after turn 1 | Mock, live |
| **Abandonment and expiry** | Give-up (record opens); a time-out a second before the deadline (refused) and at it (allowed); play at the deadline (refused); `close` by the sender (allowed) and by a stranger before `JOIN_WINDOW` (refused); a closed chase's route refused for public decryption | Mock with time travel; live where the windows allow |
| **Unauthorized decryption** | Sender, hunter or public decrypting a route cell; a stranger or the sender decrypting the hunter's clue; anyone decrypting a closed chase's route | Live (relayer refusals), examiner (ACL state) |
| **Clue correctness** | Every band boundary (distance 0, 1, 2, 3, 4, 5, 6+) is hit at least once against the spec's own table; every live clue is replayed | Mock, examiner |
| **Authenticated reveal** | `audit` with the true record → consistent; any tampered word → refused by the KMS check; every audited record is replayed offchain | Mock, live, examiner |
| **Side channels** | Seal gas equal across 3 different routes; turn gas equal across hidden positions for the same move | Mock, live |
| **Privacy in the browser** | Record every network request the sender's page makes while planning and sealing: the only route-bearing request must be the encrypted input upload. The hunter's page never fetches the route before the record opens | Browser QA |

**The Getaway examiner** is written from [getaway-spec.md](getaway-spec.md) and shares no code with the contract or `packages/rules`.
- **Finished chases:** it replays them from their audited records.
- **Live chases:** it checks with Zama's ACL contract that:
  - only the arena may use the route;
  - nobody may publicly decrypt it;
  - each clue is readable by the hunter alone.
- **Self-test:** it forges one signed value at a time.
  - Every forged legality bit, clue and hit must be caught, as must a route word naming two cells and a truncated record.
  - A route cell replaced by another single cell is caught only if some clue, hit or the legality bit depended on it. The rest explain the whole record equally well, so only the KMS signature the audit checked vouches for them. The test counts them separately.

**Results, 2026-12-02:**

| Area | Result |
|---|---|
| Mock rows | 25 tests in [`test/GetawayArena.ts`](../contracts/evm/test/GetawayArena.ts), all passing on 2026-12-02 (with Solo Hunt's 22) |
| FHE budget | The seal, the heaviest transaction, uses at most 5.64M HCU (28.2% of Sepolia's 20M per-transaction limit) and a depth of 671k (13.4% of 5M). A scan uses 0.65M (3.2%). Measured on the mock by the same tests |
| Live attacks | [25 attacks](results/getaway-sepolia-2026-12-02.json) sent as real transactions, all reverted. A tampered audit was refused by the KMS check itself, before any audit of that chase existed |
| Unauthorized decryption | 6 requests to Zama's relayer, all refused: the sender, the hunter and the public reading a live route; a stranger and the sender reading the hunter's clue; the public reading a closed chase's route |
| Clue correctness | 18 live turns across a catch, an escape and a give-up, all matching the spec; 3 records audited consistent onchain |
| Wrapped values | 100 sealed for E5 decrypted as legal, on the mock and on Sepolia |
| Side channels, seal | [24 live seals](results/getaway-seal-gas-sepolia-2026-12-02.json) of 3 routes, under fresh seats and fresh encryptions: 5,009,686 or 5,009,682 execution gas. Every route shows both values, and so do seals of the *same* ciphertexts under different seats. The 4-gas wobble therefore comes from public context, not the route |
| Side channels, turns | The same first move against two different routes: 1,585,812 gas both times. On the mock, identical gas and HCU across hidden positions |
| Gas headroom | A scan on turn 8, which also opens the record, used 3,454,581 gas in a chase played in the app: 1.3% under the 3.5M limit. The app and scripts now send turns with 4.0M |
| Abandonment and expiry | On the mock with time travel, and live on Sepolia ([`getaway-timeouts.ts`](../contracts/evm/scripts/getaway-timeouts.ts), [results](results/getaway-timeouts-sepolia.json)): a chase whose hunter went quiet after turn 1 was ended by a stranger after `TURN_WINDOW` (TimedOut; the opened record audited consistent), and a chase nobody started was closed by a stranger after `JOIN_WINDOW` (Closed; its route is still refused for public decryption). Both run 2026-12-11 |
| Privacy in the browser | Sealing a route made 67 requests; the only one carrying route data was the encrypted input to Zama's relayer, and the plaintext route appears in no request. Over two turns the hunter's page made 5 decryption requests, none for a route handle |
| Examiner, every chase | [48 chases](results/examiner-getaway-2026-12-02.json) on 2026-12-02 (3 caught, 3 escaped, 4 given up, 37 closed, 1 active), 0 failed checks. The 7 audited records were replayed from their signed values |
| Examiner self-test | 3 audited chases (caught, escaped, gave up): every forged legality bit, clue and hit caught (63 of 63); 1,483 of 1,512 single-cell route forgeries caught, the rest equally consistent with every clue; two-cell words and truncated records caught |

## Making the waits part of the chase

**The sender's wait** drops from about 34 s (encrypt + seal + legality, measured on the spike) to 1 s (measured in the browser) with:
- encryption while they review the plan;
- the link shown at broadcast;
- the legality check moved to the hunter's side.

Confidentiality is unchanged by all three.

**The hunter's turn** cannot safely go below a Sepolia block plus the relayer's polling interval, about 2.5 s. The wait should show what is actually happening:
- **While the transaction lands,** "they're on the move": the squares where the hider could be spread out one street, as the rules say they may. This is the hunter's own deduction, and needs no secret.
- **When the clue arrives,** it narrows them again.

As built, the possible squares pulse while the move lands and narrow when the clue arrives, and the wait says what is happening ("Your move lands on Ethereum", "Listening for your clue"). Spreading them one street during the wait is not built yet.

## Milestones

| | Done when |
|---|---|
| G0 | This design and the spec are written *(done 2026-12-01)* |
| G1 | Browser pair tests pass with the prototype. *Replaced on 2026-12-02: the owner tests the live build first; pair tests follow on it* |
| G2 | `GetawayArena` is built, with every mock row of the verification plan green, side-channel tests included *(done 2026-12-02)* |
| G3 | Deployed on Sepolia; live chases played; the attack run has zero successes *(done 2026-12-02)* |
| G4 | In the app: the chooser, the link, the readiness states, timeouts, the reveal. QA on phones *(built and played in phone-sized browsers 2026-12-02; real phones next)* |
| G5 | The examiner and the documentation are done, and Getaway is in the README and the demo *(examiner, docs and README done 2026-12-02; the demo is next)* |

## Open questions

- **Window lengths.** Are 7 days and 24 hours right for friends? Tune them after the pair tests. They are constants, so changing them means a new deployment.
- **Rematches.** A public `replyTo` field on the seal would let anyone show a head-to-head score ("Ada 2 – 1 you"). Decide after the pair tests.
- **Sealed reflex** (a pre-chosen bolt applied under FHE). Not included. It goes in only if a simulation shows it creates real decisions and the pair tests want more depth.
