import { DISTRICT_ONE, RULES, caught, cells, legalDestinations, manhattan, type HuntStatus, type TurnRecord } from '@blackops/rules';
import { useState } from 'react';
import { playtest } from '../playtest';
import type { Outcome } from '../useHunt';
import { cellName } from './Board';

const EMOJI = { cold: '🔵', cool: '🟢', warm: '🟠', hot: '🔴', miss: '⭕', hit: '🎯' } as const;

export function trailOf(records: readonly TurnRecord[]): number[] {
  return records.length ? [records[0]!.targetBefore, ...records.map((r) => r.targetAfter)] : [];
}

function closestCall(records: readonly TurnRecord[]): { turn: number; distance: number; net: boolean } | null {
  let best: { turn: number; distance: number; net: boolean } | null = null;
  for (const r of records) {
    const d = manhattan(r.hunter, r.targetBefore);
    if (!best || d < best.distance) best = { turn: r.turn, distance: d, net: r.action === 'catch' };
  }
  return best;
}

/** The earliest turn on which some reachable net would have covered the courier, if the player missed it. */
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

function rating(status: HuntStatus, turns: number): string {
  if (status !== 'captured') return '';
  if (turns <= 4) return 'Bloodhound';
  if (turns <= 6) return 'Tracker';
  return 'Relentless';
}

export function shareText(status: HuntStatus, turns: number, outcomes: readonly Outcome[]): string {
  const line = outcomes
    .map((o) => (o.kind === 'scan' ? EMOJI[(['cold', 'cool', 'warm', 'hot'] as const)[o.band]] : o.hit ? EMOJI.hit : EMOJI.miss))
    .join('');
  const head = status === 'captured' ? `Caught it in ${turns}/${RULES.maxTurns}` : `It escaped (${RULES.maxTurns}/${RULES.maxTurns})`;
  return `BLACKOPS · The Underpass\n${head}\n${line}`;
}

interface Props {
  status: HuntStatus;
  records: readonly TurnRecord[];
  outcomes: readonly Outcome[];
  replayStep: number;
  replaying: boolean;
  onReplay: () => void;
  onStep: (delta: number) => void;
  onAgain: () => void;
  onShared: () => void;
}

export function EndPanel(p: Props) {
  const turns = p.records.length;
  const call = closestCall(p.records);
  const netsUsed = p.records.filter((r) => r.action === 'catch').length;
  const [copied, setCopied] = useState(false);
  const share = shareText(p.status, turns, p.outcomes);
  const trail = trailOf(p.records);
  const chance = firstChance(p.records);
  const stepLabel = (k: number): string => {
    if (k === 0) return `Start: ${cellName(trail[0]!)}`;
    const note = trail[k] === trail[k - 1] ? (k === turns && p.status === 'captured' ? ' (netted)' : ' (held still: no safe street)') : '';
    return `After turn ${k}: ${cellName(trail[k]!)}${note}`;
  };

  return (
    <section className="panel end" aria-label="Hunt over">
      <div className={`verdict ${p.status}`} role="status">
        <span className="verdict-title">{p.status === 'captured' ? `Caught on turn ${turns}!` : 'It got away.'}</span>
        {p.status === 'captured' ? (
          <span className="verdict-rating">{rating(p.status, turns)}</span>
        ) : (
          <span className="verdict-tip">It never steps next to you: stand at a dead end's mouth and it has nowhere to go.</span>
        )}
      </div>
      {p.status !== 'captured' && call && (
        <p className="closest">
          Closest call: turn {call.turn}, it was <strong>{call.distance} street{call.distance === 1 ? '' : 's'}</strong> from you
          {call.net && call.distance === 2 ? ', just outside your net' : ''}.
        </p>
      )}
      {chance && (
        <p className="closest">
          {p.status === 'captured' ? 'Faster: on' : 'Your best chance: on'} turn {chance.turn}, a net at{' '}
          <strong>{cellName(chance.at)}</strong> would {p.status === 'captured' ? 'already ' : ''}have caught it.
        </p>
      )}
      <p className="stats">
        {turns} turns · {netsUsed} of {RULES.nets} nets · {turns - netsUsed} scans
      </p>
      <p className="fineprint">Ranks: Bloodhound (caught by turn 4) · Tracker (by 6) · Relentless (by {RULES.maxTurns})</p>

      <div className="replay">
        <p className="prompt">
          <strong>The truth:</strong> where it really was.{' '}
          {trail.length > 0 && <span>{stepLabel(Math.min(p.replayStep, trail.length - 1))}</span>}
        </p>
        <div className="replay-controls">
          <button type="button" onClick={() => p.onStep(-1)} aria-label="Previous turn">
            ◀
          </button>
          <button type="button" className="primary-outline" onClick={p.onReplay}>
            {p.replaying ? 'Replaying…' : 'Replay its trail'}
          </button>
          <button type="button" onClick={() => p.onStep(1)} aria-label="Next turn">
            ▶
          </button>
        </div>
        <p className="fineprint">Prototype: the courier lived in your browser. Onchain it is a ciphertext, and this trail is decrypted and audited by the contract.</p>
      </div>

      <div className="share">
        <pre aria-label="Shareable result">{share}</pre>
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
          {copied ? 'Copied' : 'Copy result'}
        </button>
      </div>

      <button type="button" className="primary big" onClick={p.onAgain}>
        Hunt again
      </button>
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
  if (sent) return <p className="fineprint">Thanks, saved for the playtest.</p>;
  if (!open)
    return (
      <button type="button" className="link" onClick={() => setOpen(true)}>
        Tell us how it felt (30 s)
      </button>
    );
  const scale = (label: string, value: number, set: (n: number) => void, low: string, high: string) => (
    <fieldset className="scale">
      <legend>{label}</legend>
      <span className="scale-end">{low}</span>
      {[1, 2, 3, 4, 5].map((n) => (
        <label key={n}>
          <input type="radio" name={label} checked={value === n} onChange={() => set(n)} />
          <span>{n}</span>
        </label>
      ))}
      <span className="scale-end">{high}</span>
    </fieldset>
  );
  return (
    <form
      className="feedback"
      onSubmit={(e) => {
        e.preventDefault();
        playtest.addFeedback({ fun, clarity, pace, note });
        setSent(true);
      }}
    >
      {scale('Fun', fun, setFun, 'dull', 'loved it')}
      {scale('Clear what to do', clarity, setClarity, 'confused', 'obvious')}
      {scale('Pace', pace, setPace, 'too slow', 'just right')}
      <label className="note">
        What confused or delighted you?
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
      </label>
      <button type="submit" className="primary" disabled={!fun || !clarity || !pace}>
        Save
      </button>
    </form>
  );
}
