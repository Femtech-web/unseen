import type { Action, HuntStatus } from '@blackops/rules';
import { onWait, type Wait } from './engine/live/waits';
import type { EngineKind } from './engine/types';

/** Everything a playtest needs to judge F6, kept in the tester's own browser until they export it. */
export interface TurnLog {
  turn: number;
  dest: number;
  action: Action;
  result: number;
  /** From the turn becoming playable to the action being chosen: thinking time. */
  decideMs: number;
  waitMs: number;
}

export interface HuntLog {
  id: string;
  startedAt: string;
  level: string;
  /** practice (in this browser, including the guided hunt) or live (HuntArena on Sepolia). */
  engine: EngineKind;
  guided: boolean;
  assist: boolean;
  turns: TurnLog[];
  outcome?: HuntStatus | 'abandoned';
  durationMs?: number;
  replayWatched?: boolean;
  shared?: boolean;
}

export interface Feedback {
  at: string;
  fun: number;
  clarity: number;
  pace: number;
  crypto?: 'never' | 'a little' | 'a lot';
  /** In the player's own words: what Step and Net each do. */
  difference?: string;
  note: string;
}

export interface Session {
  id: string;
  startedAt: string;
  userAgent: string;
  hunts: HuntLog[];
  feedback: Feedback[];
  /** Hunts started from the end screen without being asked: the replay signal. */
  voluntaryReplays: number;
  tutorial?: { finished: boolean; skipped: boolean; ms?: number };
  /** Every network wait, both modes, so pacing feedback comes with where the time went. */
  waits?: Wait[];
}

const MAX_WAITS = 400;
const MODE_KEY = 'unseen.playtest.mode';

/**
 * Playtest mode shows the playtest questions and the export of this browser's play data, and nothing else changes.
 * `?playtest=1` switches it on, `?playtest=0` off; this browser remembers it in between.
 */
export function isPlaytest(): boolean {
  try {
    const asked = new URLSearchParams(location.search).get('playtest');
    if (asked === '1') localStorage.setItem(MODE_KEY, '1');
    if (asked === '0') localStorage.removeItem(MODE_KEY);
    return asked === '1' || (asked !== '0' && localStorage.getItem(MODE_KEY) === '1');
  } catch {
    return false;
  }
}

const KEY = 'unseen.playtest.v2';
const uid = () => crypto.randomUUID().slice(0, 8);

function load(): Session[] {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Session[]) : [];
  } catch {
    return [];
  }
}

function save(sessions: Session[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(sessions));
  } catch {
    // Private mode or blocked storage: the session still runs, only the export is lost.
  }
}

class PlaytestRecorder {
  private sessions = load();
  private readonly session: Session = {
    id: uid(),
    startedAt: new Date().toISOString(),
    userAgent: typeof navigator === 'undefined' ? '' : navigator.userAgent,
    hunts: [],
    feedback: [],
    voluntaryReplays: 0,
  };

  constructor() {
    this.sessions.push(this.session);
    this.flush();
    onWait((wait) => {
      const waits = (this.session.waits ??= []);
      if (waits.length < MAX_WAITS) this.update(() => waits.push(wait));
    });
  }

  startHunt(engine: EngineKind, guided: boolean, assist: boolean, voluntary: boolean, level: string): HuntLog {
    if (this.session.hunts.at(-1)?.turns.length === 0) this.session.hunts.pop();
    const hunt: HuntLog = { id: uid(), startedAt: new Date().toISOString(), level, engine, guided, assist, turns: [] };
    this.session.hunts.push(hunt);
    if (voluntary) this.session.voluntaryReplays++;
    this.flush();
    return hunt;
  }

  update(mutate: () => void): void {
    mutate();
    this.flush();
  }

  tutorial(finished: boolean, skipped: boolean, ms?: number): void {
    this.session.tutorial = ms === undefined ? { finished, skipped } : { finished, skipped, ms };
    this.flush();
  }

  addFeedback(f: Omit<Feedback, 'at'>): void {
    this.session.feedback.push({ ...f, at: new Date().toISOString() });
    this.flush();
  }

  /** This visit's network waits. */
  waits(): readonly Wait[] {
    return this.session.waits ?? [];
  }

  exportJson(): string {
    return JSON.stringify({ exportedAt: new Date().toISOString(), sessions: this.sessions }, null, 2);
  }

  clear(): void {
    this.sessions = [this.session];
    this.session.hunts = [];
    this.session.feedback = [];
    this.session.voluntaryReplays = 0;
    this.flush();
  }

  private flush(): void {
    save(this.sessions);
  }
}

export const playtest = new PlaytestRecorder();

export function downloadPlaytest(): void {
  const blob = new Blob([playtest.exportJson()], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `unseen-playtest-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
  a.click();
  URL.revokeObjectURL(url);
}
