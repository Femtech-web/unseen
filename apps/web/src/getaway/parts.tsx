import { RULES, colOf, manhattan, rowOf, type Cell } from '@blackops/rules';
import { useEffect, useState, type ReactNode } from 'react';
import { Board } from '../components/Board';
import { Check, type CheckTone } from '../components/Reveal';
import { GAME, txUrl } from '../config';
import type { Verdict } from '../engine/types';
import { cn } from '../ui/cn';
import { badge, button, clue as clueClass, clueLine, clueWord, input, link, row } from '../ui/styles';
import { bandOf } from '../words';
import { map, type TurnResult } from './route';

export const SMALL = 'text-[24px]';
export const STRIP = 'flex items-center justify-between text-[13px] text-ink-2';
export const LIST = 'm-0 flex flex-col gap-2 pl-5 text-[15px] leading-[1.45]';
export const TOOL = 'disabled:cursor-default disabled:opacity-40';
const QUESTION = 'text-[14px] text-ink-2';
/** A square button beside a full-width one, for stepping a replay. */
const NARROW =
  'flex-[0_0_52px] rounded-[14px] border-0 bg-paper py-[15px] text-[16px] font-[650] text-ink disabled:cursor-default disabled:opacity-50';

/** The same header as Solo Hunt: the game's name leads home, the badge says where this chase lives. */
export function Header({ tag, live = true }: { tag: string; live?: boolean }) {
  return (
    <header className="flex min-h-11 items-center justify-between gap-3">
      <a href="/" className="flex items-center gap-2.5 text-[17px] font-bold tracking-[-0.01em] text-ink no-underline" aria-label={`${GAME.name}, menu`}>
        <span
          className="grid size-6.5 place-items-center rounded-lg bg-yellow after:size-2 after:rounded-full after:bg-ink after:content-['']"
          aria-hidden="true"
        />
        {GAME.name}
      </a>
      <span className={badge(live)}>{tag}</span>
    </header>
  );
}

export function NetPips({ left }: { left: number }) {
  return (
    <span className="inline-flex items-center gap-1.25" aria-label={`${left} nets left`}>
      {Array.from({ length: RULES.nets }, (_, k) => (
        <span key={k} className={cn('size-2.25 rounded-full border-[1.5px] border-ink', k < left && 'bg-ink')} />
      ))}
    </span>
  );
}

/** Turns as a short label: 2·3 for two, 1–8 for a longer wait. */
function turnsLabel(turns: readonly number[]): string {
  const runs: number[][] = [];
  for (const t of turns) {
    const run = runs.at(-1);
    if (run && run.at(-1) === t - 1) run.push(t);
    else runs.push([t]);
  }
  return runs.map((r) => (r.length > 2 ? `${r[0]}–${r.at(-1)}` : r.join('·'))).join('·');
}

/** Numbers each square with the turns the hider is there (2·3 means: waits there on turns 2 and 3). */
export function RouteMarks({ route, start = true }: { route: readonly Cell[]; start?: boolean }) {
  const at = new Map<Cell, number[]>();
  route.forEach((c, k) => at.set(c, [...(at.get(c) ?? []), k + 1]));
  return (
    <div className="pointer-events-none absolute inset-0 grid grid-cols-8 grid-rows-8 gap-1 p-1.5" aria-hidden="true">
      {start && (
        <span
          className="self-center justify-self-center text-[10px] font-semibold text-ink-3"
          style={{ gridRow: rowOf(map.hunterStart) + 1, gridColumn: colOf(map.hunterStart) + 1 }}
        >
          friend
        </span>
      )}
      {[...at].map(([c, turns]) => (
        <span
          key={c}
          className="z-4 mt-0.75 ml-1 self-start justify-self-start text-[11px] font-[750] text-ink tabular-nums"
          style={{ gridRow: rowOf(c) + 1, gridColumn: colOf(c) + 1 }}
        >
          {turnsLabel(turns)}
        </span>
      ))}
    </div>
  );
}

export function ShareLink({ link: url, message, onShared }: { link: string; message: string; onShared?: () => void }) {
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
        aria-label="Link"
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
            Share…
          </button>
        )}
        <button type="button" className={button(canShare ? 'quiet' : 'yellow')} onClick={copy}>
          {copied ? 'Copied' : 'Copy'}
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

const direction = (from: Cell, to: Cell) => {
  const dr = rowOf(to) - rowOf(from);
  const dc = colOf(to) - colOf(from);
  return dr < 0 ? 'up' : dr > 0 ? 'down' : dc < 0 ? 'left' : 'right';
};

export type Role = 'hunter' | 'hider' | 'viewer';

function chaseLine(role: Role, names: { hider: string; hunter: string }, route: readonly Cell[], results: readonly TurnResult[], step: number): string {
  const hunterSide = role === 'hunter';
  const hiderSide = role === 'hider';
  const them = hiderSide ? 'you' : names.hider;
  const who = hunterSide ? 'you' : names.hunter;
  if (step === 0) return hiderSide ? 'Your hideout.' : `Where ${names.hider} started.`;
  const r = results[step - 1]!;
  const away = manhattan(r.target, r.dest);
  const squares = `${away} square${away === 1 ? '' : 's'}`;
  if (r.hit) return r.action === 'scan' ? `Turn ${r.turn}: ${who} stepped right onto ${them}.` : `Turn ${r.turn}: ${who} netted ${them}.`;
  const did = r.action === 'scan' ? `${who} heard ${bandOf(r.band!).word}, ${squares} away` : `${who} threw a net and missed by ${squares}`;
  const next = route[step];
  const mover = hiderSide ? 'you' : hunterSide ? 'they' : names.hider;
  const then = next === undefined || step >= results.length ? '' : next === r.target ? ` Then ${mover} waited.` : ` Then ${mover} moved ${direction(r.target, next)}.`;
  return `Turn ${r.turn}: ${did}.${then}`;
}

/** The chase replayed from the opened record: where the hider really was, turn by turn. */
export function Replay({
  role,
  names,
  route,
  results,
  caught,
}: {
  role: Role;
  names: { hider: string; hunter: string };
  route: readonly Cell[];
  results: readonly TurnResult[];
  caught: boolean;
}) {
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
  const toggle = () => {
    if (playing) return setPlaying(false);
    if (step >= results.length) setStep(0);
    setPlaying(true);
  };
  return (
    <>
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
        label="The chase"
        onActivate={() => undefined}
        onMode={() => undefined}
      />
      <p className="m-0 leading-[1.4] text-ink" aria-live="polite">
        {chaseLine(role, names, route, results, step)}
      </p>
      <div className="flex items-center gap-2.5">
        <button type="button" className={button('quiet')} onClick={toggle}>
          {playing ? 'Pause' : 'Play the chase'}
        </button>
        <button type="button" className={NARROW} disabled={step === 0} onClick={() => setStep(step - 1)} aria-label="Previous turn">
          ‹
        </button>
        <button type="button" className={NARROW} disabled={step >= results.length} onClick={() => setStep(step + 1)} aria-label="Next turn">
          ›
        </button>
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

/** The playtest's three questions, copied back to whoever sent the link. */
export function Questions({ role, report }: { role: Role; report: Record<string, unknown> }) {
  const [fun, setFun] = useState('');
  const [better, setBetter] = useState('');
  const [again, setAgain] = useState('');
  const [note, setNote] = useState('');
  const [copied, setCopied] = useState(false);
  const choice = (value: string, set: (v: string) => void, options: string[], label: string) => (
    <div className="flex gap-1.5 rounded-[14px] bg-paper p-1" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o}
          type="button"
          aria-pressed={value === o}
          className={cn('flex-1 rounded-[11px] border-0 px-1 py-2.5 text-[14px] font-[650]', value === o ? 'bg-bg shadow-card' : 'bg-transparent')}
          onClick={() => set(o)}
        >
          {o}
        </button>
      ))}
    </div>
  );
  return (
    <div className="flex flex-col gap-3 border-t border-line pt-3.5">
      <strong>Three quick questions for the playtest</strong>
      <span className={QUESTION}>How fun was that? (1 to 5)</span>
      {choice(fun, setFun, ['1', '2', '3', '4', '5'], 'Fun, 1 to 5')}
      <span className={QUESTION}>Which was more fun?</span>
      {choice(better, setBetter, ['Hiding', 'Hunting', 'Same', 'Tried one'], 'Which was more fun')}
      <span className={QUESTION}>Would you send one to someone else?</span>
      {choice(again, setAgain, ['Yes', 'Maybe', 'No'], 'Would you send one')}
      <textarea className={cn(input, 'mt-1.5')} rows={2} placeholder="Best or worst moment (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
      <button
        type="button"
        className={button('quiet')}
        onClick={() =>
          navigator.clipboard
            .writeText(JSON.stringify({ getaway: 'live-1', role, ...report, answers: { fun, better, again, note } }))
            .then(() => setCopied(true))
            .catch(() => setCopied(false))
        }
      >
        {copied ? 'Copied: paste it back to whoever sent you this' : 'Copy my answers'}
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
