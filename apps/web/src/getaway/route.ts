import { CELLS, DIRS, DISTRICT_ONE, RULES, bit, has, netMask, scanBand, step, type Action, type Band, type Cell, type Mask } from '@blackops/rules';

/** A getaway: where the hider starts (a hideout) and where they are on each of the hunter's turns. */
export const STEPS = RULES.maxTurns;
export const map = DISTRICT_ONE;
export const HIDEOUTS: Mask = map.spawns.reduce((m, c) => m | bit(c), 0n);

export const neighbours = (c: Cell): Cell[] => DIRS.map((d) => step(c, d, map.walk)).filter((n): n is Cell => n !== null);

/** Where the hider may be on the next turn: the same square, or one street over. */
export const nextSquares = (c: Cell): Mask => neighbours(c).reduce((m, n) => m | bit(n), bit(c));

export function isLegalRoute(route: readonly Cell[]): boolean {
  if (route.length !== STEPS || !has(HIDEOUTS, route[0]!)) return false;
  return route.every((c, k) => k === 0 || has(nextSquares(route[k - 1]!), c));
}

export interface Move {
  readonly dest: Cell;
  readonly action: Action;
}

export interface TurnResult extends Move {
  readonly turn: number;
  readonly target: Cell;
  readonly band: Band | null;
  readonly hit: boolean;
}

export function playTurn(route: readonly Cell[], turn: number, move: Move): TurnResult {
  const target = route[turn]!;
  const hit = move.action === 'scan' ? target === move.dest : has(netMask(move.dest), target);
  return { ...move, turn: turn + 1, target, band: move.action === 'scan' ? scanBand(target, move.dest) : null, hit };
}

/** The chase as it really happened, from the opened route and the hunter's public moves. */
export const replay = (route: readonly Cell[], moves: readonly Move[]): TurnResult[] => moves.map((m, t) => playTurn(route, t, m));

/** The turns the hider is on each square of the route (several where it waits). */
export function routeTurns(route: readonly Cell[]): Map<Cell, number[]> {
  const at = new Map<Cell, number[]>();
  route.forEach((c, k) => at.set(c, [...(at.get(c) ?? []), k + 1]));
  return at;
}

/** Turns as a short label: 2·3 for two, 1–8 for a longer wait. */
export function turnsLabel(turns: readonly number[]): string {
  const runs: number[][] = [];
  for (const t of turns) {
    const run = runs.at(-1);
    if (run && run.at(-1) === t - 1) run.push(t);
    else runs.push([t]);
  }
  return runs.map((r) => (r.length > 2 ? `${r[0]}–${r.at(-1)}` : r.join('·'))).join('·');
}

/**
 * What a turn's distance alone does not explain. A hunter on a route square the hider had already left, or only
 * reached later, missed all the same; a net can catch the hider from the square beside its own.
 */
export type TurnNote = { kind: 'left' | 'ahead'; square: string } | { kind: 'netNext' } | null;

export function turnNote(route: readonly Cell[], r: TurnResult): TurnNote {
  if (r.hit) return r.action === 'catch' && r.dest !== r.target ? { kind: 'netNext' } : null;
  const turns = routeTurns(route).get(r.dest);
  if (!turns) return null;
  return { kind: turns.some((k) => k < r.turn) ? 'left' : 'ahead', square: turnsLabel(turns) };
}

/**
 * This browser's own check of an opened record against the rules: the route is legal exactly when the record
 * says so, and every result and hit is what the rules give for the hunter's public moves.
 */
export function recordConsistent(record: { route: readonly Cell[]; legal: boolean; results: readonly number[]; hits: readonly boolean[] }, moves: readonly Move[]): boolean {
  if (isLegalRoute(record.route) !== record.legal || record.results.length !== moves.length) return false;
  return replay(record.route, moves).every((r, t) => record.results[t] === (r.band ?? Number(r.hit)) && record.hits[t] === r.hit);
}

/**
 * Where the hider can still be, as the hunter sees it: a hideout at the start, then any square one street on
 * per turn, minus everything the clues and misses rule out. Uniform weights; only the support is shown.
 */
export class Possible {
  private p = new Float64Array(CELLS);

  constructor() {
    for (const c of map.spawns) this.p[c] = 1;
  }

  cells(): Set<Cell> {
    const out = new Set<Cell>();
    for (let c = 0; c < CELLS; c++) if (this.p[c]! > 0) out.add(c);
    return out;
  }

  observe(r: Move & { band: Band | null; hit: boolean }): void {
    if (r.hit) return;
    for (let c = 0; c < CELLS; c++) {
      if (r.action === 'scan' && (c === r.dest || scanBand(c, r.dest) !== r.band)) this.p[c] = 0;
      if (r.action === 'catch' && has(netMask(r.dest), c)) this.p[c] = 0;
    }
  }

  /** The hider's next planned square: stay, or one street over. */
  advance(): void {
    const next = new Float64Array(CELLS);
    for (let c = 0; c < CELLS; c++) {
      if (this.p[c] === 0) continue;
      for (const n of [c, ...neighbours(c)]) next[n] = 1;
    }
    this.p = next;
  }
}

export function possibleAfter(turns: readonly (Move & { band: Band | null; hit: boolean })[]): Set<Cell> {
  const p = new Possible();
  for (const r of turns) {
    p.observe(r);
    if (!r.hit) p.advance();
  }
  return p.cells();
}
