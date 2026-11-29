import { useEffect, useRef, useState } from 'react';
import { playtest, type Feedback as Answers } from '../playtest';

type Crypto = NonNullable<Answers['crypto']>;

function Scale(p: { label: string; value: number; set: (n: number) => void; low: string; high: string }) {
  return (
    <fieldset className="scale">
      <legend>{p.label}</legend>
      {[1, 2, 3, 4, 5].map((n) => (
        <label key={n}>
          <input
            type="radio"
            name={p.label}
            checked={p.value === n}
            onChange={() => p.set(n)}
            aria-label={`${n}${n === 1 ? `, ${p.low}` : n === 5 ? `, ${p.high}` : ''}`}
          />
          <span aria-hidden="true">{n}</span>
        </label>
      ))}
      <span className="scale-ends" aria-hidden="true">
        {p.low} → {p.high}
      </span>
    </fieldset>
  );
}

/** Thirty seconds of playtest feedback, kept with the play data in this browser. */
export function Feedback() {
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  const [fun, setFun] = useState(0);
  const [clarity, setClarity] = useState(0);
  const [pace, setPace] = useState(0);
  const [crypto, setCrypto] = useState<Crypto | null>(null);
  const [note, setNote] = useState('');
  const thanks = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (sent) thanks.current?.focus();
  }, [sent]);

  if (sent)
    return (
      <p className="fine" ref={thanks} tabIndex={-1} role="status">
        Thanks! Saved with your play data.
      </p>
    );
  if (!open)
    return (
      <button type="button" className="link" onClick={() => setOpen(true)}>
        Tell us how it felt (30 s)
      </button>
    );
  const ready = fun > 0 && clarity > 0 && pace > 0 && crypto !== null;
  return (
    <form
      className="feedback"
      onSubmit={(e) => {
        e.preventDefault();
        if (!crypto) return;
        playtest.addFeedback({ fun, clarity, pace, crypto, note });
        setSent(true);
      }}
    >
      <Scale label="How fun was it?" value={fun} set={setFun} low="dull" high="loved it" />
      <Scale label="Was it clear what to do?" value={clarity} set={setClarity} low="confused" high="obvious" />
      <Scale label="How did the waiting feel?" value={pace} set={setPace} low="too slow" high="fine" />
      <fieldset className="scale">
        <legend>Do you use crypto?</legend>
        {(['never', 'a little', 'a lot'] as const).map((c) => (
          <label key={c}>
            <input type="radio" name="crypto" checked={crypto === c} onChange={() => setCrypto(c)} />
            <span>{c}</span>
          </label>
        ))}
      </fieldset>
      <label>
        What confused or delighted you?
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
      </label>
      <button type="submit" className="button" disabled={!ready}>
        Save
      </button>
    </form>
  );
}
