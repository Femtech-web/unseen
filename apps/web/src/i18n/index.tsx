// Six languages, one flat message file each. English is the source: its keys type every call, and a missing key
// in another file falls back to English (scripts/check-locales.mjs reports gaps and mismatched placeholders).
import { Fragment, useSyncExternalStore, type ReactNode } from 'react';
import en from './locales/en.json';
import es from './locales/es.json';
import fr from './locales/fr.json';
import ko from './locales/ko.json';
import vi from './locales/vi.json';
import zhHans from './locales/zh-Hans.json';

export const LOCALES = ['en', 'vi', 'ko', 'zh-Hans', 'es', 'fr'] as const;
export type Locale = (typeof LOCALES)[number];

/** Each language in its own words, for the picker. */
export const LANGUAGE_NAMES: Record<Locale, string> = {
  en: 'English',
  vi: 'Tiếng Việt',
  ko: '한국어',
  'zh-Hans': '简体中文',
  es: 'Español',
  fr: 'Français',
};

export type MessageKey = keyof typeof en;
/** A message, or its plural forms chosen by `count` (Intl.PluralRules categories). */
type Message = string | Partial<Record<Intl.LDMLPluralRule, string>>;
type Catalog = Partial<Record<MessageKey, Message>>;
export type Vars = Record<string, string | number>;

const CATALOGS: Record<Locale, Catalog> = { en, vi, ko, 'zh-Hans': zhHans, es, fr };

/** Languages offered to players: a file joins once it covers every English key. */
export const READY: readonly Locale[] = LOCALES.filter((l) => Object.keys(CATALOGS[l]).length >= Object.keys(en).length);

const STORAGE_KEY = 'unseen.lang.v1';

function detect(): Locale {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && (READY as readonly string[]).includes(saved)) return saved as Locale;
  } catch {
    // Storage blocked: fall through to the browser's languages.
  }
  for (const tag of navigator.languages?.length ? navigator.languages : [navigator.language]) {
    const lower = tag.toLowerCase();
    const found = READY.find((l) => (lower.startsWith('zh') ? l === 'zh-Hans' : l === lower.split('-')[0]));
    if (found) return found;
  }
  return 'en';
}

let current: Locale | null = null;
const listeners = new Set<() => void>();

export function getLocale(): Locale {
  if (current === null) {
    current = typeof window === 'undefined' ? 'en' : detect();
    if (typeof document !== 'undefined') document.documentElement.lang = current;
  }
  return current;
}

export function setLocale(locale: Locale): void {
  current = locale;
  try {
    localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    // The choice lasts for this visit only.
  }
  document.documentElement.lang = locale;
  for (const notify of listeners) notify();
}

const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => listeners.delete(notify);
};

/** Re-renders the calling component when the language changes. */
export function useLocale(): Locale {
  return useSyncExternalStore(subscribe, getLocale, () => 'en');
}

const pluralRules = new Map<Locale, Intl.PluralRules>();

function template(key: MessageKey, count: string | number | undefined): string {
  const locale = getLocale();
  const message = CATALOGS[locale][key] ?? CATALOGS.en[key] ?? key;
  if (typeof message === 'string') return message;
  let rules = pluralRules.get(locale);
  if (!rules) pluralRules.set(locale, (rules = new Intl.PluralRules(locale)));
  return message[rules.select(Number(count ?? 0))] ?? message.other ?? key;
}

const fill = (text: string, vars: Vars | undefined): string =>
  vars ? text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole)) : text;

/** A message as plain text. Values are inserted as text, never as markup. */
export function t(key: MessageKey, vars?: Vars): string {
  return fill(template(key, vars?.count), vars);
}

type Tags = Record<string, (chunk: string) => ReactNode>;
const TAGS: Tags = { b: (chunk) => <b>{chunk}</b>, strong: (chunk) => <strong>{chunk}</strong> };

/**
 * A message with simple tags (<b>, <strong>, or any the caller renders, such as a link). The tags come from the
 * message file; values such as a friend's name are filled in as text, so they can never become markup.
 */
export function rich(key: MessageKey, vars?: Vars, tags?: Tags): ReactNode {
  const text = template(key, vars?.count);
  const out: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(/<(\w+)>(.*?)<\/\1>/g)) {
    if (match.index > last) out.push(fill(text.slice(last, match.index), vars));
    const render = tags?.[match[1]!] ?? TAGS[match[1]!];
    const chunk = fill(match[2]!, vars);
    out.push(<Fragment key={match.index}>{render ? render(chunk) : chunk}</Fragment>);
    last = match.index + match[0].length;
  }
  out.push(fill(text.slice(last), vars));
  return out;
}

/** What goes between two sentences: Chinese runs them together, the others put a space between. */
export const gap = (): string => (getLocale() === 'zh-Hans' ? '' : ' ');

export const sentences = (...parts: readonly (string | false | null | undefined)[]): string => parts.filter(Boolean).join(gap());

/** Dates and times in the reader's language. */
export const formatWhen = (date: Date, options: Intl.DateTimeFormatOptions): string => date.toLocaleString(getLocale(), options);
