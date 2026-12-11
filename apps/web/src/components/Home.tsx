import { Belief, DISTRICT_ONE, LEVEL_ORDER, playTurn, startHunt, type Band, type Cell, type Level, type LevelId } from '@blackops/rules';
import { useEffect, useMemo, useState } from 'react';
import { GAME, REPO_URL, SEPOLIA, addressUrl } from '../config';
import type { TurnOutcome } from '../engine/types';
import { rich, t, useLocale, type MessageKey } from '../i18n';
import { DEMO_STEPS, TUTORIAL_LEVEL, TUTORIAL_SCRIPT } from '../tutorial/script';
import { cn } from '../ui/cn';
import { button, fine, lede, link, notice, row, split, splitBoard, splitRest, splitTop, title } from '../ui/styles';
import { Board } from './Board';

interface Frame {
  readonly hunter: Cell;
  readonly possible: ReadonlySet<Cell>;
  readonly outcomes: readonly TurnOutcome[];
  readonly caption: MessageKey;
}

const CAPTIONS: readonly MessageKey[] = ['home.demo.0', 'home.demo.1', 'home.demo.2', 'home.demo.3', 'home.demo.4', 'home.demo.5'];

/** A hunt that plays itself: about fifteen seconds that show the whole idea. */
function demoFrames(): Frame[] {
  let state = startHunt(DISTRICT_ONE, TUTORIAL_SCRIPT.spawnIndex, TUTORIAL_LEVEL);
  const belief = Belief.initial(DISTRICT_ONE);
  const outcomes: TurnOutcome[] = [];
  const frames: Frame[] = [{ hunter: state.hunter, possible: new Set(belief.support()), outcomes: [], caption: CAPTIONS[0]! }];
  DEMO_STEPS.forEach((cell, i) => {
    const { state: next, record } = playTurn(state, cell, 'scan', 0);
    belief.observeScan(cell, record.result as Band);
    if (!record.hit) belief.observeStepMiss(cell);
    outcomes.push({ turn: record.turn, dest: cell, action: 'scan', band: record.result as Band, hit: record.hit });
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
    const timer = setTimeout(() => setI((n) => (n + 1) % frames.length), i === frames.length - 1 ? 3600 : 2400);
    return () => clearTimeout(timer);
  }, [i, frames.length]);
  const frame = frames[i]!;
  return (
    <div className="flex flex-col gap-2.5" aria-hidden="true">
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
        label={t('home.demo.label')}
        onActivate={() => undefined}
        onMode={() => undefined}
      />
      <p className="m-0 min-h-11 text-center text-[15px] leading-[1.4] text-ink-2 [&_b]:text-ink">{rich(frame.caption)}</p>
    </div>
  );
}

/** One way to play: its name, what it is, then its own controls. */
function Mode({ name, line, children }: { name: string; line: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-card border border-line p-4">
      <div className="flex flex-col gap-1">
        <h2 className="m-0 text-[20px] font-bold tracking-[-0.02em]">{name}</h2>
        <p className="m-0 text-[15px] leading-[1.45] text-ink-2">{line}</p>
      </div>
      {children}
    </section>
  );
}

interface Props {
  guided: boolean;
  /** A live hunt left open by a reload. */
  unfinished: { turn: number; level: LevelId } | null;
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
  useLocale();
  return (
    <main className={cn(split, 'pt-2')}>
      <div className={splitTop}>
        <h1 className={title}>{t('home.title')}</h1>
        <p className={lede}>{t('home.lede')}</p>
      </div>
      {/* Returning players go straight to the levels on a phone; a wide display has room for the demo beside them. */}
      <div className={cn(splitBoard, p.guided && 'hidden lg:block')}>
        <Demo />
      </div>
      <div className={cn(splitRest, 'gap-4.5')}>
        {p.unfinished && (
          <div className={notice}>
            <b>{t('home.unfinished.title')}</b>
            <span>{t('home.unfinished.line', { level: t(`level.${p.unfinished.level}.name`), turn: p.unfinished.turn })}</span>
            <button type="button" className={button()} onClick={p.onResume}>
              {t('home.unfinished.resume')}
            </button>
          </div>
        )}

        <Mode name={t('home.solo.name')} line={t('home.solo.line')}>
          {!p.guided ? (
            <>
              <button type="button" className={button('yellow')} onClick={p.onGuide}>
                {t('home.solo.learn')}
              </button>
              <button type="button" className={cn(link(), 'self-center')} onClick={p.onSkipGuide}>
                {t('home.solo.skip')}
              </button>
            </>
          ) : (
            <>
              <div className="flex flex-col gap-2" role="radiogroup" aria-label={t('home.solo.levels')}>
                {LEVEL_ORDER.map((level, i) => {
                  const done = p.beaten.includes(level.id);
                  const on = p.level.id === level.id;
                  return (
                    <button
                      key={level.id}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      className={cn(
                        'flex w-full items-start gap-3 rounded-[14px] border bg-bg p-3.5 text-left',
                        on ? 'border-ink shadow-[0_0_0_1px_var(--color-ink)]' : 'border-line'
                      )}
                      onClick={() => p.onLevel(level)}
                    >
                      <span className={cn('grid size-7.5 flex-none place-items-center rounded-full text-[14px] font-bold', done ? 'bg-yellow text-on-yellow' : 'bg-paper')}>
                        {done ? '✓' : i + 1}
                      </span>
                      <span className="flex flex-col gap-0.5">
                        <b className="text-[15px]">{t(`level.${level.id}.name`)}</b>
                        <span className="text-[13px] text-ink-2">{t(`level.${level.id}.short`)}</span>
                        {on && <span className="pt-1 text-[13px] leading-[1.45] text-ink">{t(`level.${level.id}.tip`)}</span>}
                        {p.best[level.id] !== undefined && (
                          <span className="text-[12px] font-semibold text-yellow-ink">{t('home.solo.best', { count: p.best[level.id]! })}</span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
              <button type="button" className={button()} onClick={() => p.onPlay(false)}>
                {t('home.solo.hunt')}
              </button>
              <div className={row}>
                <button type="button" className={button('quiet')} onClick={() => p.onPlay(true)}>
                  {t('home.solo.practice')}
                </button>
                <button type="button" className={button('quiet')} onClick={p.onGuide}>
                  {t('home.solo.howTo')}
                </button>
              </div>
            </>
          )}
        </Mode>

        <Mode name={t('home.getaway.name')} line={t('home.getaway.line')}>
          <a href="/getaway" className={cn(button(p.guided ? 'yellow' : 'quiet'), 'text-center no-underline')}>
            {t('home.getaway.plan')}
          </a>
        </Mode>

        <p className={fine}>
          {t('home.fine.pass')}
          <br />
          {GAME.name} ·{' '}
          <a href={addressUrl(SEPOLIA.arena)} target="_blank" rel="noreferrer">
            {t('home.fine.contract')}
          </a>
          {' · '}
          <a href={REPO_URL} target="_blank" rel="noreferrer">
            {t('home.fine.fair')}
          </a>
          <br />
          {t('home.fine.zama')}
        </p>
      </div>
    </main>
  );
}
