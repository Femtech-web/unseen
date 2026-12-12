import { DISTRICT_ONE, LEVELS, LEVEL_ORDER, has, netMask, type Action, type Cell, type Level, type LevelId } from '@blackops/rules';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Board } from './components/Board';
import { Home } from './components/Home';
import { ActionBar, Clue, Coach, suggestion } from './components/HuntHud';
import { Peek, type PeekTarget } from './components/Peek';
import { Reveal } from './components/Reveal';
import { Tooltip } from './components/Settings';
import { EyeIcon, TopBar } from './components/TopBar';
import { SEPOLIA } from './config';
import { LiveEngine, targetHandle, type SavedHunt } from './engine/live/arena';
import { relayer } from './engine/live/fhe';
import { PracticeEngine } from './engine/practice';
import { useHunt } from './hunt/useHunt';
import { rich, t, useLocale } from './i18n';
import { downloadPlaytest, isPlaytest, playtest } from './playtest';
import { TUTORIAL_LEVEL, TUTORIAL_LINES, TUTORIAL_SCRIPT, TUTORIAL_STEPS } from './tutorial/script';
import { cn } from './ui/cn';
import { app, button, clueLine, iconButton, link, mono, notice, panel, row, split, splitBoard, splitRest, splitTop, verdict } from './ui/styles';
import { dismissTip, tipSeen } from './ui/tips';

type Kind = 'guide' | 'practice' | 'live';

interface Progress {
  guided: boolean;
  beaten: LevelId[];
  level: LevelId;
  /** Fewest turns to a capture, per level, in live hunts. */
  best: Partial<Record<LevelId, number>>;
  /** Live hunts finished and caught, per level. Kept in this browser; each hunt itself is on Ethereum. */
  record: Partial<Record<LevelId, { played: number; caught: number }>>;
}

const PROGRESS_KEY = 'unseen.progress.v1';
const FRESH: Progress = { guided: false, beaten: [], level: 'package', best: {}, record: {} };

function loadProgress(): Progress {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    return raw ? { ...FRESH, ...(JSON.parse(raw) as Partial<Progress>) } : FRESH;
  } catch {
    return FRESH;
  }
}

const live = new LiveEngine();

/** The levels that bring a new rule, each introduced once at the start of its first hunt. */
const NEW_RULE: Partial<Record<LevelId, 'lookout' | 'courier'>> = { lookout: 'lookout', courier: 'courier' };

export function App() {
  useLocale();
  const [progress, setProgress] = useState<Progress>(loadProgress);
  const [screen, setScreen] = useState<'home' | 'hunt'>('home');
  const [kind, setKind] = useState<Kind>('guide');
  const [mode, setMode] = useState<Action>('scan');
  const [warned, setWarned] = useState<Cell | null>(null);
  const [peek, setPeek] = useState(false);
  const [replayStep, setReplayStep] = useState(0);
  const [replaying, setReplaying] = useState(false);
  const [focusSignal, setFocusSignal] = useState(0);
  const [copied, setCopied] = useState(false);
  const [playtestMode] = useState(isPlaytest);
  const [unfinished, setUnfinished] = useState<SavedHunt | null>(null);
  const [newBest, setNewBest] = useState(false);
  const [tip, setTip] = useState<'lookout' | 'courier' | 'peek' | null>(null);
  const tourStartedAt = useRef(0);
  const level = LEVELS[progress.level];
  const hunt = useHunt(level);
  const { model } = hunt;
  const guided = kind === 'guide';

  useEffect(() => {
    try {
      localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress));
    } catch {
      // Progress simply does not persist when storage is blocked.
    }
  }, [progress]);

  // A live hunt left behind by a reload or a closed tab can be picked up from the menu.
  useEffect(() => {
    if (screen === 'home') void LiveEngine.unfinished().then(setUnfinished);
  }, [screen]);

  // The relayer SDK is large: fetch it while the player is still on the menu.
  useEffect(() => {
    if (progress.guided) void relayer().catch(() => undefined);
  }, [progress.guided]);

  // Help elsewhere links here to replay the guided hunt.
  useEffect(() => {
    if (new URLSearchParams(location.search).get('tour') !== '1') return;
    history.replaceState(null, '', location.pathname);
    begin('guide', TUTORIAL_LEVEL);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Every turn starts as a step: throwing a net is always a deliberate second choice.
  useEffect(() => {
    setMode('scan');
    setWarned(null);
    // On phones, HOT and the find are felt as well as seen.
    const latest = model.outcomes.at(-1);
    if (latest?.hit) navigator.vibrate?.([30, 60, 120]);
    else if (latest?.band === 3) navigator.vibrate?.(40);
  }, [model.outcomes.length]);

  const begin = (next: Kind, lvl: Level, voluntary = false) => {
    // The SDK is free to fetch; test ETH is sponsored, so it goes to players who finish the guided hunt.
    if (next === 'guide') void relayer().catch(() => undefined);
    setKind(next);
    setNewBest(false);
    setMode('scan');
    setWarned(null);
    setPeek(false);
    setReplayStep(0);
    setReplaying(false);
    setScreen('hunt');
    setFocusSignal((n) => n + 1);
    const rule = next === 'guide' ? undefined : NEW_RULE[lvl.id];
    // A new level's rule comes first; a first hunt on Ethereum points at the eye, since phones never show its tooltip.
    setTip(rule && !tipSeen(rule) ? rule : next === 'live' && !tipSeen('peek') ? 'peek' : null);
    if (next === 'guide') tourStartedAt.current = performance.now();
    const engine = next === 'live' ? live : new PracticeEngine(next === 'guide' ? { script: TUTORIAL_SCRIPT, beatMs: 550 } : { beatMs: 650 });
    void hunt.start(engine, next === 'guide' ? TUTORIAL_LEVEL : lvl, { guided: next === 'guide', assist: true, voluntary });
  };

  const resumeLive = (saved: SavedHunt) => {
    setKind('live');
    setMode('scan');
    setPeek(false);
    setTip(null);
    setReplayStep(0);
    setReplaying(false);
    setScreen('hunt');
    setFocusSignal((n) => n + 1);
    setProgress((p) => ({ ...p, level: saved.level }));
    hunt.restore(live.resume(saved), saved.outcomes);
  };

  const skipGuide = () => {
    playtest.tutorial(false, true);
    setProgress((p) => ({ ...p, guided: true }));
    hunt.reset(level);
    setScreen('home');
  };

  const goHome = () => {
    hunt.reset(level);
    setScreen('home');
  };

  const closeTip = () => {
    if (tip) dismissTip(tip);
    setTip(null);
  };

  // Results: the guided hunt unlocks the menu. Only live hunts count towards a level's record: practice is practice.
  useEffect(() => {
    if (model.status !== 'captured' && model.status !== 'escaped') return;
    if (guided) {
      if (model.status === 'captured') {
        playtest.tutorial(true, false, Math.round(performance.now() - tourStartedAt.current));
        live.warmUp();
      }
      setProgress((p) => ({ ...p, guided: true }));
      return;
    }
    if (kind !== 'live') return;
    const id = model.level.id;
    const caught = model.status === 'captured';
    const turns = model.outcomes.length;
    const best = progress.best[id];
    const improved = caught && (best === undefined || turns < best);
    setNewBest(improved);
    setProgress((p) => {
      const was = p.record[id] ?? { played: 0, caught: 0 };
      return {
        ...p,
        beaten: caught && !p.beaten.includes(id) ? [...p.beaten, id] : p.beaten,
        best: improved ? { ...p.best, [id]: turns } : p.best,
        record: { ...p.record, [id]: { played: was.played + 1, caught: was.caught + (caught ? 1 : 0) } },
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model.status]);

  // The guided hunt ends on the find itself; real hunts replay where it really was.
  const reveal = guided ? null : (model.ending?.reveal ?? null);
  const trail = useMemo(() => (reveal ? [DISTRICT_ONE.spawns[reveal.spawnIndex]!, ...reveal.records.map((r) => r.targetAfter)] : null), [reveal]);
  useEffect(() => {
    if (!reveal) return;
    setReplayStep(0);
    setReplaying(true);
    hunt.markReplayWatched();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reveal]);
  useEffect(() => {
    if (!replaying || !trail) return;
    if (replayStep >= trail.length - 1) {
      setReplaying(false);
      return;
    }
    const timer = setTimeout(() => setReplayStep((s) => s + 1), 800);
    return () => clearTimeout(timer);
  }, [replaying, replayStep, trail]);

  const over = model.phase === 'over';
  const huntId = model.session?.engine === 'live' ? model.session.huntId : null;
  const peekTarget = useMemo<PeekTarget | null>(
    () => (huntId === null ? null : { kind: 'hunt', contract: SEPOLIA.arena, load: () => targetHandle(huntId) }),
    [huntId]
  );
  const possible = useMemo(() => (over || model.phase === 'idle' ? null : new Set(model.belief.support())), [model.belief, model.phase, over]);
  const tourStep = guided && model.phase === 'choose' ? (TUTORIAL_STEPS[model.outcomes.length] ?? null) : null;
  /** The tour waits for the net to be picked before it rings the square to throw it on. */
  const pickNet = tourStep?.pick !== undefined && mode !== 'catch';
  const coachLine = tourStep
    ? TUTORIAL_STEPS.slice(0, model.outcomes.length).reduce((n, s) => n + (s.pick ? 2 : 1), 0) + (tourStep.pick && !pickNet ? 2 : 1)
    : 0;
  const last = model.outcomes.at(-1);
  /** Where it was found: under your feet, or for a net, once the record says which of the 5 squares. */
  const foundAt =
    model.status === 'captured' ? (model.ending?.reveal?.records.at(-1)?.targetBefore ?? (last?.action === 'scan' ? last.dest : null)) : null;
  const hot = last?.action === 'scan' && last.band === 3 && !last.hit;
  const tipNow = model.phase === 'choose' ? suggestion(possible, hunt.legal, model.view.netsLeft) : null;

  const step = trail ? Math.min(replayStep, trail.length - 1) : 0;
  const shownHunter = trail ? (step === 0 ? DISTRICT_ONE.hunterStart : model.outcomes[step - 1]!.dest) : (model.pending?.dest ?? model.view.hunter);
  const shownOutcomes = trail ? model.outcomes.filter((o) => o.turn <= step) : model.outcomes;

  const activate = (cell: Cell) => {
    if (model.phase === 'pending') return hunt.plan(cell);
    if (model.phase !== 'choose') return;
    if (tourStep && (cell !== tourStep.cell || pickNet)) return;
    if (mode === 'catch' && possible && ![...possible].some((c) => has(netMask(cell), c)) && warned !== cell) return setWarned(cell);
    void hunt.act(tourStep?.action ?? mode, cell);
  };

  const nextLevel = LEVEL_ORDER[LEVEL_ORDER.indexOf(model.level) + 1];
  const levelName = t(`level.${model.level.id}.name`);

  return (
    <div className={app}>
      <TopBar
        onHome={goHome}
        language={screen === 'home'}
        help={screen === 'home' ? 'home' : over ? 'result' : 'solo'}
        onReplayTour={() => begin('guide', TUTORIAL_LEVEL)}
        badge={screen === 'hunt' ? { text: t(kind === 'live' ? 'common.live' : kind === 'guide' ? 'common.guided' : 'common.practice'), live: kind === 'live' } : null}
      >
        {screen === 'hunt' && !guided && (
          <Tooltip label={t('hunt.peek')}>
            <button type="button" className={iconButton} aria-label={t('hunt.peek')} onClick={() => setPeek(true)}>
              <EyeIcon />
            </button>
          </Tooltip>
        )}
      </TopBar>

      {screen === 'home' ? (
        <Home
          guided={progress.guided}
          beaten={progress.beaten}
          best={progress.best}
          record={progress.record}
          level={level}
          onLevel={(l) => setProgress((p) => ({ ...p, level: l.id }))}
          onGuide={() => begin('guide', TUTORIAL_LEVEL)}
          onSkipGuide={skipGuide}
          unfinished={unfinished ? { turn: unfinished.outcomes.length, level: unfinished.level } : null}
          onResume={() => unfinished && resumeLive(unfinished)}
          onPlay={(practice) => begin(practice ? 'practice' : 'live', level)}
        />
      ) : (
        <main className={split}>
          <div className={splitTop}>
            <div className="flex items-center justify-between text-[13px] text-ink-2">
              <span>{guided ? t('hunt.learn') : levelName}</span>
              <span className="[&_b]:text-ink [&_b]:tabular-nums">
                {rich('hunt.turn', { turn: Math.min(model.view.turn + (over ? 0 : 1), model.level.maxTurns), total: model.level.maxTurns })}
                <span className="ml-3 inline-flex items-center gap-1.25" aria-label={t('hunt.netsLeft', { count: model.view.netsLeft })}>
                  {Array.from({ length: model.level.nets }, (_, i) => (
                    <span key={i} className={cn('size-2.25 rounded-full border-[1.5px] border-ink', i < model.view.netsLeft && 'bg-ink')} />
                  ))}
                </span>
              </span>
            </div>
            {!over && <Clue model={model} />}
          </div>

          <div className={splitBoard}>
            <Board
              hunter={shownHunter}
              legal={hunt.legal}
              planned={model.planned}
              mode={mode}
              possible={possible}
              outcomes={shownOutcomes}
              trail={trail ? trail.slice(0, step + 1) : null}
              courier={trail ? (trail[step] ?? null) : foundAt}
              caught={model.status === 'captured' && (!trail || step === trail.length - 1)}
              ring={tourStep && !pickNet ? tourStep.cell : null}
              interactive={(model.phase === 'choose' || model.phase === 'pending') && !peek && !pickNet}
              thinking={model.phase === 'pending' || model.phase === 'starting' || model.phase === 'stalled'}
              focusSignal={focusSignal}
              label={t('hunt.board')}
              onActivate={activate}
              onMode={(m) => (!guided || tourStep?.pick) && setMode(m === 'catch' && model.view.netsLeft === 0 ? 'scan' : m)}
            />
          </div>

          <div className={splitRest}>
            {model.phase === 'stalled' && (
              <div className={notice} role="alert">
                <b>{t('hunt.stalled.title')}</b>
                <span>{t('hunt.stalled.line')}</span>
                {model.problem && <span className={mono}>{model.problem.message}</span>}
                <div className={row}>
                  <button type="button" className={button()} onClick={() => void hunt.retry()}>
                    {t('common.tryAgain')}
                  </button>
                  <button type="button" className={button('quiet')} onClick={goHome}>
                    {t('common.menu')}
                  </button>
                </div>
              </div>
            )}

            {model.phase === 'failed' && model.problem && (
              <div className={notice} role="alert">
                <b>{t('hunt.failed.title')}</b>
                <span>{model.problem.message}</span>
                {model.problem.fundAddress && (
                  <span>
                    {t('hunt.failed.fund')} <span className={mono}>{model.problem.fundAddress}</span>
                  </span>
                )}
                <div className={row}>
                  <button type="button" className={button()} onClick={() => begin(kind, model.level)}>
                    {t('hunt.failed.again')}
                  </button>
                  {kind === 'live' && (
                    <button type="button" className={button('quiet')} onClick={() => begin('practice', model.level)}>
                      {t('hunt.failed.practice')}
                    </button>
                  )}
                </div>
              </div>
            )}

            {over && guided && model.status === 'captured' ? (
              <section className={panel}>
                <h2 className={verdict}>{t('tour.done.title')}</h2>
                <p className={clueLine}>{rich('tour.done.step')}</p>
                <p className={clueLine}>{rich('tour.done.net')}</p>
                <p className={clueLine}>{t('tour.done.real')}</p>
                <button type="button" className={button('yellow')} onClick={() => begin('live', LEVELS.package)}>
                  {t('tour.done.hunt')}
                </button>
                <button type="button" className={button('quiet')} onClick={() => begin('practice', LEVELS.package)}>
                  {t('tour.done.practice')}
                </button>
              </section>
            ) : over ? (
              <Reveal
                model={model}
                step={step}
                steps={trail?.length ?? 0}
                replaying={replaying}
                onReplayToggle={() => {
                  if (replaying) setReplaying(false);
                  else {
                    if (trail && step >= trail.length - 1) setReplayStep(0);
                    setReplaying(true);
                  }
                }}
                onStep={(d) => {
                  setReplaying(false);
                  setReplayStep((s) => Math.min(Math.max(0, s + d), (trail?.length ?? 1) - 1));
                }}
                onNext={
                  model.status === 'captured' && nextLevel
                    ? () => {
                        setProgress((p) => ({ ...p, level: nextLevel.id }));
                        begin(kind, nextLevel, true);
                      }
                    : null
                }
                onAgain={() => begin(kind, model.level, true)}
                onHome={goHome}
                onRetry={hunt.retryEnding}
                newBest={newBest}
              />
            ) : guided && tourStep ? (
              <>
                <Coach step={coachLine} total={TUTORIAL_LINES} text={t(pickNet ? tourStep.pick! : tourStep.say)} onSkip={skipGuide} />
                {tourStep.pick && (
                  <ActionBar
                    mode={mode}
                    netsLeft={model.view.netsLeft}
                    phase={model.phase}
                    hot={false}
                    warning={false}
                    tip={null}
                    pickNet={pickNet}
                    onMode={setMode}
                  />
                )}
              </>
            ) : (
              model.phase !== 'failed' && (
                <>
                  {tip && <Coach text={t(`coach.${tip}`)} onSkip={closeTip} skipLabel={t('common.gotIt')} />}
                  {!guided && (
                    <ActionBar
                      mode={mode}
                      netsLeft={model.view.netsLeft}
                      phase={model.phase}
                      hot={hot}
                      warning={warned !== null}
                      tip={tipNow}
                      onMode={(m) => {
                        setWarned(null);
                        setMode(m);
                      }}
                    />
                  )}
                </>
              )
            )}
          </div>
        </main>
      )}

      {playtestMode && (
        <footer className="mt-auto flex flex-wrap justify-center gap-x-3.5 gap-y-1">
          <span className="text-[13px] text-ink-3">{t('footer.playtest')}</span>
          <button
            type="button"
            className={link()}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(playtest.exportJson());
                setCopied(true);
              } catch {
                downloadPlaytest();
              }
            }}
          >
            {t(copied ? 'footer.copied' : 'footer.copy')}
          </button>
        </footer>
      )}

      {peek && <Peek target={peekTarget} onClose={() => setPeek(false)} />}
    </div>
  );
}
