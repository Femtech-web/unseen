import {
  CELLS,
  DIRS,
  DISTRICT_ONE,
  RULES,
  bit,
  has,
  legalDestinations,
  netMask,
  scanBand,
  step,
  type Action,
  type Band,
  type Cell,
  type Mask,
} from '@blackops/rules';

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

export function replay(route: readonly Cell[], moves: readonly Move[]): TurnResult[] {
  const out: TurnResult[] = [];
  let at = map.hunterStart;
  let nets = 0;
  for (const move of moves) {
    if (move.action === 'catch' && ++nets > RULES.nets) break;
    if (out.at(-1)?.hit || out.length === STEPS || !has(legalDestinations(map, at), move.dest)) break;
    out.push(playTurn(route, out.length, move));
    at = move.dest;
  }
  return out;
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

  observe(r: TurnResult): void {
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

// ── the link ──
// Prototype only: the route travels in the link's #fragment (never sent to a server), readable by anyone who
// decodes it. In the real game it is sealed on Ethereum and nobody can read it until the chase ends.

export interface Challenge {
  readonly hider: string;
  readonly route: readonly Cell[];
  readonly hunter?: string | undefined;
  readonly moves?: readonly Move[] | undefined;
}

const toBase64Url = (s: string) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromBase64Url = (s: string) => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))));

export function encodeChallenge(c: Challenge): string {
  const moves = c.moves?.map((m) => `${m.dest}${m.action === 'catch' ? 'n' : 's'}`).join('.');
  return toBase64Url(JSON.stringify({ v: 1, f: c.hider.slice(0, 24), r: c.route.join('.'), h: c.hunter?.slice(0, 24), m: moves }));
}

export function decodeChallenge(raw: string): Challenge | null {
  try {
    const o = JSON.parse(fromBase64Url(raw)) as { v: number; f: string; r: string; h?: string; m?: string };
    const route = o.r.split('.').map(Number);
    if (o.v !== 1 || !isLegalRoute(route)) return null;
    const moves = o.m ? o.m.split('.').map((t) => ({ dest: Number(t.slice(0, -1)), action: (t.endsWith('n') ? 'catch' : 'scan') as Action })) : undefined;
    return { hider: o.f || 'A friend', route, hunter: o.h, moves };
  } catch {
    return null;
  }
}

export const linkFor = (c: Challenge): string => `${location.origin}${location.pathname}#c=${encodeChallenge(c)}`;

export function challengeFromLocation(): Challenge | null {
  const raw = new URLSearchParams(location.hash.slice(1)).get('c');
  return raw ? decodeChallenge(raw) : null;
}
