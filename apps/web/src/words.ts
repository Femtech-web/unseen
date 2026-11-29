import { colOf, manhattan, rowOf, runs, type Band, type Cell, type Level, type LevelId, type TurnRecord } from '@blackops/rules';

export const BAND: readonly { readonly word: string; readonly cls: string; readonly range: string }[] = [
  { word: 'Cold', cls: 'cold', range: '6 or more squares away' },
  { word: 'Cool', cls: 'cool', range: '4 or 5 squares away' },
  { word: 'Warm', cls: 'warm', range: '2 or 3 squares away' },
  { word: 'Hot', cls: 'hot', range: 'right next to you' },
];

export const bandOf = (band: Band) => BAND[band]!;

export const LEVEL_COPY: Record<LevelId, { readonly thing: string; readonly short: string; readonly moves: string }> = {
  package: { thing: 'package', short: 'Stands still', moves: 'It stays where it is.' },
  lookout: { thing: 'lookout', short: 'Runs when it hears you', moves: 'Get warm or hot and it slips one street away.' },
  courier: { thing: 'courier', short: 'Always on the move', moves: 'It moves one street every turn, never next to you.' },
};

/** For screen readers only: the board itself shows no coordinates. */
export const cellName = (c: Cell): string => `${'ABCDEFGH'[colOf(c)]}${rowOf(c) + 1}`;

const direction = (from: Cell, to: Cell): string => {
  const dr = rowOf(to) - rowOf(from);
  const dc = colOf(to) - colOf(from);
  return dr < 0 ? 'up' : dr > 0 ? 'down' : dc < 0 ? 'left' : 'right';
};

/** One plain line per replay step: what you did, what it was, what it did. */
export function chaseLine(records: readonly TurnRecord[], level: Level, step: number): string {
  if (step === 0) return 'Where it was hiding when the hunt began.';
  const r = records[step - 1];
  if (!r) return '';
  const away = manhattan(r.targetBefore, r.hunter);
  const squares = `${away} square${away === 1 ? '' : 's'}`;
  if (r.hit) return r.action === 'scan' ? `Turn ${r.turn}: you stepped right onto it.` : `Turn ${r.turn}: your net landed on it.`;
  const did = r.action === 'scan' ? `you heard ${bandOf(r.result as Band).word}, ${squares} away` : `your net missed it by ${squares}`;
  if (r.targetAfter !== r.targetBefore) {
    const why = level.movement === 'whenNear' ? 'It heard you and slipped' : 'It moved';
    return `Turn ${r.turn}: ${did}. ${why} ${direction(r.targetBefore, r.targetAfter)}.`;
  }
  const stayed = level.movement === 'always' || (level.movement === 'whenNear' && runs(level, r.targetBefore, r.hunter));
  return `Turn ${r.turn}: ${did}.${stayed ? ' It had nowhere safe to go and held still.' : ''}`;
}

/** The turn it came closest to being caught, for hunts that got away. */
export function closestCall(records: readonly TurnRecord[]): { turn: number; away: number } | null {
  let best: { turn: number; away: number } | null = null;
  for (const r of records) {
    const away = manhattan(r.targetBefore, r.hunter);
    if (!best || away < best.away) best = { turn: r.turn, away };
  }
  return best;
}
