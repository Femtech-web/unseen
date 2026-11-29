// Does "step on it and you find it" keep the game a skill game, and how long should a hunt be?
import { DISTRICT_ONE, LEVELS, deductionHunter, evaluatePolicy, randomHunter, type Level } from '@blackops/rules';

const pct = (x: number) => `${(100 * x).toFixed(1)}%`;
for (const base of [LEVELS.package, LEVELS.courier]) {
  for (const stepFinds of [false, true]) {
    for (const maxTurns of [6, 8]) {
      const level: Level = { ...base, stepFinds, maxTurns };
      const run = (p: Parameters<typeof evaluatePolicy>[1]) => evaluatePolicy(DISTRICT_ONE, p, 2000, 21, level);
      const smart = run(deductionHunter(0.5));
      console.log(
        `${base.name.padEnd(12)} stepFinds=${String(stepFinds).padEnd(5)} ${maxTurns} turns: deduction ${pct(
          smart.captureRate
        )} (avg ${smart.meanTurnsToCapture.toFixed(1)}), deaf ${pct(run(deductionHunter(0.5, false)).captureRate)}, random ${pct(
          run(randomHunter).captureRate
        )}`
      );
    }
  }
}
