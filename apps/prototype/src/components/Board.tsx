import { CELLS, DISTRICT_ONE, SIZE, colOf, has, manhattan, netMask, rowOf, type Action, type Band, type Cell, type Mask } from '@blackops/rules';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { Outcome } from '../useHunt';

export const COLS = 'ABCDEFGH';
export const cellName = (c: Cell): string => `${COLS[colOf(c)]}${rowOf(c) + 1}`;
export const BAND = [
  { name: 'COLD', word: 'Cold', range: '6 or more squares away', cls: 'cold' },
  { name: 'COOL', word: 'Cool', range: '4 to 5 squares away', cls: 'cool' },
  { name: 'WARM', word: 'Warm', range: '2 to 3 squares away', cls: 'warm' },
  { name: 'HOT', word: 'Hot!', range: 'right next to you (1 square)', cls: 'hot' },
] as const;

/** The squares a band points to, as seen from where the scan was taken. */
export function bandRegion(from: Cell, band: Band): (c: Cell) => boolean {
  return (c) => {
    const d = manhattan(from, c);
    return band === 3 ? d <= 1 : band === 2 ? d >= 2 && d <= 3 : band === 1 ? d >= 4 && d <= 5 : d >= 6;
  };
}

interface Props {
  hunter: Cell;
  /** Squares the current tap would act on (or, while a turn confirms, the squares you can plan). */
  legal: Mask;
  planned: Cell | null;
  mode: Action;
  fog: Float64Array | null;
  outcomes: readonly Outcome[];
  trail: readonly Cell[] | null;
  ghost: Cell | null;
  interactive: boolean;
  /** Changes when a hunt starts: keyboard focus moves to the hunter. */
  focusSignal: number;
  onActivate: (c: Cell) => void;
  onMode: (m: Action) => void;
}

export function Board(p: Props) {
  const [focus, setFocus] = useState<Cell>(p.hunter);
  const [hover, setHover] = useState<Cell | null>(null);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  useEffect(() => setFocus(p.hunter), [p.hunter]);
  useEffect(() => {
    if (p.focusSignal > 0) refs.current[p.hunter]?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.focusSignal]);

  const last = p.outcomes.at(-1);
  const flash = p.interactive && last?.kind === 'scan' ? bandRegion(last.dest, last.band) : null;
  const aim = p.interactive && p.mode === 'catch' ? (hover ?? (has(p.legal, focus) ? focus : null)) : null;
  const net: Mask = aim !== null && has(p.legal, aim) ? netMask(aim) : 0n;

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
    else if (key === 'w' || e.key === 'Escape') p.onMode('scan');
  };

  return (
    <div
      className={`board mode-${p.mode}`}
      role="grid"
      aria-label="The map. Arrow keys look around, Enter acts on a square, N switches to the net, W back to walking."
      onKeyDown={onKey}
      onMouseLeave={() => setHover(null)}
    >
      {Array.from({ length: CELLS }, (_, c) => {
        const street = has(DISTRICT_ONE.walk, c);
        const reachable = p.interactive && has(p.legal, c);
        const possible = (p.fog?.[c] ?? 0) > 1e-9;
        const here = p.outcomes.filter((o) => o.dest === c).at(-1);
        const visits = p.trail ? p.trail.flatMap((t, i) => (t === c ? [i] : [])) : [];
        const label = street
          ? [
              cellName(c),
              c === p.hunter ? 'you are here' : '',
              reachable ? (p.mode === 'catch' ? 'you can net here' : 'you can walk here') : '',
              c === p.planned ? 'planned next' : '',
              possible ? 'it might be here' : '',
            ]
              .filter(Boolean)
              .join(', ')
          : `${cellName(c)}, building`;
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
            aria-disabled={!reachable}
            className={[
              'cell',
              street ? 'street' : 'building',
              reachable ? 'reachable' : '',
              c === p.planned ? 'planned' : '',
              has(net, c) ? 'net-preview' : '',
              // Alternating names restart the animation when two scans in a row light the same squares.
              flash && street && flash(c) ? `flash flash-${(last as { turn: number }).turn % 2} ${BAND[(last as { band: Band }).band].cls}` : '',
            ].join(' ')}
            onMouseEnter={() => setHover(c)}
            onFocus={() => setFocus(c)}
            onClick={() => {
              setFocus(c);
              if (reachable) p.onActivate(c);
            }}
          >
            {possible && <span className="fog" aria-hidden="true" />}
            {here &&
              (here.kind === 'scan' ? (
                <span className={`dot ${BAND[here.band].cls}`} aria-hidden="true" />
              ) : (
                <span className={`mark ${here.hit ? 'hit' : 'miss'}`} aria-hidden="true">
                  {here.hit ? '✓' : '✕'}
                </span>
              ))}
            {c === p.hunter && <span className="hunter" aria-hidden="true" />}
            {visits.length > 0 && c !== p.ghost && (
              <span className="trail" aria-hidden="true">
                {visits.slice(-3).join('·')}
              </span>
            )}
            {c === p.ghost && <span className="ghost" aria-hidden="true" />}
          </button>
        );
      })}
      {last?.kind === 'net' && (
        <span key={`fx-${last.turn}`} className={`net-drop ${last.hit ? 'hit' : 'miss'}`} style={centerOf(last.dest)} aria-hidden="true" />
      )}
    </div>
  );
}

function centerOf(c: Cell) {
  return { left: `${((colOf(c) + 0.5) / SIZE) * 100}%`, top: `${((rowOf(c) + 0.5) / SIZE) * 100}%` };
}
