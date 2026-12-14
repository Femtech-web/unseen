import { ACTIONS, DISTRICT_ONE, checkTranscript, type Band, type Cell, type Level, type TranscriptCheck } from '@blackops/rules';
import type { TurnOutcome } from '../engine/types';

/** A move as HuntArena stores it: the hunter's square and the action's code. */
export interface StoredMove {
  readonly hunter: number;
  readonly action: number;
}

/** A finished hunt replayed in this browser from its public moves and opened record, by the rules' own checker. */
export const replayRecord = (level: Level, moves: readonly StoredMove[], clear: readonly bigint[]): TranscriptCheck =>
  checkTranscript(
    DISTRICT_ONE,
    level,
    moves.map((m) => ({ dest: m.hunter, action: ACTIONS[m.action]! })),
    clear
  );

export interface Frame {
  readonly hunter: Cell;
  readonly outcomes: TurnOutcome[];
  /** Where it was from the start up to this step; the last square is where it is now. */
  readonly trail: Cell[];
  readonly target: Cell;
}

/** The board at a replay step: 0 is the start, n the end of turn n. */
export function frameAt(check: TranscriptCheck, step: number): Frame {
  const trail = [DISTRICT_ONE.spawns[check.spawnIndex]!, ...check.records.map((r) => r.targetAfter)].slice(0, step + 1);
  const done = check.records.slice(0, step);
  return {
    hunter: done.at(-1)?.hunter ?? DISTRICT_ONE.hunterStart,
    outcomes: done.map((r) => ({
      turn: r.turn,
      dest: r.hunter,
      action: r.action,
      band: r.action === 'scan' ? (r.result as Band) : null,
      hit: r.hit,
    })),
    trail,
    target: trail.at(-1)!,
  };
}
