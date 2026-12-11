import { LEVELS, cellAt, type Action, type Cell } from '@blackops/rules';
import type { PracticeScript } from '../engine/practice';
import type { MessageKey } from '../i18n';

/**
 * The guided first hunt, on The Package hidden at E5: two steps hear COOL then WARM and narrow the yellow 8 → 2 → 1,
 * but the last square is out of reach, so the third turn teaches the net, which reaches one square further. Found by
 * search over every spawn and path: no Package hunt can end with two candidates under one net (no two hideouts
 * share a net), so the net's lesson here is its reach.
 */
export const TUTORIAL_LEVEL = LEVELS.package;
export const TUTORIAL_SCRIPT: PracticeScript = { spawnIndex: 6 };

export interface TutorialStep {
  /** The one square the player may tap, ringed on the board. */
  readonly cell: Cell;
  readonly action: Action;
  /** What to do, in one line. */
  readonly say: MessageKey;
  /** For a net: what to say until the net is picked. */
  readonly pick?: MessageKey;
}

export const TUTORIAL_STEPS: readonly TutorialStep[] = [
  { cell: cellAt(7, 2), action: 'scan', say: 'tour.1' },
  { cell: cellAt(6, 3), action: 'scan', say: 'tour.2' },
  { cell: cellAt(4, 3), action: 'catch', pick: 'tour.3', say: 'tour.4' },
];

/** How many coach lines the tour shows: one per step, plus one for picking the net. */
export const TUTORIAL_LINES = TUTORIAL_STEPS.reduce((n, s) => n + (s.pick ? 2 : 1), 0);

/** The start screen's demo plays itself: COOL → WARM → HOT → found, the glow at its clearest. */
export const DEMO_STEPS: readonly Cell[] = [cellAt(5, 0), cellAt(4, 1), cellAt(4, 3), cellAt(4, 4)];
