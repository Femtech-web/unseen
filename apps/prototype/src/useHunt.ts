import {
  Belief,
  DISTRICT_ONE,
  LEVELS,
  RULES,
  SPAWN_COUNT,
  has,
  legalDestinations,
  playTurn,
  startHunt,
  type Action,
  type Band,
  type Cell,
  type HuntState,
  type Level,
  type Mask,
  type TurnRecord,
} from '@blackops/rules';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { stagesFor, type ProfileId, type Stage } from './latency';
import { playtest, type HuntLog } from './playtest';

export type Phase = 'choose' | 'aim' | 'pending' | 'over';

export type Outcome =
  | { kind: 'scan'; turn: number; dest: Cell; band: Band; found: boolean }
  | { kind: 'net'; turn: number; dest: Cell; hit: boolean };

export interface Pending {
  readonly action: Action;
  readonly dest: Cell;
  readonly stages: Stage[];
  readonly stageIndex: number;
  readonly stageStartedAt: number;
}

export type LevelId = keyof typeof LEVELS;

/**
 * The prototype plays both levels with hot-and-cold's natural rule: stepping onto the hidden square finds it.
 * Simulated balance barely moves (docs/concept.md); HuntArena gets it once playtests confirm it.
 */
export const PLAY_LEVELS: Record<LevelId, Level> = {
  package: { ...LEVELS.package, stepFinds: true },
  courier: { ...LEVELS.courier, stepFinds: true },
};

export interface Settings {
  profile: ProfileId;
  assist: boolean;
  level: LevelId;
}

/** Prototype only: the courier lives in this tab's memory. Onchain it is a ciphertext nobody can read. */
export interface Model {
  hunt: HuntState;
  belief: Belief;
  records: TurnRecord[];
  outcomes: Outcome[];
  phase: Phase;
  selected: Cell | null;
  pending: Pending | null;
  /** Picked while a turn is still confirming: the next turn opens with it already selected. */
  planned: Cell | null;
  turnReadyAt: number;
  startedAt: number;
}

/** Uniform for power-of-two bounds (both draw bounds are), from the browser's CSPRNG. */
const randomBelow = (bound: number): number => crypto.getRandomValues(new Uint32Array(1))[0]! % bound;

function freshModel(level: LevelId): Model {
  const now = performance.now();
  return {
    hunt: startHunt(DISTRICT_ONE, randomBelow(SPAWN_COUNT), PLAY_LEVELS[level]),
    belief: Belief.initial(DISTRICT_ONE),
    records: [],
    outcomes: [],
    phase: 'choose',
    selected: null,
    pending: null,
    planned: null,
    turnReadyAt: now,
    startedAt: now,
  };
}

/** Where the hunter will stand when the current turn settles: the pending destination, else its cell. */
const nextOrigin = (m: Model): Cell => m.pending?.dest ?? m.hunt.hunter;

export function useHunt(settings: Settings) {
  const [model, setModel] = useState<Model>(() => freshModel(settings.level));
  const modelRef = useRef(model);
  // Side effects (logs, promise resolution) run once, outside state updaters; modelRef is the source of truth.
  const commit = useCallback((next: Model) => {
    modelRef.current = next;
    setModel(next);
  }, []);
  const [firstLog] = useState(() => playtest.startHunt(settings.profile, settings.assist, false, settings.level));
  const log = useRef<HuntLog>(firstLog);
  const resolvers = useRef<((o: Outcome) => void)[]>([]);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const legal: Mask = useMemo(
    () => (model.phase === 'over' ? 0n : legalDestinations(DISTRICT_ONE, nextOrigin(model))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [model.phase, model.hunt.hunter, model.pending?.dest],
  );

  const newHunt = useCallback(
    (voluntary: boolean, level?: LevelId) => {
      const s = settingsRef.current;
      const chosen = level ?? s.level;
      if (log.current.outcome === undefined && log.current.turns.length > 0) playtest.update(() => (log.current.outcome = 'abandoned'));
      log.current = playtest.startHunt(s.profile, s.assist, voluntary, chosen);
      commit(freshModel(chosen));
    },
    [commit],
  );

  const select = useCallback(
    (cell: Cell) => {
      const m = modelRef.current;
      if (m.phase === 'over' || !has(legalDestinations(DISTRICT_ONE, nextOrigin(m)), cell)) return;
      if (m.phase === 'pending') commit({ ...m, planned: cell });
      else commit({ ...m, selected: cell, phase: 'aim' });
    },
    [commit],
  );

  const cancel = useCallback(() => {
    const m = modelRef.current;
    if (m.phase === 'aim') commit({ ...m, selected: null, phase: 'choose' });
    else if (m.phase === 'pending' && m.planned !== null) commit({ ...m, planned: null });
  }, [commit]);

  const act = useCallback((action: Action, dest?: Cell): Promise<Outcome> => {
    const m = modelRef.current;
    const target = dest ?? m.selected;
    if ((m.phase !== 'choose' && m.phase !== 'aim') || target === null || !has(legalDestinations(DISTRICT_ONE, m.hunt.hunter), target)) {
      return Promise.reject(new Error('not your turn, or that street is out of reach'));
    }
    if (action === 'catch' && m.hunt.netsLeft === 0) return Promise.reject(new Error('no nets left'));

    const decideMs = Math.round(performance.now() - m.turnReadyAt);
    playtest.update(() => log.current.turns.push({ turn: m.hunt.turn + 1, dest: target, action, result: -1, decideMs, waitMs: 0 }));
    const next: Model = {
      ...m,
      phase: 'pending',
      selected: target,
      planned: null,
      pending: { action, dest: target, stages: stagesFor(settingsRef.current.profile, action), stageIndex: 0, stageStartedAt: performance.now() },
    };
    commit(next);
    return new Promise((resolve) => resolvers.current.push(resolve));
  }, [commit]);

  // Walks the pending turn through its network stages, then applies the turn exactly as the rules say.
  useEffect(() => {
    const p = model.pending;
    if (!p) return;
    const stage = p.stages[p.stageIndex];
    const delay = Math.max(stage?.ms ?? 0, p.stageIndex === p.stages.length - 1 ? 450 : 120);
    const timer = setTimeout(() => {
      const m = modelRef.current;
      if (m.pending !== p) return;
      if (p.stageIndex < p.stages.length - 1) {
        commit({ ...m, pending: { ...p, stageIndex: p.stageIndex + 1, stageStartedAt: performance.now() } });
        return;
      }
      const { state, record } = playTurn(m.hunt, p.dest, p.action, randomBelow(RULES.drawBound));
      const outcome: Outcome =
        p.action === 'scan'
          ? { kind: 'scan', turn: record.turn, dest: p.dest, band: record.result as Band, found: state.status === 'captured' }
          : { kind: 'net', turn: record.turn, dest: p.dest, hit: record.result === 1 };
      const belief = m.belief.clone();
      if (outcome.kind === 'scan') {
        belief.observeScan(p.dest, outcome.band);
        if (!outcome.found && state.level.stepFinds) belief.observeStepMiss(p.dest);
      } else if (!outcome.hit) {
        belief.observeCatchMiss(p.dest);
      }
      if (state.status === 'active' && state.level.moving) belief.advance(DISTRICT_ONE, p.dest);

      const now = performance.now();
      playtest.update(() => {
        const turn = log.current.turns.at(-1)!;
        turn.result = record.result;
        turn.waitMs = p.stages.reduce((sum, s) => sum + s.ms, 0);
        if (state.status !== 'active') {
          log.current.outcome = state.status;
          log.current.durationMs = Math.round(now - m.startedAt);
        }
      });
      commit({
        ...m,
        hunt: state,
        belief,
        records: [...m.records, record],
        outcomes: [...m.outcomes, outcome],
        phase: state.status !== 'active' ? 'over' : m.planned !== null ? 'aim' : 'choose',
        selected: state.status === 'active' ? m.planned : null,
        planned: null,
        pending: null,
        turnReadyAt: now,
      });
      resolvers.current.shift()?.(outcome);
    }, delay);
    return () => clearTimeout(timer);
  }, [model.pending, commit]);

  const markReplayWatched = useCallback(() => playtest.update(() => (log.current.replayWatched = true)), []);
  const markShared = useCallback(() => playtest.update(() => (log.current.shared = true)), []);

  /** The latest committed state, even before React re-renders (used by the AI tester API). */
  const snapshot = useCallback(() => modelRef.current, []);

  return { model, legal, newHunt, select, cancel, act, markReplayWatched, markShared, snapshot };
}

export type HuntController = ReturnType<typeof useHunt>;
