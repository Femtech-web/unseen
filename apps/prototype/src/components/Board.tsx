import { CELLS, DISTRICT_ONE, SIZE, colOf, has, manhattan, netMask, rowOf, type Action, type Band, type Cell, type Mask } from '@blackops/rules';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { Outcome } from '../useHunt';

export const COLS = 'ABCDEFGH';
export const cellName = (c: Cell): string => `${COLS[colOf(c)]}${rowOf(c) + 1}`;
export const BAND = [
  { name: 'COLD', range: '6+ squares away', cls: 'cold' },
  { name: 'COOL', range: '4–5 squares away', cls: 'cool' },
  { name: 'WARM', range: '2–3 squares away', cls: 'warm' },
  { name: 'HOT', range: 'within 1 square', cls: 'hot' },
] as const;

/** The scan region a band points to, as seen from where the scan was taken. */
export function bandRegion(from: Cell, band: Band): (c: Cell) => boolean {
  return (c) => {
    const d = manhattan(from, c);
    return band === 3 ? d <= 1 : band === 2 ? d >= 2 && d <= 3 : band === 1 ? d >= 4 && d <= 5 : d >= 6;
  };
}

interface Props {
  hunter: Cell;
  legal: Mask;
  selected: Cell | null;
  preview: Action | null;
  fog: Float64Array | null;
  outcomes: readonly Outcome[];
  /** The latest scan's region is tinted when the fog is off. */
  showLastScanRegion: boolean;
  trail: readonly Cell[] | null;
  ghost: Cell | null;
  interactive: boolean;
  /** Scan/net shortcuts are live only when a turn can be played (not while one is confirming). */
  canAct: boolean;
  /** Changes when a hunt starts: keyboard focus moves to the hunter. */
  focusSignal: number;
  onSelect: (c: Cell) => void;
  onAct: (a: Action) => void;
  onCancel: () => void;
}

export function Board(p: Props) {
  const [focus, setFocus] = useState<Cell>(p.hunter);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  useEffect(() => setFocus(p.hunter), [p.hunter]);
  useEffect(() => {
    if (p.focusSignal > 0) refs.current[p.hunter]?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.focusSignal]);

  const maxFog = p.fog ? Math.max(...p.fog) : 0;
  const last = p.outcomes.at(-1);
  const lastScan = [...p.outcomes].reverse().find((o) => o.kind === 'scan');
  const inLastScan = lastScan && lastScan.kind === 'scan' && p.showLastScanRegion ? bandRegion(lastScan.dest, lastScan.band) : null;
  const net = p.selected !== null && p.preview === 'catch' ? netMask(p.selected) : 0n;

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const moves: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    const m = moves[e.key];
    if (m) {
      e.preventDefault();
      const r = Math.min(SIZE - 1, Math.max(0, rowOf(focus) + m[0]));
      const c = Math.min(SIZE - 1, Math.max(0, colOf(focus) + m[1]));
      const next = r * SIZE + c;
      setFocus(next);
      refs.current[next]?.focus();
      return;
    }
    if (!p.interactive) return;
    const key = e.key.toLowerCase();
    if (key === 's' && p.canAct && p.selected !== null) p.onAct('scan');
    else if (key === 'n' && p.canAct && p.selected !== null) p.onAct('catch');
    else if (e.key === 'Escape') p.onCancel();
  };

  return (
    <div className="board-wrap">
      <div className="axis axis-top" aria-hidden="true">
        {[...COLS].map((l) => (
          <span key={l}>{l}</span>
        ))}
      </div>
      <div className="axis axis-left" aria-hidden="true">
        {Array.from({ length: SIZE }, (_, i) => (
          <span key={i}>{i + 1}</span>
        ))}
      </div>
      <div className="board" role="grid" aria-label="The Underpass, 8 by 8 streets" onKeyDown={onKey}>
        {Array.from({ length: CELLS }, (_, c) => {
          const street = has(DISTRICT_ONE.walk, c);
          const reachable = p.interactive && has(p.legal, c);
          const fog = p.fog && maxFog > 0 ? (p.fog[c] ?? 0) / maxFog : 0;
          const here = p.outcomes.filter((o) => o.dest === c).at(-1);
          const visits = p.trail ? p.trail.flatMap((t, i) => (t === c ? [i] : [])) : [];
          const chance = p.fog?.[c] ?? 0;
          const label = street
            ? `${cellName(c)}${c === p.hunter ? ', you are here' : ''}${reachable ? ', reachable' : ''}${chance > 0 ? `, ${chance < 0.005 ? 'under 1' : Math.round(chance * 100)}% chance` : ''}`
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
              aria-selected={p.selected === c}
              className={[
                'cell',
                street ? 'street' : 'building',
                reachable ? 'reachable' : '',
                p.selected === c ? 'selected' : '',
                has(net, c) ? 'net-preview' : '',
                p.selected !== null && p.preview === 'scan' ? previewRing(manhattan(p.selected, c)) : '',
                inLastScan && inLastScan(c) ? `scan-region ${BAND[(lastScan as { band: Band }).band].cls}` : '',
              ].join(' ')}
              onClick={() => {
                setFocus(c);
                if (reachable) p.onSelect(c);
              }}
            >
              {fog > 0 && <span className="fog" style={{ opacity: 0.12 + 0.7 * fog }} aria-hidden="true" />}
              {here &&
                (here.kind === 'scan' ? (
                  <span className={`chip ${BAND[here.band].cls}`} aria-hidden="true">
                    {BAND[here.band].name[0]}
                    <sub>{here.turn}</sub>
                  </span>
                ) : (
                  <span className={`chip net ${here.hit ? 'hit' : 'miss'}`} aria-hidden="true">
                    {here.hit ? '✓' : '✕'}
                    <sub>{here.turn}</sub>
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
    </div>
  );
}

const previewRing = (d: number): string => (d <= 1 ? 'ring-hot' : d <= 3 ? 'ring-warm' : '');

function centerOf(c: Cell) {
  return { left: `${((colOf(c) + 0.5) / SIZE) * 100}%`, top: `${((rowOf(c) + 0.5) / SIZE) * 100}%` };
}
