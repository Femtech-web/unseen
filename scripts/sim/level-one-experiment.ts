// Level 1 tuning: how many turns and nets make "find the still package" winnable but not automatic?
import { DISTRICT_ONE, LEVELS, deductionHunter, evaluatePolicy, randomHunter, type Level } from '@blackops/rules';

for (const [maxTurns, nets] of [
  [6, 2],
  [7, 3],
  [8, 3],
  [10, 3],
] as const) {
  const level: Level = { ...LEVELS.package, maxTurns, nets };
  const r = (p: Parameters<typeof evaluatePolicy>[1]) => evaluatePolicy(DISTRICT_ONE, p, 2000, 11, level);
  const smart = r(deductionHunter(0.5));
  const deaf = r(deductionHunter(0.5, false));
  const rand = r(randomHunter);
  console.log(
    `${maxTurns} turns, ${nets} nets: deduction ${(100 * smart.captureRate).toFixed(1)}% (avg ${smart.meanTurnsToCapture.toFixed(1)} turns), deaf ${(
      100 * deaf.captureRate
    ).toFixed(1)}%, random ${(100 * rand.captureRate).toFixed(1)}%`
  );
}
