import { CELLS, DISTRICT_ONE, SIZE, colOf, has, netMask, rowOf, type Action, type Cell, type Mask } from '@blackops/rules';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { TurnOutcome } from '../engine/types';
import { bandOf, cellName } from '../words';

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
    <div className={`board${p.thinking ? ' thinking' : ''}`} role="grid" aria-label={p.label} onKeyDown={onKey} onMouseLeave={() => setHover(null)}>
      {Array.from({ length: CELLS }, (_, c) => {
        const street = has(DISTRICT_ONE.walk, c);
        const reach = p.interactive && has(p.legal, c) && (p.ring === null || p.ring === c);
        const maybe = p.possible?.has(c) ?? false;
        const here = p.outcomes.filter((o) => o.dest === c).at(-1);
        const visited = p.trail?.includes(c) ?? false;
        const label = street
          ? [
              cellName(c),
              c === p.hunter ? 'you' : '',
              c === p.courier ? 'it was here' : '',
              maybe ? 'it may be here' : '',
              here ? (here.action === 'scan' ? `you heard ${bandOf(here.band!).word}` : here.hit ? 'your net landed' : 'your net missed') : '',
              reach ? (p.mode === 'catch' ? 'throw the net here' : 'step here') : '',
              c === p.ring ? 'tap here' : '',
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
            aria-disabled={!reach}
            className={[
              'cell',
              street ? 'street' : 'building',
              maybe ? 'maybe' : '',
              reach ? 'reach' : '',
              c === p.planned ? 'planned' : '',
              has(net, c) ? `netzone${netEmpty ? ' empty' : ''}` : '',
              c === p.ring ? 'ring' : '',
              p.caught && c === p.courier ? 'caught' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            onMouseEnter={() => setHover(c)}
            onFocus={() => setFocus(c)}
            onClick={() => {
              setFocus(c);
              if (reach) p.onActivate(c);
            }}
          >
            {visited && c !== p.courier && <span className="trail-dot" aria-hidden="true" />}
            {here &&
              (here.action === 'scan' ? (
                <span className={`stamp ${bandOf(here.band!).cls}${here === latest ? ' fresh' : ''}`} aria-hidden="true" />
              ) : (
                <span className={`net-mark${here.hit ? ' hit' : ''}`} aria-hidden="true">
                  {here.hit ? '✓' : '✕'}
                </span>
              ))}
            {c === p.hunter && <span className="me" aria-hidden="true" />}
            {c === p.courier && <span className="courier" aria-hidden="true" />}
          </button>
        );
      })}
    </div>
  );
}
