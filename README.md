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

**Check every claim yourself**, from a clone with Node 22 and no key: `make examine` replays every finished game from public Sepolia data with two independent examiners. On 2026-12-12: **18 hunts and 64 chases, 0 failed checks.** The three contracts' source is [verified on Sourcify](#the-contracts).

## 1. What is Unseen?

The oldest game there is: something hides, you hunt it with "hot or cold". On a blockchain that game has never worked. Everything a contract stores is public, so the hiding place could be read straight from storage and every hunt would be over before it began. Our own plaintext copy of the game, [`GlassArena`](https://sepolia.etherscan.io/address/0x7b291a44B4E803DF01a3F0dC7E65e17ad61Ec4bf), is beaten 25 times out of 25 by a bot that does exactly that.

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
- **Skill beats luck, measured.** In paired simulations, random play catches 1–2%, ignoring the clues 35–38%, and following the yellow squares 85–88% ([results](docs/results/skill-2026-12-11.json)).
- **Built for people who don't use crypto:**
  - no wallet, no faucet, no sign-up: a guest pass in the browser pays the test network's fees;
  - a guided first hunt, one tap per turn, and planning your next move while you wait;
  - help for the screen you are on, tips you can replay, and a reveal that tells the story of the chase and says who knew what;
  - phones first, a side-by-side layout on wide screens, light and dark themes, keyboard play and screen-reader labels;
  - **six languages: English, Tiếng Việt, 한국어, 简体中文, Español and Français**, picked from the browser and switchable at any time.

## Proven on Sepolia

| Claim | Result |
|---|---|
| Every finished game followed the rules | `make examine`, 2026-12-12: [18 hunts](docs/results/examiner-2026-12-12.json) (11 replayed from their signed records) and [64 chases](docs/results/examiner-getaway-2026-12-12.json) (13 replayed), **0 failed checks** |
| The examiners would catch a forged record | `--self-test`: 88 of 88 forged hunt values (2026-11-30) and 63 of 63 forged chase values (2026-12-02) caught |
| Nobody can read a target mid-game | The eye in the game; the examiners' access checks on every unfinished game; [recorded refusals](docs/results/sepolia-rejections-2026-11-29.json) |
| Cheating moves are rejected onchain | [17 attacks](docs/results/sepolia-rejections-2026-11-29.json) on Solo Hunt and [25 attacks plus 6 forbidden decryptions](docs/results/getaway-sepolia-2026-12-02.json) on Getaway: none got through |
| It breaks if made public | `GlassArena`, the same rules in plaintext, loses 25 of 25 hunts to a storage-reading bot |
| Hidden state does not leak through gas | Identical gas and FHE cost for identical public moves on all 3 levels (`make test`); [24 live seals](docs/results/getaway-seal-gas-sepolia-2026-12-02.json) cost the same whatever the route |
| The draws look fair | Over 11 audited hunts: spawn χ² 2.82 (5% line 14.07), draws χ² 5.13 (5% line 7.81). A check, not a proof |
| The deployed code is this source | [Sourcify](#the-contracts): all three contracts match, compiled from [`contracts/evm/contracts`](contracts/evm/contracts) ([record](docs/results/sourcify-2026-12-12.json)) |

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

The diagrams are drawn from [`docs/diagrams/diagrams.html`](docs/diagrams/diagrams.html).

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

## Measured on Sepolia

- **A turn:** a step takes p50 16.8 s, p90 27.7 s from tap to readable clue (5 hunts, 2026-11-29; a Sepolia block is 12 s). On the live site on 2026-12-11, Solo turns took 9–22 s, and Getaway clues arrived a median 5.2 s after the turn's transaction was mined ([speed](docs/speed.md)).
- **Starting:** a new player's first live hunt was ready in 20–29 s, gas included; a Getaway link appeared 17.7 s after "Seal". The first live game after opening the page also loads Zama's encryption tools: 18–21 s on the live site, 13 s of it one 4.6 MB download.
- **The end:** finishing, opening the record and the onchain audit take 30–45 s together. A finished getaway seen again opens in about 1 s, from the record this browser kept.
- **Gas**, from receipts:

  | Solo Hunt | Gas | Getaway | Gas |
  |---|---|---|---|
  | startHunt | 1.09M | seal | 5.04M |
  | play | 1.7–2.7M | play | 1.19–1.62M (3.45M on turn 8, which opens the record) |
  | finish | 1.7–3.6M | finish | 0.37–2.1M |
  | audit | 0.76–1.2M | audit | 0.68–1.05M |

  A full 8-turn hunt is about 22M gas, a few hundred-thousandths of a test ETH at today's fees.
- **FHE cost:** a Solo Hunt transaction uses at most 13.6% of the per-transaction HCU limit ([hcu-local.json](docs/results/hcu-local.json)); the heaviest Getaway transaction, the seal, 28.2%.
- **Tests:** 92 in all: 13 for the rules, 47 for the contracts (parity with the TypeScript rules over every case, gas independence, access control, forged and replayed proofs, Getaway's seat claim and deadlines), 21 for the gas drip (signatures, budgets, and server instances racing for the last top-up), 6 for the Getaway replay's turn notes and 5 for the public hunt page (real Sepolia records, a forged one refused).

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
- **Not yet done:** a second round of playtests with fresh players on phones ([protocol](docs/playtest.md)), a screen-reader re-test, and native-speaker review of the five translations.
- **Not audited.** Testnet only.

## Run it from source

Requires Node 22 and pnpm 10.

```
make install
make test                          # rules, gas drip, and contracts on the FHEVM mock
make skill                         # skill vs luck, all three levels and Getaway
make examine                       # both examiners over every live hunt and chase
pnpm --filter @blackops/web dev    # the game at http://localhost:5178
```

Live hunts in development use a testnet gas drip whose key goes in `.secrets/drip.key`. Add `?playtest=1` to any page for playtest mode: the full feedback form, Getaway's playtest questions and **Copy my results**. It changes nothing in the game.

| Read | What |
|---|---|
| [docs/spec.md](docs/spec.md), [docs/getaway-spec.md](docs/getaway-spec.md) | The rules, normatively. The examiners are built from these |
| [docs/trust-model.md](docs/trust-model.md) | What is hidden from whom, what you must trust, what we do not claim |
| [docs/examiner.md](docs/examiner.md), [docs/verified-reveal.md](docs/verified-reveal.md) | How to check any game, and the evidence chain behind the reveal |
| [docs/architecture.md](docs/architecture.md) | The contracts, how rule-following is proven, the leakage table |
| [docs/concept.md](docs/concept.md), [docs/getaway-design.md](docs/getaway-design.md) | Game design, balance, and Getaway's design and measurements |
| [docs/speed.md](docs/speed.md), [docs/playtest.md](docs/playtest.md) | Measurements and playtests |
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
