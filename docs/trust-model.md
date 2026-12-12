# Who can see the courier, and what you have to trust

BLACKOPS demonstrates one capability, and only one:

> **A contract can hold a secret that no player, developer or validator can read. It can still move that secret, answer each player privately from it, and afterwards prove that every answer and every move followed the rules.**

The game makes that capability something you can play, inspect and attack. It does not prove Zama's privacy guarantees in general, and it takes no position on the wider debate about FHE infrastructure. Everything below is scoped to this contract on Sepolia.

## The same game, five ways

The question is always the same: **during the hunt, who can see where the courier is?**

| Built as | Who can see it during the hunt | Private clue for each player? | Can anyone check fair play afterwards? | What you must trust |
|---|---|---|---|---|
| **Public chain** ([`GlassArena`](../contracts/evm/contracts/GlassArena.sol), live on Sepolia) | Everyone. A bot that reads storage caught it in 25/25 hunts, mean 5.0 turns ([`GlassArena.ts`](../contracts/evm/test/GlassArena.ts)) | No: every value is public | Yes: re-run the transactions | Nothing, but there is no secret left to play for |
| **Trusted server** | The operator, and anyone who breaches the server. Our practice mode is an example: the square sits in the page's memory | Yes | Only if the server committed to its random seed first. Nobody can check that it kept the secret | The operator |
| **Commit-reveal** | Whoever committed the position | Only if the committer answers every scan, which makes them the server | Yes, if they reveal. They can refuse | The committer's honesty and liveness |
| **ZK hider** (e.g. zkTable's Blackout, [comparison](blackout-comparison.md)) | The hider, or the server that plays the hider | Yes, sent by the hider | Yes: each answer carries a proof | The hider not to leak, and to stay online |
| **FHE** ([`HuntArena`](../contracts/evm/contracts/HuntArena.sol), live on Sepolia) | No single party. The ACL lists only the arena; Zama's threshold KMS decrypts only what the contract marks | Yes: computed by the contract, readable only by you | Yes: KMS-signed transcript, onchain re-execution, independent offchain replay ([verified reveal](verified-reveal.md)) | Zama's threshold KMS and coprocessors (see [assumptions](#trust-assumptions)) |

A server can hide the courier, and a public chain can be verified. In this game only FHE does both without anyone holding the secret: the courier is hidden from everyone, including us, and the whole hunt can still be checked.

## What is hidden, from whom, until when

| Value | Hidden from | Until |
|---|---|---|
| Courier position (every turn) | Everyone | The hunt ends: `finish` opens the record |
| Spawn and every random draw | Everyone | Same |
| Your scan clue (hot / warm / cool / cold) | Everyone except you | Same: the audit opens it |

**Public by design:**
- the hunter's path and every net, with its result ("not in these 5 squares");
- the rules, including "the courier never steps next to you";
- your address, your transaction timing and the turn count;
- each turn's outcome: whether it was found or netted, and nothing more;
- after `finish`, everything above.

A hunter's moves reveal what the hunter has learned. In a solo hunt that is irrelevant: nobody else is hunting the same target.

## Getaway: when the secret has an owner

In Getaway ([spec](getaway-spec.md), [design](getaway-design.md)), the secret is a route that one friend plans and seals for another to hunt.

| Value | Hidden from | Until |
|---|---|---|
| The route (all 8 cells) | Everyone except the sender, who chose it. Only `GetawayArena` may compute with it; neither player may decrypt it | The chase ends: turn 8 or `finish` opens the record. A withdrawn or expired chase never opens it |
| The hunter's scan clue | Everyone except the hunter. The sender can work it out from the route and the public moves | The record opens |

**Public by design:** the `legal` bit (1 for every chase that can be played), every hit bit, every net's result, the hunter's moves, both addresses, and the timing of every turn.

**What changes in what you trust:**
- The sender knows the route and could tell the hunter. Getaway is a game between friends, with no stakes and no leaderboard.
- The sender's browser keeps their plan so they can watch the chase. Anyone using that device can see it.
- The link holds the seat key in its `#fragment`, which is never sent to a server. Whoever opens the link first can take the seat, but still cannot read the route.
- Everything else is as in Solo Hunt: Zama's threshold KMS and coprocessors, and our code. `GetawayArena` has no owner, no admin function and no upgrade path, and it is not audited.

**Checked live on Sepolia:** 25 attacks and 6 forbidden decryptions, none of which got through ([results](results/getaway-sepolia-2026-12-02.json)). Seal and turn gas do not depend on the hidden route ([seal gas](results/getaway-seal-gas-sepolia-2026-12-02.json)).

## Trust assumptions

1. **Zama's threshold KMS.** Zama's documentation describes 13 MPC nodes run by different organizations, with no node holding the full key and decryption needing a threshold of them ([KMS overview](https://docs.zama.org/protocol/protocol/overview/kms)). If enough nodes collude, they can read anything, including the courier mid-hunt. We do not test this, and the Sepolia testnet's operator set may differ from mainnet's.
2. **Coprocessors compute correctly.** Zama's design assumes an honest majority of coprocessors ([coprocessor overview](https://docs.zama.org/protocol/protocol/overview/coprocessor)). Coprocessors never hold the decryption key, so this assumption is about correctness, not secrecy.
   - A wrongly computed move or clue shows up in our audit as a mismatch.
   - A biased random draw would still obey the rules, so the audit cannot catch it. Draw and spawn frequencies across all audited hunts are therefore published as a statistical check: the examiner's `randomness` report ([`examiner-2026-12-12.json`](results/examiner-2026-12-12.json): 11 audited hunts, spawn χ² 2.82 and draw χ² 5.13, both well under their 5% lines; see [examiner.md](examiner.md)).
3. **TFHE is secure.** It rests on lattice cryptography. We do not attack it.
4. **The random seed is public.** It appears in the `FheRand` event. The value comes from TFHE's oblivious PRNG, so reading it needs the network key. We verified this from the coprocessor's source; we have not attacked it.
5. **Our code.**
   - `HuntArena` and `GetawayArena` have no owner, no admin function and no upgrade path. They are not audited. All three deployed contracts are verified on Sourcify (2026-12-12, [record](results/sourcify-2026-12-12.json)): the bytecode on Sepolia matches [`contracts/evm/contracts`](../contracts/evm/contracts) compiled with the recorded settings. They are not verified on Etherscan.
   - The frontend shows you your own clues, so it sees what you see and nothing more.
   - The gas drip ([ADR 002](adr/002-gasless-play.md)) sends test ETH to a player's guest key when it runs low, a few hunts' worth at a time and within a daily budget counted onchain. It sees that address and nothing else, and holds no key that decrypts anything. Each guest key lives in its player's browser and signs their own moves. If the drip is down or its budget is spent, nothing about the game's secrecy changes: live play pauses, and practice still works.

## What we do not claim

- That BLACKOPS proves Zama's privacy guarantees, or settles any debate about them.
- That FHE is unbreakable, or that "nobody" holds even when the KMS threshold colludes.
- That the testnet is as decentralized as mainnet.
- That hidden means anonymous: your address and moves are public.
- That the contracts are audited.

## Words we use, and words we avoid

These rules hold for the README, the game, the video and the X posts.

| Say | Don't say |
|---|---|
| "Nobody can see where it is during the hunt, not even us" | "Nobody can ever know" |
| "Decrypting needs Zama's threshold KMS, and it only opens what the contract allows" | "Trustless" or "fully decentralized" |
| "Every clue and every move is checked after the hunt" | "Impossible to cheat" |
| "Try to find it from public data: here are the rules" | "Proves FHE is secure" |
