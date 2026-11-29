import { LEVELS, cellAt, type Action, type Cell } from '@blackops/rules';
import type { PracticeScript } from '../engine/practice';

/**
 * The guided first hunt: a fixed hunt on The Package whose clues go COOL → WARM → HOT while the yellow squares
 * narrow 8 → 3 → 2 → 1, then the player steps onto it. Found by search over every spawn and path
 * (scripts/sim): no 3-step route shows all four words, and this one teaches the glow best.
 */
export const TUTORIAL_LEVEL = LEVELS.package;
export const TUTORIAL_SCRIPT: PracticeScript = { spawnIndex: 6 };

export interface TutorialStep {
  /** The one square the player may tap, ringed on the board. */
  readonly cell: Cell;
  readonly action: Action;
  /** What to do, in one line. */
  readonly say: string;
}

export const TUTORIAL_STEPS: readonly TutorialStep[] = [
  { cell: cellAt(5, 0), action: 'scan', say: 'Tap the ringed square to take a step.' },
  { cell: cellAt(4, 1), action: 'scan', say: 'The yellow shrank: it can only be there now. Step toward it.' },
  { cell: cellAt(4, 3), action: 'scan', say: 'Warmer! Keep following the yellow.' },
  { cell: cellAt(4, 4), action: 'scan', say: 'Hot means right next to you. Step onto the yellow square.' },
];
