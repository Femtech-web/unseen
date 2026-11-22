/**
 * 8×8 board as 64-bit masks: cell i = row * 8 + col, bit i set ⇔ cell i in the set.
 * The encrypted contract stores the target as a one-hot euint64 using exactly this layout,
 * so every helper here must stay bit-identical to contracts/evm/contracts/board/Bitboard.sol.
 */

export const SIZE = 8;
export const CELLS = SIZE * SIZE;

export type Cell = number;
export type Mask = bigint;

export const EMPTY: Mask = 0n;
export const FULL: Mask = (1n << 64n) - 1n;
export const COL0: Mask = 0x0101010101010101n;
export const COL7: Mask = 0x8080808080808080n;

export const Dir = { North: 0, East: 1, South: 2, West: 3 } as const;
export type Dir = (typeof Dir)[keyof typeof Dir];
export const DIRS: readonly Dir[] = [Dir.North, Dir.East, Dir.South, Dir.West];

export function assertCell(c: number): asserts c is Cell {
  if (!Number.isInteger(c) || c < 0 || c >= CELLS) throw new RangeError(`cell out of range: ${c}`);
}

export const bit = (c: Cell): Mask => 1n << BigInt(c);
export const has = (m: Mask, c: Cell): boolean => (m & bit(c)) !== 0n;
export const rowOf = (c: Cell): number => c >> 3;
export const colOf = (c: Cell): number => c & 7;
export const cellAt = (row: number, col: number): Cell => row * SIZE + col;

export const manhattan = (a: Cell, b: Cell): number =>
  Math.abs(rowOf(a) - rowOf(b)) + Math.abs(colOf(a) - colOf(b));

export function popcount(m: Mask): number {
  let n = 0;
  for (let x = m; x !== 0n; x &= x - 1n) n++;
  return n;
}

export function cells(m: Mask): Cell[] {
  const out: Cell[] = [];
  for (let c = 0; c < CELLS; c++) if (has(m, c)) out.push(c);
  return out;
}

export function onlyCell(m: Mask): Cell {
  if (popcount(m) !== 1) throw new Error(`expected one-hot mask, got popcount ${popcount(m)}`);
  return cells(m)[0]!;
}

export function shift(m: Mask, d: Dir): Mask {
  switch (d) {
    case Dir.North:
      return m >> 8n;
    case Dir.South:
      return (m << 8n) & FULL;
    case Dir.East:
      return ((m << 1n) & FULL) & ~COL0 & FULL;
    case Dir.West:
      return (m >> 1n) & ~COL7 & FULL;
  }
}

/** Mask applied after shifting in direction d to keep only legal destinations. */
export function dirMask(d: Dir, walk: Mask): Mask {
  if (d === Dir.East) return walk & ~COL0 & FULL;
  if (d === Dir.West) return walk & ~COL7 & FULL;
  return walk;
}

export function step(c: Cell, d: Dir, walk: Mask): Cell | null {
  const moved = shift(bit(c), d) & dirMask(d, walk);
  return moved === 0n ? null : onlyCell(moved);
}

/** Cells within Manhattan distance `radius` of `center` (walls included: scans and nets ignore walls). */
export function ring(center: Cell, radius: number): Mask {
  let m = EMPTY;
  for (let c = 0; c < CELLS; c++) if (manhattan(center, c) <= radius) m |= bit(c);
  return m;
}

/** Cells reachable from `from` in at most `steps` orthogonal moves through walkable cells. */
export function reach(from: Cell, steps: number, walk: Mask): Mask {
  let frontier = bit(from);
  for (let i = 0; i < steps; i++) {
    let next = frontier;
    for (const d of DIRS) next |= shift(frontier, d) & dirMask(d, walk);
    frontier = next;
  }
  return frontier;
}
