import { LEVEL_ORDER } from '@blackops/rules';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { REPO_URL, docUrl } from '../config';
import { READY, rich, t, useLocale, type MessageKey } from '../i18n';
import { cn } from '../ui/cn';
import { button, iconButton, link } from '../ui/styles';
import { resetTips, showTip } from '../ui/tips';
import { BAND } from '../words';
import { LanguagePicker, ThemeToggle } from './Settings';

/** Which screen Help was opened from: it answers that screen's question first. */
export type HelpContext = 'home' | 'solo' | 'plan' | 'hunt' | 'watch' | 'result';

type Topic = 'play' | 'levels' | 'getaway' | 'secret' | 'reveal' | 'faq';

const TOPICS: readonly [Topic, MessageKey][] = [
  ['play', 'help.topic.play'],
  ['levels', 'help.targets'],
  ['getaway', 'help.getaway'],
  ['secret', 'help.secret'],
  ['reveal', 'help.topic.reveal'],
  ['faq', 'help.topic.faq'],
];

const FAQ = ['repeat', 'wallet', 'cost', 'wait', 'privacy', 'recover'] as const;

const TEXT = 'm-0 text-[15px] leading-normal text-ink-2 [&_b]:text-ink';
const LIST = cn(TEXT, 'flex list-disc flex-col gap-1.5 pl-5');

function Bands() {
  return (
    <ul className={cn(TEXT, 'grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 pl-0')}>
      {BAND.map((b, i) => (
        <li key={b.cls} className="contents">
          <b className={cn('font-extrabold', `text-${b.cls}`)}>{t(`band.${i as 0 | 1 | 2 | 3}`)}</b>
          <span>{t(`band.${i as 0 | 1 | 2 | 3}.range`)}</span>
        </li>
      ))}
    </ul>
  );
}

/** A net drawn the way the board draws it: the square you tap and the 4 around it. */
function NetShape() {
  return (
    <figure className="m-0 flex items-center gap-3">
      <div className="grid size-[84px] flex-none grid-cols-3 gap-1 rounded-control bg-paper p-1" aria-hidden="true">
        {[0, 1, 0, 1, 1, 1, 0, 1, 0].map((on, k) => (
          <span key={k} className={cn('rounded-[5px]', on ? 'bg-yellow-soft shadow-[inset_0_0_0_2px_var(--color-ink)]' : 'bg-bg')} />
        ))}
      </div>
      <figcaption className={TEXT}>{t('help.netShape')}</figcaption>
    </figure>
  );
}

function TopicBody({ topic }: { topic: Topic }) {
  switch (topic) {
    case 'play':
      return (
        <>
          <p className={TEXT}>{t('help.turn')}</p>
          <ul className={LIST}>
            <li>{rich('help.step')}</li>
            <li>{rich('help.net')}</li>
          </ul>
          <NetShape />
          <p className={TEXT}>{t('help.clues')}</p>
          <Bands />
          <p className={TEXT}>{rich('help.yellow')}</p>
        </>
      );
    case 'levels':
      return (
        <>
          <p className={TEXT}>{t('help.levels.intro')}</p>
          {LEVEL_ORDER.map((level) => (
            <p key={level.id} className={TEXT}>
              <b>{t(`level.${level.id}.name`)}</b>: {t(`level.${level.id}.tip`)}
            </p>
          ))}
        </>
      );
    case 'getaway':
      return (
        <>
          <p className={TEXT}>{rich('help.getaway.hide')}</p>
          <p className={TEXT}>{rich('help.getaway.hunt')}</p>
          <p className={TEXT}>{rich('help.getaway.offline')}</p>
        </>
      );
    case 'secret':
      return (
        <>
          <p className={TEXT}>{rich('help.secret.hidden')}</p>
          <p className={TEXT}>{rich('help.secret.public')}</p>
          <p className={TEXT}>{rich('help.secret.fhe')}</p>
          <p className={TEXT}>{rich('help.secret.why')}</p>
          <p className={TEXT}>{rich('help.secret.peek')}</p>
        </>
      );
    case 'reveal':
      return (
        <>
          <p className={TEXT}>{t('help.reveal.open')}</p>
          <p className={TEXT}>{t('help.reveal.checks')}</p>
          <p className={TEXT}>{t('help.reveal.limit')}</p>
          <a className={cn(link(), 'self-start')} href={docUrl('docs/examiner.md')} target="_blank" rel="noreferrer">
            {t('peek.examine')}
          </a>
        </>
      );
    case 'faq':
      return FAQ.map((q) => (
        <div key={q} className="flex flex-col gap-1">
          <b className="text-[15px]">{t(`help.faq.${q}.q`)}</b>
          <p className={TEXT}>{t(`help.faq.${q}.a`)}</p>
        </div>
      ));
  }
}

interface Props {
  context: HelpContext;
  onClose: () => void;
  /** Replays Solo Hunt's guided hunt in place; without it, Help links to it. */
  onReplayTour: (() => void) | undefined;
  /** Shows the planning tips in place; without it, Help opens the planner with them. */
  onReplayPlan: (() => void) | undefined;
}

/**
 * Quick help, aware of the screen it was opened from: a short "right now", then topics opened one at a time, the
 * ways back into the tutorials, and the settings. The full technical story stays on GitHub.
 */
export function Help({ context, onClose, onReplayTour, onReplayPlan }: Props) {
  useLocale();
  const [topic, setTopic] = useState<Topic | null>(null);
  const [reset, setReset] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), [topic]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (topic) setTopic(null);
      else onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, topic]);

  const act = (run: () => void) => () => {
    onClose();
    run();
  };
  const replayTour = onReplayTour ? (
    <button type="button" className={button('quiet')} onClick={act(onReplayTour)}>
      {t('help.replayTour')}
    </button>
  ) : (
    <a className={cn(button('quiet'), 'text-center no-underline')} href="/?tour=1">
      {t('help.replayTour')}
    </a>
  );
  const replayPlan = onReplayPlan ? (
    <button type="button" className={button('quiet')} onClick={act(onReplayPlan)}>
      {t('help.replayPlan')}
    </button>
  ) : (
    <a className={cn(button('quiet'), 'text-center no-underline')} href="/getaway?plan" onClick={() => showTip('plan')}>
      {t('help.replayPlan')}
    </a>
  );
  const showOne = (id: 'hunt' | 'watch', label: MessageKey) => (
    <button type="button" className={button('quiet')} onClick={act(() => showTip(id))}>
      {t(label)}
    </button>
  );
  // The tutorial that belongs to this screen comes first; the other stays reachable below.
  const first: ReactNode =
    context === 'plan' ? replayPlan : context === 'hunt' ? showOne('hunt', 'help.showHunt') : context === 'watch' ? showOne('watch', 'help.showWatch') : replayTour;

  return (
    <div
      className="fixed inset-0 z-20 flex items-end justify-center bg-shade/45 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="help-title"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="flex max-h-[min(88dvh,760px)] w-full max-w-[560px] flex-col overflow-hidden rounded-t-[22px] bg-bg sm:rounded-[22px]">
        <div className="flex flex-none items-center gap-2 border-b border-line px-4 py-3">
          {topic && (
            <button type="button" className={iconButton} aria-label={t('help.back')} onClick={() => setTopic(null)}>
              <span aria-hidden="true">‹</span>
            </button>
          )}
          <h2 id="help-title" ref={heading} tabIndex={-1} className="m-0 flex-1 text-[20px] font-bold tracking-[-0.02em] outline-none">
            {topic ? t(TOPICS.find(([id]) => id === topic)![1]) : t('help.title')}
          </h2>
          <button type="button" className={iconButton} aria-label={t('common.close')} onClick={onClose}>
            <span aria-hidden="true">✕</span>
          </button>
        </div>
        <div className="flex flex-col gap-3 overflow-y-auto overscroll-contain px-4 pt-4 pb-7">
          {topic ? (
            <>
              <TopicBody topic={topic} />
              <button type="button" className={cn(link(), 'self-start')} onClick={() => setTopic(null)}>
                ‹ {t('help.back')}
              </button>
            </>
          ) : (
            <>
              <section className="flex flex-col gap-2 rounded-card bg-paper p-4" aria-labelledby="help-now">
                <span id="help-now" className="text-[12px] font-bold tracking-[0.06em] text-ink-3 uppercase">
                  {t('help.now')}
                </span>
                <p className={cn(TEXT, 'text-ink')}>{t(`help.now.${context}`)}</p>
                {(context === 'solo' || context === 'hunt') && <Bands />}
                {first}
              </section>
              <nav aria-label={t('help.topics')}>
                <ul className="m-0 flex list-none flex-col p-0">
                  {TOPICS.map(([id, label]) => (
                    <li key={id} className="border-b border-line last:border-b-0">
                      <button
                        type="button"
                        className="flex w-full items-center justify-between gap-3 border-0 bg-transparent px-0 py-3.5 text-left text-[16px] font-semibold text-ink"
                        onClick={() => setTopic(id)}
                      >
                        {t(label)}
                        <span className="text-ink-3" aria-hidden="true">
                          ›
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </nav>
              <div className="flex flex-col gap-2">
                {context === 'plan' ? replayTour : replayPlan}
                <button
                  type="button"
                  className={button('quiet')}
                  onClick={() => {
                    resetTips();
                    setReset(true);
                  }}
                >
                  {reset ? t('help.tipsReset') : t('help.showTips')}
                </button>
              </div>
              {READY.length > 1 && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[15px] font-semibold">{t('common.language')}</span>
                  <LanguagePicker />
                </div>
              )}
              <div className="flex items-center justify-between gap-3">
                <span className="text-[15px] font-semibold">{t('common.theme')}</span>
                <ThemeToggle />
              </div>
              <p className="m-0 flex flex-wrap justify-center gap-x-4 gap-y-1 text-[14px]">
                <a className={link()} href={docUrl('docs/trust-model.md')} target="_blank" rel="noreferrer">
                  {t('help.fair')}
                </a>
                <a className={link()} href={REPO_URL} target="_blank" rel="noreferrer">
                  {t('help.docs')}
                </a>
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
