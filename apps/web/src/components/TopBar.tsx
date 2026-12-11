import { LEVEL_ORDER } from '@blackops/rules';
import { useEffect, useState, type ReactNode } from 'react';
import { GAME, docUrl } from '../config';
import { LANGUAGE_NAMES, READY, rich, setLocale, t, useLocale, type Locale } from '../i18n';
import { cn } from '../ui/cn';
import { badge, button, iconButton, link } from '../ui/styles';
import { setTheme, useTheme } from '../ui/theme';
import { resetTips } from '../ui/tips';
import { BAND } from '../words';

const SHORT: Record<Locale, string> = { en: 'EN', vi: 'VI', ko: '한', 'zh-Hans': '中', es: 'ES', fr: 'FR' };
const SECTION = 'm-0 text-[17px] font-bold';
const TEXT = 'm-0 text-[15px] leading-normal text-ink-2 [&_b]:text-ink';

function GlobeIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3Z" />
    </svg>
  );
}

export function EyeIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

/** Light or dark: the icon shows the theme a tap switches to. */
export function ThemeToggle() {
  useLocale();
  const theme = useTheme();
  const next = theme === 'dark' ? 'light' : 'dark';
  return (
    <button type="button" className={iconButton} aria-label={t(next === 'dark' ? 'common.toDark' : 'common.toLight')} onClick={() => setTheme(next)}>
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        {next === 'dark' ? (
          <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />
        ) : (
          <>
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
          </>
        )}
      </svg>
    </button>
  );
}

/** The language, chosen from a native list so phones show their own picker. Hidden until there is a choice. */
export function LanguagePicker() {
  const locale = useLocale();
  if (READY.length < 2) return null;
  return (
    <label className="relative flex h-9 flex-none items-center gap-1.5 rounded-full border border-line bg-bg px-3 text-[13px] font-semibold">
      <GlobeIcon />
      <span aria-hidden="true">{SHORT[locale]}</span>
      <select
        className="absolute inset-0 cursor-pointer opacity-0"
        aria-label={t('common.language')}
        value={locale}
        onChange={(e) => setLocale(e.target.value as Locale)}
      >
        {READY.map((l) => (
          <option key={l} value={l}>
            {LANGUAGE_NAMES[l]}
          </option>
        ))}
      </select>
    </label>
  );
}

/** How to play, for both modes, with the way back into the guided hunt and the tips. */
function Help({ onClose, onReplayTour }: { onClose: () => void; onReplayTour: (() => void) | undefined }) {
  useLocale();
  const [reset, setReset] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div
      className="fixed inset-0 z-20 flex items-end justify-center bg-shade/45"
      role="dialog"
      aria-modal="true"
      aria-labelledby="help-title"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="flex max-h-[88dvh] w-full max-w-[520px] flex-col gap-3 overflow-auto rounded-t-[22px] bg-bg px-4 pt-5 pb-7">
        <h2 id="help-title" className="m-0 text-[22px] font-bold tracking-[-0.02em]">
          {t('help.title')}
        </h2>
        <p className={TEXT}>{t('help.turn')}</p>
        <ul className={cn(TEXT, 'flex list-disc flex-col gap-1.5 pl-5')}>
          <li>{rich('help.step')}</li>
          <li>{rich('help.net')}</li>
        </ul>
        <p className={TEXT}>{t('help.clues')}</p>
        <ul className={cn(TEXT, 'grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 pl-0')}>
          {BAND.map((b, i) => (
            <li key={b.cls} className="contents">
              <b className={cn('font-extrabold', `text-${b.cls}`)}>{t(`band.${i as 0 | 1 | 2 | 3}`)}</b>
              <span>{t(`band.${i as 0 | 1 | 2 | 3}.range`)}</span>
            </li>
          ))}
        </ul>
        <p className={TEXT}>{rich('help.yellow')}</p>
        <h3 className={SECTION}>{t('help.targets')}</h3>
        {LEVEL_ORDER.map((level) => (
          <p key={level.id} className={TEXT}>
            <b>{t(`level.${level.id}.name`)}</b>: {t(`level.${level.id}.tip`)}
          </p>
        ))}
        <h3 className={SECTION}>{t('help.getaway')}</h3>
        <p className={TEXT}>{rich('help.getaway.hide')}</p>
        <p className={TEXT}>{rich('help.getaway.hunt')}</p>
        <h3 className={SECTION}>{t('help.secret')}</h3>
        <p className={TEXT}>{t('help.secret.line')}</p>
        <div className="flex flex-col gap-2 pt-1">
          {onReplayTour ? (
            <button
              type="button"
              className={button('quiet')}
              onClick={() => {
                onClose();
                onReplayTour();
              }}
            >
              {t('help.replayTour')}
            </button>
          ) : (
            <a className={cn(button('quiet'), 'text-center no-underline')} href="/?tour=1">
              {t('help.replayTour')}
            </a>
          )}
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
          {READY.length > 1 && (
            <div className="flex items-center justify-between gap-3 pt-1">
              <span className="text-[15px] font-semibold">{t('common.language')}</span>
              <LanguagePicker />
            </div>
          )}
          <div className="flex items-center justify-between gap-3 pt-1">
            <span className="text-[15px] font-semibold">{t('common.theme')}</span>
            <ThemeToggle />
          </div>
          <a className={cn(link(), 'self-center')} href={docUrl('docs/trust-model.md')} target="_blank" rel="noreferrer">
            {t('help.fair')}
          </a>
        </div>
        <button type="button" className={button()} onClick={onClose}>
          {t('common.close')}
        </button>
      </div>
    </div>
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
  onReplayTour?: () => void;
}

/** The same bar on every screen: the game's name leads home, then where this game lives, then help. */
export function TopBar(p: Props) {
  useLocale();
  const [help, setHelp] = useState(false);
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
        <button type="button" className={iconButton} aria-label={t('common.help')} onClick={() => setHelp(true)}>
          <span aria-hidden="true" className="font-bold">
            ?
          </span>
        </button>
      </div>
      {help && <Help onClose={() => setHelp(false)} onReplayTour={p.onReplayTour} />}
    </header>
  );
}
