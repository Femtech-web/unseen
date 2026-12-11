import type { Action, Band, Cell, Level, TurnRecord } from '@blackops/rules';
import type { MessageKey } from '../i18n';

export type EngineKind = 'practice' | 'live';

/** Where a turn is while the player waits: their move goes out, the chain seals it, then the clue is read. */
export type TurnStage = 'sending' | 'sealing' | 'listening';

/** The end of a hunt: the hunt closes, the sealed record opens, the chain checks it. */
export type RevealStage = 'closing' | 'opening' | 'replaying';

export interface TurnOutcome {
  readonly turn: number;
  readonly dest: Cell;
  readonly action: Action;
  /** The private clue, for steps. */
  readonly band: Band | null;
  /** Found (stood on it) or netted. */
  readonly hit: boolean;
  readonly tx?: string;
}

export interface Reveal {
  readonly spawnIndex: number;
  /** The hunt as it really happened, replayed from the opened record. */
  readonly records: readonly TurnRecord[];
  /** Every clue this player was told matches the opened record. */
  readonly cluesTrue: boolean;
  /** This browser's independent replay of the opened record agrees with every value in it. */
  readonly replayConsistent: boolean;
  readonly finishTx?: string;
}

export type Verdict =
  | { readonly state: 'practice' }
  | { readonly state: 'checking' }
  | { readonly state: 'consistent'; readonly tx: string }
  | { readonly state: 'inconsistent'; readonly tx: string; readonly word: number }
  | { readonly state: 'failed'; readonly error: string };

export interface HuntSession {
  readonly engine: EngineKind;
  readonly level: Level;
  /** HuntArena's hunt id; practice hunts have none. */
  readonly huntId: bigint | null;
  readonly startTx?: string;
  play(dest: Cell, action: Action, onStage: (stage: TurnStage) => void): Promise<TurnOutcome>;
  /** After the last turn: closes the hunt and opens its whole hidden record. */
  reveal(onStage: (stage: RevealStage) => void): Promise<Reveal>;
  /** Has the contract re-run the rules over the opened record (live hunts). */
  verify(): Promise<Verdict>;
}

export interface HuntEngine {
  readonly kind: EngineKind;
  start(level: Level, onProgress: (message: MessageKey) => void): Promise<HuntSession>;
}
