# Unseen

**Something is hiding in the city. Follow your clues, hot or cold, and find it within 8 turns. While you hunt, nobody can see where it is: not you, not us, not anyone reading the blockchain. When the hunt ends, anyone can check that every clue was true.**

On a normal blockchain this game could not exist: the hiding place would sit in the contract's storage, readable by anyone, and every hunt would be over before it began. Unseen keeps it encrypted onchain with the Zama Protocol (FHEVM), so the contract can move the target and answer your clues without anyone ever seeing it.

**Play:** [unseen-seven-azure.vercel.app](https://unseen-seven-azure.vercel.app). No wallet, no faucet, no sign-up.
**Video (3 min):** coming.

![A live hunt on Sepolia: the Lookout on turn 4. Three cold clues (blue dots) leave three yellow squares where it can still be.](docs/images/live-hunt.png)

Built for the Zama Developer Program Mainnet Season 5 (Confidential Gaming), on Sepolia.

## Two ways to play

- **Solo Hunt.** The contract hides a target in the city by an encrypted random draw. Nobody knows where it is. Three levels: the Package stands still, the Lookout runs when it hears you, the Courier never stops moving.
- **Getaway.** You plan an escape (a hideout and where you will be on each of 8 turns) and seal it on Ethereum, then send a friend the link. They hunt you with the same clues. The contract answers every turn from your sealed route, so you can close the app; nobody, your friend included, can read the route until the chase ends.

## How to play

Each **turn** you move up to 2 streets, then choose one action:

- **Step** to hear how close it is: **Hot** (1 square or less), **Warm** (2–3), **Cool** (4–5) or **Cold** (6 or more), counted in a straight line through buildings. Landing right on it finds it.
- **Net** to catch it on the square you tap or any of the 4 around it. You have 3 nets, and a net gives no clue.

The board shades **yellow** every square where it could still be, worked out from your clues. One net can often cover what is left.

A **hunt** is one game of up to 8 turns. Catch the target within those 8 turns and you clear that **level**; the next level is a smarter target in the same city. Finishing a hunt never skips you ahead: each level is played as a full hunt of its own, as often as you like.

**What changes between hunts:** the city map stays the same, so you can learn it. Every live hunt is a new game on Ethereum with its own encrypted draws: a new secret starting spot (one of 8 hideouts) and, for the targets that move, new moves. Two hunts can still start in the same spot by chance.

New players start with a guided hunt that teaches Step and Net in four taps. It and practice hunts run in your browser and are always free. **?** opens help for the screen you are on.

## Why it needs Zama's FHE

Ask one question of each way to build this: **during the hunt, who can see the target?**

| Built as | Who can see it | Can anyone check the hunt afterwards? |
|---|---|---|
| A public smart contract | Everyone. [`GlassArena`](https://sepolia.etherscan.io/address/0x7b291a44B4E803DF01a3F0dC7E65e17ad61Ec4bf), the same rules in plaintext on Sepolia, is beaten 25 times out of 25 by a bot that reads its storage | Yes, but there was nothing to hunt |
| A game server | The operator | Only if it committed to a seed first, and nobody can check that it never looked |
| **Unseen (FHE)** | **No single party.** Only the contract can compute with it; Zama's threshold network opens it only when the hunt ends | **Yes:** the record is signed by Zama's network, re-run by the contract onchain, and re-checked by an independent examiner |

**Try it yourself: the eye.** During a live hunt, tap the eye at the top. The hiding place is right there on Ethereum, as an encrypted value anyone can see, and the panel lets you genuinely try to cheat:

1. ask Zama's network to decrypt it in public;
2. ask with another player's key.

Both requests are real, and both are refused, because the contract has granted nobody access. The panel says so in plain words, and keeps the network's exact answers under "See the network's response". If the network cannot be reached, it says the attempt proved nothing, never that it was blocked. On `GlassArena` the same question is a storage read.

What FHE does in the game:

- **An encrypted target that moves.** Its position is an encrypted value. The contract measures your distance to it, checks your nets against it, and on levels 2 and 3 moves it (the Lookout first works out, still encrypted, whether it heard you), all without decrypting it.
- **Encrypted onchain randomness.** The starting hideout (`FHE.randEuint8(8)`) and each move's direction (`FHE.randEuint8(4)`) are drawn by the contract and stay encrypted, so nobody can predict them, including us.
- **Private clues.** Each clue is computed from the hidden position and released to your key alone (`FHE.allow`). You read it with a signature your browser makes for you; other players see only that you took a step.
- **A sealed getaway that works offline.** In Getaway the route is encrypted in the sender's browser and sealed onchain. The contract checks the route is legal without reading it, publishes only that one yes-or-no answer, and answers every turn from the route while the sender is away.
- **Signed results anyone can check.** When a game ends, Zama's network decrypts its whole record with a signature the contract verifies (`FHE.checkSignatures`); the contract then re-runs every turn against the rules and records its verdict.

**What the contracts guarantee, and what they rely on.** The contracts guarantee that no account is allowed to decrypt the hidden state while a game runs, that every move is legal, that the opened record matches the rules turn by turn, and that gas does not depend on the hidden values (tested). They rely on the Zama Protocol for the rest: that its threshold key network does not collude to decrypt early, that its coprocessors compute correctly (the audit re-checks their results), and that the encryption holds. Details: [trust model](docs/trust-model.md).

## What stays secret, and what is public

| | During the game | After it ends |
|---|---|---|
| Where it hides, every turn (or the friend's route) | Hidden from everyone | Opened, with Zama's signature |
| The random draws | Hidden from everyone | Opened |
| Your clues | Readable by you alone | Opened |
| Where the hunter goes, and each action | Public | Public |
| Whether a step or net caught it, the turn count | Public | Public |

In Getaway the sender planned the route, so they know it; what FHE adds is that they can leave, and that the friend's clues come from the contract rather than from them.

## Check it yourself

Every claim here can be re-run from public data. Nothing below needs our servers.

| Claim | How to check |
|---|---|
| Every finished hunt followed the rules | `node examiner/examine.mjs --all`: an [independent examiner](docs/examiner.md) written from the [spec](docs/spec.md), sharing no code with the contracts or the app. **2026-12-12:** 18 hunts, 11 replayed from their signed records, 0 failed checks ([results](docs/results/examiner-2026-12-12.json)) |
| The examiner would catch a forged record | `node examiner/examine.mjs --self-test 6`. 2026-11-30: 88 single-value forgeries across 4 hunts, 0 missed |
| Nobody can read the target mid-hunt | The eye panel; the examiner's access checks on every unfinished hunt; [recorded refusals](docs/results/sepolia-rejections-2026-11-29.json) |
| Cheating moves are rejected onchain | [17 attack attempts](docs/results/sepolia-rejections-2026-11-29.json) on Sepolia, 0 got through (14 reverted with the contract's reason, 3 decryptions refused). Rerun: `make attack-sepolia` |
| Every finished getaway followed its rules | `node examiner/getaway.mjs --all`, a second examiner from the [Getaway spec](docs/getaway-spec.md). **2026-12-12:** 64 chases, 13 replayed from their signed records, 0 failed checks ([results](docs/results/examiner-getaway-2026-12-12.json)); `--self-test` caught 63 of 63 forged values (2026-12-02) |
| Getaway cannot be cheated or read | [25 attacks and 6 forbidden decryptions](docs/results/getaway-sepolia-2026-12-02.json) against the live contract, 0 got through. Rerun: `npx hardhat run scripts/getaway-sepolia.ts --network sepolia` |
| The draws look fair | The examiner's frequency check over 11 audited hunts: spawn χ² 2.82 (5% line 14.07), draws χ² 5.13 (5% line 7.81). A check, not a proof |
| Hidden state does not change gas | `make test`: identical gas and FHE cost for identical public moves on all 3 levels; [24 live seals](docs/results/getaway-seal-gas-sepolia-2026-12-02.json) cost the same whatever the route |
| Skill beats luck | `make skill`, paired runs ([results](docs/results/skill-2026-12-11.json)): random play catches 1–2%, ignoring the clues 35–38%, following the yellow squares and hints 85–88%, a deduction bot 76–100% by level. In Getaway a random hunter catches 0–6% of routes, careful hunters 40–78% |

## Measured on Sepolia

- **A turn:** a step takes p50 16.8 s, p90 27.7 s from tap to readable clue (5 hunts, 2026-11-29; a Sepolia block is 12 s). On the live site on 2026-12-11, Solo turns took 9–22 s, and Getaway clues arrived a median 5.2 s after the turn's transaction was mined ([speed](docs/speed.md)).
- **Starting:** a new player's first live hunt was ready in 20–29 s, including the guest pass's gas; a new Getaway link appeared 17.7 s after "Seal". The first live game after opening the page also loads Zama's encryption tools: 18–21 s on the live site, 13 s of it a single 4.6 MB download from Zama's servers.
- **The end:** finishing, opening the record and the onchain audit take 30–45 s together. Watching a finished getaway again opens in about 1 s, from the record this browser kept.
- **Gas**, from receipts:

  | Solo Hunt | Gas | Getaway | Gas |
  |---|---|---|---|
  | startHunt | 1.09M | seal | 5.04M |
  | play | 1.7–2.7M | play | 1.19–1.62M (3.45M on turn 8, which opens the record) |
  | finish | 1.7–3.6M | finish | 0.37–2.1M |
  | audit | 0.76–1.2M | audit | 0.68–1.05M |

  A full 8-turn hunt is about 22M gas, about 0.00002 test ETH at today's fees.
- **FHE cost:** a Solo Hunt transaction uses at most 13.6% of the per-transaction HCU limit ([hcu-local.json](docs/results/hcu-local.json)); the heaviest Getaway transaction, the seal, 28.2%.
- **Tests:** 13 for the rules, 47 for the contracts (parity with the TypeScript rules over every case, gas independence, access control, forged and replayed proofs, Getaway's seat claim and deadlines) and 14 for the gas drip.

## How it is built

- **The browser** (`apps/web`, Next.js) holds a guest key, sends each turn straight to Sepolia, and decrypts your own clues. No server sees a clue or decides anything.
- **The contracts** (`contracts/evm`): [`HuntArena`](https://sepolia.etherscan.io/address/0xdf6B3f81C81c6172d836050Ce8C39efb4681eD11) runs Solo Hunt, [`GetawayArena`](https://sepolia.etherscan.io/address/0xd443F20568719b44D112621E8c2144fAa51d828C) runs Getaway, `GlassArena` is the plaintext comparison. They have no owner and no upgrade path. Their source is in [`contracts/evm/contracts`](contracts/evm/contracts); it has not been verified on Etherscan or Sourcify.
- **Zama's protocol on Sepolia** computes on the encrypted values, enforces who may decrypt what, and decrypts with a threshold of key holders.
- **The examiners** (`examiner/`) read public Sepolia data only and share no code with the rest.

**Gas without a wallet.** A guest key lives in your browser. When it runs low, a small serverless "gas drip" sends it enough test ETH for a few hunts; you sign nothing and see no prompt. The drip only funds a key that signs its own request, and it spends at most 80 top-ups, and at most a fifth of its balance, in any 24 hours, counted from its own transactions onchain so the limit survives restarts. If the day's budget is spent, live play pauses with a clear message, practice keeps working, and you can send Sepolia ETH to the guest address shown ([ADR 002](docs/adr/002-gasless-play.md)).

## Limitations

- **Confidentiality rests on Zama's threshold network.** If enough of its key holders collude, they can read anything. We do not test this.
- **Randomness** is proven to be used correctly, not proven to be unbiased; the examiner reports its frequencies.
- **Public by design:** the hunter's path, and whether each step or net caught it.
- **Speed:** every turn waits for a Sepolia block, and the first visit loads Zama's encryption tools.
- **One hard hideout:** G4, behind buildings, lets the Package and the Lookout escape careful players most of the time. The map is part of the deployed contract, so the reveal tells you when you faced it rather than the game changing it.
- **The gas drip can be spent.** A patient attacker can use each day's budget on keys they control; honest players then wait for it to free up, or practice.
- **Getaway's sender knows the route** and could tell their friend. Fine between friends; scoring strangers would need more ([design](docs/getaway-design.md#what-getaway-is-and-what-it-claims)).
- **Not yet done:** a second round of playtests with fresh players on phones ([protocol](docs/playtest.md)), a screen-reader re-test, and native-speaker review of the five translations.
- **Not audited,** and the contract sources are not verified on Etherscan. Testnet only.

## Judges: 3 minutes

| | Do | See |
|---|---|---|
| 1 | Open the game and press **Learn by playing** | A guided hunt that teaches Step and Net in four taps |
| 2 | Press **Hunt on Ethereum** | A live hunt on Sepolia, paid by the guest pass. Each clue is decrypted for you alone |
| 3 | Tap the **eye** at the top | Try to read the hiding place, in public and with another key. Both are refused |
| 4 | Finish the hunt | The reveal: where it really was each turn, "every clue you heard was true", and the contract's onchain check, with links |
| 5 | Home, the **Getaway** tab, **Plan a getaway** | Seal a route, open the link in a second browser, and hunt yourself. At the end the route opens and is checked three ways |

## Run it

Requires Node 22 and pnpm 10.

```
make install
make test                          # rules, gas drip, and contracts on the FHEVM mock
make skill                         # skill vs luck, all three levels and Getaway
make examine                       # both examiners over every live hunt and chase
pnpm --filter @blackops/web dev    # the game at http://localhost:5178
```

Live hunts in development use a testnet gas drip whose key goes in `.secrets/drip.key`.

| Read | What |
|---|---|
| [docs/spec.md](docs/spec.md), [docs/getaway-spec.md](docs/getaway-spec.md) | The rules, normatively. The examiners are built from these |
| [docs/trust-model.md](docs/trust-model.md) | What is hidden from whom, what you must trust, what we do not claim |
| [docs/examiner.md](docs/examiner.md), [docs/verified-reveal.md](docs/verified-reveal.md) | How to check any game, and the evidence chain behind the reveal |
| [docs/architecture.md](docs/architecture.md) | The contracts, how rule-following is proven, the leakage table |
| [docs/concept.md](docs/concept.md), [docs/getaway-design.md](docs/getaway-design.md) | Game design, balance, and Getaway's design and measurements |
| [docs/speed.md](docs/speed.md), [docs/playtest.md](docs/playtest.md) | Measurements and playtests |
| [docs/adr/](docs/adr/) | Decisions: toolchain (001), guest key and gas drip (002) |

This project is not audited, endorsed or operated by Zama. Use at your own risk.
