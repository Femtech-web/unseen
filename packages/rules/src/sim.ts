import { Belief } from './belief.js';
import type { HunterPolicy, Rng } from './bots.js';
import { seededRng } from './bots.js';
import { SPAWN_COUNT, type DistrictMap } from './map.js';
import { LEVELS, RULES, playTurn, startHunt, type Band, type Level, type TurnRecord } from './rules.js';

export interface HuntOutcome {
  readonly captured: boolean;
  readonly turns: number;
  readonly spawnIndex: number;
  readonly records: readonly TurnRecord[];
}

export function simulateHunt(map: DistrictMap, policy: HunterPolicy, rng: Rng, level: Level = LEVELS.courier): HuntOutcome {
  const spawnIndex = Math.floor(rng() * SPAWN_COUNT);
  let state = startHunt(map, spawnIndex, level);
  const belief = Belief.initial(map);
  const records: TurnRecord[] = [];
  while (state.status === 'active') {
    const { dest, action } = policy.decide(state, belief, rng);
    const draw = Math.floor(rng() * RULES.drawBound);
    const next = playTurn(state, dest, action, draw);
    records.push(next.record);
    if (action === 'scan') {
      if (policy.listens) belief.observeScan(dest, next.record.result as Band);
      if (level.stepFinds && next.state.status !== 'captured') belief.observeStepMiss(dest);
    } else if (next.record.result === 0) {
      belief.observeCatchMiss(dest);
    }
    if (next.state.status === 'active' && level.moving) belief.advance(map, dest);
    state = next.state;
  }
  return { captured: state.status === 'captured', turns: state.turn, spawnIndex, records };
}

export interface PolicyReport {
  readonly policy: string;
  readonly hunts: number;
  readonly captureRate: number;
  readonly meanTurnsToCapture: number;
  /** captures[t] = hunts captured on turn t + 1 */
  readonly capturesByTurn: readonly number[];
  readonly catchAttemptsPerHunt: number;
}

export function evaluatePolicy(
  map: DistrictMap,
  policy: HunterPolicy,
  hunts: number,
  seed: number,
  level: Level = LEVELS.courier,
): PolicyReport {
  const rng = seededRng(seed);
  const capturesByTurn = new Array<number>(level.maxTurns).fill(0);
  let captured = 0;
  let turnSum = 0;
  let catches = 0;
  for (let i = 0; i < hunts; i++) {
    const outcome = simulateHunt(map, policy, rng, level);
    catches += outcome.records.filter((r) => r.action === 'catch').length;
    if (!outcome.captured) continue;
    captured++;
    turnSum += outcome.turns;
    capturesByTurn[outcome.turns - 1]!++;
  }
  return {
    policy: policy.name,
    hunts,
    captureRate: captured / hunts,
    meanTurnsToCapture: captured ? turnSum / captured : NaN,
    capturesByTurn,
    catchAttemptsPerHunt: catches / hunts,
  };
}
