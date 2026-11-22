import { RULES, type Action } from '@blackops/rules';
import { useEffect, useState } from 'react';
import type { Outcome, Pending, Phase } from '../useHunt';
import { BAND, cellName } from './Board';

export function describe(o: Outcome): { title: string; detail: string; tone: string } {
  if (o.kind === 'scan') {
    const b = BAND[o.band];
    return { title: b.name, detail: `${b.range} when you scanned from ${cellName(o.dest)}. It has moved one street since.`, tone: b.cls };
  }
  return o.hit
    ? { title: 'CAUGHT!', detail: `Your net at ${cellName(o.dest)} landed on it.`, tone: 'caught' }
    : { title: 'MISSED', detail: `It was not within 1 street of ${cellName(o.dest)}. Those cells are clear (for that turn).`, tone: 'miss' };
}

interface Props {
  phase: Phase;
  turn: number;
  netsLeft: number;
  selected: number | null;
  pending: Pending | null;
  planned: number | null;
  outcomes: readonly Outcome[];
  onAct: (a: Action) => void;
  onCancel: () => void;
  onPreview: (a: Action | null) => void;
}

export function TurnPanel(p: Props) {
  const last = p.outcomes.at(-1);
  return (
    <section className="panel" aria-label="Your turn">
      {p.phase === 'pending' && p.pending ? (
        <>
          <PendingView pending={p.pending} />
          <p className="tip">
            {p.planned === null ? (
              'While you wait: tap a lit street to plan your next move.'
            ) : (
              <>
                Next move planned: <strong>{cellName(p.planned)}</strong>. Scan or Net as soon as the answer lands.
              </>
            )}
          </p>
        </>
      ) : (
        <>
          {last && <Result outcome={last} />}
          {p.phase === 'choose' && (
            <p className="prompt">
              <strong>Move:</strong> tap a lit street, up to 2 away (or your own spot).
              <span className="tip">
                {p.turn === 0
                  ? 'Tip: scan first, it tells you how close the courier is.'
                  : 'Tip: it never steps next to you. Stand at the mouth of a dead end and it has nowhere to go.'}
              </span>
            </p>
          )}
          {p.phase === 'aim' && p.selected !== null && (
            <div className="actions">
              <p className="prompt">
                At <strong>{cellName(p.selected)}</strong>, then:
              </p>
              <button
                type="button"
                className="act scan"
                onClick={() => p.onAct('scan')}
                onMouseEnter={() => p.onPreview('scan')}
                onFocus={() => p.onPreview('scan')}
                onMouseLeave={() => p.onPreview(null)}
                onBlur={() => p.onPreview(null)}
              >
                <span className="act-title">Scan</span>
                <span className="act-sub">Hear how close it is. Only you hear it. (S)</span>
              </button>
              <button
                type="button"
                className="act net"
                disabled={p.netsLeft === 0}
                onClick={() => p.onAct('catch')}
                onMouseEnter={() => p.onPreview('catch')}
                onFocus={() => p.onPreview('catch')}
                onMouseLeave={() => p.onPreview(null)}
                onBlur={() => p.onPreview(null)}
              >
                <span className="act-title">Throw net</span>
                <span className="act-sub">
                  Catches it within 1 street. {p.netsLeft} of {RULES.nets} left. (N)
                </span>
              </button>
              <button type="button" className="link" onClick={p.onCancel}>
                Pick another street (Esc)
              </button>
            </div>
          )}
        </>
      )}
      <ol className="log" aria-label="Turn log">
        {p.outcomes.map((o) => {
          const d = describe(o);
          return (
            <li key={o.turn} className={d.tone}>
              <span className="log-turn">T{o.turn}</span> {o.kind === 'scan' ? 'Scan' : 'Net'} at {cellName(o.dest)} · <strong>{d.title}</strong>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function Result({ outcome }: { outcome: Outcome }) {
  const d = describe(outcome);
  return (
    <div className={`result ${d.tone}`} role="status">
      <span className="result-title">{d.title}</span>
      <span className="result-detail">{d.detail}</span>
    </div>
  );
}

function PendingView({ pending }: { pending: Pending }) {
  const [now, setNow] = useState(performance.now());
  useEffect(() => {
    const id = setInterval(() => setNow(performance.now()), 100);
    return () => clearInterval(id);
  }, []);
  return (
    <div className="pending" aria-live="polite">
      <p className="prompt">
        {pending.action === 'scan' ? 'Scanning' : 'Throwing the net'} at <strong>{cellName(pending.dest)}</strong>…
      </p>
      <ol className="stages">
        {pending.stages.map((s, i) => {
          const state = i < pending.stageIndex ? 'done' : i === pending.stageIndex ? 'active' : 'todo';
          const elapsed = state === 'active' ? Math.min(s.ms, now - pending.stageStartedAt) : state === 'done' ? s.ms : 0;
          return (
            <li key={s.label} className={state}>
              <span className="stage-label">{s.label}</span>
              <span className="stage-time">{state === 'todo' ? '' : `${(elapsed / 1000).toFixed(1)} s`}</span>
              {state === 'active' && <span className="stage-detail">{s.detail}</span>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
