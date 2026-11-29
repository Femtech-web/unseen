import {
  DISTRICT_ONE,
  RULES,
  SPAWN_COUNT,
  playTurn,
  startHunt,
  type Action,
  type Band,
  type Cell,
  type HuntState,
  type Level,
  type TurnRecord,
} from '@blackops/rules';
import type { HuntEngine, HuntSession, Reveal, TurnOutcome, TurnStage, Verdict } from './types';

/** A fixed hunt, for the guided first hunt and the start-screen demo. */
export interface PracticeScript {
  readonly spawnIndex: number;
  /** Per-turn draws; turns past the end draw at random. */
  readonly draws?: readonly number[];
}

/** Uniform for power-of-two bounds (both draw bounds are), from the browser's CSPRNG. */
export const randomBelow = (bound: number): number => crypto.getRandomValues(new Uint32Array(1))[0]! % bound;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The same rules, run in this tab: the page knows where it hides. It is practice, never the game, and the
 * interface always says so.
 */
export class PracticeEngine implements HuntEngine {
  readonly kind = 'practice';

  constructor(private readonly options: { script?: PracticeScript; beatMs?: number } = {}) {}

  async start(level: Level): Promise<HuntSession> {
    return new PracticeSession(level, this.options.script, this.options.beatMs ?? 450);
  }
}

class PracticeSession implements HuntSession {
  readonly engine = 'practice';
  readonly huntId = null;
  private state: HuntState;
  private readonly records: TurnRecord[] = [];
  private readonly spawnIndex: number;

  constructor(readonly level: Level, private readonly script: PracticeScript | undefined, private readonly beatMs: number) {
    this.spawnIndex = script?.spawnIndex ?? randomBelow(SPAWN_COUNT);
    this.state = startHunt(DISTRICT_ONE, this.spawnIndex, level);
  }

  async play(dest: Cell, action: Action, onStage: (stage: TurnStage) => void): Promise<TurnOutcome> {
    onStage('sealing');
    await sleep(this.beatMs);
    onStage('listening');
    await sleep(this.beatMs / 2);
    const draw = this.script?.draws?.[this.state.turn] ?? randomBelow(RULES.drawBound);
    const { state, record } = playTurn(this.state, dest, action, draw);
    this.state = state;
    this.records.push(record);
    return { turn: record.turn, dest, action, band: action === 'scan' ? (record.result as Band) : null, hit: record.hit };
  }

  async reveal(): Promise<Reveal> {
    return { spawnIndex: this.spawnIndex, records: [...this.records], cluesTrue: true, replayConsistent: true };
  }

  async verify(): Promise<Verdict> {
    return { state: 'practice' };
  }
}
