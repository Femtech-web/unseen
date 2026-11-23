import type { Action, Level } from '@blackops/rules';
import { useEffect, useState } from 'react';
import type { Outcome, Pending, Phase } from '../useHunt';
import { BAND, cellName } from './Board';

type Trend = 'warmer' | 'colder' | 'same';

/** Plain words for one turn's result (AI tester API, logs). */
export function describe(o: Outcome): { title: string; detail: string } {
  if (o.kind === 'net') return o.hit ? { title: 'CAUGHT', detail: `Net at ${cellName(o.dest)} landed on it.` } : { title: 'MISSED', detail: `Not under the net at ${cellName(o.dest)}.` };
  if (o.found) return { title: 'FOUND', detail: `Stepped onto it at ${cellName(o.dest)}.` };
  return { title: BAND[o.band].name, detail: `${BAND[o.band].range}, heard from ${cellName(o.dest)}.` };
}

function trendOf(outcomes: readonly Outcome[]): Trend | null {
  const scans = outcomes.filter((o): o is Extract<Outcome, { kind: 'scan' }> => o.kind === 'scan');
  const [prev, last] = scans.slice(-2);
  if (!prev || !last || outcomes.at(-1) !== last) return null;
  return last.band > prev.band ? 'warmer' : last.band < prev.band ? 'colder' : 'same';
}

export interface Coach {
  headline: string;
  detail: string;
  hint: string;
  tone: string;
}

/** One line of what just happened and one line of what to do next: the whole tutorial lives here. */
export function coachFor(phase: Phase, outcomes: readonly Outcome[], level: Level, netsLeft: number, pending: Pending | null): Coach {
  const target = level.moving ? 'courier' : 'package';
  if (phase === 'pending' && pending) {
    return pending.action === 'scan'
      ? { headline: 'Listening…', detail: 'Only you will hear the answer.', hint: 'While you wait, tap where you want to go next.', tone: 'pending' }
      : { headline: 'Throwing the net…', detail: 'Everyone will see if it lands.', hint: 'While you wait, tap where you want to go next.', tone: 'pending' };
  }
  const last = outcomes.at(-1);
  if (!last) {
    return {
      headline: `Find the hidden ${target}`,
      detail: 'Nobody knows where it is, not even us.',
      hint: 'Tap one of the outlined squares to step there. You will hear how close it is.',
      tone: 'start',
    };
  }
  if (last.kind === 'net') {
    return last.hit
      ? { headline: 'Caught it!', detail: 'Your net landed right on it.', hint: '', tone: 'caught' }
      : {
          headline: 'Missed',
          detail: 'It was not under your net.',
          hint: `${netsLeft} net${netsLeft === 1 ? '' : 's'} left. A miss gives no clue, so keep listening.`,
          tone: 'miss',
        };
  }
  if (last.found) return { headline: 'You found it!', detail: 'You stepped right onto it.', hint: '', tone: 'caught' };
  const band = BAND[last.band];
  const trend = trendOf(outcomes);
  const headline = trend === 'warmer' ? 'Warmer!' : trend === 'colder' ? 'Colder' : trend === 'same' ? 'Same distance' : band.word;
  const hint =
    last.band === 3
      ? `It is right next to you! Step onto it, or throw a net to cover 5 squares at once${netsLeft === 0 ? ' (no nets left)' : ''}.`
      : level.moving
        ? 'It sneaks one square away after every turn. Follow the glow.'
        : 'Step toward the glow and listen again.';
  const detail = trend ? `${band.name}: ${band.range}.` : `${band.range[0]!.toUpperCase()}${band.range.slice(1)}.`;
  return { headline, detail, hint, tone: band.cls };
}

interface Props {
  phase: Phase;
  mode: Action;
  netsLeft: number;
  coach: Coach;
  pending: Pending | null;
  possible: readonly number[] | null;
  /** The last clue was HOT: point at the net without choosing for the player. */
  nudgeNet: boolean;
  onMode: (m: Action) => void;
}

export function Controls(p: Props) {
  const [showDetails, setShowDetails] = useState(false);
  return (
    <section className="controls" aria-label="Your move">
      <div className={`coach ${p.coach.tone}`} role="status" aria-live="polite">
        <span className="coach-headline">{p.coach.headline}</span>
        <span className="coach-detail">{p.coach.detail}</span>
        {p.coach.hint && <span className="coach-hint">{p.coach.hint}</span>}
      </div>

      {p.pending && (
        <div className="chain-line">
          <Progress pending={p.pending} />
          <button type="button" className="link small" aria-expanded={showDetails} onClick={() => setShowDetails((v) => !v)}>
            {showDetails ? 'Hide details' : 'What is happening?'}
          </button>
          {showDetails && (
            <ol className="stages">
              {p.pending.stages.map((s, i) => (
                <li key={s.label} className={i < p.pending!.stageIndex ? 'done' : i === p.pending!.stageIndex ? 'active' : 'todo'}>
                  <span className="stage-label">{s.label}</span>
                  <span className="stage-detail">{s.detail}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}

      <p className="modes-label">When you tap a square:</p>
      <div className="modes" role="radiogroup" aria-label="When you tap a square">
        <button
          type="button"
          role="radio"
          aria-checked={p.mode === 'scan'}
          className={`mode walk ${p.mode === 'scan' ? 'on' : ''}`}
          onClick={() => p.onMode('scan')}
        >
          <span className="mode-title">Step &amp; listen</span>
          <span className="mode-sub">Get a clue. Land on it and you find it.</span>
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={p.mode === 'catch'}
          disabled={p.netsLeft === 0}
          className={`mode net ${p.mode === 'catch' ? 'on' : ''} ${p.nudgeNet && p.mode !== 'catch' && p.netsLeft > 0 ? 'nudge' : ''}`}
          onClick={() => p.onMode('catch')}
        >
          <span className="mode-title">Throw net</span>
          <span className="mode-sub">
            Covers 5 squares, no clue · {p.netsLeft} left
          </span>
        </button>
      </div>

      {p.possible && (
        <p className="possible">
          <span className="fog-dot" aria-hidden="true" />
          {p.possible.length === 1
            ? 'It can only be on one square now: the glowing one.'
            : `It can still be on ${p.possible.length} squares: the glowing ones.`}
          <span className="sr-list">{` ${p.possible.length <= 8 ? p.possible.map(cellName).join(', ') : ''}`}</span>
        </p>
      )}
    </section>
  );
}

function Progress({ pending }: { pending: Pending }) {
  const total = pending.stages.reduce((s, x) => s + x.ms, 0);
  const done = pending.stages.slice(0, pending.stageIndex).reduce((s, x) => s + x.ms, 0);
  const [now, setNow] = useState(performance.now());
  useEffect(() => {
    const id = setInterval(() => setNow(performance.now()), 100);
    return () => clearInterval(id);
  }, []);
  const current = Math.min(pending.stages[pending.stageIndex]?.ms ?? 0, now - pending.stageStartedAt);
  const ratio = total > 0 ? Math.min(1, (done + current) / total) : 1;
  return (
    <div className="progress" role="progressbar" aria-label="Sealed onchain" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ratio * 100)}>
      <span className="progress-fill" style={{ width: `${ratio * 100}%` }} />
      <span className="progress-label">Sealed onchain · {((done + current) / 1000).toFixed(0)} s</span>
    </div>
  );
}
