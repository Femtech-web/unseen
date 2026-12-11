// One-time tips: each shows until the player dismisses it, and Help can bring them all back.
const KEY = 'unseen.tips.v1';

export type TipId = 'lookout' | 'courier' | 'plan' | 'hunt' | 'watch';

function load(): TipId[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as TipId[];
  } catch {
    return [];
  }
}

export const tipSeen = (id: TipId): boolean => load().includes(id);

export function dismissTip(id: TipId): void {
  try {
    localStorage.setItem(KEY, JSON.stringify([...new Set([...load(), id])]));
  } catch {
    // The tip simply shows again next time.
  }
}

export function resetTips(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing was stored.
  }
}
