import { useEffect, useRef, useState } from 'react';
import { t, useLocale, type MessageKey } from '../i18n';
import { playtest, type Feedback as Answers } from '../playtest';
import { button, fine, link } from '../ui/styles';

type Crypto = NonNullable<Answers['crypto']>;

const CRYPTO: readonly (readonly [Crypto, MessageKey])[] = [
  ['never', 'feedback.crypto.never'],
  ['a little', 'feedback.crypto.little'],
  ['a lot', 'feedback.crypto.lot'],
];
const TEXTAREA = 'mt-1.5 w-full rounded-control border border-line p-2.5 text-[15px]';

const SCALE = 'm-0 flex flex-wrap items-center gap-1.5 border-0 p-0';
const LEGEND = 'mb-1.5 w-full text-[14px] font-semibold';
/** The radio stays in the page for keyboards and screen readers; the pill beside it is what you see. */
const RADIO = 'peer absolute opacity-0';
const PILL =
  'grid h-9.5 min-w-9.5 place-items-center rounded-control bg-paper px-2.5 text-[14px] font-semibold peer-checked:bg-ink peer-checked:text-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ink';

function Scale(p: { label: string; value: number; set: (n: number) => void; low: string; high: string }) {
  return (
    <fieldset className={SCALE}>
      <legend className={LEGEND}>{p.label}</legend>
      {[1, 2, 3, 4, 5].map((n) => (
        <label key={n} className="cursor-pointer">
          <input
            type="radio"
            className={RADIO}
            name={p.label}
            checked={p.value === n}
            onChange={() => p.set(n)}
            aria-label={`${n}${n === 1 ? `, ${p.low}` : n === 5 ? `, ${p.high}` : ''}`}
          />
          <span className={PILL} aria-hidden="true">
            {n}
          </span>
        </label>
      ))}
      <span className="w-full text-[12px] text-ink-3" aria-hidden="true">
        {p.low} → {p.high}
      </span>
    </fieldset>
  );
}

/** Thirty seconds of playtest feedback, kept with the play data in this browser. */
export function Feedback() {
  useLocale();
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  const [fun, setFun] = useState(0);
  const [clarity, setClarity] = useState(0);
  const [pace, setPace] = useState(0);
  const [crypto, setCrypto] = useState<Crypto | null>(null);
  const [difference, setDifference] = useState('');
  const [note, setNote] = useState('');
  const thanks = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (sent) thanks.current?.focus();
  }, [sent]);

  if (sent)
    return (
      <p className={fine} ref={thanks} tabIndex={-1} role="status">
        {t('feedback.thanks')}
      </p>
    );
  if (!open)
    return (
      <button type="button" className={link()} onClick={() => setOpen(true)}>
        {t('feedback.open')}
      </button>
    );
  const ready = fun > 0 && clarity > 0 && pace > 0 && crypto !== null;
  return (
    <form
      className="flex flex-col gap-3 border-t border-line pt-3.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (!crypto) return;
        playtest.addFeedback({ fun, clarity, pace, crypto, difference, note });
        setSent(true);
      }}
    >
      <Scale label={t('feedback.fun')} value={fun} set={setFun} low={t('feedback.fun.low')} high={t('feedback.fun.high')} />
      <Scale label={t('feedback.clarity')} value={clarity} set={setClarity} low={t('feedback.clarity.low')} high={t('feedback.clarity.high')} />
      <Scale label={t('feedback.pace')} value={pace} set={setPace} low={t('feedback.pace.low')} high={t('feedback.pace.high')} />
      <fieldset className={SCALE}>
        <legend className={LEGEND}>{t('feedback.crypto')}</legend>
        {CRYPTO.map(([c, label]) => (
          <label key={c} className="cursor-pointer">
            <input type="radio" className={RADIO} name="crypto" checked={crypto === c} onChange={() => setCrypto(c)} />
            <span className={PILL}>{t(label)}</span>
          </label>
        ))}
      </fieldset>
      <label>
        {t('feedback.difference')}
        <textarea className={TEXTAREA} value={difference} onChange={(e) => setDifference(e.target.value)} rows={2} />
      </label>
      <label>
        {t('feedback.note')}
        <textarea className={TEXTAREA} value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
      </label>
      <button type="submit" className={button()} disabled={!ready}>
        {t('feedback.save')}
      </button>
    </form>
  );
}
