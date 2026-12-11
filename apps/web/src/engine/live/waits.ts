/** Every network wait a live player sits through, so a playtest can show where the time went. */
export interface Wait {
  readonly what: 'sdk' | 'clue' | 'public' | 'tx' | 'drip';
  /** When it started, in ms since the page loaded, to line waits up with turns. */
  readonly at: number;
  readonly ms: number;
  readonly ok: boolean;
  /** Relayer calls only: each attempt's length and how it ended. */
  readonly attempts?: readonly { readonly ms: number; readonly end: 'answer' | 'error' | 'cut' }[];
}

const listeners = new Set<(wait: Wait) => void>();

export function onWait(listen: (wait: Wait) => void): () => void {
  listeners.add(listen);
  return () => listeners.delete(listen);
}

export function reportWait(wait: Wait): void {
  for (const listen of listeners) listen(wait);
}

/** Times `work` and reports it as one wait. */
export async function timed<T>(what: Wait['what'], work: () => Promise<T>): Promise<T> {
  const at = performance.now();
  try {
    const value = await work();
    reportWait({ what, at: Math.round(at), ms: Math.round(performance.now() - at), ok: true });
    return value;
  } catch (error) {
    reportWait({ what, at: Math.round(at), ms: Math.round(performance.now() - at), ok: false });
    throw error;
  }
}
