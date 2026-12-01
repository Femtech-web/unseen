import { DISTRICT_ONE, LEVELS, LEVEL_ORDER, has, netMask, type Action, type Cell, type Level, type LevelId } from '@blackops/rules';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Board } from './components/Board';
import { Home } from './components/Home';
import { ActionBar, Clue, Coach } from './components/HuntHud';
import { Peek } from './components/Peek';
import { Reveal } from './components/Reveal';
import { GAME } from './config';
import { LiveEngine, type SavedHunt } from './engine/live/arena';
import { relayer } from './engine/live/fhe';
import { PracticeEngine } from './engine/practice';
import { useHunt } from './hunt/useHunt';
import { downloadPlaytest, playtest } from './playtest';
import { TUTORIAL_LEVEL, TUTORIAL_SCRIPT, TUTORIAL_STEPS } from './tutorial/script';
import { cn } from './ui/cn';
import { app, badge, button, clueLine, iconButton, link, mono, notice, panel, row, verdict } from './ui/styles';

type Kind = 'guide' | 'practice' | 'live';

interface Progress {
  guided: boolean;
  beaten: LevelId[];
  level: LevelId;
  /** Fewest turns to a capture, per level, in live hunts. */
  best: Partial<Record<LevelId, number>>;
}

const PROGRESS_KEY = 'unseen.progress.v1';
const FRESH: Progress = { guided: false, beaten: [], level: 'package', best: {} };

function loadProgress(): Progress {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    return raw ? { ...FRESH, ...(JSON.parse(raw) as Partial<Progress>) } : FRESH;
  } catch {
    return FRESH;
  }
}

const live = new LiveEngine();

function EyeIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export function App() {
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
  const [unfinished, setUnfinished] = useState<SavedHunt | null>(null);
  const [newBest, setNewBest] = useState(false);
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
    setKind(next);
    setNewBest(false);
    setMode('scan');
    setWarned(null);
    setPeek(false);
    setReplayStep(0);
    setReplaying(false);
    setScreen('hunt');
    setFocusSignal((n) => n + 1);
    if (next === 'guide') tourStartedAt.current = performance.now();
    const engine = next === 'live' ? live : new PracticeEngine(next === 'guide' ? { script: TUTORIAL_SCRIPT, beatMs: 550 } : { beatMs: 650 });
    void hunt.start(engine, next === 'guide' ? TUTORIAL_LEVEL : lvl, { guided: next === 'guide', assist: true, voluntary });
  };

  const resumeLive = (saved: SavedHunt) => {
    setKind('live');
    setMode('scan');
    setPeek(false);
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

  // Results: the guided hunt unlocks the menu; a real capture marks the level beaten.
  useEffect(() => {
    if (model.status !== 'captured') return;
    if (guided) {
      playtest.tutorial(true, false, Math.round(performance.now() - tourStartedAt.current));
      setProgress((p) => ({ ...p, guided: true }));
    } else {
      const turns = model.outcomes.length;
      const best = progress.best[model.level.id];
      const improved = kind === 'live' && (best === undefined || turns < best);
      setNewBest(improved);
      setProgress((p) => ({
        ...p,
        beaten: p.beaten.includes(model.level.id) ? p.beaten : [...p.beaten, model.level.id],
        best: improved ? { ...p.best, [model.level.id]: turns } : p.best,
      }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model.status]);

  // The guided hunt ends on the find itself; real hunts replay where it really was.
  const reveal = guided ? null : model.ending?.reveal ?? null;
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
    const t = setTimeout(() => setReplayStep((s) => s + 1), 800);
    return () => clearTimeout(t);
  }, [replaying, replayStep, trail]);

  const over = model.phase === 'over';
  const possible = useMemo(() => (over || model.phase === 'idle' ? null : new Set(model.belief.support())), [model.belief, model.phase, over]);
  const tourStep = guided && model.phase === 'choose' ? TUTORIAL_STEPS[model.outcomes.length] ?? null : null;
  const last = model.outcomes.at(-1);
  const hot = last?.action === 'scan' && last.band === 3 && !last.hit;

  const step = trail ? Math.min(replayStep, trail.length - 1) : 0;
  const shownHunter = trail ? (step === 0 ? DISTRICT_ONE.hunterStart : model.outcomes[step - 1]!.dest) : model.pending?.dest ?? model.view.hunter;
  const shownOutcomes = trail ? model.outcomes.filter((o) => o.turn <= step) : model.outcomes;

  const activate = (cell: Cell) => {
    if (model.phase === 'pending') return hunt.plan(cell);
    if (model.phase !== 'choose') return;
    if (tourStep && cell !== tourStep.cell) return;
    if (mode === 'catch' && possible && ![...possible].some((c) => has(netMask(cell), c)) && warned !== cell) return setWarned(cell);
    void hunt.act(tourStep?.action ?? mode, cell);
  };

  const nextLevel = LEVEL_ORDER[LEVEL_ORDER.indexOf(model.level) + 1];
  const thing = model.level.name;

  return (
    <div className={app}>
      <header className="flex min-h-11 items-center justify-between gap-3">
        <button
          type="button"
          className="flex items-center gap-2.5 border-0 bg-transparent p-0 text-[17px] font-bold tracking-[-0.01em]"
          onClick={goHome}
          aria-label={`${GAME.name}, menu`}
        >
          <span
            className="grid size-6.5 place-items-center rounded-lg bg-yellow after:size-2 after:rounded-full after:bg-ink after:content-['']"
            aria-hidden="true"
          />
          {GAME.name}
        </button>
        {screen === 'hunt' && (
          <div className="flex items-center gap-2">
            <span className={badge(kind === 'live')}>{kind === 'live' ? 'Live on Sepolia' : kind === 'guide' ? 'Guided hunt' : 'Practice'}</span>
            {!guided && (
              <button type="button" className={iconButton} aria-label="Try to peek" onClick={() => setPeek(true)}>
                <EyeIcon />
              </button>
            )}
          </div>
        )}
      </header>

      {screen === 'home' ? (
        <Home
          guided={progress.guided}
          beaten={progress.beaten}
          best={progress.best}
          level={level}
          onLevel={(l) => setProgress((p) => ({ ...p, level: l.id }))}
          onGuide={() => begin('guide', TUTORIAL_LEVEL)}
          onSkipGuide={skipGuide}
          unfinished={unfinished ? { turn: unfinished.outcomes.length, level: LEVELS[unfinished.level].name } : null}
          onResume={() => unfinished && resumeLive(unfinished)}
          onPlay={(practice) => begin(practice ? 'practice' : 'live', level)}
        />
      ) : (
        <main className={panel}>
          <div className="flex items-center justify-between text-[13px] text-ink-2">
            <span>{guided ? 'Learn by playing' : thing}</span>
            <span>
              Turn <b className="text-ink tabular-nums">{Math.min(model.view.turn + (over ? 0 : 1), model.level.maxTurns)}</b>/{model.level.maxTurns}
              {!guided && (
                <span className="ml-3 inline-flex items-center gap-1.25" aria-label={`${model.view.netsLeft} nets left`}>
                  {Array.from({ length: model.level.nets }, (_, i) => (
                    <span key={i} className={cn('size-2.25 rounded-full border-[1.5px] border-ink', i < model.view.netsLeft && 'bg-ink')} />
                  ))}
                </span>
              )}
            </span>
          </div>

          {!over && <Clue model={model} />}

          <Board
            hunter={shownHunter}
            legal={hunt.legal}
            planned={model.planned}
            mode={mode}
            possible={possible}
            outcomes={shownOutcomes}
            trail={trail ? trail.slice(0, step + 1) : null}
            courier={trail ? trail[step] ?? null : model.status === 'captured' && last?.action === 'scan' ? last.dest : null}
            caught={model.status === 'captured' && (!trail || step === trail.length - 1)}
            ring={tourStep?.cell ?? null}
            interactive={(model.phase === 'choose' || model.phase === 'pending') && !peek}
            thinking={model.phase === 'pending' || model.phase === 'starting' || model.phase === 'stalled'}
            focusSignal={focusSignal}
            label="The city. Arrow keys look around, Enter acts on a square, N picks the net, S picks stepping."
            onActivate={activate}
            onMode={(m) => !guided && setMode(m === 'catch' && model.view.netsLeft === 0 ? 'scan' : m)}
          />

          {model.phase === 'stalled' && (
            <div className={notice} role="alert">
              <b>Sepolia is slow to answer.</b>
              <span>Your move is safe: trying again picks up this same turn, it never plays it twice.</span>
              {model.problem && <span className={mono}>{model.problem.message}</span>}
              <div className={row}>
                <button type="button" className={button()} onClick={() => void hunt.retry()}>
                  Try again
                </button>
                <button type="button" className={button('quiet')} onClick={goHome}>
                  Menu
                </button>
              </div>
            </div>
          )}

          {model.phase === 'failed' && model.problem && (
            <div className={notice} role="alert">
              <b>That did not go through.</b>
              <span>{model.problem.message}</span>
              {model.problem.fundAddress && (
                <span>
                  You can also send a little Sepolia ETH to your guest pass: <span className={mono}>{model.problem.fundAddress}</span>
                </span>
              )}
              <div className={row}>
                <button type="button" className={button()} onClick={() => begin(kind, model.level)}>
                  Start again
                </button>
                {kind === 'live' && (
                  <button type="button" className={button('quiet')} onClick={() => begin('practice', model.level)}>
                    Practice instead
                  </button>
                )}
              </div>
            </div>
          )}

          {over && guided && model.status === 'captured' ? (
            <section className={panel}>
              <h2 className={verdict}>Found it! That's the game.</h2>
              <p className={clueLine}>
                Follow the yellow, listen for hot or cold, and step onto it. When you can't tell which square, throw a net: it covers 5.
              </p>
              <p className={clueLine}>
                Now a real one, hidden on Ethereum. Nobody can see it, not even us, and afterwards the chain proves every clue was true.
              </p>
              <button type="button" className={button('yellow')} onClick={() => begin('live', LEVELS.package)}>
                Hunt on Ethereum
              </button>
              <button type="button" className={button('quiet')} onClick={() => begin('practice', LEVELS.package)}>
                Practice first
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
            <Coach step={model.outcomes.length + 1} total={TUTORIAL_STEPS.length} text={tourStep.say} onSkip={skipGuide} />
          ) : (
            model.phase !== 'failed' && (
              <ActionBar
                mode={mode}
                netsLeft={model.view.netsLeft}
                phase={model.phase}
                hot={hot}
                warning={warned !== null}
                stepOnly={guided}
                onMode={(m) => {
                  setWarned(null);
                  setMode(m);
                }}
              />
            )
          )}
        </main>
      )}

      <footer className="mt-auto flex flex-wrap justify-center gap-x-3.5 gap-y-1">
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
          {copied ? 'Copied: paste it in your message' : 'Copy my results'}
        </button>
      </footer>

      {peek && <Peek session={model.session} onClose={() => setPeek(false)} />}
    </div>
  );
}
