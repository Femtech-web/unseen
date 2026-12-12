import {
  Belief,
  DISTRICT_ONE,
  advanceView,
  has,
  initialView,
  legalDestinations,
  type Action,
  type Cell,
  type HunterView,
  type HuntStatus,
  type Level,
  type Mask,
} from '@blackops/rules';
import { useCallback, useRef, useState } from 'react';
import { NeedsGas } from '../engine/live/wallet';
import type { HuntEngine, HuntSession, Reveal, RevealStage, TurnOutcome, TurnStage, Verdict } from '../engine/types';
import { t, type MessageKey } from '../i18n';
import { playtest, type HuntLog } from '../playtest';

/** `stalled`: a turn went out but did not come back; retrying continues that same turn. */
export type Phase = 'idle' | 'starting' | 'choose' | 'pending' | 'stalled' | 'over' | 'failed';

export interface Pending {
  readonly action: Action;
  readonly dest: Cell;
  readonly stage: TurnStage;
  readonly sentAt: number;
}

export interface Ending {
  readonly stage: RevealStage | 'done';
  readonly reveal: Reveal | null;
  readonly verdict: Verdict | null;
  readonly error: string | null;
}

export interface Model {
  readonly session: HuntSession | null;
  readonly level: Level;
  readonly view: HunterView;
  /** The hunter's own deduction: public rules, their private clues, their misses. */
  readonly belief: Belief;
  readonly outcomes: readonly TurnOutcome[];
  readonly status: HuntStatus;
  readonly phase: Phase;
  readonly pending: Pending | null;
  /** Picked while a turn confirms: the next turn opens with it ready. */
  readonly planned: Cell | null;
  readonly progress: MessageKey | null;
  readonly problem: { message: string; fundAddress?: string } | null;
  readonly ending: Ending | null;
  readonly turnReadyAt: number;
}

const blank = (level: Level): Model => ({
  session: null,
  level,
  view: initialView(DISTRICT_ONE, level),
  belief: Belief.initial(DISTRICT_ONE),
  outcomes: [],
  status: 'active',
  phase: 'idle',
  pending: null,
  planned: null,
  progress: null,
  problem: null,
  ending: null,
  turnReadyAt: performance.now(),
});

/** What one turn's outcome does to the hunter's view and deduction. Replaying all outcomes rebuilds a hunt exactly. */
function applyOutcome(m: Model, outcome: TurnOutcome): Pick<Model, 'view' | 'belief' | 'status' | 'outcomes'> {
  const { dest, action } = outcome;
  const belief = m.belief.clone();
  if (action === 'scan') {
    belief.observeScan(dest, outcome.band!);
    if (!outcome.hit) belief.observeStepMiss(dest);
  } else if (!outcome.hit) {
    belief.observeCatchMiss(dest);
  }
  const view = advanceView(m.view, dest, action);
  const status: HuntStatus = outcome.hit ? 'captured' : view.turn >= m.level.maxTurns ? 'escaped' : 'active';
  if (status === 'active') belief.advance(DISTRICT_ONE, dest, m.level);
  return { view, belief, status, outcomes: [...m.outcomes, outcome] };
}

const messageOf = (error: unknown): string => {
  const text = error instanceof Error ? error.message : String(error);
  return text.length > 160 ? `${text.slice(0, 160)}…` : text;
};

export function useHunt(initial: Level) {
  const [model, setModel] = useState<Model>(() => blank(initial));
  const ref = useRef(model);
  // Every change goes through here so async steps always build on the latest state.
  const update = useCallback((change: (m: Model) => Model) => {
    ref.current = change(ref.current);
    setModel(ref.current);
  }, []);
  const log = useRef<HuntLog | null>(null);
  const startedAt = useRef(0);
  const generation = useRef(0);

  const legal: Mask =
    model.phase === 'choose' || model.phase === 'pending' ? legalDestinations(DISTRICT_ONE, model.pending?.dest ?? model.view.hunter) : 0n;

  const finishHunt = useCallback(
    async (session: HuntSession, gen: number) => {
      const alive = () => generation.current === gen;
      update((m) => ({ ...m, ending: { stage: 'closing', reveal: null, verdict: null, error: null } }));
      try {
        const reveal = await session.reveal((stage) => alive() && update((m) => ({ ...m, ending: { ...m.ending!, stage } })));
        if (!alive()) return;
        const live = session.engine === 'live';
        update((m) => ({ ...m, ending: { stage: 'done', reveal, verdict: live ? { state: 'checking' } : { state: 'practice' }, error: null } }));
        if (!live) return;
        const verdict = await session.verify();
        if (alive()) update((m) => ({ ...m, ending: { ...m.ending!, verdict } }));
      } catch (error) {
        if (alive()) update((m) => ({ ...m, ending: { ...m.ending!, error: messageOf(error) } }));
      }
    },
    [update]
  );

  const start = useCallback(
    async (engine: HuntEngine, level: Level, opts: { guided?: boolean; assist: boolean; voluntary?: boolean }) => {
      const gen = ++generation.current;
      if (log.current && log.current.outcome === undefined && log.current.turns.length > 0) {
        const abandoned = log.current;
        playtest.update(() => (abandoned.outcome = 'abandoned'));
      }
      log.current = playtest.startHunt(engine.kind, opts.guided ?? false, opts.assist, opts.voluntary ?? false, level.id);
      update(() => ({ ...blank(level), phase: 'starting', progress: engine.kind === 'live' ? 'progress.starting' : null, turnReadyAt: performance.now() }));
      try {
        const session = await engine.start(level, (progress) => generation.current === gen && update((m) => ({ ...m, progress })));
        if (generation.current !== gen) return;
        startedAt.current = performance.now();
        update((m) => ({ ...m, session, phase: 'choose', progress: null, turnReadyAt: performance.now() }));
      } catch (error) {
        if (generation.current !== gen) return;
        const problem =
          error instanceof NeedsGas
            ? { message: t('hunt.problem.gas', { reason: t(`gas.${error.problem}`) }), fundAddress: error.address }
            : { message: messageOf(error) };
        update((m) => ({ ...m, phase: 'failed', progress: null, problem }));
      }
    },
    [update]
  );

  const plan = useCallback(
    (cell: Cell | null) => {
      const m = ref.current;
      if (m.phase !== 'pending') return;
      if (cell === null || has(legalDestinations(DISTRICT_ONE, m.pending!.dest), cell)) update((x) => ({ ...x, planned: cell }));
    },
    [update]
  );

  const runTurn = useCallback(
    async (session: HuntSession, action: Action, dest: Cell, turnLog: { result: number; waitMs: number }, sentAt: number) => {
      const gen = generation.current;
      update((x) => ({ ...x, phase: 'pending', problem: null, pending: { action, dest, stage: 'sending', sentAt } }));
      let outcome: TurnOutcome;
      try {
        outcome = await session.play(dest, action, (stage) => {
          if (generation.current === gen) update((x) => (x.pending ? { ...x, pending: { ...x.pending, stage } } : x));
        });
      } catch (error) {
        if (generation.current === gen) update((x) => ({ ...x, phase: 'stalled', problem: { message: messageOf(error) } }));
        return;
      }
      if (generation.current !== gen) return;

      const next = applyOutcome(ref.current, outcome);
      const now = performance.now();
      playtest.update(() => {
        turnLog.result = action === 'scan' ? outcome.band! : outcome.hit ? 1 : 0;
        turnLog.waitMs = Math.round(now - sentAt);
        if (next.status !== 'active' && log.current) {
          log.current.outcome = next.status;
          log.current.durationMs = Math.round(now - startedAt.current);
        }
      });
      update((x) => ({
        ...x,
        ...next,
        phase: next.status === 'active' ? 'choose' : 'over',
        pending: null,
        planned: next.status === 'active' ? x.planned : null,
        turnReadyAt: now,
      }));
      if (next.status !== 'active') void finishHunt(session, gen);
    },
    [update, finishHunt]
  );

  const lastTurn = useRef<{ action: Action; dest: Cell; log: { result: number; waitMs: number }; sentAt: number } | null>(null);

  const act = useCallback(
    async (action: Action, dest: Cell) => {
      const m = ref.current;
      const session = m.session;
      if (!session || m.phase !== 'choose' || !has(legalDestinations(DISTRICT_ONE, m.view.hunter), dest)) return;
      if (action === 'catch' && m.view.netsLeft === 0) return;
      const decideMs = Math.round(performance.now() - m.turnReadyAt);
      const turnLog = { turn: m.view.turn + 1, dest, action, result: -1, decideMs, waitMs: 0 };
      playtest.update(() => log.current?.turns.push(turnLog));
      const sentAt = performance.now();
      lastTurn.current = { action, dest, log: turnLog, sentAt };
      update((x) => ({ ...x, planned: null }));
      await runTurn(session, action, dest, turnLog, sentAt);
    },
    [update, runTurn]
  );

  /** Continues a stalled turn: the engine resumes it instead of playing it again. */
  const retry = useCallback(async () => {
    const m = ref.current;
    const t = lastTurn.current;
    if (m.phase !== 'stalled' || !m.session || !t) return;
    await runTurn(m.session, t.action, t.dest, t.log, t.sentAt);
  }, [runTurn]);

  /** Tries the end of the hunt again (closing, opening the record, the onchain check). */
  const retryEnding = useCallback(() => {
    const m = ref.current;
    if (m.phase === 'over' && m.session && m.ending?.error) void finishHunt(m.session, generation.current);
  }, [finishHunt]);

  /** Picks up a live hunt left behind by a reload, rebuilt from its own outcomes. */
  const restore = useCallback(
    (session: HuntSession, outcomes: readonly TurnOutcome[]) => {
      const gen = ++generation.current;
      log.current = playtest.startHunt(session.engine, false, true, false, session.level.id);
      startedAt.current = performance.now();
      let m: Model = { ...blank(session.level), session };
      for (const outcome of outcomes) m = { ...m, ...applyOutcome(m, outcome) };
      const over = m.status !== 'active';
      update(() => ({ ...m, phase: over ? 'over' : 'choose', turnReadyAt: performance.now() }));
      if (over) void finishHunt(session, gen);
    },
    [update, finishHunt]
  );

  const reset = useCallback(
    (level: Level) => {
      generation.current++;
      update(() => blank(level));
    },
    [update]
  );

  const markReplayWatched = useCallback(() => playtest.update(() => log.current && (log.current.replayWatched = true)), []);
  const markShared = useCallback(() => playtest.update(() => log.current && (log.current.shared = true)), []);

  return { model, legal, start, act, retry, retryEnding, restore, plan, reset, markReplayWatched, markShared };
}

export type HuntController = ReturnType<typeof useHunt>;
