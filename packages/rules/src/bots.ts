import { cells, type Cell } from './board.js';
import { Belief } from './belief.js';
import { streetDistance } from './map.js';
import { BAND_COUNT, legalDestinations, netMask, scanBand, type Action, type HunterView } from './rules.js';

export type Rng = () => number;

/** mulberry32: small, seedable, good enough for simulations (never for game randomness). */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Decision {
  readonly dest: Cell;
  readonly action: Action;
}

/** A hunter policy sees only what a real player sees: public state plus its own belief. */
export interface HunterPolicy {
  readonly name: string;
  /** false: scan bands are not fed into the belief (the ablation that measures what scans are worth). */
  readonly listens: boolean;
  decide(view: HunterView, belief: Belief, rng: Rng): Decision;
}

const pick = <T>(xs: readonly T[], rng: Rng): T => xs[Math.floor(rng() * xs.length)]!;

export const randomHunter: HunterPolicy = {
  name: 'random',
  listens: false,
  decide(state, _belief, rng) {
    const action = state.netsLeft > 0 && rng() < 0.3 ? 'catch' : 'scan';
    return { dest: pick(cells(legalDestinations(state.map, state.hunter)), rng), action };
  },
};

/**
 * Throws a net when enough probability fits under it (or nets would otherwise go unused);
 * otherwise scans from wherever the answer teaches the most.
 */
export function deductionHunter(catchThreshold = 0.5, listens = true): HunterPolicy {
  return {
    name: `${listens ? 'deduction' : 'deaf'}@${catchThreshold}`,
    listens,
    decide(state, belief) {
      const net = bestNet(state, belief);
      const turnsLeft = state.level.maxTurns - state.turn;
      const mustUseNets = state.netsLeft > 0 && state.netsLeft >= turnsLeft;
      if (state.netsLeft > 0 && (net.mass >= catchThreshold || mustUseNets)) return { dest: net.dest, action: 'catch' };
      return { dest: bestScan(state, belief), action: 'scan' };
    },
  };
}

function bestNet(state: HunterView, belief: Belief): { dest: Cell; mass: number } {
  let best = { dest: state.hunter, mass: -1 };
  for (const dest of cells(legalDestinations(state.map, state.hunter))) {
    const mass = belief.massIn(netMask(dest));
    if (mass > best.mass) best = { dest, mass };
  }
  return best;
}

function bestScan(state: HunterView, belief: Belief): Cell {
  let best = { dest: state.hunter, score: Infinity };
  const support = belief.support();
  for (const dest of cells(legalDestinations(state.map, state.hunter))) {
    // Expected remaining entropy after hearing the band, with a pull toward the mass along the streets
    // (straight-line distance strands the hunter behind walls once the target is pinned down).
    const masses = belief.bandMasses(dest);
    let expected = 0;
    for (let band = 0; band < BAND_COUNT; band++) {
      const m = masses[band]!;
      if (m <= 0) continue;
      let h = 0;
      for (const c of support) {
        if (scanBand(c, dest) !== band) continue;
        const q = belief.prob(c) / m;
        h -= q * Math.log2(q);
      }
      expected += m * h;
    }
    let distance = 0;
    for (const c of support) distance += belief.prob(c) * streetDistance(state.map, dest, c);
    // Under stepFinds, stepping onto a likely square is itself a catch attempt.
    const score = expected + 0.05 * distance - (state.level.stepFinds ? 4 * belief.prob(dest) : 0);
    if (score < best.score) best = { dest, score };
  }
  return best.dest;
}
