import { colOf, manhattan, rowOf, runs, type Band, type Cell, type Level, type TurnRecord } from '@blackops/rules';
import { sentences, t, type MessageKey } from './i18n';
import type { Tone } from './ui/styles';

/** The four clue words, coldest first: the class names their colour. */
export const BAND: readonly { readonly cls: Tone }[] = [{ cls: 'cold' }, { cls: 'cool' }, { cls: 'warm' }, { cls: 'hot' }];

export const bandOf = (band: Band) => ({
  cls: BAND[band]!.cls,
  word: t(`band.${band}`),
  range: t(`band.${band}.range`),
});

/** For screen readers only: the board itself shows no coordinates. */
export const cellName = (c: Cell): string => `${'ABCDEFGH'[colOf(c)]}${rowOf(c) + 1}`;

/** Which way a target went, as the board shows it. */
export const directionKey = (from: Cell, to: Cell): MessageKey => {
  const dr = rowOf(to) - rowOf(from);
  const dc = colOf(to) - colOf(from);
  return dr < 0 ? 'dir.up' : dr > 0 ? 'dir.down' : dc < 0 ? 'dir.left' : 'dir.right';
};

/**
 * One plain line per replay step: what the hunter did, what it was, what it did. Told to the player ("you"), or to
 * someone watching a finished hunt ("the hunter").
 */
export function chaseLine(records: readonly TurnRecord[], level: Level, step: number, to: 'player' | 'viewer' = 'player'): string {
  if (step === 0) return t('replay.start');
  const r = records[step - 1];
  if (!r) return '';
  const v = to === 'viewer';
  if (r.hit) {
    const found = r.action === 'scan' ? (v ? 'replay.viewer.stepFound' : 'replay.stepFound') : v ? 'replay.viewer.netFound' : 'replay.netFound';
    return t(found, { turn: r.turn });
  }
  const away = manhattan(r.targetBefore, r.hunter);
  const did =
    r.action === 'scan'
      ? t(v ? 'replay.viewer.scan' : 'replay.scan', { turn: r.turn, word: t(`band.${r.result as Band}`), count: away })
      : t(v ? 'replay.viewer.net' : 'replay.net', { turn: r.turn, count: away });
  if (r.targetAfter !== r.targetBefore) {
    const dir = t(directionKey(r.targetBefore, r.targetAfter));
    return sentences(did, t(level.movement === 'whenNear' ? (v ? 'replay.viewer.slipped' : 'replay.slipped') : 'replay.moved', { dir }));
  }
  const cornered = level.movement === 'always' || (level.movement === 'whenNear' && runs(level, r.targetBefore, r.hunter));
  return sentences(did, cornered && t('replay.cornered'));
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
