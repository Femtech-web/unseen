# Unseen

**Something is hiding in the city. Follow your clues, hot or cold, and find it in 8 steps. Nobody can see where it is during the hunt: not you, not us, not the chain. When it ends, anyone can check that every clue was true.**

Built on the Zama Protocol (FHEVM) for Sepolia, for the Zama Developer Program Mainnet Season 5 Confidential Gaming bounty.

**Play:** [unseen-seven-azure.vercel.app](https://unseen-seven-azure.vercel.app). No wallet, no faucet, no sign-up.

**Contracts:** [`HuntArena`](https://sepolia.etherscan.io/address/0xdf6B3f81C81c6172d836050Ce8C39efb4681eD11) (the game) and [`GlassArena`](https://sepolia.etherscan.io/address/0x7b291a44B4E803DF01a3F0dC7E65e17ad61Ec4bf) (the same game without encryption, for comparison).

**Video (3 min):** coming.

## Judges: 3 minutes

| | Do | See |
|---|---|---|
| 1 | Open the game, press **Play** | A guided first hunt that teaches the game in four taps. It is practice, played in your browser |
| 2 | Press **Hunt on Ethereum** | A live hunt on Sepolia, paid for by a free guest pass. Your clue (hot, warm, cool, cold) is decrypted for you alone. On levels 2 and 3 the target moves under encrypted rules |
| 3 | Press the **eye** during a live hunt | Try to read where it hides. Zama's network refuses, both in public and to a stranger's key |
| 4 | Finish the hunt | The reveal: its real path told turn by turn, "every clue you heard was true", and the contract's onchain audit, with a link |

## Judges: 30 minutes, to challenge it

| Claim | Check it yourself |
|---|---|
| Every finished hunt followed the rules | `node examiner/examine.mjs --all`: an [independent examiner](docs/examiner.md) written from the [spec](docs/spec.md), using public Sepolia data only. It shares no code with the contracts or the app. On 2026-11-30: 11 hunts, 0 failed checks (7 replayed from their signed records, 4 live hunts confidentiality-checked) |
| The examiner would catch a forged record | `node examiner/examine.mjs --self-test 6`. On 2026-11-30: 88 single-value forgeries across 4 hunts, 0 missed |
| Nobody can read the target mid-hunt | The examiner's ACL checks on live hunts, the peek panel in the game, and the [recorded refusals](docs/results/sepolia-rejections-2026-11-29.json) |
| Cheating moves are rejected onchain | [17 real attack attempts](docs/results/sepolia-rejections-2026-11-29.json), 0 got through: 14 reverted onchain with the contract's reason, and 3 decryptions refused by Zama's relayer. Rerun with `make attack-sepolia` |
| It breaks if made public | `GlassArena` has the same rules in plaintext. A bot that reads its storage catches the target 25 times out of 25 |
| Hidden state does not change gas | `make test`: identical execution gas and FHE cost for identical public moves, on all 3 levels |
| Skill beats luck | `make sim`: careful play wins 100 / 89 / 73% by level; play that ignores the clues 38 / 34 / 37%; random play 1–2% |

## Why it needs FHE

Ask one question of each design: during the hunt, who can see the target?

| Built as | Who can see it | Can anyone check the hunt afterwards? |
|---|---|---|
| A public smart contract | Everyone. Our `GlassArena` is beaten 25/25 by reading its storage | Yes, but there is nothing left to hunt |
| A game server | The operator | Only if it committed to its random seed first. Nobody can check that it never looked |
| **Unseen (FHE)** | **No single party.** Only the contract can compute with it, and Zama's threshold KMS opens it only when the hunt ends | **Yes.** The record is KMS-signed, re-run onchain, and re-checked by an independent examiner |

A server can hide a moving target too. What it cannot offer is a hidden state that nobody, including the people who run it, can read, and that anyone can verify afterwards. That is the one thing this game demonstrates. Assumptions and non-claims are in the [trust model](docs/trust-model.md).

## What makes it different

- **The secret moves, and reacts.**
  - On level 2, the Lookout works out from the encrypted distance whether it heard you, and slips away if it did.
  - On level 3 it moves every turn. Its movement is randomised and avoids you; it is not an AI.
- **Every clue is private, and every clue is checked.** Your clue is decrypted for you alone. When the hunt ends, the whole record (spawn, every random draw, every clue, every position) is opened, checked against Zama's signatures, and re-run onchain.
- **Built for people who do not use crypto:**
  - a guided first hunt;
  - one tap per turn;
  - yellow squares showing where it can still be;
  - a free guest pass instead of a wallet;
  - a reveal that tells the story of the chase.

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
- **FHE cost:** at most 13.6% of Sepolia's per-transaction HCU limit ([hcu-local.json](docs/results/hcu-local.json)).
- **Tests:** 13 for the rules and 22 for the contracts. They include:
  - parity between the Solidity and TypeScript rules over every case;
  - gas independence;
  - access control;
  - forged, replayed and out-of-turn proofs.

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
- **Not audited.** Testnet only.

## Run it

Requires Node 22 and pnpm 10.

```
make install
make test                          # rules + contracts on the FHEVM mock
make sim                           # skill vs luck
make examine                       # the independent examiner over every live hunt
pnpm --filter @blackops/web dev    # the game at http://localhost:5178
```

Live hunts in development use the same gas drip as production. Its testnet key goes in `.secrets/drip.key` ([ADR 002](docs/adr/002-gasless-play.md)).

| Read | What |
|---|---|
| [docs/spec.md](docs/spec.md) | The rules, normatively. The examiner is built from this |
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
- `contracts/evm`: HuntArena, GlassArena and the plaintext rules;
- `packages/rules`: the TypeScript rules, belief model and simulator;
- `examiner`: the independent checker;
- `docs/results`: every measurement.

This project is not audited, endorsed or operated by Zama. Use at your own risk.
