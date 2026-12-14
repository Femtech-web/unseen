<div align="center">

<img src="docs/images/logo.svg" width="72" height="72" alt="Unseen logo" />

# Unseen

**Something is hiding in the city. Nobody can see it, not even us.**

### A hunt game on Ethereum where the hidden target stays encrypted onchain while you track it down.
**Zama's FHE lets the contract move the target and answer your clues without ever decrypting them. When the hunt ends, anyone can check that every clue was true.**

[Demo video](https://youtu.be/nLmXgO6wGoU) · [Play now](https://unseen.femdev.site) · [Challenge a friend](https://unseen.femdev.site/getaway) · [Check any game yourself](docs/examiner.md) · [Trust model](docs/trust-model.md) · [Verified source](#the-contracts)

[![License: MIT](https://img.shields.io/badge/license-MIT-ffd208)](LICENSE)
![Tests](https://img.shields.io/badge/tests-92%20passing-ffd208)
![Examiners](https://img.shields.io/badge/independent%20examiners-82%20games%2C%200%20failed-ffd208)
![Sourcify](https://img.shields.io/badge/Sourcify-3%20contracts%20verified-4fd18b)
![Languages](https://img.shields.io/badge/languages-6-4fd18b)
![Zama](https://img.shields.io/badge/Zama%20FHEVM-Sepolia-4fd18b)

**Zama Developer Program, Mainnet Season 5: Confidential Gaming** · Sepolia testnet · no wallet needed · not audited

</div>

![A live hunt on Sepolia in dark mode: the Lookout on turn 4. Three cold clues (blue dots) leave three yellow squares where it can still be.](docs/images/live-hunt-dark.png)

## For judges

**Watch first:** [the 3-minute demo](https://youtu.be/nLmXgO6wGoU).

**Three minutes, on a phone or a laptop, no wallet:**

| | Do | See |
|---|---|---|
| 1 | Open [the game](https://unseen.femdev.site) and press **Learn by playing** | A guided hunt that teaches Step and Net in four taps |
| 2 | Press **Start live hunt** | A live hunt on Sepolia, paid by a free guest pass. Each clue is decrypted for you alone |
| 3 | Tap the **eye** at the top | Try to cheat: ask Zama's network for the hiding place, in public and with another player's key. Both are refused |
| 4 | Finish the hunt | Where it really was each turn, "every clue you heard was true", and the contract's own onchain check |
| 5 | **Getaway** tab, **Plan a getaway** | Seal an escape route, open the link in a second browser and hunt yourself. The route opens and is checked at the end |

**Or open two finished games**, played through the app:
- **Getaway:** [chase 3d58fb1e1e762898](https://unseen.femdev.site/getaway/3d58fb1e1e762898). Step through the opened route: the hunter came within one square on turn 4 and threw a net on turn 5, and the hider still got away. The page replays the record in your browser and shows the contract's own check ([audit transaction](https://sepolia.etherscan.io/tx/0x4548343af9b2a6f52802d3175d83501784935331713ea4dd219914d343589535)).
- **Solo Hunt:** [hunt 13](https://unseen.femdev.site/hunt/13), caught on turn 7. Step through where it was hiding and what each clue said; the page replays the record in your browser and shows the contract's own check ([audit transaction](https://sepolia.etherscan.io/tx/0x548d71be3cb6d65fce8722de38b31e71ab37eb5f78b3ce212c810febf18e208e)). Any finished hunt opens at `/hunt/<number>`.

**Check every claim yourself**, from a clone with Node 22 and no key: `make test` runs the 92 automated tests, and `make examine` replays every finished game from public Sepolia data with two independent examiners. What each one shows is under [Evidence](#evidence). The three contracts' source is [verified on Sourcify](#the-contracts).

## Judging criteria and evidence

| Criterion | What Unseen shows | Where to check |
|---|---|---|
| **Gameplay and UX** | Two modes: Solo Hunt, with three levels, and Getaway, where a friend hunts your sealed route. A guided first hunt, no wallet or sign-up, six languages, phones first. Finished games replay turn by turn and explain each clue. The clues decide the game: in simulation, following them catches 85–88% of targets and random play 1–2% | [Play](https://unseen.femdev.site) · [a finished hunt](https://unseen.femdev.site/hunt/13) · [a finished chase](https://unseen.femdev.site/getaway/3d58fb1e1e762898) · [simulations](#simulations) |
| **Confidentiality design** | The target, its random draws and a friend's route are encrypted onchain. Only the arena contract may compute with them, and nobody can decrypt them mid-game, including the player and the route's own sender. **Authorized decryption:** each clue is granted to the player alone ([`FHE.allow(result, msg.sender)`](contracts/evm/contracts/HuntArena.sol#L134)) and read through user decryption with an EIP-712 permit signed by the player's key ([`readClue`](apps/web/src/engine/live/fhe.ts)); Zama's KMS checks the contract's ACL before it answers. Each turn only "caught or not" is public, and the whole record becomes public only when the game ends ([`HuntArena.sol#L261`](contracts/evm/contracts/HuntArena.sol#L261)). Gas and FHE cost never depend on hidden values | The eye in a live hunt · access tests in [`HuntArena.ts`](contracts/evm/test/HuntArena.ts) and [`GetawayArena.ts`](contracts/evm/test/GetawayArena.ts) · [refusals on Sepolia](#on-sepolia-attacks-refusals-and-receipts) · [trust model](docs/trust-model.md) |
| **Fairness** | Hideouts and moves come from encrypted onchain randomness ([`FHE.randEuint8`](contracts/evm/contracts/HuntArena.sol#L88)), so nobody can predict or steer them, us included. Every turn must carry Zama's signed proof that the previous one missed, so a catch cannot be faked, and a friend's route is checked legal without being read. At the end the contract re-runs every turn against Zama's signed record ([`FHE.checkSignatures`](contracts/evm/contracts/HuntArena.sol#L180)), and two independent examiners replay it again | [`RulesParity.ts`](contracts/evm/test/RulesParity.ts) · [onchain examinations](#onchain-examinations), forged records included |
| **End-to-end on Sepolia** | Every live game is Sepolia transactions sent from the browser by a guest key: start, turns, private clues, finish, the opened record and the contract's audit. Three contracts, source-verified | [Contracts](#the-contracts) · audits of [hunt 13](https://sepolia.etherscan.io/tx/0x548d71be3cb6d65fce8722de38b31e71ab37eb5f78b3ce212c810febf18e208e) and [chase 3d58fb1e1e762898](https://sepolia.etherscan.io/tx/0x4548343af9b2a6f52802d3175d83501784935331713ea4dd219914d343589535) · [receipts and timings](#on-sepolia-attacks-refusals-and-receipts) |
| **Demo quality** | A 3-minute demo, the live site, and two finished games a judge can replay without playing | [Video](https://youtu.be/nLmXgO6wGoU) · [For judges](#for-judges) |
| **Code quality** | 92 automated tests. Normative specs; the Solidity and TypeScript rules checked equal on every cell, pair and draw; examiners written from the specs that share no code with the contracts or the app; contracts with no owner, admin or upgrade path | [Tests](#automated-tests) · [spec](docs/spec.md), [Getaway spec](docs/getaway-spec.md) · [examiners](docs/examiner.md) |

## 1. What is Unseen?

The oldest game there is: something hides, you hunt it with "hot or cold". On a blockchain that game has never worked. Everything a contract stores is public, so the hiding place could be read straight from storage and every hunt would be over before it began. In our tests, a bot that does exactly that beats our plaintext copy of the game, [`GlassArena`](https://sepolia.etherscan.io/address/0x7b291a44B4E803DF01a3F0dC7E65e17ad61Ec4bf), in 25 hunts out of 25.

Unseen keeps the hiding place encrypted onchain with the Zama Protocol. The contract moves the target, measures how close you are and checks your nets, all on encrypted values. Nobody can see where it is while you hunt: not you, not us, not anyone reading Ethereum. When the hunt ends, Zama's network opens the whole record with a signature, the contract re-runs every turn, and anyone can check it.

Two ways to play:
- **Solo Hunt.** The contract hides a target by an encrypted random draw. Three levels: **the Package** stands still, **the Lookout** runs when it hears you, **the Courier** never stops moving.
- **Getaway.** You plan an escape, seal it on Ethereum and send a friend the link. They hunt you with the same clues. The contract answers every turn from your sealed route, so you can close the app; nobody, your friend included, can read the route until the chase ends.

## 2. How do you play?

Each **turn** you move up to 2 streets, then choose one action:
- **Step** to hear how close it is: **Hot** (1 square or less), **Warm** (2–3), **Cool** (4–5) or **Cold** (6 or more), counted in a straight line through buildings. Land right on it and you have found it.
- **Net** to catch it on the square you tap or any of the 4 around it. You have 3 nets, and a net gives no clue.

The board shades **yellow** every square where it could still be, worked out from your clues. One net can often cover what is left.

A **hunt** is one game of up to 8 turns. Catch the target within those 8 turns to clear that **level**; the next level is a smarter target in the same city. **What changes between hunts:** the city stays the same, so you can learn it, but every live hunt is a new game on Ethereum with its own encrypted draws: a new secret starting spot (one of 8 hideouts) and, for targets that move, new moves.

## 3. Why does it need Zama's FHE?

Ask one question of each way to build it: **during the hunt, who can see the target?**

| Built as | Who can see it | Can anyone check the hunt afterwards? |
|---|---|---|
| A public smart contract | Everyone: `GlassArena` loses 25 of 25 hunts to a storage-reading bot | Yes, but there was nothing to hunt |
| A game server | The operator | Only if it committed to a seed first, and nobody can check it never looked |
| **Unseen (FHE)** | **No single party.** Only the contract may compute with it; Zama's threshold network opens it only when the hunt ends | **Yes:** the record is signed by Zama's network, re-run by the contract and re-checked by independent examiners |

**Try to cheat, for real.** During a live hunt, tap the eye. The hiding place is right there on Ethereum as an encrypted value anyone can see, and the panel lets you ask Zama's network to open it: once in public, once with another player's key. Both requests are real and both are refused, because the contract has granted nobody access. The network's exact answers are under "See the network's response". If the network cannot be reached, the panel says the attempt proved nothing, never that it was blocked.

What FHE does in the game:
- **An encrypted target that moves.** The contract measures your distance, checks your nets and, on levels 2 and 3, moves the target (the Lookout first works out, still encrypted, whether it heard you), all without decrypting it.
- **Encrypted onchain randomness.** The starting hideout (`FHE.randEuint8(8)`) and each move's direction (`FHE.randEuint8(4)`) are drawn by the contract and stay encrypted, so nobody can predict them, including us.
- **Private clues.** Each clue is computed from the hidden position and released to your key alone (`FHE.allow`). Other players see only that you took a step.
- **A sealed getaway that works offline.** The route is encrypted in the sender's browser. The contract checks it is legal without reading it, publishes only that yes-or-no answer, and answers every turn from it while the sender is away.
- **Signed results anyone can check.** At the end Zama's network decrypts the whole record with a signature the contract verifies (`FHE.checkSignatures`), and the contract re-runs every turn against the rules.

## 4. What stays secret, and what is public?

| | During the game | After it ends |
|---|---|---|
| Where it hides, every turn (or the friend's route) | Hidden from everyone | Opened, with Zama's signature |
| The random draws | Hidden from everyone | Opened |
| Your clues | Readable by you alone | Opened |
| Where the hunter goes, each action, whether it caught | Public | Public |

In Getaway the sender planned the route, so they know it. What FHE adds is that they can leave, and that the friend's clues come from the contract rather than from them.

## 5. What makes it different?

- **A hidden actor that nobody controls.** The target is not a player holding a secret, and not a server: the contract moves it under encrypted rules and encrypted draws, and nobody holds a key to it while the hunt runs.
- **Private information for each player, from one shared secret.** Every clue is computed from the same hidden position and readable only by the player who asked.
- **A friend can be the secret.** Getaway seals a person's plan, checks it is legal without reading it, and answers for them while they are away. The link carries a seat key in its `#fragment`, which browsers never send to a server.
- **You can try to break it.** The eye sends real decryption requests and shows the network refusing them.
- **Every game is checked three ways:** replayed in your browser, re-run onchain by the contract against Zama's signatures, and replayed by two [independent examiners](docs/examiner.md), written from the [spec](docs/spec.md) and sharing no code with the contracts or the app.
- **Built for people who don't use crypto:**
  - no wallet, no faucet, no sign-up: a guest pass in the browser pays the test network's fees;
  - a guided first hunt, one tap per turn, and planning your next move while you wait;
  - help for the screen you are on, tips you can replay, and a reveal that tells the story of the chase and says who knew what;
  - phones first, a side-by-side layout on wide screens, light and dark themes, keyboard play and screen-reader labels;
  - **six languages: English, Tiếng Việt, 한국어, 简体中文, Español and Français**, picked from the browser and switchable at any time.

## Evidence

Four kinds, kept apart: **automated tests** on a local chain, **simulations** of generated games, **onchain examinations** that replay real games from public Sepolia data, and **Sepolia transactions** that show attacks refused and what each step costs.

### Automated tests

**92, all passing** on the current code with `make test`. The contracts run on Hardhat with Zama's FHEVM mock.

| Suite | Tests | What it checks |
|---|---|---|
| [`HuntArena.ts`](contracts/evm/test/HuntArena.ts) | 14 | Encrypted hunts follow the plaintext rules turn by turn on all three levels, then pass the onchain audit. No account can decrypt the live target, draws or spawn, the player included; a stranger cannot read a clue; the relayer refuses live decryption. Every turn needs Zama's proof that the last one missed, and no proof can be replayed. The record opens only at the end, and a tampered one fails the signature check |
| [`GetawayArena.ts`](contracts/evm/test/GetawayArena.ts) | 25 | The spec's clue boundaries and nets; route legality computed under encryption; the seat signature (another address, another chase, a malleable twin and the sender are refused). Nobody decrypts the route mid-chase, its sender included, and a sealed input cannot be reused by another account. Time-outs; sealing and turns cost the same whatever the route |
| [`Measurements.ts`](contracts/evm/test/Measurements.ts) | 4 | Gas and HCU are identical for identical public moves on each level; every transaction's cost against Sepolia's limits |
| [`RulesParity.ts`](contracts/evm/test/RulesParity.ts) | 3 | The Solidity rules and the TypeScript rules agree on every cell, street pair and draw |
| [`GlassArena.ts`](contracts/evm/test/GlassArena.ts) | 1 | The plaintext baseline: a bot reading storage catches the target in 25 of 25 hunts |
| [`rules.test.ts`](packages/rules/test/rules.test.ts) | 13 | Board geometry, movement, clue bands, deterministic replay, and a belief model that never loses the true square |
| [`drip.test.ts`](apps/web/src/server/drip.test.ts) | 21 | The gas drip: signed requests only, per-guest and daily budgets, server instances racing for the last top-up |
| [`replay.test.ts`](apps/web/src/getaway/replay.test.ts) | 6 | Getaway replay notes on real chases: only the same turn counts, a net catches beside it, all six languages |
| [`public.test.ts`](apps/web/src/hunt/public.test.ts) | 5 | The public hunt page replays real Sepolia records (hunts 13 and 5) and refuses a forged one |

One group at a time: `make test-contracts` (the five contract suites), `make test-rules`, `make test-drip`, `make test-replay` and `make test-hunt-page`.

### Simulations

`make skill` plays simulated hunts with paired starts on all three levels ([results](docs/results/skill-2026-12-11.json)): random play catches 1.2–1.8% of targets, a player who ignores the clues 35–38%, and one who follows the yellow squares 85–88%.

### Onchain examinations

Two independent examiners, [`examine.mjs`](examiner/examine.mjs) and [`getaway.mjs`](examiner/getaway.mjs), read only public Sepolia data and re-check every game with their own implementation of the [rules](docs/spec.md) ([how](docs/examiner.md)). `make examine` on 2026-12-12 found **0 failed checks**:

| | Solo Hunt | Getaway |
|---|---|---|
| Finished, replayed from the record Zama signed and the contract audited | 11 of 11 | 13 of 21. The other 8 have no audit yet, so there is no signed record to replay |
| Unfinished, with Zama's ACL confirming nobody can decrypt the secret | 7 | 4 |
| Withdrawn before any turn | – | 39 |
| Record | [18 hunts](docs/results/examiner-2026-12-12.json) | [64 chases](docs/results/examiner-getaway-2026-12-12.json) |

**Forged records.** `--self-test` alters one signed value at a time and checks again:
- Solo Hunt (2026-11-30, 4 hunts, 88 forgeries): 71 caught, 0 missed. The other 17 changed only draws that had no effect on the hunt.
- Getaway (2026-12-02, 3 chases): all 63 forged legality bits, clues and hits caught, and 1,483 of 1,512 swapped route cells. The other 29 swaps fit every clue, so no replay can tell them apart; for those, the KMS signature the audit checks vouches for the record.

**Randomness.** Over the 11 audited hunts, spawn χ² 2.82 (5% line 14.07) and draws χ² 5.13 (5% line 7.81). A check, not a proof.

### On Sepolia: attacks, refusals and receipts

- **Attacks on the live contracts:** 14 on Solo Hunt ([2026-11-29](docs/results/sepolia-rejections-2026-11-29.json)) and 25 on Getaway ([2026-12-02](docs/results/getaway-sepolia-2026-12-02.json)), each mined as a reverted transaction anyone can look up. They include playing someone else's game, moving too far, a fourth net, claiming a catch with a miss's proof, replaying an old proof, cloning a sealed route, front-running the seat, and auditing with a tampered record.
- **Decryptions refused by Zama's network:** the player decrypting their own target, a stranger reading a clue and a public decryption of the live target (Solo Hunt, 3); the sender or the hunter decrypting the route, a clue read by anyone but its hunter, and a public decryption of a live or withdrawn route (Getaway, 6).
- **Gas, from receipts:** bench hunts on 2026-11-29 ([run 1](docs/results/sepolia-latency-2026-11-29T172901.json), [run 2](docs/results/sepolia-latency-2026-11-29T173512.json)) and [scripted chases on 2026-12-02](docs/results/getaway-sepolia-2026-12-02.json).

  | Solo Hunt | Gas | Getaway | Gas |
  |---|---|---|---|
  | startHunt | 1.09–1.18M | seal | 5.04M |
  | play | 1.68–2.66M | play | 1.19–1.62M (3.14M on turn 8, which opens the record) |
  | finish (opens the record) | 1.72–2.82M | finish | 0.37–2.10M |
  | audit | 0.92–1.00M | audit | 0.68–1.05M |

- **Cost does not reveal the route:** 24 live seals of three different routes executed 5,009,682–5,009,686 gas, and the same 4-gas spread occurs within a single route ([results](docs/results/getaway-seal-gas-sepolia-2026-12-02.json)).
- **FHE cost**, measured on the FHEVM mock against Sepolia's per-transaction HCU limit: Solo Hunt transactions use at most 13.6% ([hcu-local.json](docs/results/hcu-local.json)) and Getaway's seal 28.2% (`GetawayArena.ts`).
- **Waiting** ([speed](docs/speed.md)): a Solo step takes p50 16.8 s, p90 27.7 s from tap to readable clue (2026-11-29). In three Getaway chases on the production site (2026-12-11), a turn's transaction took a median 3.0 s to mine and its clue a median 6.2 s more. At the end, finishing, opening the record and the audit took 4–15 s, 6–34 s and 5–15 s. A first visit also loads Zama's tools, 18–21 s, once.

## How it works

![How a hunt stays secret: you send a move and a Step to HuntArena, which holds the target encrypted; Zama's coprocessors compute on the ciphertexts; your clue is released to you alone and Zama's decryption network opens it only for your key; when the hunt is over the record is opened with a signature, re-run by the contract and checked by anyone](docs/images/how-it-works.png)

The clue is computed on the encrypted target, a bitboard of where it might be, and released to the player alone ([`HuntArena.sol`](contracts/evm/contracts/HuntArena.sol)):

```solidity
euint64 target = hunt.target;
euint8 draw = FHE.randEuint8(HuntRules.DRAW_BOUND);                     // where it tries to move: encrypted
if (action == HuntRules.ACTION_SCAN) {
    hit = FHE.ne(FHE.and(target, Bitboard.bit(dest)), 0);               // did you land on it?
    ebool hot = FHE.ne(FHE.and(target, Bitboard.ring(dest, HuntRules.HOT_RADIUS)), 0);
    ebool warm = FHE.ne(FHE.and(target, Bitboard.ring(dest, HuntRules.WARM_RADIUS)), 0);
    ebool cool = FHE.ne(FHE.and(target, Bitboard.ring(dest, HuntRules.COOL_RADIUS)), 0);
    result = FHE.add(FHE.add(FHE.asEuint8(hot), FHE.asEuint8(warm)), FHE.asEuint8(cool));
    FHE.allow(result, msg.sender);                                      // your clue: yours alone
}
euint64 targetAfter = FHE.select(hit, target, _afterMove(hunt.level, target, dest, draw));
FHE.makePubliclyDecryptable(hit);                                       // only "caught or not" is public
```

![Unseen system design: off-chain, players' browsers hold a guest key each, sign their turns and decrypt their own clues, a serverless gas drip sends test ETH to keys that sign for themselves, and anyone can replay every finished game; on-chain on Sepolia, HuntArena and GetawayArena compute through Zama's protocol, whose ACL decides who may decrypt what and whose threshold network signs every value it opens, and GlassArena shows the same rules without encryption](docs/images/system-design.png)

- **No server decides anything or holds a secret.** The browser sends each turn straight to Sepolia with its guest key and decrypts its own clues. The only server code is the gas drip.
- **Gas without a wallet, on a budget.** When a guest key runs low, the drip sends it test ETH for a few hunts, only if the key signs its own request. It spends at most 80 top-ups, and at most a fifth of what it held, in any 24 hours. The budget is read from the chain, and each top-up's nonce is its place in the day's queue, so racing server instances cannot overspend it: Ethereum mines one transaction per nonce ([ADR 002](docs/adr/002-gasless-play.md)). If the day's budget is spent, practice keeps working.
- **Getaway's link is the invitation.** The chase ID goes in the path; the seat key and the sender's name go in the `#fragment`. The first turn must be signed by the seat key and names the hunter's own address, so a copied link or a front-run transaction gets an attacker nothing ([design](docs/getaway-design.md)).
- **The reveal is a chain of evidence.** Zama's signed decryption, the contract's re-run of every turn (`HuntAudited`, `ChaseAudited`), and the examiners' replay from public data ([verified reveal](docs/verified-reveal.md)).

### The contracts

| Contract | Address | Source |
|---|---|---|
| `HuntArena`: Solo Hunt | [`0xdf6B…eD11`](https://sepolia.etherscan.io/address/0xdf6B3f81C81c6172d836050Ce8C39efb4681eD11) | [Sourcify: match](https://repo.sourcify.dev/11155111/0xdf6B3f81C81c6172d836050Ce8C39efb4681eD11) |
| `GetawayArena`: Getaway | [`0xd443…828C`](https://sepolia.etherscan.io/address/0xd443F20568719b44D112621E8c2144fAa51d828C) | [Sourcify: match](https://repo.sourcify.dev/11155111/0xd443F20568719b44D112621E8c2144fAa51d828C) |
| `GlassArena`: the plaintext comparison | [`0x7b29…c4bf`](https://sepolia.etherscan.io/address/0x7b291a44B4E803DF01a3F0dC7E65e17ad61Ec4bf) | [Sourcify: match](https://repo.sourcify.dev/11155111/0x7b291a44B4E803DF01a3F0dC7E65e17ad61Ec4bf) |

None has an owner, an admin function or an upgrade path. Verified on Sourcify on 2026-12-12 (solc 0.8.27, optimizer 800 runs, cancun). They were compiled without a metadata hash, so Sourcify matches the bytecode rather than the metadata; the stored sources are byte-identical to this repository. They are not verified on Etherscan.

## What you still trust

- **Zama's threshold network.** If enough of its key holders collude, they can read anything early. We do not test this.
- **Zama's coprocessors** compute correctly. The end-of-game audit re-checks their results against the signed record.
- **The encryption itself** (TFHE). We do not attack it.
- **The randomness** is proven to be used correctly, not proven to be unbiased; the examiners publish its frequencies.

The full list, with what we do not claim, is in the [trust model](docs/trust-model.md).

## Limits

- **Public by design:** the hunter's path, and whether each step or net caught it.
- **Speed:** every turn waits for a Sepolia block, and the first live game loads Zama's encryption tools.
- **One hard hideout:** G4, behind buildings, lets the Package and the Lookout escape careful players most of the time. The map is part of the deployed contract, so the reveal tells you when you faced it.
- **The gas drip can be spent.** Someone patient can use each day's budget on keys they control; honest players then wait for it to free up, or practice.
- **Getaway's sender knows the route** and could tell their friend. Fine between friends; scoring strangers would need more ([design](docs/getaway-design.md#what-getaway-is-and-what-it-claims)).
- **Not audited.** Testnet only.

## Run it from source

Requires Node 22 and pnpm 10.

```
make install
make test                          # the 92 automated tests
make skill                         # the skill-against-luck simulations
make examine                       # both examiners over every live hunt and chase
pnpm --filter @blackops/web dev    # the game at http://localhost:5178
```

Practice works offline. Live hunts from a local build need a funded testnet key for the gas drip ([ADR 002](docs/adr/002-gasless-play.md)).

| Read | What |
|---|---|
| [docs/spec.md](docs/spec.md), [docs/getaway-spec.md](docs/getaway-spec.md) | The rules, normatively. The examiners are built from these |
| [docs/trust-model.md](docs/trust-model.md) | What is hidden from whom, what you must trust, what we do not claim |
| [docs/examiner.md](docs/examiner.md), [docs/verified-reveal.md](docs/verified-reveal.md) | How to check any game, and the evidence chain behind the reveal |
| [docs/architecture.md](docs/architecture.md) | The contracts, how rule-following is proven, the leakage table |
| [docs/concept.md](docs/concept.md), [docs/getaway-design.md](docs/getaway-design.md) | Game design, balance, and Getaway's design and measurements |
| [docs/speed.md](docs/speed.md) | What a player waits for, measured |
| [docs/adr/](docs/adr/) | Decisions: toolchain (001), guest key and gas drip (002) |

## Repository

- `apps/web`: the game (Next.js) and the gas drip;
- `contracts/evm`: `HuntArena`, `GetawayArena`, `GlassArena` and the plaintext rules;
- `packages/rules`: the TypeScript rules, belief model and simulator;
- `examiner`: the independent checkers, one per mode;
- `docs/results`: every measurement, dated.

## License

[MIT](LICENSE) for this repository's own code. The Zama libraries it builds on (`@fhevm/solidity`, `@zama-fhe/relayer-sdk`, `@fhevm/hardhat-plugin`) keep their own BSD-3-Clause-Clear license, which grants no patent rights; the Inter font is under the SIL Open Font License 1.1.

This project is not audited, endorsed or operated by Zama. Use at your own risk.
