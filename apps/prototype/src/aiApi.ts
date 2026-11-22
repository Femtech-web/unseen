import { DISTRICT_ONE, RULES, SIZE, cellAt, cells, has, legalDestinations, type Action, type Cell } from '@blackops/rules';
import { COLS, cellName } from './components/Board';
import { describe } from './components/TurnPanel';
import { trailOf } from './components/EndPanel';
import { RULES_TEXT } from './components/Intro';
import type { HuntController } from './useHunt';

/**
 * window.blackops: lets an AI playtester play exactly what a human sees. It never exposes the courier
 * before the hunt is over; afterwards it returns the trail like the end screen does.
 */
export interface PublicView {
  phase: string;
  turn: number;
  maxTurns: number;
  netsLeft: number;
  you: string;
  legalMoves: string[];
  history: { turn: number; at: string; action: 'scan' | 'net'; result: string; meaning: string }[];
  /** Row 1 first. `#` building, `.` street, `Y` you. Columns A–H. */
  map: string[];
  status: string;
  trail?: string[];
}

function parseCell(name: string): Cell {
  const m = /^([A-H])([1-8])$/i.exec(name.trim());
  if (!m) throw new Error(`cell must look like C6 (column A–H, row 1–8), got "${name}"`);
  return cellAt(Number(m[2]) - 1, COLS.indexOf(m[1]!.toUpperCase()));
}

function view(c: HuntController): PublicView {
  const model = c.snapshot();
  const legal = model.phase === 'choose' || model.phase === 'aim' ? legalDestinations(DISTRICT_ONE, model.hunt.hunter) : 0n;
  const you = model.pending?.dest ?? model.hunt.hunter;
  const map = Array.from({ length: SIZE }, (_, r) =>
    Array.from({ length: SIZE }, (_, col) => {
      const cell = cellAt(r, col);
      if (cell === you) return 'Y';
      return has(DISTRICT_ONE.walk, cell) ? '.' : '#';
    }).join(''),
  );
  const over = model.phase === 'over';
  return {
    phase: model.phase,
    turn: model.hunt.turn,
    maxTurns: RULES.maxTurns,
    netsLeft: model.hunt.netsLeft,
    you: cellName(you),
    legalMoves: cells(legal).map(cellName),
    history: model.outcomes.map((o) => {
      const d = describe(o);
      return { turn: o.turn, at: cellName(o.dest), action: o.kind === 'scan' ? 'scan' : 'net', result: d.title, meaning: d.detail };
    }),
    map,
    status: over ? model.hunt.status : 'active',
    ...(over ? { trail: trailOf(model.records).map(cellName) } : {}),
  };
}

export function installAiApi(get: () => HuntController): () => void {
  const api = {
    rules: RULES_TEXT,
    view: () => view(get()),
    async play(at: string, action: 'scan' | 'net') {
      const c = get();
      if (c.snapshot().phase === 'over') throw new Error('the hunt is over; call newHunt()');
      const dest = parseCell(at);
      const a: Action = action === 'net' ? 'catch' : 'scan';
      const outcome = await c.act(a, dest);
      return { result: describe(outcome), view: view(get()) };
    },
    newHunt: () => get().newHunt(false),
  };
  (window as unknown as { blackops: typeof api }).blackops = api;
  return () => {
    delete (window as unknown as { blackops?: typeof api }).blackops;
  };
}
