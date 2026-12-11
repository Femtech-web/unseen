import { CELLS, DISTRICT_ONE, SIZE, colOf, has, netMask, rowOf, type Action, type Cell, type Mask } from '@blackops/rules';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { TurnOutcome } from '../engine/types';
import { t, useLocale } from '../i18n';
import { cn } from '../ui/cn';
import { bandOf, cellName } from '../words';

const STAMP = { cold: 'bg-cold', cool: 'bg-cool', warm: 'bg-warm', hot: 'bg-hot' } as const;
const NET = 'shadow-[inset_0_0_0_2px_var(--color-ink)] bg-[repeating-linear-gradient(45deg,color-mix(in_srgb,var(--color-ink)_10%,transparent)_0_3px,transparent_3px_7px)]';
const NET_EMPTY = 'shadow-[inset_0_0_0_2px_var(--color-ink-3)] bg-[repeating-linear-gradient(45deg,color-mix(in_srgb,var(--color-ink)_5%,transparent)_0_3px,transparent_3px_7px)]';
const PLANNED = 'shadow-[inset_0_0_0_2px_var(--color-ink)]';
/** Where you can go: a dot in the middle, as in chess apps. Hover only darkens it. */
const REACH = 'shadow-[inset_0_0_0_1.5px_color-mix(in_srgb,var(--color-ink)_32%,transparent)]';
const REACH_DOT =
  "after:size-[22%] after:rounded-full after:bg-ink/35 after:transition-[transform,background-color] after:duration-150 after:content-[''] hover:after:scale-130 hover:after:bg-ink";
const RING =
  "before:pointer-events-none before:absolute before:-inset-[3px] before:animate-ring before:rounded-[9px] before:border-3 before:border-ink before:content-['']";
const CAUGHT =
  "before:pointer-events-none before:absolute before:inset-0 before:animate-burst before:rounded-[9px] before:border-3 before:border-yellow before:content-['']";

interface Props {
  hunter: Cell;
  /** Squares a tap acts on now (or, while a turn confirms, the squares you can plan). */
  legal: Mask;
  planned: Cell | null;
  mode: Action;
  /** Where it can still be: the yellow squares. */
  possible: ReadonlySet<Cell> | null;
  outcomes: readonly TurnOutcome[];
  /** End of hunt: the courier's real cells so far, and where it is now in the replay. */
  trail: readonly Cell[] | null;
  courier: Cell | null;
  /** The courier is shown where it was caught: the moment of the find. */
  caught?: boolean;
  /** The guided hunt's one allowed square. */
  ring: Cell | null;
  interactive: boolean;
  thinking: boolean;
  focusSignal: number;
  label: string;
  onActivate: (c: Cell) => void;
  onMode: (m: Action) => void;
}

export function Board(p: Props) {
  useLocale();
  const [focus, setFocus] = useState<Cell>(p.hunter);
  const [hover, setHover] = useState<Cell | null>(null);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  useEffect(() => setFocus(p.hunter), [p.hunter]);
  useEffect(() => {
    if (p.focusSignal > 0) refs.current[p.ring ?? p.hunter]?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.focusSignal]);

  const aim = p.interactive && p.mode === 'catch' ? hover ?? (has(p.legal, focus) ? focus : null) : null;
  const net: Mask = aim !== null && has(p.legal, aim) ? netMask(aim) : 0n;
  const netEmpty = net !== 0n && p.possible !== null && ![...p.possible].some((c) => has(net, c));
  const latest = p.outcomes.at(-1);

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const moves: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    const m = moves[e.key];
    if (m) {
      e.preventDefault();
      const r = Math.min(SIZE - 1, Math.max(0, rowOf(focus) + m[0]));
      const c = Math.min(SIZE - 1, Math.max(0, colOf(focus) + m[1]));
      setFocus(r * SIZE + c);
      refs.current[r * SIZE + c]?.focus();
      return;
    }
    const key = e.key.toLowerCase();
    if (key === 'n') p.onMode('catch');
    else if (key === 's' || e.key === 'Escape') p.onMode('scan');
  };

  return (
    <div
      className="relative grid aspect-square w-full touch-manipulation grid-cols-8 gap-1 rounded-card bg-paper p-1.5 select-none"
      role="grid"
      aria-label={p.label}
      onKeyDown={onKey}
      onMouseLeave={() => setHover(null)}
    >
      {Array.from({ length: CELLS }, (_, c) => {
        const street = has(DISTRICT_ONE.walk, c);
        const reach = p.interactive && has(p.legal, c) && (p.ring === null || p.ring === c);
        const maybe = p.possible?.has(c) ?? false;
        const here = p.outcomes.filter((o) => o.dest === c).at(-1);
        const visited = p.trail?.includes(c) ?? false;
        const label = street
          ? [
              cellName(c),
              c === p.hunter ? t('cell.you') : '',
              c === p.courier ? t('cell.itWas') : '',
              maybe ? t('cell.maybe') : '',
              here
                ? here.action === 'scan'
                  ? t('cell.heard', { word: bandOf(here.band!).word })
                  : t(here.hit ? 'cell.netLanded' : 'cell.netMissed')
                : '',
              reach ? t(p.mode === 'catch' ? 'cell.netHere' : 'cell.stepHere') : '',
              c === p.ring ? t('cell.tapHere') : '',
            ]
              .filter(Boolean)
              .join(', ')
          : t('cell.building', { cell: cellName(c) });
        return (
          <button
            key={c}
            ref={(el) => {
              refs.current[c] = el;
            }}
            type="button"
            role="gridcell"
            tabIndex={c === focus ? 0 : -1}
            aria-label={label}
            aria-disabled={!reach}
            // One class per property: the stylesheet, not this list, decides between two that clash.
            className={cn(
              'relative grid place-items-center border-0 p-0 -outline-offset-2 transition-colors duration-250',
              !street ? 'rounded-sm bg-block' : maybe ? 'rounded-[7px] bg-yellow-soft' : 'rounded-[7px] bg-bg',
              maybe && p.thinking && 'animate-breathe',
              reach ? 'cursor-pointer' : 'cursor-default',
              has(net, c) ? (netEmpty ? NET_EMPTY : NET) : c === p.planned ? PLANNED : reach && REACH,
              reach && c !== p.hunter && REACH_DOT,
              c === p.ring && RING,
              p.caught && c === p.courier && CAUGHT
            )}
            onMouseEnter={() => setHover(c)}
            onFocus={() => setFocus(c)}
            onClick={() => {
              setFocus(c);
              if (reach) p.onActivate(c);
            }}
          >
            {visited && c !== p.courier && (
              <span className="absolute size-[24%] rounded-[30%] border-[1.5px] border-ink bg-yellow opacity-75" aria-hidden="true" />
            )}
            {here &&
              (here.action === 'scan' ? (
                <span
                  className={cn(
                    'absolute right-[12%] bottom-[12%] size-[26%] rounded-full',
                    STAMP[bandOf(here.band!).cls as keyof typeof STAMP],
                    here === latest && 'animate-pop'
                  )}
                  aria-hidden="true"
                />
              ) : (
                <span className={cn('absolute text-[13px] font-extrabold', here.hit ? 'text-ok' : 'text-ink-3')} aria-hidden="true">
                  {here.hit ? '✓' : '✕'}
                </span>
              ))}
            {c === p.hunter && (
              <span
                className="z-2 [grid-area:1/1] size-[46%] rounded-full bg-ink shadow-[0_0_0_3px_var(--color-bg)] transition-transform duration-200"
                aria-hidden="true"
              />
            )}
            {/* Same slot as the hunter: on a find you stand on it, and it is drawn over you rather than stacked below. */}
            {c === p.courier && (
              <span
                className="z-3 [grid-area:1/1] size-[52%] animate-pop-fast rounded-[30%] border-[2.5px] border-ink bg-yellow"
                aria-hidden="true"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}
