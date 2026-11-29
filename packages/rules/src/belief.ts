import { CELLS, has, type Cell, type Mask } from './board.js';
import type { DistrictMap } from './map.js';
import { BAND_COUNT, RULES, moveTarget, netMask, runs, scanBand, type Band, type Level } from './rules.js';

/**
 * Exact posterior over the target's cell for one hunter: the policy is public, the draws are uniform,
 * so the only private inputs are the hunter's own scan bands and catch misses.
 */
export class Belief {
  private constructor(private readonly p: Float64Array) {}

  static initial(map: DistrictMap): Belief {
    const p = new Float64Array(CELLS);
    for (const s of map.spawns) p[s]! += 1 / map.spawns.length;
    return new Belief(p);
  }

  clone(): Belief {
    return new Belief(this.p.slice());
  }

  prob(c: Cell): number {
    return this.p[c]!;
  }

  massIn(m: Mask): number {
    let s = 0;
    for (let c = 0; c < CELLS; c++) if (has(m, c)) s += this.p[c]!;
    return s;
  }

  support(): Cell[] {
    const out: Cell[] = [];
    for (let c = 0; c < CELLS; c++) if (this.p[c]! > 1e-12) out.push(c);
    return out;
  }

  entropy(): number {
    let h = 0;
    for (const v of this.p) if (v > 0) h -= v * Math.log2(v);
    return h;
  }

  /** Probability mass per scan band if the hunter scanned from `hunter` now. */
  bandMasses(hunter: Cell): number[] {
    const m = new Array<number>(BAND_COUNT).fill(0);
    for (let c = 0; c < CELLS; c++) if (this.p[c]! > 0) m[scanBand(c, hunter)]! += this.p[c]!;
    return m;
  }

  observeScan(hunter: Cell, band: Band): void {
    for (let c = 0; c < CELLS; c++) if (scanBand(c, hunter) !== band) this.p[c] = 0;
    this.normalize();
  }

  /** Under stepFinds, a scan that did not find it also rules out the square the hunter stepped on. */
  observeStepMiss(hunter: Cell): void {
    this.p[hunter] = 0;
    this.normalize();
  }

  observeCatchMiss(hunter: Cell): void {
    const net = netMask(hunter);
    for (let c = 0; c < CELLS; c++) if (has(net, c)) this.p[c] = 0;
    this.normalize();
  }

  /** The target's move after the hunter acted from `hunter` and missed. */
  advance(map: DistrictMap, hunter: Cell, level: Level): void {
    if (level.movement === 'never') return;
    const next = new Float64Array(CELLS);
    for (let c = 0; c < CELLS; c++) {
      const v = this.p[c]!;
      if (v === 0) continue;
      if (!runs(level, c, hunter)) next[c]! += v;
      else for (let draw = 0; draw < RULES.drawBound; draw++) next[moveTarget(map, c, hunter, draw)]! += v / RULES.drawBound;
    }
    this.p.set(next);
  }

  private normalize(): void {
    let s = 0;
    for (const v of this.p) s += v;
    if (s <= 0) throw new Error('observation is inconsistent with every possible target cell');
    for (let c = 0; c < CELLS; c++) this.p[c]! /= s;
  }
}
