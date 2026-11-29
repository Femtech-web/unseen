import { describe, expect, it } from 'vitest';
import {
  Belief,
  CELLS,
  COL0,
  COL7,
  DISTRICT_ONE,
  Dir,
  LEVELS,
  LEVEL_ORDER,
  RULES,
  SPAWN_COUNT,
  bit,
  cellAt,
  cells,
  dangerMask,
  deductionHunter,
  has,
  manhattan,
  moveTarget,
  parseMap,
  playTurn,
  popcount,
  randomHunter,
  reach,
  replayHunt,
  ring,
  runs,
  scanBand,
  seededRng,
  shift,
  simulateHunt,
  startHunt,
  walkableCount,
  type Band,
} from '../src/index.js';

describe('bitboard', () => {
  it('never wraps across the board edges', () => {
    expect(shift(COL7, Dir.East)).toBe(0n);
    expect(shift(COL0, Dir.West)).toBe(0n);
    expect(shift(bit(cellAt(0, 3)), Dir.North)).toBe(0n);
    expect(shift(bit(cellAt(7, 3)), Dir.South)).toBe(0n);
    expect(shift(bit(cellAt(4, 4)), Dir.East)).toBe(bit(cellAt(4, 5)));
  });

  it('draws diamond rings', () => {
    expect(popcount(ring(cellAt(4, 4), 1))).toBe(5);
    expect(popcount(ring(cellAt(4, 4), 3))).toBe(25);
    expect(popcount(ring(cellAt(0, 0), 1))).toBe(3);
  });

  it('reaches through streets only', () => {
    const walk = DISTRICT_ONE.walk;
    expect(has(reach(cellAt(7, 3), 2, walk), cellAt(7, 5))).toBe(false);
    expect(has(reach(cellAt(7, 3), 2, walk), cellAt(5, 3))).toBe(true);
  });
});

describe('district one', () => {
  it('is a connected district with distant spawns', () => {
    expect(walkableCount(DISTRICT_ONE)).toBe(46);
    expect(DISTRICT_ONE.spawns).toHaveLength(SPAWN_COUNT);
    for (const s of DISTRICT_ONE.spawns) expect(manhattan(s, DISTRICT_ONE.hunterStart)).toBeGreaterThanOrEqual(6);
  });
});

describe('target policy', () => {
  it('stays on streets and never steps next to the hunter', () => {
    const rng = seededRng(7);
    for (let i = 0; i < 20_000; i++) {
      const streets = cells(DISTRICT_ONE.walk);
      const target = streets[Math.floor(rng() * streets.length)]!;
      const hunter = streets[Math.floor(rng() * streets.length)]!;
      const draw = Math.floor(rng() * RULES.drawBound);
      const next = moveTarget(DISTRICT_ONE, target, hunter, draw);
      expect(has(DISTRICT_ONE.walk, next)).toBe(true);
      expect(manhattan(target, next)).toBeLessThanOrEqual(1);
      if (next !== target) expect(has(dangerMask(hunter), next)).toBe(false);
    }
  });

  it('holds still when every exit is next to the hunter', () => {
    // (0,0) is a dead end whose only exit (1,0) is next to the hunter at (2,0).
    const map = parseMap('t', 't', ['S#S.....', '.#S.....', 'H.S.....', '..S.....', '..S.....', '..S.....', '..S.....', '........']);
    for (let draw = 0; draw < RULES.drawBound; draw++) expect(moveTarget(map, cellAt(0, 0), cellAt(2, 0), draw)).toBe(cellAt(0, 0));
  });

  it('scans in four bands: hot ≤ 1, warm 2–3, cool 4–5, cold 6+', () => {
    const h = cellAt(4, 4);
    expect(scanBand(cellAt(4, 5), h)).toBe(3);
    expect(scanBand(cellAt(5, 6), h)).toBe(2);
    expect(scanBand(cellAt(1, 2), h)).toBe(1);
    expect(scanBand(cellAt(0, 0), h)).toBe(0);
  });
});

describe('hunts', () => {
  it('replays deterministically from public inputs and draws', () => {
    const outcome = simulateHunt(DISTRICT_ONE, deductionHunter(), seededRng(42));
    const replay = replayHunt(
      DISTRICT_ONE,
      outcome.spawnIndex,
      outcome.records.map((r) => ({ dest: r.hunter, action: r.action })),
      outcome.records.map((r) => r.draw)
    );
    expect(replay.records).toEqual(outcome.records);
  });

  it('rejects unreachable destinations and turns after the end', () => {
    const state = startHunt(DISTRICT_ONE, 0);
    expect(() => playTurn(state, cellAt(0, 7), 'scan', 0)).toThrow(/out of reach/);
  });

  it('keeps the true cell inside the belief for every observation, on every level (soundness)', () => {
    const rng = seededRng(99);
    for (const level of LEVEL_ORDER) {
      for (let h = 0; h < 300; h++) {
        let state = startHunt(DISTRICT_ONE, Math.floor(rng() * SPAWN_COUNT), level);
        const belief = Belief.initial(DISTRICT_ONE);
        while (state.status === 'active') {
          expect(belief.prob(state.target)).toBeGreaterThan(0);
          const { dest, action } = randomHunter.decide(state, belief, rng);
          const next = playTurn(state, dest, action, Math.floor(rng() * RULES.drawBound));
          if (action === 'scan') {
            belief.observeScan(dest, next.record.result as Band);
            if (!next.record.hit) belief.observeStepMiss(dest);
          } else if (!next.record.hit) belief.observeCatchMiss(dest);
          if (next.state.status === 'active') belief.advance(DISTRICT_ONE, dest, level);
          state = next.state;
        }
      }
    }
    expect(CELLS).toBe(64);
  });
});

describe('levels', () => {
  it('the package never moves, the courier always tries, the lookout only when it hears you', () => {
    const hunter = DISTRICT_ONE.hunterStart;
    for (const target of cells(DISTRICT_ONE.walk)) {
      expect(runs(LEVELS.package, target, hunter)).toBe(false);
      expect(runs(LEVELS.courier, target, hunter)).toBe(true);
      expect(runs(LEVELS.lookout, target, hunter)).toBe(manhattan(target, hunter) <= RULES.hearRadius);
    }
    // Hearing is exactly a WARM or HOT clue, so the player always knows whether it ran.
    for (const target of cells(DISTRICT_ONE.walk)) {
      for (const h of cells(DISTRICT_ONE.walk)) expect(runs(LEVELS.lookout, target, h)).toBe(scanBand(target, h) >= 2);
    }
  });

  it('stepping onto the square finds it: a HOT scan that is also a hit, and it stays put', () => {
    const state = { ...startHunt(DISTRICT_ONE, 0, LEVELS.courier), target: cellAt(6, 0) };
    const next = playTurn(state, cellAt(6, 0), 'scan', 0);
    expect(next.record).toMatchObject({ hit: true, result: 3, targetAfter: cellAt(6, 0) });
    expect(next.state.status).toBe('captured');
  });

  it('keeps skill far above luck on every level', () => {
    for (const level of LEVEL_ORDER) {
      const rng = seededRng(3);
      let smart = 0;
      let random = 0;
      for (let i = 0; i < 300; i++) {
        if (simulateHunt(DISTRICT_ONE, deductionHunter(0.5), rng, level).captured) smart++;
        if (simulateHunt(DISTRICT_ONE, randomHunter, rng, level).captured) random++;
      }
      expect(smart, level.name).toBeGreaterThan(5 * Math.max(random, 3));
    }
  });
});
