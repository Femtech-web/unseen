import { useEffect, useState } from 'react';
import { addressUrl, docUrl } from '../config';
import { askToRead, openPublic } from '../engine/live/fhe';
import { guestWallet } from '../engine/live/wallet';
import { rich, t, useLocale } from '../i18n';
import { cn } from '../ui/cn';
import { button, mono, result } from '../ui/styles';

type Attempt =
  | { state: 'idle' }
  | { state: 'trying' }
  | { state: 'refused' | 'unanswered'; why: string }
  | { state: 'read'; value: string };

/** Only the access-control answer counts as a refusal: a network error proves nothing either way. */
const REFUSAL = /not allowed|not authori[sz]ed/i;

function useAttempt(run: () => Promise<unknown>): [Attempt, () => void] {
  const [attempt, setAttempt] = useState<Attempt>({ state: 'idle' });
  const go = () => {
    setAttempt({ state: 'trying' });
    run().then(
      (value) => setAttempt({ state: 'read', value: JSON.stringify(value, (_, v: unknown) => (typeof v === 'bigint' ? v.toString() : v)) }),
      (error: unknown) => {
        const why = error instanceof Error ? error.message : String(error);
        setAttempt({ state: REFUSAL.test(why) ? 'refused' : 'unanswered', why });
      }
    );
  };
  return [attempt, go];
}

const TEXT = 'm-0 text-[15px] leading-normal text-ink-2';

/** What a peek is aimed at: a Solo Hunt's hiding place, or the friend's square this turn in a Getaway. */
export interface PeekTarget {
  readonly kind: 'hunt' | 'route';
  readonly contract: string;
  readonly load: () => Promise<string>;
  /** The friend being hunted, for a route. */
  readonly name?: string;
}

function Outcome({ attempt, route, name }: { attempt: Attempt; route: boolean; name: string }) {
  if (attempt.state === 'trying') return <div className={result(false)}>{t('peek.asking')}</div>;
  if (attempt.state === 'refused' || attempt.state === 'unanswered')
    return (
      <div className={result(attempt.state === 'refused')}>
        {attempt.state === 'unanswered' ? rich('peek.unanswered') : rich(route ? 'peek.route.refused' : 'peek.refused', { name })}
        <span className={mono}>
          <br />
          {attempt.why.slice(0, 180)}
        </span>
      </div>
    );
  if (attempt.state === 'read')
    return (
      <div className={result(false)}>
        {rich('peek.answered')} <span className={mono}>{attempt.value}</span>
      </div>
    );
  return null;
}

/**
 * The skeptic's panel: the secret is right there on Ethereum, as a handle anyone can see. Try to read it, for real:
 * in public, then with a key. In a Getaway the key is the hunter's own, the one person the route is hidden from.
 */
export function Peek({ target, onClose }: { target: PeekTarget | null; onClose: () => void }) {
  useLocale();
  const route = target?.kind === 'route';
  const name = route ? (target.name ?? '') : '';
  const [handle, setHandle] = useState<string | null>(null);
  useEffect(() => {
    if (!target) return;
    void target.load().then(setHandle);
  }, [target]);
  const [publicTry, tryPublic] = useAttempt(() => openPublic([handle!], 0));
  const [keyTry, tryKey] = useAttempt(() => askToRead(handle!, target!.contract, route ? guestWallet() : undefined));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const contractLink = (chunk: string) =>
    target ? (
      <a href={addressUrl(target.contract)} target="_blank" rel="noreferrer">
        {chunk}
      </a>
    ) : (
      chunk
    );

  return (
    <div
      className="fixed inset-0 z-20 flex items-end justify-center bg-shade/45"
      role="dialog"
      aria-modal="true"
      aria-labelledby="peek-title"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="flex max-h-[88dvh] w-full max-w-[520px] flex-col gap-3.5 overflow-auto rounded-t-[22px] bg-bg px-4 pt-5 pb-7">
        <h2 id="peek-title" className="m-0 text-[22px] font-bold tracking-[-0.02em]">
          {route ? t('peek.route.title', { name }) : t('peek.title')}
        </h2>
        {!target ? (
          <p className={TEXT}>{t('peek.practice')}</p>
        ) : (
          <>
            <p className={TEXT}>{rich(route ? 'peek.route.stored' : 'peek.stored', { name }, { a: contractLink })}</p>
            <div className={cn('rounded-control bg-paper px-3.5 py-3 leading-[1.45]', mono)}>{handle ?? t('peek.reading')}</div>
            <p className={TEXT}>{t(route ? 'peek.route.tryIt' : 'peek.tryIt', { name })}</p>
            <button type="button" className={button('quiet')} disabled={!handle || publicTry.state === 'trying'} onClick={tryPublic}>
              {t('peek.public')}
            </button>
            <Outcome attempt={publicTry} route={route} name={name} />
            <button type="button" className={button('quiet')} disabled={!handle || keyTry.state === 'trying'} onClick={tryKey}>
              {t(route ? 'peek.route.you' : 'peek.stranger')}
            </button>
            <Outcome attempt={keyTry} route={route} name={name} />
            <p className={TEXT}>{t(route ? 'peek.route.glass' : 'peek.glass', { name })}</p>
          </>
        )}
        <p className={TEXT}>
          <a href={docUrl('docs/trust-model.md')} target="_blank" rel="noreferrer">
            {t('peek.proves')}
          </a>
          {' · '}
          <a href={docUrl('docs/examiner.md')} target="_blank" rel="noreferrer">
            {t('peek.examine')}
          </a>
        </p>
        <button type="button" className={button()} onClick={onClose}>
          {t(route ? 'peek.route.back' : 'peek.back')}
        </button>
      </div>
    </div>
  );
}
