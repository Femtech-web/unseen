import { useEffect, useRef, useState } from 'react';
import { REPO_URL } from '../config';
import { t, useLocale, type MessageKey } from '../i18n';
import { playtest, type Feedback as Answers } from '../playtest';
import { cn } from '../ui/cn';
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
  'grid h-9.5 min-w-9.5 place-items-center rounded-control bg-paper px-2.5 text-[14px] font-semibold peer-checked:bg-ink peer-checked:text-bg peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ink';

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

/**
 * Feedback from anyone, if they want to give it: a rating and a note, sent as a GitHub issue on the public repository
 * (the game has no server to receive it). `about` says where it came from, in English, for us.
 */
export function GiveFeedback({ about }: { about: string }) {
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [rating, setRating] = useState(0);
  const [note, setNote] = useState('');
  const [sent, setSent] = useState(false);
  if (sent)
    return (
      <p className={cn(fine, 'text-left')} role="status">
        {t('feedback.sent')}
      </p>
    );
  if (!open)
    return (
      <button type="button" className={cn(link(), 'self-start text-[14px]')} onClick={() => setOpen(true)}>
        {t('feedback.give')}
      </button>
    );
  const send = () => {
    const body = [`Rating: ${rating}/5`, `Where: ${about}`, `Language: ${locale} · Screen: ${innerWidth}×${innerHeight}`, '', note.trim()].join('\n');
    window.open(`${REPO_URL}/issues/new?title=${encodeURIComponent(`Feedback: ${rating}/5`)}&body=${encodeURIComponent(body)}`, '_blank', 'noopener');
    setSent(true);
  };
  return (
    <form
      className="flex flex-col gap-3 rounded-card border border-line p-3.5"
      aria-label={t('feedback.give')}
      onSubmit={(e) => {
        e.preventDefault();
        if (rating) send();
      }}
    >
      <Scale label={t('feedback.rate')} value={rating} set={setRating} low={t('feedback.fun.low')} high={t('feedback.fun.high')} />
      <label className="text-[14px] font-semibold">
        {t('feedback.comment')}
        <textarea className={TEXTAREA} value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={2000} />
      </label>
      <div className="flex gap-2 *:flex-1">
        <button type="submit" className={button()} disabled={!rating}>
          {t('feedback.send')}
        </button>
        <button type="button" className={button('quiet')} onClick={() => setOpen(false)}>
          {t('common.close')}
        </button>
      </div>
    </form>
  );
}

/** The playtest's thirty seconds of questions, kept with the play data in this browser. Playtest mode only. */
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
