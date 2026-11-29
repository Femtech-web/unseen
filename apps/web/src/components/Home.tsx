import { Belief, DISTRICT_ONE, LEVEL_ORDER, playTurn, startHunt, type Band, type Cell, type Level, type LevelId } from '@blackops/rules';
import { useEffect, useMemo, useState } from 'react';
import type { TurnOutcome } from '../engine/types';
import { REPO_URL, addressUrl, GAME, SEPOLIA } from '../config';
import { TUTORIAL_LEVEL, TUTORIAL_SCRIPT, TUTORIAL_STEPS } from '../tutorial/script';
import { LEVEL_COPY } from '../words';
import { Board } from './Board';

interface Frame {
  readonly hunter: Cell;
  readonly possible: ReadonlySet<Cell>;
  readonly outcomes: readonly TurnOutcome[];
  readonly caption: string;
}

const CAPTIONS = [
  'Something is hidden in the city, on one of the <b>yellow</b> squares.',
  'Take a step. You hear a clue only you can read: <b>Cool</b>.',
  '<b>Warm.</b> The yellow narrows down where it can be.',
  '<b>Hot!</b> It is right next to you.',
  'Step onto it. <b>Found!</b>',
  'On Ethereum, nobody can see where it hides. <b>Not even us.</b>',
];

/** The guided hunt, played by itself: about fifteen seconds that show the whole game. */
function demoFrames(): Frame[] {
  let state = startHunt(DISTRICT_ONE, TUTORIAL_SCRIPT.spawnIndex, TUTORIAL_LEVEL);
  const belief = Belief.initial(DISTRICT_ONE);
  const outcomes: TurnOutcome[] = [];
  const frames: Frame[] = [{ hunter: state.hunter, possible: new Set(belief.support()), outcomes: [], caption: CAPTIONS[0]! }];
  TUTORIAL_STEPS.forEach((step, i) => {
    const { state: next, record } = playTurn(state, step.cell, step.action, 0);
    belief.observeScan(step.cell, record.result as Band);
    if (!record.hit) belief.observeStepMiss(step.cell);
    outcomes.push({ turn: record.turn, dest: step.cell, action: 'scan', band: record.result as Band, hit: record.hit });
    state = next;
    frames.push({
      hunter: state.hunter,
      possible: record.hit ? new Set() : new Set(belief.support()),
      outcomes: [...outcomes],
      caption: CAPTIONS[i + 1]!,
    });
  });
  frames.push({ ...frames.at(-1)!, caption: CAPTIONS.at(-1)! });
  return frames;
}

function Demo() {
  const frames = useMemo(demoFrames, []);
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setTimeout(() => setI((n) => (n + 1) % frames.length), i === frames.length - 1 ? 3600 : 2400);
    return () => clearTimeout(t);
  }, [i, frames.length]);
  const frame = frames[i]!;
  return (
    <div className="demo" aria-hidden="true">
      <Board
        hunter={frame.hunter}
        legal={0n}
        planned={null}
        mode="scan"
        possible={frame.possible}
        outcomes={frame.outcomes}
        trail={null}
        courier={null}
        ring={null}
        interactive={false}
        thinking={false}
        focusSignal={0}
        label="A sample hunt"
        onActivate={() => undefined}
        onMode={() => undefined}
      />
      <p className="demo-caption" dangerouslySetInnerHTML={{ __html: frame.caption }} />
    </div>
  );
}

interface Props {
  guided: boolean;
  /** A live hunt left open by a reload. */
  unfinished: { turn: number; level: string } | null;
  onResume: () => void;
  beaten: readonly LevelId[];
  best: Partial<Record<LevelId, number>>;
  level: Level;
  onLevel: (level: Level) => void;
  onGuide: () => void;
  onSkipGuide: () => void;
  onPlay: (practice: boolean) => void;
}

export function Home(p: Props) {
  return (
    <main className="home">
      <h1>Something is hiding in the city.</h1>
      <p className="lede">
        Follow your clues, hot or cold, and find it in 8 steps. It is sealed on Ethereum, so nobody can see where it is. Not even us.
      </p>
      {!p.guided && <Demo />}

      {p.unfinished && (
        <div className="notice">
          <b>Your hunt on Ethereum is still open.</b>
          <span>
            {p.unfinished.level}, after turn {p.unfinished.turn}. It waited for you.
          </span>
          <button type="button" className="button" onClick={p.onResume}>
            Continue the hunt
          </button>
        </div>
      )}

      {!p.guided ? (
        <>
          <button type="button" className="button yellow" onClick={p.onGuide}>
            Play
          </button>
          <button type="button" className="link" onClick={p.onSkipGuide}>
            I know how to play
          </button>
        </>
      ) : (
        <>
          <div className="levels" role="radiogroup" aria-label="Level">
            {LEVEL_ORDER.map((level, i) => {
              const done = p.beaten.includes(level.id);
              return (
                <button
                  key={level.id}
                  type="button"
                  role="radio"
                  aria-checked={p.level.id === level.id}
                  className={`level${p.level.id === level.id ? ' on' : ''}${done ? ' done' : ''}`}
                  onClick={() => p.onLevel(level)}
                >
                  <span className="level-num">{done ? '✓' : i + 1}</span>
                  <span className="level-text">
                    <b>{level.name}</b>
                    <span>
                      {LEVEL_COPY[level.id].short}. {LEVEL_COPY[level.id].moves}
                    </span>
                    {p.best[level.id] !== undefined && <span className="level-best">Best: found in {p.best[level.id]} turns</span>}
                  </span>
                </button>
              );
            })}
          </div>
          <button type="button" className="button" onClick={() => p.onPlay(false)}>
            Hunt on Ethereum
          </button>
          <div className="row">
            <button type="button" className="button quiet" onClick={() => p.onPlay(true)}>
              Practice
            </button>
            <button type="button" className="button quiet" onClick={p.onGuide}>
              How to play
            </button>
          </div>
        </>
      )}

      <p className="fine">
        Live hunts run on the Sepolia test network. You get a free guest pass: no wallet, no sign-up.
        <br />
        {GAME.name} ·{' '}
        <a href={addressUrl(SEPOLIA.arena)} target="_blank" rel="noreferrer">
          contract
        </a>
        {REPO_URL && (
          <>
            {' · '}
            <a href={REPO_URL} target="_blank" rel="noreferrer">
              how it stays fair
            </a>
          </>
        )}
        <br />
        Not audited, endorsed or operated by Zama.
      </p>
    </main>
  );
}
