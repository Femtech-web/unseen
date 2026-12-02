import type { Action, Level } from '@blackops/rules';
import { useEffect, useState } from 'react';
import type { TurnOutcome } from '../engine/types';
import type { Model } from '../hunt/useHunt';
import { cn } from '../ui/cn';
import { clue, clueLine, clueWaiting, clueWord, elapsed, hint as hintClass, link, segment, segmentNote, segmented, shimmer, type Tone } from '../ui/styles';
import { LEVEL_COPY, bandOf } from '../words';

export function useSeconds(since: number | null): number {
  const [now, setNow] = useState(performance.now());
  useEffect(() => {
    if (since === null) return;
    const id = setInterval(() => setNow(performance.now()), 250);
    return () => clearInterval(id);
  }, [since]);
  return since === null ? 0 : Math.max(0, Math.floor((now - since) / 1000));
}

/** What the last turn told you, in one big word and one line. While a turn confirms, it is the courier's turn. */
export function Clue({ model }: { model: Model }) {
  const { pending, level, outcomes, phase } = model;
  const seconds = useSeconds(pending?.sentAt ?? (phase === 'starting' ? model.turnReadyAt : null));
  const thing = LEVEL_COPY[level.id].thing;

  if (phase === 'starting') {
    return (
      <div className={clue} role="status" aria-live="polite">
        <span className={clueWaiting}>{model.progress ?? 'Getting ready'}…</span>
        <span className={clueLine}>
          Your guest pass pays for everything. <span className={elapsed}>{seconds} s</span>
        </span>
        <div className={shimmer} />
      </div>
    );
  }

  if (pending) {
    const moving = level.movement !== 'never';
    const word =
      pending.stage === 'sending'
        ? 'Sending your move'
        : pending.stage === 'sealing'
        ? moving
          ? `The ${thing} moves in the dark`
          : 'Sealing your step on Ethereum'
        : pending.action === 'scan'
        ? 'Listening for your clue'
        : 'Checking your net';
    const line = pending.action === 'scan' ? 'Only you will hear the answer.' : 'Everyone sees whether a net lands.';
    return (
      <div className={clue} role="status" aria-live="polite">
        <span className={clueWaiting}>{word}…</span>
        <span className={clueLine}>
          {line} <span className={elapsed}>{seconds} s</span>
        </span>
        <div className={shimmer} />
      </div>
    );
  }

  const last = outcomes.at(-1);
  if (!last) {
    return (
      <div className={clue} role="status">
        <span className={clueWord()}>Find the hidden {thing}</span>
        <span className={clueLine}>It hides on one of the yellow squares. Each step tells you how close you are.</span>
      </div>
    );
  }
  return (
    <div className={clue} role="status" aria-live="polite">
      {describe(last, outcomes, level, model.view.netsLeft)}
    </div>
  );
}

function describe(last: TurnOutcome, outcomes: readonly TurnOutcome[], level: Level, netsLeft: number) {
  if (last.hit) {
    return (
      <>
        <span className={clueWord('found')}>{last.action === 'catch' ? 'Caught it!' : 'Found it!'}</span>
        <span className={clueLine}>{last.action === 'catch' ? 'Your net landed right on it.' : 'You stepped right onto it.'}</span>
      </>
    );
  }
  if (last.action === 'catch') {
    return (
      <>
        <span className={clueWord()}>Missed</span>
        <span className={clueLine}>
          It was not under the net. {netsLeft} net{netsLeft === 1 ? '' : 's'} left.
        </span>
      </>
    );
  }
  const band = bandOf(last.band!);
  const previous = outcomes
    .slice(0, -1)
    .filter((o) => o.action === 'scan')
    .at(-1);
  const trend =
    previous && previous.band !== null
      ? last.band! > previous.band
        ? 'Warmer than before. '
        : last.band! < previous.band
        ? 'Colder than before. '
        : ''
      : '';
  // The Lookout runs exactly when the clue is WARM or HOT, so the player always knows it just moved.
  const moved = level.movement === 'whenNear' && last.band! >= 2 ? ' It heard you and slipped one street away.' : '';
  return (
    <>
      <span className={clueWord(band.cls as Tone)}>{band.word}</span>
      <span className={clueLine}>
        {trend}
        <strong>{band.range[0]!.toUpperCase() + band.range.slice(1)}.</strong>
        {moved}
      </span>
    </>
  );
}

interface ActionProps {
  mode: Action;
  netsLeft: number;
  phase: Model['phase'];
  /** The last clue was HOT: point at the net without choosing it. */
  hot: boolean;
  /** The aimed net covers no yellow square. */
  warning: boolean;
  /** The guided hunt only teaches stepping. */
  stepOnly: boolean;
  onMode: (m: Action) => void;
}

export function ActionBar(p: ActionProps) {
  const hint = p.warning
    ? 'It cannot be under that net. Tap again to throw it anyway.'
    : p.phase === 'pending'
    ? 'While you wait, tap where you will go next.'
    : p.mode === 'catch'
    ? 'Tap a dotted square: the net covers it and the 4 squares around it.'
    : p.hot
    ? 'It is next to you. Step onto a yellow square, or throw the net.'
    : 'Tap a dotted square to step there and listen.';
  return (
    <div className="flex flex-col gap-2.5">
      {!p.stepOnly && (
        <div className={segmented} role="radiogroup" aria-label="When you tap a square">
          <button type="button" role="radio" aria-checked={p.mode === 'scan'} className={segment(p.mode === 'scan')} onClick={() => p.onMode('scan')}>
            Step
            <small className={segmentNote}>hear a clue</small>
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={p.mode === 'catch'}
            disabled={p.netsLeft === 0}
            className={segment(p.mode === 'catch', p.hot && p.netsLeft > 0)}
            onClick={() => p.onMode('catch')}
          >
            Net
            <small className={segmentNote}>covers 5 · {p.netsLeft} left</small>
          </button>
        </div>
      )}
      <p className={hintClass(p.warning)} aria-live="polite">
        {hint}
      </p>
    </div>
  );
}

export function Coach({ step, total, text, onSkip }: { step: number; total: number; text: string; onSkip: () => void }) {
  return (
    <div className="flex items-start gap-3 rounded-card bg-ink px-4 py-3.5 text-[15px] leading-[1.45] text-white" role="status" aria-live="polite">
      <span className="mt-0.5 flex-none rounded-full bg-yellow px-2 py-0.5 text-[12px] font-bold text-ink">
        {step}/{total}
      </span>
      <span>{text}</span>
      <button type="button" className={cn(link('text-[#c9c9c2]'), 'ml-auto flex-none')} onClick={onSkip}>
        Skip
      </button>
    </div>
  );
}
