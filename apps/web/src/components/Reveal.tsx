import { DIRS, DISTRICT_ONE, step as street, type Cell } from '@blackops/rules';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { SEPOLIA, addressUrl, docUrl, txUrl } from '../config';
import type { Model } from '../hunt/useHunt';
import { rich, t, useLocale, type MessageKey } from '../i18n';
import { cn } from '../ui/cn';
import { button, clueLine, iconButton, link, panel, row, verdict as verdictClass } from '../ui/styles';
import { cellName, chaseLine, closestCall } from '../words';
import { isPlaytest } from '../playtest';
import { Feedback, GiveFeedback } from './Feedback';

interface Props {
  model: Model;
  step: number;
  steps: number;
  replaying: boolean;
  onReplayToggle: () => void;
  onStep: (delta: number) => void;
  onNext: (() => void) | null;
  onAgain: () => void;
  onHome: () => void;
  onRetry: () => void;
  /** This capture beat the player's best on this level. */
  newBest: boolean;
}

export type CheckTone = 'ok' | 'bad' | 'busy' | 'idle';

/** A check's second line: why, or what went wrong. */
const NOTE = 'block text-[13px] text-ink-3';

const ICON: Record<CheckTone, string> = {
  ok: 'bg-ok text-white',
  bad: 'bg-hot text-white',
  busy: "bg-paper text-ink-3 after:size-2.5 after:animate-spin-fast after:rounded-full after:border-2 after:border-ink-3 after:border-t-transparent after:content-['']",
  idle: 'bg-paper text-ink-3',
};

export function Check({ tone, children }: { tone: CheckTone; children: ReactNode }) {
  return (
    <li className="flex items-start gap-2.5 text-[15px] leading-[1.4]">
      <span className={cn('grid size-5.5 flex-none place-items-center rounded-full text-[12px] font-extrabold', ICON[tone])} aria-hidden="true">
        {tone === 'ok' ? '✓' : tone === 'bad' ? '!' : tone === 'idle' ? 'i' : ''}
      </span>
      <span>{children}</span>
    </li>
  );
}

/** Who could see what during a game, in plain words: one line per party. */
export function WhoKnew({ lines, vars }: { lines: readonly MessageKey[]; vars?: Record<string, string> }) {
  useLocale();
  return (
    <section className="flex flex-col gap-2 rounded-card bg-paper p-4" aria-labelledby="who-knew">
      <h3 id="who-knew" className="m-0 text-[15px] font-bold">
        {t('knew.title')}
      </h3>
      <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[14px] leading-[1.45] text-ink-2 [&_b]:text-ink">
        {lines.map((key) => (
          <li key={key}>{rich(key, vars)}</li>
        ))}
      </ul>
    </section>
  );
}

/** A miss this near is worth pointing out; a farther one is not a close call. */
export const CLOSE = 3;

/**
 * G4, behind buildings: the one hideout where the Package and the Lookout get away from careful players most of the
 * time (docs/concept.md, paired runs). The map is part of HuntArena, so the reveal says so instead.
 */
const HARDEST = 5;
const HARDEST_CELL = DISTRICT_ONE.spawns[HARDEST]!;
const WAYS_IN = DIRS.map((d) => street(HARDEST_CELL, d, DISTRICT_ONE.walk)).filter((c): c is Cell => c !== null);

const external = (href: string) => (chunk: string) => (
  <a href={href} target="_blank" rel="noreferrer">
    {chunk}
  </a>
);

export function Reveal(p: Props) {
  useLocale();
  const { model } = p;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const [playtest] = useState(isPlaytest);
  const ending = model.ending;
  const reveal = ending?.reveal ?? null;
  const live = model.session?.engine === 'live';
  const last = model.outcomes.at(-1);
  const turn = model.outcomes.length;
  const verdict =
    model.status === 'captured' ? t(last?.action === 'catch' ? 'reveal.caught' : 'reveal.found', { turn }) : t(`reveal.escaped.${model.level.id}`);

  const closest = reveal ? closestCall(reveal.records) : null;
  const opening = !ending || ending.stage !== 'done';
  const openLabel = t(ending?.stage === 'closing' ? 'reveal.closing' : ending?.stage === 'opening' ? 'reveal.opening' : 'reveal.replaying');

  return (
    <section className={panel} aria-labelledby="verdict">
      <h2 id="verdict" className={cn(verdictClass, 'outline-none', model.status === 'captured' && 'text-ok')} ref={heading} tabIndex={-1}>
        {verdict}
      </h2>
      {p.newBest && (
        <p className="m-0 self-start rounded-full bg-yellow-soft px-3 py-1 text-[14px] font-[650] text-yellow-ink">
          {t('reveal.best', { level: t(`level.${model.level.id}.name`) })}
        </p>
      )}
      {reveal && model.status !== 'captured' && closest && closest.away <= CLOSE && <p className={clueLine}>{t('reveal.closest', { turn: closest.turn, count: closest.away })}</p>}
      {reveal?.spawnIndex === HARDEST && model.level.id !== 'courier' && (
        <p className={clueLine}>
          {t(model.status === 'captured' ? 'reveal.hard.caught' : `reveal.hard.${model.level.id}`, {
            cell: cellName(HARDEST_CELL),
            a: cellName(WAYS_IN[0]!),
            b: cellName(WAYS_IN[1]!),
          })}
        </p>
      )}

      {reveal && (
        <div className="flex items-center gap-2.5 text-[14px] text-ink-2">
          <button type="button" className={iconButton} aria-label={t('replay.prev')} onClick={() => p.onStep(-1)}>
            ‹
          </button>
          <button type="button" className={iconButton} aria-label={t(p.replaying ? 'replay.pause' : 'replay.play')} onClick={p.onReplayToggle}>
            {p.replaying ? '❚❚' : '▶'}
          </button>
          <button type="button" className={iconButton} aria-label={t('replay.next')} onClick={() => p.onStep(1)}>
            ›
          </button>
          <span className="flex-1 leading-[1.4] text-ink" aria-live="polite">
            {chaseLine(reveal.records, model.level, p.step)}
          </span>
        </div>
      )}

      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {live && (
          <Check tone={opening ? (ending?.error ? 'bad' : 'busy') : 'ok'}>
            {opening ? `${openLabel}…` : t('reveal.open')}
            {ending?.error && (
              <>
                <small className={NOTE}>{ending.error}</small>
                <button type="button" className={link()} onClick={p.onRetry}>
                  {t('common.tryAgain')}
                </button>
              </>
            )}
          </Check>
        )}
        {reveal && live && (
          <Check tone={reveal.cluesTrue && reveal.replayConsistent ? 'ok' : 'bad'}>
            {t(reveal.cluesTrue && reveal.replayConsistent ? 'reveal.cluesTrue' : 'reveal.mismatch')}
            <small className={NOTE}>{t('reveal.checkedHere')}</small>
          </Check>
        )}
        {reveal && live && ending?.verdict && (
          <Check
            tone={
              ending.verdict.state === 'consistent'
                ? 'ok'
                : ending.verdict.state === 'checking'
                  ? 'busy'
                  : ending.verdict.state === 'inconsistent'
                    ? 'bad'
                    : 'idle'
            }
          >
            {ending.verdict.state === 'checking' && t('reveal.auditing')}
            {ending.verdict.state === 'consistent' && rich('reveal.audited', undefined, { tx: external(txUrl(ending.verdict.tx)) })}
            {ending.verdict.state === 'inconsistent' && rich('reveal.auditMismatch', undefined, { tx: external(txUrl(ending.verdict.tx)) })}
            {ending.verdict.state === 'failed' && (
              <>
                {t('reveal.auditFailed')}
                <small className={NOTE}>{ending.verdict.error}</small>
              </>
            )}
          </Check>
        )}
        {!live && reveal && <Check tone="idle">{t('reveal.practice')}</Check>}
      </ul>

      {p.onNext && (
        <button type="button" className={button('yellow')} onClick={p.onNext}>
          {t('reveal.next')}
        </button>
      )}
      <div className={row}>
        <button type="button" className={button(p.onNext ? 'quiet' : 'ink')} onClick={p.onAgain}>
          {t('reveal.again')}
        </button>
        <button type="button" className={button('quiet')} onClick={p.onHome}>
          {t('common.menu')}
        </button>
      </div>

      {/* The next move comes first; who could see what follows it. */}
      {live && reveal && <WhoKnew lines={['knew.solo.you', 'knew.solo.contract', 'knew.solo.public', 'knew.solo.now']} />}

      {live && model.session && (
        <details className="border-t border-line pt-3 text-[14px]">
          <summary className="cursor-pointer font-semibold">{t('evidence.title')}</summary>
          <ol className="mt-2.5 mb-0 flex list-decimal flex-col gap-1.5 pl-4.5 text-ink-2">
            <li>{rich('evidence.hunt', { id: String(model.session.huntId) }, { a: external(addressUrl(SEPOLIA.arena)) })}</li>
            {model.session.startTx && <li>{rich('evidence.start', undefined, { tx: external(txUrl(model.session.startTx)) })}</li>}
            {model.outcomes.map((o) =>
              o.tx ? (
                <li key={o.turn}>{rich(o.action === 'scan' ? 'evidence.turnScan' : 'evidence.turnNet', { turn: o.turn }, { tx: external(txUrl(o.tx)) })}</li>
              ) : null
            )}
            {reveal?.finishTx && <li>{rich('evidence.finish', undefined, { tx: external(txUrl(reveal.finishTx)) })}</li>}
            {ending?.verdict?.state === 'consistent' && <li>{rich('evidence.audit', undefined, { tx: external(txUrl(ending.verdict.tx)) })}</li>}
          </ol>
          <p className="mt-2.5 mb-0 text-ink-2">{rich('evidence.trust', undefined, { a: external(docUrl('docs/trust-model.md')) })}</p>
        </details>
      )}

      {playtest ? (
        <Feedback />
      ) : (
        <GiveFeedback about={`Solo Hunt · ${model.level.name} · ${model.status} on turn ${turn} · ${live ? 'live' : 'practice'}`} />
      )}
    </section>
  );
}
