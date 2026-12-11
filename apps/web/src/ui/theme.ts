// Light or dark. Until the player picks one, the page follows the system (globals.css); a pick is kept in this
// browser and applied before the first paint (app/layout.tsx), so the page never flashes the other theme.
import { useSyncExternalStore } from 'react';
import { THEME_KEY } from './theme-key';

export type Theme = 'light' | 'dark';

const listeners = new Set<() => void>();
const query = () => window.matchMedia('(prefers-color-scheme: dark)');

function current(): Theme {
  const chosen = document.documentElement.dataset.theme;
  if (chosen === 'light' || chosen === 'dark') return chosen;
  return query().matches ? 'dark' : 'light';
}

export function setTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // The choice lasts for this visit only.
  }
  for (const notify of listeners) notify();
}

function subscribe(notify: () => void): () => void {
  listeners.add(notify);
  const media = query();
  media.addEventListener('change', notify);
  return () => {
    listeners.delete(notify);
    media.removeEventListener('change', notify);
  };
}

/** The theme on screen now, whether chosen here or by the system. */
export const useTheme = (): Theme => useSyncExternalStore(subscribe, current, () => 'light');
