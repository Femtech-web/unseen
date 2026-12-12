import type { ReactNode } from 'react';
import { LANGUAGE_NAMES, READY, setLocale, t, useLocale, type Locale } from '../i18n';
import { iconButton } from '../ui/styles';
import { setTheme, useTheme } from '../ui/theme';

const SHORT: Record<Locale, string> = { en: 'EN', vi: 'VI', ko: '한', 'zh-Hans': '中', es: 'ES', fr: 'FR' };

function GlobeIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3Z" />
    </svg>
  );
}

/**
 * An icon's name in words, on hover or keyboard focus. Screen readers already hear it as the control's label, and
 * touch screens never hover, so it only ever shows to someone pointing or tabbing.
 */
export function Tooltip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="group relative inline-flex flex-none">
      {children}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-[calc(100%+6px)] right-0 z-30 hidden rounded-md bg-ink px-2 py-1 text-[12px] font-semibold whitespace-nowrap text-bg group-hover:block group-has-[:focus-visible]:block"
      >
        {label}
      </span>
    </span>
  );
}

/** Light or dark: the icon shows the theme a tap switches to. */
export function ThemeToggle() {
  useLocale();
  const theme = useTheme();
  const next = theme === 'dark' ? 'light' : 'dark';
  const label = t(next === 'dark' ? 'common.toDark' : 'common.toLight');
  return (
    <Tooltip label={label}>
      <button type="button" className={iconButton} aria-label={label} onClick={() => setTheme(next)}>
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
    </Tooltip>
  );
}

/** The language, chosen from a native list so phones show their own picker. Hidden until there is a choice. */
export function LanguagePicker() {
  const locale = useLocale();
  if (READY.length < 2) return null;
  return (
    <Tooltip label={t('common.language')}>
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
    </Tooltip>
  );
}
