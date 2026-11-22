import { CELLS, SIZE, bit, cellAt, has, popcount, reach, type Cell, type Mask } from './board.js';

/** Spawn draws use FHE.randEuint8(SPAWN_COUNT); the bound must be a power of two. */
export const SPAWN_COUNT = 8;

export interface DistrictMap {
  readonly id: string;
  readonly name: string;
  readonly rows: readonly string[];
  readonly walk: Mask;
  /** Row-major order of the `S` cells; the contract receives them in the same order. */
  readonly spawns: readonly Cell[];
  readonly hunterStart: Cell;
}

/** `.` street, `#` building, `S` spawn (street), `H` hunter start (street). */
export function parseMap(id: string, name: string, rows: readonly string[]): DistrictMap {
  if (rows.length !== SIZE) throw new Error(`${id}: expected ${SIZE} rows`);
  let walk = 0n;
  const spawns: Cell[] = [];
  let hunterStart: Cell | undefined;
  rows.forEach((row, r) => {
    if (row.length !== SIZE) throw new Error(`${id}: row ${r} must have ${SIZE} cells`);
    [...row].forEach((ch, c) => {
      const cell = cellAt(r, c);
      if (ch === '#') return;
      if (!'.SH'.includes(ch)) throw new Error(`${id}: unknown tile '${ch}' at ${r},${c}`);
      walk |= bit(cell);
      if (ch === 'S') spawns.push(cell);
      if (ch === 'H') {
        if (hunterStart !== undefined) throw new Error(`${id}: more than one hunter start`);
        hunterStart = cell;
      }
    });
  });
  if (hunterStart === undefined) throw new Error(`${id}: missing hunter start`);
  if (spawns.length !== SPAWN_COUNT) throw new Error(`${id}: expected ${SPAWN_COUNT} spawns, got ${spawns.length}`);
  if (reach(hunterStart, CELLS, walk) !== walk) throw new Error(`${id}: streets are not connected`);
  return { id, name, rows, walk, spawns, hunterStart };
}

export function walkableCount(map: DistrictMap): number {
  return popcount(map.walk);
}

export function isWalkable(map: DistrictMap, c: Cell): boolean {
  return has(map.walk, c);
}

export const DISTRICT_ONE = parseMap('district-1', 'The Underpass', [
  'S..#S..S',
  '.#.#.##.',
  '.#S..S#.',
  '..##.#S.',
  '#...S..#',
  '..#.##..',
  '..#..#.S',
  'H...#...',
]);
