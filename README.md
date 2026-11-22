# BLACKOPS (codename)

Hunt a target nobody can see — not the players, not the developers, not the chain — and prove afterwards that it never cheated. Built on the Zama Protocol (FHEVM) for Sepolia, for the Zama Developer Program Mainnet Season 5 Confidential Gaming bounty (due 2026-12-14, 23:59 AOE).

**Status: feasibility spike.** The full build starts only after the gates in [docs/feasibility.md](docs/feasibility.md) pass.

| Read | What |
|---|---|
| [docs/concept.md](docs/concept.md) | The game: one map, Move / Scan / Net, and why it needs FHE |
| [docs/blackout-comparison.md](docs/blackout-comparison.md) | Prior art (zkTable's Blackout): what each design does and where it is stronger |
| [docs/architecture.md](docs/architecture.md) | Minimum Sepolia architecture, how rule-following is proven, the leakage table |
| [docs/feasibility.md](docs/feasibility.md) | Gates, pass rules, status, reproduction |
| [docs/speed.md](docs/speed.md) | Live Sepolia waits, where the seconds go, the plan to remove them |
| [docs/tools-roadmap.md](docs/tools-roadmap.md) | Tools that come later (Share, Flare, Trap, Bounty, …) and the districts that introduce them |
| [docs/playtest.md](docs/playtest.md) | How to run human and AI playtests on the prototype |
| [docs/adr/](docs/adr/) | Decisions: toolchain (001), players never need Sepolia ETH (002) |
| [docs/results/](docs/results/) | Measured evidence |

## Layout

```
apps/prototype/       plaintext playtest build: same rules, Sepolia-shaped waits, playtest export, AI-tester API
contracts/evm/        HuntArena (encrypted), GlassArena (transparent baseline), HuntRules + Bitboard (plaintext rules)
packages/rules/       the rules in TypeScript, the exact belief model, bots, simulator
scripts/              key generation, balance simulation
docs/                 concept, comparison, architecture, feasibility, ADRs, results
third_party/          read-only upstream clones (git-ignored)
```

## Run

Requires Node 22 and pnpm 10.

```
make install
make test      # rules + contracts on the FHEVM mock
make sim       # skill vs luck
pnpm --filter @blackops/prototype dev   # playtest prototype at http://localhost:5178
```

Live on Sepolia (rules v2): `HuntArena` [`0x90C44e00f8C43A581bd121c8002459ce1570F24A`](https://sepolia.etherscan.io/address/0x90C44e00f8C43A581bd121c8002459ce1570F24A), `GlassArena` [`0x89a42439d0064171D3C5b8498bAc9fa10eEA8CFe`](https://sepolia.etherscan.io/address/0x89a42439d0064171D3C5b8498bAc9fa10eEA8CFe). The v1 arena used for the latency runs is `0x2894B89d45dD73C53B65EED58D47247F6A5d56EB`.

This project is not audited, endorsed or operated by Zama. Use at your own risk.
