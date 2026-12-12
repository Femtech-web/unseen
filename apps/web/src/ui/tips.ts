// One-time tips: each shows until the player dismisses it, and can always be brought back (one, or all from Help).
// Screens read them live, so bringing a tip back shows it at once.
import { useSyncExternalStore } from 'react';

const KEY = 'unseen.tips.v1';

export type TipId = 'lookout' | 'courier' | 'peek' | 'plan' | 'hunt' | 'watch';

const listeners = new Set<() => void>();

function load(): TipId[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as TipId[];
  } catch {
    return [];
  }
}

function save(seen: readonly TipId[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(seen));
  } catch {
    // The tips simply follow the default next time.
  }
  for (const notify of listeners) notify();
}

export const tipSeen = (id: TipId): boolean => load().includes(id);

export const dismissTip = (id: TipId): void => save([...new Set([...load(), id])]);

/** Shows one tip again, from where the player is now. */
export const showTip = (id: TipId): void => save(load().filter((t) => t !== id));

export const resetTips = (): void => save([]);

function subscribe(notify: () => void): () => void {
  listeners.add(notify);
  return () => listeners.delete(notify);
}

/** Whether a tip has been dismissed, kept current as tips are dismissed or brought back. */
export const useTipSeen = (id: TipId): boolean => useSyncExternalStore(subscribe, () => tipSeen(id), () => true);
