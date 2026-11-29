import { DIRS, bit, has, ring, reach, step, type Cell, type Dir, type Mask } from './board.js';
import { SPAWN_COUNT, type DistrictMap } from './map.js';

export const RULES = {
  maxTurns: 8,
  moveRange: 2,
  hotRadius: 1,
  warmRadius: 3,
  coolRadius: 5,
  netRadius: 1,
  dangerRadius: 1,
  /** A wary target runs only when the hunter ends a turn this close: exactly the WARM and HOT clues. */
  hearRadius: 3,
  /** Each net is publicly decrypted and verified onchain, so nets are scarce and scans carry the hunt. */
  nets: 3,
  /** Each turn's encrypted draw is FHE.randEuint8(DRAW_BOUND): the target's preferred direction. */
  drawBound: 4,
} as const;

export type Action = 'scan' | 'catch';
export const ACTION_CODE: Record<Action, number> = { scan: 0, catch: 1 };
export const ACTIONS: readonly Action[] = ['scan', 'catch'];

/** How many scan rings contain the target: 0 cold (≥ 6), 1 cool (4–5), 2 warm (2–3), 3 hot (≤ 1). */
export type Band = 0 | 1 | 2 | 3;
export const BAND_COUNT = 4;

export type HuntStatus = 'active' | 'captured' | 'escaped';

/** When the target moves after a turn: never, only when it hears the hunter (WARM or HOT), or every turn. */
export type Movement = 'never' | 'whenNear' | 'always';

/** A hunt's ruleset. `code` is the level id HuntArena stores; all three levels are implemented onchain. */
export interface Level {
  readonly code: 0 | 1 | 2;
  readonly id: LevelId;
  readonly name: string;
  readonly movement: Movement;
  readonly maxTurns: number;
  readonly nets: number;
  /** Walking onto the hidden square finds it. Always on in HuntArena; switchable here for experiments. */
  readonly stepFinds: boolean;
}

export type LevelId = 'package' | 'lookout' | 'courier';

const level = (code: Level['code'], id: LevelId, name: string, movement: Movement): Level => ({
  code,
  id,
  name,
  movement,
  maxTurns: RULES.maxTurns,
  nets: RULES.nets,
  stepFinds: true,
});

export const LEVELS: { readonly [K in LevelId]: Level } = {
  package: level(0, 'package', 'The Package', 'never'),
  lookout: level(1, 'lookout', 'The Lookout', 'whenNear'),
  courier: level(2, 'courier', 'The Courier', 'always'),
};

export const LEVEL_ORDER: readonly Level[] = [LEVELS.package, LEVELS.lookout, LEVELS.courier];

export const levelByCode = (code: number): Level => {
  const found = LEVEL_ORDER[code];
  if (!found) throw new RangeError(`unknown level ${code}`);
  return found;
};

/** Everything a hunter (player, bot or client) can know: the target is never part of it. */
export interface HunterView {
  readonly map: DistrictMap;
  readonly level: Level;
  readonly hunter: Cell;
  readonly turn: number;
  readonly netsLeft: number;
}

export interface HuntState extends HunterView {
  readonly target: Cell;
  readonly status: HuntStatus;
}

export interface TurnRecord {
  readonly turn: number;
  readonly hunter: Cell;
  readonly action: Action;
  /** Scan band, or 1/0 for a catch hit/miss: the value the contract stores as the turn's euint8 result. */
  readonly result: number;
  /** Found (stepped onto it) or netted: the turn's public outcome. */
  readonly hit: boolean;
  readonly draw: number;
  readonly targetBefore: Cell;
  readonly targetAfter: Cell;
}

export const netMask = (hunter: Cell): Mask => ring(hunter, RULES.netRadius);
export const dangerMask = (hunter: Cell): Mask => ring(hunter, RULES.dangerRadius);

export function legalDestinations(map: DistrictMap, hunter: Cell): Mask {
  return reach(hunter, RULES.moveRange, map.walk);
}

export function scanBand(target: Cell, hunter: Cell): Band {
  const within = (radius: number) => (has(ring(hunter, radius), target) ? 1 : 0);
  return (within(RULES.hotRadius) + within(RULES.warmRadius) + within(RULES.coolRadius)) as Band;
}

export function caught(target: Cell, hunter: Cell): boolean {
  return has(netMask(hunter), target);
}

/** Whether the target moves after the hunter acted from `hunter` (and missed). */
export function runs(level: Level, target: Cell, hunter: Cell): boolean {
  if (level.movement === 'never') return false;
  return level.movement === 'always' || has(ring(hunter, RULES.hearRadius), target);
}

/**
 * The target's whole policy: try the drawn direction, then the others clockwise, taking the first
 * open street that is not next to (or on) the hunter; with no such street it holds still.
 */
export function moveTarget(map: DistrictMap, target: Cell, hunter: Cell, draw: number): Cell {
  if (!Number.isInteger(draw) || draw < 0 || draw >= RULES.drawBound) throw new RangeError(`draw out of range: ${draw}`);
  const danger = dangerMask(hunter);
  for (let k = 0; k < DIRS.length; k++) {
    const next = step(target, DIRS[(draw + k) % DIRS.length] as Dir, map.walk);
    if (next !== null && !has(danger, next)) return next;
  }
  return target;
}

export function spawnCell(map: DistrictMap, spawnIndex: number): Cell {
  if (!Number.isInteger(spawnIndex) || spawnIndex < 0 || spawnIndex >= SPAWN_COUNT) {
    throw new RangeError(`spawn index out of range: ${spawnIndex}`);
  }
  return map.spawns[spawnIndex]!;
}

export function startHunt(map: DistrictMap, spawnIndex: number, level: Level = LEVELS.courier): HuntState {
  return { map, level, hunter: map.hunterStart, target: spawnCell(map, spawnIndex), turn: 0, netsLeft: level.nets, status: 'active' };
}

export class IllegalTurn extends Error {}

export function assertLegalTurn(state: HuntState, dest: Cell, action: Action): void {
  if (state.status !== 'active') throw new IllegalTurn(`hunt is ${state.status}`);
  if (state.turn >= state.level.maxTurns) throw new IllegalTurn('no turns left');
  if (action === 'catch' && state.netsLeft === 0) throw new IllegalTurn('no nets left');
  if (!has(legalDestinations(state.map, state.hunter), dest)) throw new IllegalTurn(`cell ${dest} is out of reach`);
}

/** The hunter moves, acts against the target's current cell, then the target moves (unless netted). */
export function playTurn(state: HuntState, dest: Cell, action: Action, draw: number): { state: HuntState; record: TurnRecord } {
  assertLegalTurn(state, dest, action);
  const targetBefore = state.target;
  const hit = action === 'scan' ? state.level.stepFinds && targetBefore === dest : caught(targetBefore, dest);
  const result = action === 'scan' ? scanBand(targetBefore, dest) : hit ? 1 : 0;
  const targetAfter = hit || !runs(state.level, targetBefore, dest) ? targetBefore : moveTarget(state.map, targetBefore, dest, draw);
  const turn = state.turn + 1;
  const status: HuntStatus = hit ? 'captured' : turn >= state.level.maxTurns ? 'escaped' : 'active';
  return {
    state: {
      map: state.map,
      level: state.level,
      hunter: dest,
      target: targetAfter,
      turn,
      netsLeft: state.netsLeft - (action === 'catch' ? 1 : 0),
      status,
    },
    record: { turn, hunter: dest, action, result, hit, draw, targetBefore, targetAfter },
  };
}

/** The public half of playTurn: where the hunter stands, which turn it is, how many nets remain. */
export function advanceView(view: HunterView, dest: Cell, action: Action): HunterView {
  return {
    map: view.map,
    level: view.level,
    hunter: dest,
    turn: view.turn + 1,
    netsLeft: view.netsLeft - (action === 'catch' ? 1 : 0),
  };
}

export function initialView(map: DistrictMap, level: Level = LEVELS.courier): HunterView {
  return { map, level, hunter: map.hunterStart, turn: 0, netsLeft: level.nets };
}

export interface TurnInput {
  readonly dest: Cell;
  readonly action: Action;
}

/** Deterministic re-execution of a whole hunt from its public inputs and its (decrypted) draws. */
export function replayHunt(
  map: DistrictMap,
  spawnIndex: number,
  inputs: readonly TurnInput[],
  draws: readonly number[],
  level: Level = LEVELS.courier
): { final: HuntState; records: TurnRecord[] } {
  if (draws.length !== inputs.length) throw new Error('one draw per turn is required');
  let state = startHunt(map, spawnIndex, level);
  const records: TurnRecord[] = [];
  inputs.forEach((input, i) => {
    const next = playTurn(state, input.dest, input.action, draws[i]!);
    state = next.state;
    records.push(next.record);
  });
  return { final: state, records };
}

export const targetMask = (c: Cell): Mask => bit(c);
