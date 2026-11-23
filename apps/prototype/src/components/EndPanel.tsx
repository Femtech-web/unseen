import { DISTRICT_ONE, caught, cells, legalDestinations, manhattan, type HuntStatus, type Level, type TurnRecord } from '@blackops/rules';
import { useEffect, useRef, useState } from 'react';
import { playtest } from '../playtest';
import type { Outcome } from '../useHunt';
import { BAND } from './Board';

const EMOJI = ['🔵', '🟢', '🟠', '🔴'] as const;

export function trailOf(records: readonly TurnRecord[]): number[] {
  return records.length ? [records[0]!.targetBefore, ...records.map((r) => r.targetAfter)] : [];
}

function closestCall(records: readonly TurnRecord[]): { turn: number; distance: number } | null {
  let best: { turn: number; distance: number } | null = null;
  for (const r of records) {
    const d = manhattan(r.hunter, r.targetBefore);
    if (!best || d < best.distance) best = { turn: r.turn, distance: d };
  }
  return best;
}

/** The earliest turn on which some reachable net would have covered it, if the player missed that chance. */
function firstChance(records: readonly TurnRecord[]): { turn: number; at: number } | null {
  for (let i = 0; i < records.length; i++) {
    const r = records[i]!;
    if (r.action === 'catch' && r.result === 1) return null;
    const origin = i === 0 ? DISTRICT_ONE.hunterStart : records[i - 1]!.hunter;
    const at = cells(legalDestinations(DISTRICT_ONE, origin)).find((d) => caught(r.targetBefore, d));
    if (at !== undefined) return { turn: r.turn, at };
  }
  return null;
}

export function shareText(status: HuntStatus, turns: number, maxTurns: number, outcomes: readonly Outcome[], level: Level): string {
  const line = outcomes.map((o) => (o.kind === 'scan' ? (o.found ? '🎯' : EMOJI[o.band]) : o.hit ? '🎯' : '⭕')).join('');
  const head = status === 'captured' ? `Found it in ${turns}/${maxTurns}` : `It got away (${maxTurns}/${maxTurns})`;
  return `Hot & Cold in the dark · ${level.name}\n${head}\n${line}`;
}

function shareWords(outcomes: readonly Outcome[]): string {
  return outcomes.map((o) => (o.kind === 'scan' ? (o.found ? 'found' : BAND[o.band].word) : o.hit ? 'net, caught' : 'net, missed')).join(', ');
}

interface Props {
  status: HuntStatus;
  level: Level;
  records: readonly TurnRecord[];
  outcomes: readonly Outcome[];
  replayStep: number;
  replaying: boolean;
  onReplayToggle: () => void;
  onStep: (delta: number) => void;
  onAgain: () => void;
  onNextLevel: (() => void) | null;
  onShared: () => void;
}

export function EndPanel(p: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const turns = p.records.length;
  const thing = p.level.moving ? 'courier' : 'package';
  const call = closestCall(p.records);
  const chance = firstChance(p.records);
  const trail = trailOf(p.records);
  const [copied, setCopied] = useState(false);
  const share = shareText(p.status, turns, p.level.maxTurns, p.outcomes, p.level);
  const step = Math.min(p.replayStep, Math.max(0, trail.length - 1));
  const stepLabel = (k: number): string => {
    if (trail.length === 0) return '';
    if (k === 0) return 'Where it started (the glowing marker).';
    const still = trail[k] === trail[k - 1] && p.level.moving && !(k === turns && p.status === 'captured');
    return `After your turn ${k}${still ? ': it held still, with no safe square to go to' : ''}.`;
  };

  return (
    <section className="panel end" aria-labelledby="end-title">
      <h2 id="end-title" ref={heading} tabIndex={-1} className={`verdict ${p.status}`}>
        {p.status === 'captured' ? `${p.outcomes.at(-1)?.kind === 'net' ? 'Caught' : 'Found'} it on turn ${turns}!` : `The ${thing} got away.`}
      </h2>
      {chance ? (
        <p className="lesson">
          {p.status === 'captured' ? 'Even faster:' : 'Your best chance:'} on <strong>turn {chance.turn}</strong> it was within your reach. Watch that turn in the
          replay.
        </p>
      ) : (
        p.status !== 'captured' &&
        call && (
          <p className="lesson">
            Closest you got: {call.distance} square{call.distance === 1 ? '' : 's'} away, on turn {call.turn}.
          </p>
        )
      )}

      <div className="replay">
        <p className="replay-line" aria-live="polite">
          <strong>Where it really was.</strong> {stepLabel(step)}
        </p>
        <div className="replay-controls">
          <button type="button" onClick={() => p.onStep(-1)} aria-label="Previous turn">
            ◀
          </button>
          <button type="button" className="primary-outline" onClick={p.onReplayToggle}>
            {p.replaying ? 'Pause' : 'Replay'}
          </button>
          <button type="button" onClick={() => p.onStep(1)} aria-label="Next turn">
            ▶
          </button>
        </div>
      </div>

      {p.onNextLevel && (
        <button type="button" className="primary big" onClick={p.onNextLevel}>
          Next level: it moves →
        </button>
      )}
      <button type="button" className={p.onNextLevel ? 'secondary big' : 'primary big'} onClick={p.onAgain}>
        Play again
      </button>

      <div className="share">
        <pre aria-label={`Your hunt: ${shareWords(p.outcomes)}`}>{share}</pre>
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(share);
              setCopied(true);
              p.onShared();
            } catch {
              setCopied(false);
            }
          }}
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <p className="fineprint">Prototype: this page knew where it was the whole time, like an ordinary game server. In the real game nobody does: it is encrypted on Ethereum, and this replay is checked onchain.</p>
      <FeedbackForm />
    </section>
  );
}

function FeedbackForm() {
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  const [fun, setFun] = useState(0);
  const [clarity, setClarity] = useState(0);
  const [pace, setPace] = useState(0);
  const [note, setNote] = useState('');
  const first = useRef<HTMLLegendElement>(null);
  const thanks = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (open) first.current?.focus();
  }, [open]);
  useEffect(() => {
    if (sent) thanks.current?.focus();
  }, [sent]);

  if (sent)
    return (
      <p className="fineprint" ref={thanks} tabIndex={-1} role="status">
        Thanks, saved for the playtest.
      </p>
    );
  if (!open)
    return (
      <button type="button" className="link" onClick={() => setOpen(true)}>
        Tell us how it felt (30 s)
      </button>
    );
  const scale = (label: string, value: number, set: (n: number) => void, low: string, high: string, ref?: typeof first) => (
    <fieldset className="scale">
      <legend ref={ref} tabIndex={ref ? -1 : undefined}>
        {label}
      </legend>
      {[1, 2, 3, 4, 5].map((n) => (
        <label key={n}>
          <input type="radio" name={label} checked={value === n} onChange={() => set(n)} aria-label={`${n}${n === 1 ? `, ${low}` : n === 5 ? `, ${high}` : ''}`} />
          <span aria-hidden="true">{n}</span>
        </label>
      ))}
      <span className="scale-ends" aria-hidden="true">
        {low} → {high}
      </span>
    </fieldset>
  );
  const ready = fun > 0 && clarity > 0 && pace > 0;
  return (
    <form
      className="feedback"
      onSubmit={(e) => {
        e.preventDefault();
        playtest.addFeedback({ fun, clarity, pace, note });
        setSent(true);
      }}
    >
      {scale('How fun was it?', fun, setFun, 'dull', 'loved it', first)}
      {scale('Was it clear what to do?', clarity, setClarity, 'confused', 'obvious')}
      {scale('How did the waiting feel?', pace, setPace, 'too slow', 'fine')}
      <label className="note">
        What confused or delighted you?
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
      </label>
      <button type="submit" className="primary" disabled={!ready} aria-describedby="save-hint">
        Save
      </button>
      {!ready && (
        <span id="save-hint" className="fineprint">
          Pick a number for each question to save.
        </span>
      )}
    </form>
  );
}
