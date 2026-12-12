import { useRef, useState, type ReactNode } from 'react';
import { GAME } from '../config';
import { t, useLocale } from '../i18n';
import { cn } from '../ui/cn';
import { badge, iconButton } from '../ui/styles';
import { Help, type HelpContext } from './Help';
import { LanguagePicker, ThemeToggle, Tooltip } from './Settings';

export function EyeIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

interface Props {
  /** Solo Hunt goes home in place; other screens link to it. */
  onHome?: () => void;
  badge?: { text: string; live: boolean } | null;
  /** Extra controls before Help, such as Try to peek. */
  children?: ReactNode;
  /** Screens a newcomer lands on show the language up front; elsewhere it lives in Help. */
  language?: boolean;
  /** The screen Help is opened from, so it answers that screen first. */
  help?: HelpContext;
  onReplayTour?: () => void;
  /** Shows the planning tips in place, from the planner. */
  onReplayPlan?: () => void;
}

/** The same bar on every screen: the game's name leads home, then where this game lives, then help. */
export function TopBar(p: Props) {
  useLocale();
  const [help, setHelp] = useState(false);
  const helpButton = useRef<HTMLButtonElement>(null);
  const closeHelp = () => {
    setHelp(false);
    helpButton.current?.focus();
  };
  const mark = (
    <>
      <span
        className="grid size-6.5 place-items-center rounded-lg bg-yellow after:size-2 after:rounded-full after:bg-on-yellow after:content-['']"
        aria-hidden="true"
      />
      {GAME.name}
    </>
  );
  const home = 'flex items-center gap-2.5 border-0 bg-transparent p-0 text-[17px] font-bold tracking-[-0.01em] text-ink no-underline';
  return (
    <header className="flex min-h-11 items-center justify-between gap-2">
      {p.onHome ? (
        <button type="button" className={home} onClick={p.onHome} aria-label={t('common.menuLabel', { game: GAME.name })}>
          {mark}
        </button>
      ) : (
        <a href="/" className={home} aria-label={t('common.menuLabel', { game: GAME.name })}>
          {mark}
        </a>
      )}
      <div className="flex min-w-0 items-center gap-2">
        {p.badge && <span className={cn(badge(p.badge.live), 'truncate')}>{p.badge.text}</span>}
        {p.children}
        {p.language && <LanguagePicker />}
        {p.language && <ThemeToggle />}
        <Tooltip label={t('common.help')}>
          <button type="button" ref={helpButton} className={iconButton} aria-label={t('common.help')} onClick={() => setHelp(true)}>
            <span aria-hidden="true" className="font-bold">
              ?
            </span>
          </button>
        </Tooltip>
      </div>
      {help && <Help context={p.help ?? 'home'} onClose={closeHelp} onReplayTour={p.onReplayTour} onReplayPlan={p.onReplayPlan} />}
    </header>
  );
}
