# Unseen

**Something is hiding in the city. Follow your clues, hot or cold, and find it in 8 steps. Nobody can see where it is during the hunt: not you, not us, not the chain. When it ends, anyone can check that every clue was true.**

Built on the Zama Protocol (FHEVM) for Sepolia, for the Zama Developer Program Mainnet Season 5 Confidential Gaming bounty.

**Two ways to play:**
- **Solo Hunt:** the contract hides the target from an encrypted random draw. Nobody knows where it is.
- **Getaway** (challenge a friend): you plan an 8-move escape and seal it on Ethereum, then send a link. Your friend hunts you with the same clues. The contract answers them from your sealed route, so you can close the app, and nobody else can read the route until the chase ends.

**Play:** [unseen-seven-azure.vercel.app](https://unseen-seven-azure.vercel.app). No wallet, no faucet, no sign-up.

**Contracts:** [`HuntArena`](https://sepolia.etherscan.io/address/0xdf6B3f81C81c6172d836050Ce8C39efb4681eD11) (Solo Hunt), [`GetawayArena`](https://sepolia.etherscan.io/address/0xd443F20568719b44D112621E8c2144fAa51d828C) (Getaway) and [`GlassArena`](https://sepolia.etherscan.io/address/0x7b291a44B4E803DF01a3F0dC7E65e17ad61Ec4bf) (Solo Hunt without encryption, for comparison). Their source is in [`contracts/evm/contracts`](contracts/evm/contracts); it is not yet verified on Etherscan.

**Video (3 min):** coming.

## Judges: 3 minutes

| | Do | See |
|---|---|---|
| 1 | Open the game, press **Learn by playing** | A guided first hunt that teaches both actions, Step and Net, in four taps. It is practice, played in your browser. **?** opens help for the screen you are on at any time |
| 2 | Press **Hunt on Ethereum** | A live hunt on Sepolia, paid for by a free guest pass. Your clue (hot, warm, cool, cold) is decrypted for you alone. On levels 2 and 3 the target moves under encrypted rules |
| 3 | Press the **eye** during a live hunt | Try to read where it hides. Zama's network refuses, both in public and to a stranger's key |
| 4 | Finish the hunt | The reveal: its real path told turn by turn, "every clue you heard was true", and the contract's onchain audit, with a link |
| 5 | On the home screen, the **Getaway** tab, then **Plan a getaway** | Plan an escape and seal it: the link appears seconds later (the first visit also loads Zama's encryption tools). Open it in a second browser, or send it to someone. The friend hunts you while your page watches. At the end the route opens and is checked three ways |

## Judges: 30 minutes, to challenge it

| Claim | Check it yourself |
|---|---|
| Every finished hunt followed the rules | `node examiner/examine.mjs --all`: an [independent examiner](docs/examiner.md) written from the [spec](docs/spec.md), using public Sepolia data only. It shares no code with the contracts or the app. On 2026-11-30: 11 hunts, 0 failed checks (7 replayed from their signed records, 4 live hunts confidentiality-checked) |
| The examiner would catch a forged record | `node examiner/examine.mjs --self-test 6`. On 2026-11-30: 88 single-value forgeries across 4 hunts, 0 missed |
| Nobody can read the target mid-hunt | The examiner's ACL checks on live hunts, the peek panel in the game, and the [recorded refusals](docs/results/sepolia-rejections-2026-11-29.json) |
| Cheating moves are rejected onchain | [17 real attack attempts](docs/results/sepolia-rejections-2026-11-29.json), 0 got through: 14 reverted onchain with the contract's reason, and 3 decryptions refused by Zama's relayer. Rerun with `make attack-sepolia` |
| It breaks if made public | `GlassArena` has the same rules in plaintext. A bot that reads its storage catches the target 25 times out of 25 |
| Hidden state does not change gas | `make test`: identical execution gas and FHE cost for identical public moves, on all 3 levels |
| Skill beats luck | `make skill` (paired runs, the same hideouts and draws for every player type): random play catches 1–2%, play that ignores the clues 35–38%, a player who follows the yellow squares and hints 85–88%, a deduction bot 76–100% by level. In Getaway a random hunter catches 0–6% of routes and careful hunters 40–78% ([balance](docs/concept.md#rules-v3-all-three-levels-paired-runs-2026-12-11)) |
| Every finished getaway followed its rules | `node examiner/getaway.mjs --all`: a second independent examiner, written from the [Getaway spec](docs/getaway-spec.md). It recomputes each chase ID, verifies the seat signature, and replays every audited record. On 2026-12-02: 48 chases, 0 failed checks (7 replayed from their signed records). `--self-test` forges each signed value in turn: 63 of 63 forged clues, hits and legality bits caught |
| Getaway cannot be cheated or read | [25 attacks and 6 forbidden decryptions](docs/results/getaway-sepolia-2026-12-02.json) against the live contract, 0 got through: cloning a sealed route, stealing or front-running the seat, replayed and foreign proofs, tampered audits, moves out of reach. Rerun with `npx hardhat run scripts/getaway-sepolia.ts --network sepolia` |
| Sealing costs the same whatever the route | [24 live seals](docs/results/getaway-seal-gas-sepolia-2026-12-02.json): 3 routes, under fresh seats and fresh encryptions |

## Why it needs FHE

Ask one question of each design: during the hunt, who can see the target?

| Built as | Who can see it | Can anyone check the hunt afterwards? |
|---|---|---|
| A public smart contract | Everyone. Our `GlassArena` is beaten 25/25 by reading its storage | Yes, but there is nothing left to hunt |
| A game server | The operator | Only if it committed to its random seed first. Nobody can check that it never looked |
| **Unseen (FHE)** | **No single party.** Only the contract can compute with it, and Zama's threshold KMS opens it only when the hunt ends | **Yes.** The record is KMS-signed, re-run onchain, and re-checked by an independent examiner |

A server can hide a moving target too. What it cannot offer is a hidden state that nobody, including the people who run it, can read, and that anyone can verify afterwards. That is the one thing this game demonstrates. Assumptions and non-claims are in the [trust model](docs/trust-model.md).

**In Getaway the secret has an owner, and the owner knows it.** What FHE adds is that the owner can leave. The contract answers every clue from the sealed route, the friend's clues reach the friend alone, and the record opens only when the chase ends. Commit-reveal or ZK would need someone holding the route to answer each turn. A TEE or an MPC network could also host it, under their own assumptions. The comparison is in the [Getaway design](docs/getaway-design.md#other-ways-to-build-it).

## What makes it different

- **The secret moves, and reacts.**
  - On level 2, the Lookout works out from the encrypted distance whether it heard you, and slips away if it did.
  - On level 3 it moves every turn. Its movement is randomised and avoids you; it is not an AI.
- **Every clue is private, and every clue is checked.** Your clue is decrypted for you alone. When the hunt ends, the whole record (spawn, every random draw, every clue, every position) is opened, checked against Zama's signatures, and re-run onchain.
- **A friend can be the secret.** In Getaway, one player's plan is the hidden state: sealed in their browser, checked for legality without being read, answered turn by turn while they are offline.
- **Built for people who do not use crypto:**
  - a guided first hunt that teaches both actions, Step and Net, by playing them;
  - short tips the first time you plan a getaway, hunt a friend or watch your own getaway;
  - one tap per turn;
  - yellow squares showing where it can still be;
  - a free guest pass instead of a wallet;
  - a reveal that tells the story of the chase, and says who could see what;
  - six languages (English, Vietnamese, Korean, Simplified Chinese, Spanish, French), picked from the browser and changeable at any time.

## Measured

- **Sepolia waits (rules v3):** a step takes p50 17 s from tap to clue (one block is 12 s). Finishing, opening the record and the audit take about 30–45 s together. See [speed.md](docs/speed.md).
- **Gas:**

  | Transaction | Gas |
  |---|---|
  | startHunt | 1.09M |
  | play | 1.7–2.7M |
  | finish | 1.7–2.8M |
  | audit | 0.76–1.0M |

  At today's fees a hunt costs about 0.00003 test ETH, paid by the game's gas drip ([ADR 002](docs/adr/002-gasless-play.md)).
- **Getaway, on Sepolia:**
  - the link appears 1 s after "Seal", when the route was encrypted while the sender reviewed it;
  - a turn takes a median 13 s (Dec 1); on Dec 11 the browser measured 3.0 s to the receipt and 6.2 s more to the clue, and in a 24-turn A/B, asking for the clue 1.2 s after the receipt brought it in a median 4.7 s after the receipt, against 5.7 s when asked at once ([speed.md](docs/speed.md));
  - from the last turn to the reveal takes 20–35 s.

  Gas:

  | Transaction | Gas |
  |---|---|
  | seal | 5.04M |
  | play | 1.19–1.62M (3.14–3.45M on turn 8, which opens the record) |
  | finish | 0.37–2.1M |
  | audit | 0.68–1.05M |

  See [getaway-design.md](docs/getaway-design.md).
- **FHE cost:** a Solo Hunt transaction uses at most 13.6% of Sepolia's per-transaction HCU limit ([hcu-local.json](docs/results/hcu-local.json)). The heaviest Getaway transaction, the seal, uses 28.2% (5.64M HCU, printed by `test/GetawayArena.ts`).
- **Tests:** 13 for the rules and 47 for the contracts (22 for Solo Hunt, 25 for Getaway). They include:
  - parity between the Solidity and TypeScript rules over every case;
  - gas independence;
  - access control;
  - forged, replayed and out-of-turn proofs;
  - Getaway's seat claim, illegal routes and both deadlines.

## Playtests

- **Round 1** (the old prototype, 3 people on phones): everyone replayed unprompted ("it felt like solving a puzzle"). But nobody understood the start on their own, and the jump to a moving target felt too steep.
- **What changed because of it:**
  - the guided first hunt;
  - dots on the squares you can step to;
  - a warning on nets that cannot catch anything;
  - a gentler middle level, the Lookout.
- **Round 2**, on the live app, is next.

Every finding is in [playtest.md](docs/playtest.md).

## Known limitations

- **Confidentiality rests on Zama's threshold KMS.** If enough KMS nodes collude, they can read anything. We do not test this ([trust model](docs/trust-model.md)).
- **Randomness:** the draws are proven to be used correctly, but not proven to be unbiased. The examiner reports their frequencies across hunts.
- **Public by design:** the hunter's path, whether each step found it, and net results.
- **Speed:** every turn waits for a Sepolia block (about 12 s), and a hunt has up to 8 turns.
- **Translations:** the five non-English languages have not yet been reviewed by native speakers.
- **Getaway's sender knows the route.** They can work out every clue the hunter hears, and could simply tell them. That is fine for a game between friends; scoring across players would need more ([design](docs/getaway-design.md#what-getaway-is-and-what-it-claims)).
- **Not audited.** Testnet only.

## Run it

Requires Node 22 and pnpm 10.

```
make install
make test                          # rules + contracts on the FHEVM mock
make sim                           # skill vs luck
make examine                       # the independent examiners over every live hunt and chase
pnpm --filter @blackops/web dev    # the game at http://localhost:5178
```

Live hunts in development use the same gas drip as production. Its testnet key goes in `.secrets/drip.key` ([ADR 002](docs/adr/002-gasless-play.md)).

| Read | What |
|---|---|
| [docs/spec.md](docs/spec.md) | The rules, normatively. The examiner is built from this |
| [docs/getaway-spec.md](docs/getaway-spec.md), [docs/getaway-design.md](docs/getaway-design.md) | Getaway's rules (normative; its examiner is built from them) and its design, evidence and measurements |
| [docs/examiner.md](docs/examiner.md) | How to check any hunt yourself |
| [docs/trust-model.md](docs/trust-model.md) | What is hidden from whom, what you must trust, what we do not claim |
| [docs/verified-reveal.md](docs/verified-reveal.md) | The evidence chain behind the end-of-hunt reveal |
| [docs/architecture.md](docs/architecture.md) | The contract, how rule-following is proven, the leakage table |
| [docs/concept.md](docs/concept.md) | The game design and its balance |
| [docs/speed.md](docs/speed.md), [docs/playtest.md](docs/playtest.md) | Measurements and playtests |
| [docs/peek-challenge.md](docs/peek-challenge.md) | The planned public challenge: find the target from public data |
| [docs/adr/](docs/adr/) | Decisions: toolchain (001), guest key and gas drip (002) |

Repository layout:
- `apps/web`: the game and the gas drip;
- `contracts/evm`: HuntArena, GetawayArena, GlassArena and the plaintext rules;
- `packages/rules`: the TypeScript rules, belief model and simulator;
- `examiner`: the independent checkers, one per mode;
- `docs/results`: every measurement.

This project is not audited, endorsed or operated by Zama. Use at your own risk.
