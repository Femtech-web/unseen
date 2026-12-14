import { RULES, colOf, manhattan, rowOf, type Cell } from '@blackops/rules';
import { useEffect, useState, type ReactNode } from 'react';
import { Board } from '../components/Board';
import { Check, type CheckTone } from '../components/Reveal';
import { txUrl } from '../config';
import type { Verdict } from '../engine/types';
import { sentences, t, useLocale, type MessageKey } from '../i18n';
import { playtest } from '../playtest';
import { cn } from '../ui/cn';
import { button, clue as clueClass, clueLine, clueWord, input, link, row, splitBoard, splitRest } from '../ui/styles';
import { bandOf, directionKey } from '../words';
import { map, routeTurns, turnNote, turnsLabel, type TurnResult } from './route';

export const SMALL = 'text-[24px]';
export const STRIP = 'flex items-center justify-between text-[13px] text-ink-2';
export const LIST = 'm-0 flex flex-col gap-2 pl-5 text-[15px] leading-[1.45]';
export const TOOL = 'disabled:cursor-default disabled:opacity-40';
const QUESTION = 'text-[14px] text-ink-2';
/** A square button beside a full-width one, for stepping a replay. */
export const NARROW =
  'flex-[0_0_52px] rounded-[14px] border-0 bg-paper py-[15px] text-[16px] font-[650] text-ink disabled:cursor-default disabled:opacity-50';

export function NetPips({ left }: { left: number }) {
  return (
    <span className="inline-flex items-center gap-1.25" role="img" aria-label={t('hunt.netsLeft', { count: left })}>
      {Array.from({ length: RULES.nets }, (_, k) => (
        <span key={k} className={cn('size-2.25 rounded-full border-[1.5px] border-ink', k < left && 'bg-ink')} />
      ))}
    </span>
  );
}

/**
 * Numbers each square with the turns the hider is there (2·3 means: waits there on turns 2 and 3). A replay marks
 * the turn it shows (`current`) and dims the squares the hider had not reached by then (after turn `reached`).
 */
export function RouteMarks({
  route,
  start = true,
  current,
  reached,
}: {
  route: readonly Cell[];
  start?: boolean;
  current?: number;
  reached?: number;
}) {
  const at = routeTurns(route);
  return (
    <div className="pointer-events-none absolute inset-0 grid grid-cols-8 grid-rows-8 gap-1 p-1.5" aria-hidden="true">
      {start && (
        <span
          className="self-center justify-self-center text-[10px] font-semibold text-ink-3"
          style={{ gridRow: rowOf(map.hunterStart) + 1, gridColumn: colOf(map.hunterStart) + 1 }}
        >
          {t('getaway.plan.friendMark')}
        </span>
      )}
      {[...at].map(([c, turns]) => (
        <span
          key={c}
          className={cn(
            'z-4 mt-0.75 ml-1 self-start justify-self-start text-[11px] font-[750] tabular-nums',
            current !== undefined && turns.includes(current)
              ? 'rounded-[4px] bg-ink px-1 text-bg'
              : reached !== undefined && turns[0]! > reached
                ? 'text-ink-3'
                : 'text-ink'
          )}
          style={{ gridRow: rowOf(c) + 1, gridColumn: colOf(c) + 1 }}
        >
          {turnsLabel(turns)}
        </span>
      ))}
    </div>
  );
}

export function ShareLink({ link: url, message, onShared }: { link: string; message: string; onShared?: () => void }) {
  useLocale();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${message} ${url}`);
      setCopied(true);
      onShared?.();
    } catch {
      setCopied(false);
    }
  };
  const canShare = typeof navigator.share === 'function';
  return (
    <div className="flex flex-col gap-2">
      <input
        className="w-full rounded-control border border-line bg-bg px-3.5 py-3 text-[13px] text-ink-2"
        readOnly
        value={url}
        onFocus={(e) => e.target.select()}
        aria-label={t('getaway.share.link')}
      />
      <div className={row}>
        {canShare && (
          <button
            type="button"
            className={button('yellow')}
            onClick={() =>
              navigator
                .share({ text: message, url })
                .then(onShared)
                .catch(() => undefined)
            }
          >
            {t('getaway.share.share')}
          </button>
        )}
        <button type="button" className={button(canShare ? 'quiet' : 'yellow')} onClick={copy}>
          {t(copied ? 'getaway.share.copied' : 'getaway.share.copy')}
        </button>
      </div>
    </div>
  );
}

export function Checks({ children }: { children: ReactNode }) {
  return <ul className="m-0 flex list-none flex-col gap-2.5 p-0">{children}</ul>;
}
export { Check, type CheckTone };

export const TxLink = ({ hash, children }: { hash: string; children: ReactNode }) => (
  <a className={link()} href={txUrl(hash)} target="_blank" rel="noreferrer">
    {children}
  </a>
);

/** Who this browser is in a chase. Every line about the chase is written from that side. */
export type Role = 'hunter' | 'hider' | 'viewer';

/** A name for messages, also capitalised for the ones that open with it. */
export const named = (name: string) => ({ name, Name: cap(name) });

/** The name a friend gave, or "your friend". */
export const friendName = (name: string | null | undefined): string => name?.trim() || t('getaway.yourFriend');

/** One turn as `role` saw it; `other` is the other player's name (unused by a viewer). */
export function turnLine(role: Role, other: string, r: TurnResult): string {
  const vars = { ...named(other), turn: r.turn };
  if (r.hit) return t(`getaway.replay.${role}.${r.action === 'scan' ? 'stepFound' : 'netFound'}`, vars);
  const away = manhattan(r.target, r.dest);
  return r.action === 'scan'
    ? t(`getaway.replay.${role}.scan`, { ...vars, word: bandOf(r.band!).word, count: away })
    : t(`getaway.replay.${role}.net`, { ...vars, count: away });
}

function chaseLine(role: Role, other: string, route: readonly Cell[], results: readonly TurnResult[], step: number): string {
  if (step === 0) return t(`getaway.replay.${role}.start`, named(other));
  const r = results[step - 1]!;
  const next = route[step];
  const then =
    r.hit || next === undefined || step >= results.length
      ? null
      : next === r.target
        ? t(`getaway.replay.${role}.waited`, named(other))
        : t(`getaway.replay.${role}.moved`, { ...named(other), dir: t(directionKey(r.target, next)) });
  return sentences(turnLine(role, other, r), then);
}

/** Where the hider was on the turn shown, and why the hunter's square did or did not count. */
function whereLine(role: Role, other: string, route: readonly Cell[], results: readonly TurnResult[], step: number): string | null {
  if (step === 0) return null;
  const r = results[step - 1]!;
  const note = turnNote(route, r);
  const vars = named(other);
  return sentences(
    t(`getaway.replay.${role}.where`, { ...vars, turn: r.turn }),
    note &&
      (note.kind === 'netNext'
        ? t(`getaway.replay.${role}.netNext`, vars)
        : t(`getaway.replay.${role}.${note.kind}`, { ...vars, square: note.square }))
  );
}

/** The chase replayed from the opened record: where the hider really was, turn by turn. */
export function Replay({
  role,
  other,
  route,
  results,
  caught,
}: {
  role: Role;
  other: string;
  route: readonly Cell[];
  results: readonly TurnResult[];
  caught: boolean;
}) {
  useLocale();
  const [step, setStep] = useState(results.length);
  const [playing, setPlaying] = useState(false);
  useEffect(() => setStep(results.length), [results.length]);
  useEffect(() => {
    if (!playing) return;
    if (step >= results.length) {
      setPlaying(false);
      return;
    }
    const t = window.setTimeout(() => setStep(step + 1), 1100);
    return () => window.clearTimeout(t);
  }, [playing, step, results.length]);

  const at = step === 0 ? route[0]! : route[step - 1]!;
  const where = whereLine(role, other, route, results, step);
  const toggle = () => {
    if (playing) return setPlaying(false);
    if (step >= results.length) setStep(0);
    setPlaying(true);
  };
  return (
    <>
      <div className={splitBoard}>
        <Board
          hunter={step === 0 ? map.hunterStart : results[step - 1]!.dest}
          legal={0n}
          planned={null}
          mode="scan"
          possible={null}
          outcomes={results.slice(0, step)}
          trail={route.slice(0, Math.max(1, step))}
          courier={at}
          caught={caught && step === results.length}
          ring={null}
          interactive={false}
          thinking={false}
          focusSignal={0}
          label={t('getaway.board.chase')}
          onActivate={() => undefined}
          onMode={() => undefined}
        />
        <RouteMarks route={route} start={false} current={Math.max(1, step)} reached={Math.max(1, step)} />
      </div>
      <div className={splitRest}>
        <div className="flex flex-col gap-1.5" aria-live="polite">
          <p className="m-0 leading-[1.4] text-ink">{chaseLine(role, other, route, results, step)}</p>
          {where && <p className="m-0 text-[15px] leading-[1.45] text-ink-2">{where}</p>}
        </div>
        <div className="flex items-center gap-2.5">
          <button type="button" className={button('quiet')} onClick={toggle}>
            {t(playing ? 'replay.pause' : 'replay.play')}
          </button>
          <button type="button" className={NARROW} disabled={step === 0} onClick={() => setStep(step - 1)} aria-label={t('replay.prev')}>
            ‹
          </button>
          <button type="button" className={NARROW} disabled={step >= results.length} onClick={() => setStep(step + 1)} aria-label={t('replay.next')}>
            ›
          </button>
        </div>
        <p className="m-0 text-[13px] leading-[1.45] text-ink-2">{t(`getaway.replay.${role}.rule`, named(other))}</p>
      </div>
    </>
  );
}

export function Headline({ word, line, tone }: { word: string; line?: string | null; tone?: 'found' | undefined }) {
  return (
    <div className={clueClass}>
      <div className={clueWord(tone, SMALL)}>{word}</div>
      {line && <div className={clueLine}>{line}</div>}
    </div>
  );
}

export const verdictTone = (v: Verdict | null): CheckTone =>
  !v ? 'idle' : v.state === 'consistent' ? 'ok' : v.state === 'checking' ? 'busy' : v.state === 'practice' ? 'idle' : 'bad';

type Choice = readonly (readonly [id: string, label: string])[];

const yesNo = (middle: MessageKey): Choice => [
  ['yes', t('getaway.q.yes')],
  [middle === 'getaway.q.maybe' ? 'maybe' : 'unsure', t(middle)],
  ['no', t('getaway.q.no')],
];

/** The playtest's questions, copied back to whoever sent the link. Answers are kept as ids, in any language. */
export function Questions({ role, report }: { role: Role; report: Record<string, unknown> }) {
  useLocale();
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  const [copied, setCopied] = useState(false);
  const ask = (id: string, question: MessageKey, options: Choice) => (
    <>
      <span className={QUESTION} id={`q-${id}`}>
        {t(question)}
      </span>
      <div className="flex gap-1.5 rounded-[14px] bg-paper p-1" role="group" aria-labelledby={`q-${id}`}>
        {options.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={answers[id] === value}
            className={cn('flex-1 rounded-[11px] border-0 px-1 py-2.5 text-[14px] font-[650]', answers[id] === value ? 'bg-raised shadow-card' : 'bg-transparent')}
            onClick={() => setAnswers({ ...answers, [id]: value })}
          >
            {label}
          </button>
        ))}
      </div>
    </>
  );
  return (
    <div className="flex flex-col gap-3 border-t border-line pt-3.5">
      <strong>{t('getaway.q.title')}</strong>
      {ask(
        'fun',
        'getaway.q.fun',
        ['1', '2', '3', '4', '5'].map((n) => [n, n] as const)
      )}
      {ask('decide', 'getaway.q.decide', [
        ['decisions', t('getaway.q.decisions')],
        ['both', t('getaway.q.both')],
        ['guesses', t('getaway.q.guesses')],
      ])}
      {ask('changed', 'getaway.q.changed', yesNo('getaway.q.notSure'))}
      {ask('better', 'getaway.q.better', [
        ['hiding', t('getaway.q.hiding')],
        ['hunting', t('getaway.q.hunting')],
        ['same', t('getaway.q.same')],
        ['one', t('getaway.q.triedOne')],
      ])}
      {ask('again', 'getaway.q.again', yesNo('getaway.q.maybe'))}
      <textarea
        className={cn(input, 'mt-1.5')}
        rows={2}
        placeholder={t('getaway.q.note')}
        aria-label={t('getaway.q.note')}
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <button
        type="button"
        className={button('quiet')}
        onClick={() =>
          navigator.clipboard
            .writeText(JSON.stringify({ getaway: 'live-2', role, ...report, answers: { ...answers, note }, waits: playtest.waits() }))
            .then(() => setCopied(true))
            .catch(() => setCopied(false))
        }
      >
        {t(copied ? 'getaway.q.copied' : 'getaway.q.copy')}
      </button>
    </div>
  );
}

export const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export const firstLine = (error: unknown): string => (error instanceof Error ? error.message : String(error)).split('\n')[0]!.slice(0, 160);

const NAME_KEY = 'getaway.name.v1';
export const loadName = (): string => {
  try {
    return localStorage.getItem(NAME_KEY) ?? '';
  } catch {
    return '';
  }
};
export const saveName = (name: string): void => {
  try {
    localStorage.setItem(NAME_KEY, name);
  } catch {
    // The name is simply asked for again.
  }
};
