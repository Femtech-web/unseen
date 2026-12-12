# Feasibility gates (before the full build)

**History, kept as written on 2026-11-30.** These gates decided whether to start the full build, and each stated its pass rule before its run. The statuses are as of that date; what has changed since is in the last column's notes, and current evidence is in the [README](../README.md).

| Gate | Question | Pass rule | Status |
|---|---|---|---|
| F1 Rules parity | Do the encrypted contract, plaintext Solidity and TS rules agree? | 0 mismatches | **PASS (rules v3).** All 8,464 cases of target, hunter and draw, plus scan bands, hits and each level's movement. 15 encrypted hunts (5 per level) checked against hidden state every turn, all audited consistent onchain |
| F2 Cost | Does a turn fit Sepolia's live HCU limits with headroom? | ≤ 50% of 20M total and 5M depth | **PASS locally**: ≤ 10.8% and ≤ 11.8%. *Rules v3 is at most 13.6% ([hcu-local.json](results/hcu-local.json)); Sepolia enforces the same limits, and every live hunt since has fitted* |
| F3 Leakage | Can public data locate the courier? | ACL, refusals, cost independence; statistical peeker no better than prior | **PARTIAL.** ACL, refusals and cost independence pass on the mock, and the first two now also on live Sepolia: [17 attack attempts, 0 through](results/sepolia-rejections-2026-11-29.json), and the [examiner's](examiner.md) ACL checks on every live hunt. Not done: a statistical analysis of Sepolia timing (*still open on 2026-12-12*) |
| F4 Skill | Does deduction beat luck? | Large gap between deduction, deaf and random play | **PASS (simulated, rules v2)**: 73.0% vs 35.2% vs 0.8% |
| F5 Speed | What does a player actually wait on Sepolia? | Over 5 hunts: scan wait p50 ≤ 20 s and p90 ≤ 30 s; a net including its proof p50 ≤ 40 s; audit end to end; 0 unrecovered failures | **PASS.** 12 complete hunts over 3 runs, every audit consistent onchain and offchain. Rules v2 arena: scan 12.5 s p50 / 19.6 s p90, net 21.4 s p50. Three RPC/relayer incidents, all recovered, with fixes recorded in [speed.md](speed.md) |
| F6 Fun | Do real people, including non-crypto players, enjoy it? | 6+ testers, 3+ outside crypto, using a plaintext prototype with Sepolia-measured delays. Understand turn 1 unaided: 5/6. Finish a hunt: 5/6. Start another unprompted: 4/6. First-hunt capture rate 30–70% | **FAILING ON COMPREHENSION (2026-11-23):** 3 outside testers on phones all played again unprompted, but none understood the start unaided and 0/2 won a first hunt. Fixes: interactive first hunt, net guard, gentler level 2. *On 2026-12-12 the fixes are built; round 2 with fresh players has a written protocol but has not run* ([playtest.md](playtest.md)) |

## If a gate fails

- **F5 too slow:** the redesign must be based on the measured numbers. Options:
  - plan-ahead input while the transaction confirms;
  - two moves per transaction;
  - session keys, so the player never sees a wallet prompt mid-hunt;
  - an asynchronous daily hunt.
- **F6 not fun:** tune the map, radii, turns and nets using the simulator. If it still fails, fall back to Tell, the runner-up concept.
- **F3 leak found:** fix it before anything else. A leak is the one result that invalidates the premise.

## Reproduce

```
make test          # rules + contracts (FHEVM mock): parity, confidentiality, adversarial, cost
make sim           # skill-vs-luck balance → docs/results/balance-district-1.json
make bench-sepolia # live latency (needs .secrets/sepolia-deployer.key funded) → docs/results/sepolia-latency-*.json
```
