# Unseen (working title; codename BLACKOPS)

**Something is hiding in the city. Follow your clues, hot or cold, and find it. Nobody can see where it is: not the players, not us, not the chain. When the hunt ends, the chain proves every clue was true.**

Built on the Zama Protocol (FHEVM) for Sepolia, for the Zama Developer Program Mainnet Season 5 Confidential Gaming bounty (due 2026-12-14, 23:59 AOE).

## Judges: start here

No wallet, no faucet, no sign-up. The site gives your browser a guest key, and a small gas drip pays its Sepolia fees.

| | Do | See | Time |
|---|---|---|---|
| **A** | Open the game and press **Play** | A four-tap guided hunt that teaches the whole game (practice, in your browser) | 1 min |
| **B** | Press **Hunt on Ethereum** | A live hunt: the target is a ciphertext on Sepolia, each clue is decrypted for you alone, and on levels 2 and 3 it moves under encrypted rules | 3–4 min |
| **C** | During a live hunt, press the **eye** | Try to read where it hides. Zama's network refuses, both in public and as a stranger | 1 min |
| **D** | Finish the hunt | The verified reveal: its real path, "every clue you heard was true", and the contract's onchain audit with a link to the transaction | 30 s |

Live game: deploying. Contracts: [`HuntArena`](https://sepolia.etherscan.io/address/0xdf6B3f81C81c6172d836050Ce8C39efb4681eD11) and its transparent twin [`GlassArena`](https://sepolia.etherscan.io/address/0x7b291a44B4E803DF01a3F0dC7E65e17ad61Ec4bf).

## What it demonstrates

One capability, done well: **a contract holds a secret nobody can read, still moves it, answers each player privately from it, and afterwards proves every answer and every move followed the rules.**

- **Compare it.** The same game on a public chain is beaten 25/25 by a bot that reads storage. A server would have to be trusted. See the [trust model](docs/trust-model.md).
- **Check it.** After every hunt, the target's real path is opened, KMS-signed and re-executed onchain and in your browser. See the [verified reveal](docs/verified-reveal.md).
- **Attack it.** Sealed hunts on Sepolia, clear rules, a chance baseline and an honest scope. See the [Peek challenge](docs/peek-challenge.md) (planned).

It does not prove Zama's privacy guarantees in general. Its assumptions and non-claims are listed in the [trust model](docs/trust-model.md#what-we-do-not-claim).

## The game in one breath

Three levels, the same 8 turns and 3 nets:
1. **The Package** stands still.
2. **The Lookout** runs when it hears you: a WARM or HOT clue means it just slipped one street away.
3. **The Courier** moves every turn and never steps next to you.

Each turn is one tap:
- **Step** onto a square and hear a private clue: hot, warm, cool or cold. Stepping onto its square finds it.
- Or throw a **net** over 5 squares.

The yellow squares show where it can still be, worked out from your own clues.

| Read | What |
|---|---|
| [docs/concept.md](docs/concept.md) | The game, the levels, and why it needs FHE |
| [docs/trust-model.md](docs/trust-model.md) | Public chain vs server vs ZK vs FHE; what is hidden from whom; what you must trust; what we do not claim |
| [docs/verified-reveal.md](docs/verified-reveal.md) | The end-of-hunt reveal and the evidence chain behind it |
| [docs/peek-challenge.md](docs/peek-challenge.md) | Find the target from public Sepolia data: rules, scoring, scope |
| [docs/architecture.md](docs/architecture.md) | The contract, how rule-following is proven, the leakage table |
| [docs/blackout-comparison.md](docs/blackout-comparison.md) | Prior art (zkTable's Blackout): what each design does, and where it is stronger |
| [docs/feasibility.md](docs/feasibility.md) | Gates, pass rules, status, reproduction |
| [docs/speed.md](docs/speed.md) | Measured Sepolia waits and where the seconds go |
| [docs/playtest.md](docs/playtest.md) | Playtest protocol and every finding so far |
| [docs/tools-roadmap.md](docs/tools-roadmap.md) | What comes after the core game |
| [docs/adr/](docs/adr/) | Decisions: toolchain (001), players never need Sepolia ETH (002) |
| [docs/results/](docs/results/) | Measured evidence |

## Layout

```
apps/web/             the game: guided hunt, practice and live engines, verified reveal, peek panel, gas drip (api/)
contracts/evm/        HuntArena (encrypted), GlassArena (transparent twin), HuntRules + Bitboard (plaintext rules)
packages/rules/       the rules in TypeScript, the exact belief model, bots, simulator, transcript verifier
scripts/              key generation, balance simulation
docs/                 concept, trust model, architecture, feasibility, ADRs, results
third_party/          read-only upstream clones (git-ignored)
```

## Run

Requires Node 22 and pnpm 10.

```
make install
make test                          # rules + contracts on the FHEVM mock
make sim                           # skill vs luck
pnpm --filter @blackops/web dev    # the game at http://localhost:5178
```

Live hunts in development use the same gas drip as production, with its testnet key in `.secrets/drip.key`. To create and fund one:

```
node scripts/keys/gen-key.mjs .secrets/drip.key
cd contracts/evm && TO=<address> ETH=0.02 npx hardhat run scripts/fund.ts --network sepolia
```

Without it, the game asks you to send a little Sepolia ETH to the guest address.

**Live on Sepolia (rules v3):**
- `HuntArena` [`0xdf6B3f81C81c6172d836050Ce8C39efb4681eD11`](https://sepolia.etherscan.io/address/0xdf6B3f81C81c6172d836050Ce8C39efb4681eD11)
- `GlassArena` [`0x7b291a44B4E803DF01a3F0dC7E65e17ad61Ec4bf`](https://sepolia.etherscan.io/address/0x7b291a44B4E803DF01a3F0dC7E65e17ad61Ec4bf)

Earlier arenas, kept for the latency records: v2 `0x90C44e00f8C43A581bd121c8002459ce1570F24A`, v1 `0x2894B89d45dD73C53B65EED58D47247F6A5d56EB`.

This project is not audited, endorsed or operated by Zama. Use at your own risk.
