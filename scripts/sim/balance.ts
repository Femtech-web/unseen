// Skill-vs-luck evidence: run hunter policies over many simulated hunts with the real rules and print
// capture rates. A game that rewards deduction must separate `deduction` (listens to its private scans) from `deaf` (same play, scans ignored) and `random`.
//   pnpm --filter @blackops/scripts sim --hunts 5000 --seed 1 --out ../docs/results/balance.json
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { DISTRICT_ONE, RULES, deductionHunter, evaluatePolicy, randomHunter } from '@blackops/rules';

const { values } = parseArgs({
  args: process.argv.slice(2).filter((a) => a !== '--'),
  options: {
    hunts: { type: 'string', default: '5000' },
    seed: { type: 'string', default: '1' },
    out: { type: 'string' },
  },
});
const hunts = Number(values.hunts);
const seed = Number(values.seed);

const policies = [randomHunter, deductionHunter(0.5, false), deductionHunter(0.35), deductionHunter(0.5), deductionHunter(0.65)];
const reports = policies.map((p) => evaluatePolicy(DISTRICT_ONE, p, hunts, seed));

console.log(`${DISTRICT_ONE.name}: ${hunts} hunts per policy, ${RULES.maxTurns} turns, seed ${seed}\n`);
console.log('policy               capture   turns-to-capture   nets/hunt   captures by turn');
for (const r of reports) {
  console.log(
    `${r.policy.padEnd(20)} ${(100 * r.captureRate).toFixed(1).padStart(6)}%   ${r.meanTurnsToCapture
      .toFixed(2)
      .padStart(16)}   ${r.catchAttemptsPerHunt.toFixed(2).padStart(9)}   ${r.capturesByTurn.join(' ')}`
  );
}

if (values.out) {
  const out = resolve(process.cwd(), values.out);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify({ map: DISTRICT_ONE.id, rules: RULES, hunts, seed, reports }, null, 2) + '\n');
  console.log(`\nwrote ${out}`);
}
