import { type TranscriptCheck } from '@blackops/rules';
import { useEffect, useState } from 'react';
import { Board } from '../components/Board';
import { useSeconds } from '../components/HuntHud';
import { CLOSE, WhoKnew } from '../components/Reveal';
import { TopBar } from '../components/TopBar';
import { SEPOLIA, addressUrl } from '../config';
import { openHunt, readHunt, type PublicHunt as Hunt } from '../engine/live/arena';
import { Check, Checks, NARROW, SMALL, firstLine } from '../getaway/parts';
import { t, useLocale } from '../i18n';
import { cn } from '../ui/cn';
import {
  app,
  button,
  clue as clueClass,
  clueLine,
  clueWaiting,
  clueWord,
  elapsed,
  lede,
  link,
  narrow,
  shimmer,
  split,
  splitBoard,
  splitLast,
  splitRest,
  splitTop,
  stack,
  title,
} from '../ui/styles';
import { chaseLine, closestCall } from '../words';
import { frameAt } from './record';

const parseHuntId = (text: string): bigint | null => (/^[1-9]\d{0,8}$/.test(text) ? BigInt(text) : null);

/** A finished Solo Hunt for anyone with the link: its record opened and replayed in this browser. */
export function PublicHunt({ idText }: { idText: string }) {
  useLocale();
  const id = parseHuntId(idText);
  const [hunt, setHunt] = useState<Hunt | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (id === null) return;
    let live = true;
    setError(null);
    readHunt(id)
      .then((h) => live && setHunt(h))
      .catch((e: unknown) => live && setError(firstLine(e)));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idText, attempt]);

  const retry = () => setAttempt(attempt + 1);
  return (
    <main className={app}>
      <TopBar badge={{ text: t('home.solo.name'), live: true }} language help="result" />
      {id === null ? (
        <Note heading={t('hunt.public.broken')} />
      ) : !hunt ? (
        <Note
          heading={t(error ? 'getaway.note.silent' : 'hunt.public.finding', { id: String(id) })}
          line={error ?? t('getaway.note.reading')}
          busy={!error}
          onRetry={error ? retry : undefined}
        />
      ) : hunt.status === 'none' ? (
        <Note heading={t('hunt.public.none', { id: String(id) })} line={t('hunt.public.noneLine')} />
      ) : hunt.status === 'active' ? (
        <Note heading={t('hunt.public.active')} line={t('hunt.public.activeLine')} />
      ) : (
        <Replayed id={id} hunt={hunt} />
      )}
    </main>
  );
}

function Note({ heading, line, busy = false, onRetry }: { heading: string; line?: string; busy?: boolean; onRetry?: (() => void) | undefined }) {
  return (
    <section className={cn(stack, narrow)}>
      <h1 className={title}>{heading}</h1>
      {line && (
        <p className={lede} role="status" aria-live="polite">
          {line}
        </p>
      )}
      {busy && (
        <div className="h-1 overflow-hidden rounded-full bg-paper after:block after:h-full after:w-1/3 after:animate-pulse after:bg-ink-3 after:content-['']" />
      )}
      {onRetry ? (
        <button type="button" className={button()} onClick={onRetry}>
          {t('common.tryAgain')}
        </button>
      ) : (
        !busy && <PlayLink />
      )}
    </section>
  );
}

const PlayLink = () => (
  <a className={cn(button('yellow'), 'text-center no-underline')} href="/">
    {t('hunt.public.play')}
  </a>
);

function Replayed({ id, hunt }: { id: bigint; hunt: Hunt }) {
  const [check, setCheck] = useState<TranscriptCheck | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [startedAt] = useState(() => performance.now());
  const seconds = useSeconds(check || error ? null : startedAt);

  useEffect(() => {
    let live = true;
    setError(null);
    openHunt(id, hunt)
      .then((c) => live && setCheck(c))
      .catch((e: unknown) => live && setError(firstLine(e)));
    return () => {
      live = false;
    };
  }, [id, hunt, attempt]);

  if (!check)
    return (
      <section className={cn(stack, narrow)}>
        <div className={clueClass} role="status" aria-live="polite">
          <span className={clueWaiting}>{error ? t('hunt.public.openFailed') : `${t('reveal.opening')}…`}</span>
          <span className={clueLine}>
            {error ?? t('getaway.result.openingLine')} {!error && <span className={elapsed}>{t('common.seconds', { count: seconds })}</span>}
          </span>
          {!error && <div className={shimmer} />}
        </div>
        {error && (
          <button type="button" className={button()} onClick={() => setAttempt(attempt + 1)}>
            {t('common.tryAgain')}
          </button>
        )}
      </section>
    );
  return <Shown id={id} hunt={hunt} check={check} />;
}

function Shown({ id, hunt, check }: { id: bigint; hunt: Hunt; check: TranscriptCheck }) {
  useLocale();
  const steps = check.records.length;
  const [step, setStep] = useState(steps);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!playing) return;
    if (step >= steps) {
      setPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => setStep(step + 1), 1100);
    return () => window.clearTimeout(timer);
  }, [playing, step, steps]);
  const toggle = () => {
    if (playing) return setPlaying(false);
    if (step >= steps) setStep(0);
    setPlaying(true);
  };

  const captured = hunt.status === 'captured';
  const last = check.records.at(-1);
  const headline = captured
    ? t(last?.action === 'catch' ? 'hunt.public.caught' : 'hunt.public.found', { turn: hunt.turns })
    : hunt.status === 'escaped'
    ? t('hunt.public.escaped')
    : t('hunt.public.abandoned', { count: hunt.turns });
  const closest = closestCall(check.records);
  const frame = frameAt(check, step);
  const onchain = hunt.verdict;

  return (
    <section className={split}>
      <div className={splitTop}>
        <div className={clueClass}>
          <h1 className={cn(clueWord(captured ? 'found' : undefined, SMALL), 'm-0')}>{headline}</h1>
          <div className={clueLine}>{t('hunt.public.which', { id: String(id), level: t(`level.${hunt.level.id}.name`) })}</div>
          {!captured && closest && closest.away <= CLOSE && (
            <div className={clueLine}>{t('reveal.closest', { turn: closest.turn, count: closest.away })}</div>
          )}
        </div>
      </div>
      <div className={splitBoard}>
        <Board
          hunter={frame.hunter}
          legal={0n}
          planned={null}
          mode="scan"
          possible={null}
          outcomes={frame.outcomes}
          trail={frame.trail}
          courier={frame.target}
          caught={captured && step === steps}
          ring={null}
          interactive={false}
          thinking={false}
          focusSignal={0}
          label={t('hunt.board')}
          onActivate={() => undefined}
          onMode={() => undefined}
        />
      </div>
      <div className={splitRest}>
        <p className="m-0 leading-[1.4] text-ink" aria-live="polite">
          {chaseLine(check.records, hunt.level, step, 'viewer')}
        </p>
        <div className="flex items-center gap-2.5">
          <button type="button" className={button('quiet')} onClick={toggle}>
            {t(playing ? 'replay.pause' : 'replay.play')}
          </button>
          <button type="button" className={NARROW} disabled={step === 0} onClick={() => setStep(step - 1)} aria-label={t('replay.prev')}>
            ‹
          </button>
          <button type="button" className={NARROW} disabled={step >= steps} onClick={() => setStep(step + 1)} aria-label={t('replay.next')}>
            ›
          </button>
        </div>
      </div>
      <div className={splitLast}>
        <Checks>
          <Check tone={check.consistent ? 'ok' : 'bad'}>{t(check.consistent ? 'hunt.public.consistent' : 'reveal.mismatch')}</Check>
          <Check tone={onchain === 'consistent' ? 'ok' : onchain === 'inconsistent' ? 'bad' : 'idle'}>
            {t(
              onchain === 'consistent'
                ? 'getaway.result.checked'
                : onchain === 'inconsistent'
                ? 'getaway.result.checkedBad'
                : 'getaway.result.unchecked'
            )}
          </Check>
        </Checks>
        <PlayLink />
        <WhoKnew lines={['knew.solo.viewer.hunter', 'knew.solo.contract', 'knew.solo.viewer.public', 'knew.solo.now']} />
        <a className={cn(link(), 'self-center')} href={addressUrl(SEPOLIA.arena)} target="_blank" rel="noreferrer">
          {t('getaway.result.etherscan')}
        </a>
      </div>
    </section>
  );
}
