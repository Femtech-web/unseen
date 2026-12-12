import { Wallet, type BaseWallet } from 'ethers';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { addressUrl, docUrl } from '../config';
import { askToRead, openPublic } from '../engine/live/fhe';
import { guestWallet } from '../engine/live/wallet';
import { rich, t, useLocale, type MessageKey } from '../i18n';
import { cn } from '../ui/cn';
import { button, iconButton, link, mono } from '../ui/styles';

type Attempt =
  | { state: 'idle' }
  | { state: 'trying' }
  | { state: 'refused' | 'unanswered'; why: string }
  | { state: 'read'; value: string };

/** Only the access-control answer counts as a refusal: a network error or a timeout proves nothing either way. */
const REFUSAL = /not allowed|not authori[sz]ed/i;
const ANSWER_MS = 30_000;

function useAttempt(run: () => Promise<unknown>): [Attempt, () => void] {
  const [attempt, setAttempt] = useState<Attempt>({ state: 'idle' });
  const go = () => {
    setAttempt({ state: 'trying' });
    const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`No answer within ${ANSWER_MS / 1000} s.`)), ANSWER_MS));
    Promise.race([run(), timeout]).then(
      (value) => setAttempt({ state: 'read', value: JSON.stringify(value, (_, v: unknown) => (typeof v === 'bigint' ? v.toString() : v)) }),
      (error: unknown) => {
        const why = error instanceof Error ? error.message : String(error);
        setAttempt({ state: REFUSAL.test(why) ? 'refused' : 'unanswered', why });
      }
    );
  };
  return [attempt, go];
}

const TEXT = 'm-0 text-[15px] leading-normal text-ink-2 [&_b]:text-ink';

/** What a peek is aimed at: a Solo Hunt's hiding place, or the friend's square this turn in a Getaway. */
export interface PeekTarget {
  readonly kind: 'hunt' | 'route';
  readonly contract: string;
  readonly load: () => Promise<string>;
  /** The friend being hunted, for a route. */
  readonly name?: string;
}

/** The mark beside a step: its number until it is tried, then how it went. */
function Mark({ n, attempt }: { n: number; attempt: Attempt }) {
  const [tone, glyph] =
    attempt.state === 'refused' ? ['bg-ok text-white', '✓'] : attempt.state === 'read' ? ['bg-hot text-white', '!'] : ['bg-paper text-ink', String(n)];
  return (
    <span className={cn('grid size-6.5 flex-none place-items-center rounded-full text-[13px] font-extrabold', tone)} aria-hidden="true">
      {glyph}
    </span>
  );
}

/** One real request to Zama's decryption network, and its answer in plain words. */
function Try({ n, title, blocked, attempt, ready, onTry, name }: { n: number; title: MessageKey; blocked: MessageKey; attempt: Attempt; ready: boolean; onTry: () => void; name: string }) {
  const tried = attempt.state === 'refused' || attempt.state === 'read';
  return (
    <li className="flex flex-col gap-2.5 rounded-card border border-line p-3.5">
      <div className="flex items-center gap-2.5">
        <Mark n={n} attempt={attempt} />
        <b className="text-[15px] leading-[1.35]">{t(title, { name })}</b>
      </div>
      <div aria-live="polite" className="flex flex-col gap-2.5">
        {attempt.state === 'refused' && <p className={cn(TEXT, '[&_b]:text-ok')}>{rich(blocked, { name })}</p>}
        {attempt.state === 'unanswered' && <p className={cn(TEXT, 'rounded-control bg-paper px-3 py-2.5')}>{rich('peek.unanswered')}</p>}
        {attempt.state === 'read' && (
          <p className={cn(TEXT, 'rounded-control bg-alert px-3 py-2.5 text-alert-ink')}>
            {rich('peek.answered')} <span className={mono}>{attempt.value}</span>
          </p>
        )}
      </div>
      {!tried && (
        <button type="button" className={button('quiet')} disabled={!ready || attempt.state === 'trying'} onClick={onTry}>
          {attempt.state === 'trying' ? t('peek.asking') : t(attempt.state === 'unanswered' ? 'common.tryAgain' : 'peek.try')}
        </button>
      )}
    </li>
  );
}

/** The raw evidence, for whoever wants it: the handle, who asked, and exactly what the network said. */
function Response({ contract, handle, asker, publicTry, keyTry }: { contract: string; handle: string | null; asker: string; publicTry: Attempt; keyTry: Attempt }) {
  const said = (a: Attempt) =>
    a.state === 'refused' || a.state === 'unanswered' ? a.why : a.state === 'read' ? a.value : a.state === 'trying' ? t('peek.asking') : t('peek.notAsked');
  const row = (label: string, value: ReactNode) => (
    <div className="flex flex-col gap-0.5">
      <dt className="text-[13px] font-semibold text-ink [overflow-wrap:anywhere]">{label}</dt>
      <dd className={cn(mono, 'm-0 text-ink-2')}>{value}</dd>
    </div>
  );
  return (
    <details className="rounded-card bg-paper px-3.5 py-3 text-[14px]">
      <summary className="cursor-pointer font-semibold">{t('peek.details')}</summary>
      <dl className="mt-2.5 mb-0 flex flex-col gap-2.5">
        {row(
          t('peek.detail.contract'),
          <a href={addressUrl(contract)} target="_blank" rel="noreferrer">
            {contract}
          </a>
        )}
        {row(t('peek.detail.handle'), handle ?? t('peek.reading'))}
        {row(t('peek.detail.public'), said(publicTry))}
        {row(t('peek.detail.key', { address: asker }), said(keyTry))}
      </dl>
    </details>
  );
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
  // Right after a hunt starts, a lagging node can answer with an empty slot. A refusal for that proves nothing, so
  // nothing can be asked until a real handle comes back.
  useEffect(() => {
    if (!target) return;
    let live = true;
    void (async () => {
      for (let attempt = 0; attempt < 15 && live; attempt++) {
        const found = await target.load().catch(() => null);
        if (found && !/^0x0*$/.test(found)) return live && setHandle(found);
        await new Promise((resolve) => setTimeout(resolve, 2_000));
      }
    })();
    return () => {
      live = false;
    };
  }, [target]);
  // A stranger is a brand-new key; in a Getaway it is the hunter's own guest key.
  const asker: BaseWallet = useMemo(() => (route ? guestWallet() : Wallet.createRandom()), [route]);
  const [publicTry, tryPublic] = useAttempt(() => openPublic([handle!], 0));
  const [keyTry, tryKey] = useAttempt(() => askToRead(handle!, target!.contract, asker));
  const held = publicTry.state === 'refused' && keyTry.state === 'refused';

  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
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
      className="fixed inset-0 z-20 flex items-end justify-center bg-shade/45 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="peek-title"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="flex max-h-[min(92dvh,800px)] w-full max-w-[540px] flex-col overflow-hidden rounded-t-[22px] bg-bg sm:rounded-[22px]">
        <div className="flex flex-none items-center gap-2 border-b border-line px-4 py-3">
          <h2 id="peek-title" ref={heading} tabIndex={-1} className="m-0 flex-1 text-[20px] font-bold tracking-[-0.02em] outline-none">
            {route ? t('peek.route.title', { name }) : t('peek.title')}
          </h2>
          <button type="button" className={iconButton} aria-label={t('common.close')} onClick={onClose}>
            <span aria-hidden="true">✕</span>
          </button>
        </div>
        <div className="flex flex-col gap-3.5 overflow-y-auto overscroll-contain px-4 pt-4 pb-6">
          {!target ? (
            <p className={TEXT}>{t('peek.practice')}</p>
          ) : (
            <>
              <p className="m-0 text-[17px] leading-[1.4] font-semibold">{t(route ? 'peek.route.intro' : 'peek.intro', { name })}</p>
              <p className={TEXT}>{rich(route ? 'peek.route.stored' : 'peek.stored', { name }, { a: contractLink })}</p>
              <ol className="m-0 flex list-none flex-col gap-2.5 p-0">
                <Try n={1} title="peek.public.title" blocked="peek.public.blocked" attempt={publicTry} ready={!!handle} onTry={tryPublic} name={name} />
                <Try
                  n={2}
                  title={route ? 'peek.route.you.title' : 'peek.stranger.title'}
                  blocked={route ? 'peek.route.you.blocked' : 'peek.stranger.blocked'}
                  attempt={keyTry}
                  ready={!!handle}
                  onTry={tryKey}
                  name={name}
                />
              </ol>
              {held && (
                <p className="m-0 rounded-card bg-yellow-soft px-3.5 py-3 text-[15px] leading-normal text-ink" role="status">
                  {rich(route ? 'peek.route.held' : 'peek.held', { name })}
                </p>
              )}
              <p className={TEXT}>{t(route ? 'peek.route.glass' : 'peek.glass', { name })}</p>
              <Response contract={target.contract} handle={handle} asker={asker.address} publicTry={publicTry} keyTry={keyTry} />
            </>
          )}
          <p className={cn(TEXT, 'flex flex-wrap gap-x-4 gap-y-1 text-[14px]')}>
            <a className={link()} href={docUrl('docs/trust-model.md')} target="_blank" rel="noreferrer">
              {t('peek.proves')}
            </a>
            <a className={link()} href={docUrl('docs/examiner.md')} target="_blank" rel="noreferrer">
              {t('peek.examine')}
            </a>
          </p>
          <button type="button" className={button()} onClick={onClose}>
            {t(route ? 'peek.route.back' : 'peek.back')}
          </button>
        </div>
      </div>
    </div>
  );
}
