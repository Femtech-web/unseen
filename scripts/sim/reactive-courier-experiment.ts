// The level ladder. Testers found "still" → "moves every turn" too steep; the Lookout, which runs only when
// it hears you (WARM or HOT), sits between them while keeping skill far above luck.
import { DISTRICT_ONE, LEVEL_ORDER, deductionHunter, evaluatePolicy, randomHunter } from '@blackops/rules';

const pct = (x: number) => `${(100 * x).toFixed(1)}%`;
for (const level of LEVEL_ORDER) {
  const run = (p: Parameters<typeof evaluatePolicy>[1]) => evaluatePolicy(DISTRICT_ONE, p, 2000, 21, level);
  const smart = run(deductionHunter(0.5));
  console.log(
    `${level.name.padEnd(12)} (${level.movement.padEnd(8)}) deduction ${pct(smart.captureRate)} (avg turn ${smart.meanTurnsToCapture.toFixed(
      1
    )}) · deaf ${pct(run(deductionHunter(0.5, false)).captureRate)} · random ${pct(run(randomHunter).captureRate)}`
  );
}
