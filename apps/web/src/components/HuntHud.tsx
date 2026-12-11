import { has, netMask, type Action, type Cell, type Level, type Mask } from '@blackops/rules';
import { useEffect, useState } from 'react';
import type { TurnOutcome } from '../engine/types';
import type { Model } from '../hunt/useHunt';
import { gap, sentences, t, useLocale, type MessageKey, type Vars } from '../i18n';
import { cn } from '../ui/cn';
import { clue, clueLine, clueWaiting, clueWord, elapsed, hint as hintClass, link, segment, segmentNote, segmented, shimmer } from '../ui/styles';
import { bandOf } from '../words';

export function useSeconds(since: number | null): number {
  const [now, setNow] = useState(performance.now());
  useEffect(() => {
    if (since === null) return;
    const id = setInterval(() => setNow(performance.now()), 250);
    return () => clearInterval(id);
  }, [since]);
  return since === null ? 0 : Math.max(0, Math.floor((now - since) / 1000));
}

/** What the last turn told you, in one big word and one line. While a turn confirms, it is the target's turn. */
export function Clue({ model }: { model: Model }) {
  useLocale();
  const { pending, level, outcomes, phase } = model;
  const seconds = useSeconds(pending?.sentAt ?? (phase === 'starting' ? model.turnReadyAt : null));

  if (phase === 'starting') {
    return (
      <div className={clue} role="status" aria-live="polite">
        <span className={clueWaiting}>{t(model.progress ?? 'progress.starting')}…</span>
        <span className={clueLine}>
          {t('clue.passPays')} <span className={elapsed}>{t('common.seconds', { count: seconds })}</span>
        </span>
        <div className={shimmer} />
      </div>
    );
  }

  if (pending) {
    const word: MessageKey =
      pending.stage === 'sending'
        ? 'clue.sending'
        : pending.stage === 'sealing'
          ? `clue.sealing.${level.id}`
          : pending.action === 'scan'
            ? 'clue.listening'
            : 'clue.checkingNet';
    return (
      <div className={clue} role="status" aria-live="polite">
        <span className={clueWaiting}>{t(word)}…</span>
        <span className={clueLine}>
          {t(pending.action === 'scan' ? 'clue.onlyYou' : 'clue.netPublic')} <span className={elapsed}>{t('common.seconds', { count: seconds })}</span>
        </span>
        <div className={shimmer} />
      </div>
    );
  }

  const last = outcomes.at(-1);
  if (!last) {
    return (
      <div className={clue} role="status">
        <span className={clueWord()}>{t(`clue.find.${level.id}`)}</span>
        <span className={clueLine}>{t('clue.findLine')}</span>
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
        <span className={clueWord('found')}>{t(last.action === 'catch' ? 'clue.foundNet' : 'clue.foundStep')}</span>
        <span className={clueLine}>{t(last.action === 'catch' ? 'clue.foundNetLine' : 'clue.foundStepLine')}</span>
      </>
    );
  }
  if (last.action === 'catch') {
    return (
      <>
        <span className={clueWord()}>{t('clue.missed')}</span>
        <span className={clueLine}>
          {sentences(t('clue.missedLine', { count: netsLeft }), level.movement === 'whenNear' && t('clue.missedLookout'))}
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
    previous && previous.band !== null && last.band !== previous.band ? t(last.band! > previous.band ? 'clue.warmer' : 'clue.colder') : null;
  // The Lookout hears exactly the WARM and HOT clues, so the player always knows it just tried to run.
  const heard = level.movement === 'whenNear' && last.band! >= 2;
  return (
    <>
      <span className={clueWord(band.cls)}>{band.word}</span>
      <span className={clueLine}>
        {trend && trend + gap()}
        <strong>{band.range}</strong>
        {heard && gap() + t('clue.heard')}
      </span>
    </>
  );
}

/**
 * The one thing worth pointing out before this turn, worked out from the yellow squares and the rules alone:
 * an exact square in reach, a square only a net can reach, or yellow that one net covers.
 */
export function suggestion(possible: ReadonlySet<Cell> | null, legal: Mask, netsLeft: number): { key: MessageKey; vars?: Vars } | null {
  if (!possible || possible.size === 0) return null;
  const cells = [...possible];
  const destinations = Array.from({ length: 64 }, (_, c) => c).filter((c) => has(legal, c));
  const covers = (d: Cell) => cells.every((c) => has(netMask(d), c));
  if (cells.length === 1) {
    if (has(legal, cells[0]!)) return { key: 'hint.stepOnto' };
    if (netsLeft > 0 && destinations.some(covers)) return { key: 'hint.netReach' };
    return null;
  }
  if (netsLeft > 0 && destinations.some(covers)) return { key: 'hint.oneNet', vars: { count: cells.length } };
  return null;
}

interface ActionProps {
  mode: Action;
  netsLeft: number;
  phase: Model['phase'];
  /** The last clue was HOT: point at the net without choosing it. */
  hot: boolean;
  /** The aimed net covers no yellow square. */
  warning: boolean;
  /** What the yellow squares suggest, if anything. */
  tip: { key: MessageKey; vars?: Vars } | null;
  /** The tour is waiting for the net to be picked. */
  pickNet?: boolean;
  /** Replaces the usual hint: an error, or another mode's own wording. */
  line?: string | null;
  onMode: (m: Action) => void;
}

export function ActionBar(p: ActionProps) {
  useLocale();
  const hint =
    p.line ??
    (p.warning
      ? t('hint.emptyNet')
      : p.phase === 'pending'
        ? t('hint.waiting')
        : p.pickNet
          ? null
          : p.mode === 'catch'
            ? t('hint.net')
            : p.tip
              ? t(p.tip.key, p.tip.vars)
              : t('hint.step'));
  return (
    <div className="flex flex-col gap-2.5">
      <div className={segmented} role="radiogroup" aria-label={t('action.group')}>
        <button
          type="button"
          role="radio"
          aria-checked={p.mode === 'scan'}
          disabled={p.pickNet}
          className={segment(p.mode === 'scan')}
          onClick={() => p.onMode('scan')}
        >
          {t('action.step')}
          <small className={segmentNote}>{t('action.stepNote')}</small>
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={p.mode === 'catch'}
          disabled={p.netsLeft === 0}
          className={segment(p.mode === 'catch', ((p.hot || p.tip?.key === 'hint.oneNet' || p.tip?.key === 'hint.netReach') && p.netsLeft > 0) || p.pickNet)}
          onClick={() => p.onMode('catch')}
        >
          {t('action.net')}
          <small className={segmentNote}>{t('action.netNote', { count: p.netsLeft })}</small>
        </button>
      </div>
      {hint && (
        <p className={hintClass(p.warning)} aria-live="polite">
          {hint}
        </p>
      )}
    </div>
  );
}

/** A dark card that coaches one thing at a time: a tour line with its progress, or a one-time tip. */
export function Coach({ step, total, text, onSkip, skipLabel }: { step?: number; total?: number; text: string; onSkip: () => void; skipLabel?: string | undefined }) {
  useLocale();
  return (
    <div className="flex items-start gap-3 rounded-card bg-ink px-4 py-3.5 text-[15px] leading-[1.45] text-bg" role="status" aria-live="polite">
      {step !== undefined && total !== undefined && (
        <span className="mt-0.5 flex-none rounded-full bg-yellow px-2 py-0.5 text-[12px] font-bold text-on-yellow">
          {step}/{total}
        </span>
      )}
      <span>{text}</span>
      <button type="button" className={cn(link('text-bg/70'), 'ml-auto flex-none')} onClick={onSkip}>
        {skipLabel ?? t('common.skip')}
      </button>
    </div>
  );
}
