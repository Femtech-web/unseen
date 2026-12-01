import { useEffect, useState } from 'react';
import { SEPOLIA, addressUrl, docUrl } from '../config';
import { arena } from '../engine/live/arena';
import { race } from '../engine/live/chain';
import { openPublic, strangerRead } from '../engine/live/fhe';
import type { HuntSession } from '../engine/types';
import { cn } from '../ui/cn';
import { button, mono, result } from '../ui/styles';

type Attempt = { state: 'idle' } | { state: 'trying' } | { state: 'refused'; why: string } | { state: 'read'; value: string };

function useAttempt(run: () => Promise<unknown>): [Attempt, () => void] {
  const [attempt, setAttempt] = useState<Attempt>({ state: 'idle' });
  const go = () => {
    setAttempt({ state: 'trying' });
    run().then(
      (value) => setAttempt({ state: 'read', value: JSON.stringify(value, (_, v: unknown) => (typeof v === 'bigint' ? v.toString() : v)) }),
      (error: unknown) => setAttempt({ state: 'refused', why: error instanceof Error ? error.message : String(error) })
    );
  };
  return [attempt, go];
}

const TEXT = 'm-0 text-[15px] leading-normal text-ink-2';

function Outcome({ attempt }: { attempt: Attempt }) {
  if (attempt.state === 'trying') return <div className={result(false)}>Asking Zama's decryption network…</div>;
  if (attempt.state === 'refused')
    return (
      <div className={result(true)}>
        <b>Refused.</b> The network only opens what the contract allows, and it allows nobody while the hunt runs.
        <span className={mono}>
          <br />
          {attempt.why.slice(0, 180)}
        </span>
      </div>
    );
  if (attempt.state === 'read')
    return (
      <div className={result(false)}>
        <b>It answered:</b> <span className={mono}>{attempt.value}</span>
      </div>
    );
  return null;
}

/** The skeptic's panel: the courier's square is right there on Ethereum. Try to read it. */
export function Peek({ session, onClose }: { session: HuntSession | null; onClose: () => void }) {
  const live = session?.engine === 'live' && session.huntId !== null;
  const [handle, setHandle] = useState<string | null>(null);
  useEffect(() => {
    if (!live) return;
    void race((p) => p.call({ to: SEPOLIA.arena, data: arena.encodeFunctionData('targetHandle', [session.huntId]) })).then((raw) =>
      setHandle(arena.decodeFunctionResult('targetHandle', raw)[0] as string)
    );
  }, [live, session]);
  const [publicTry, tryPublic] = useAttempt(() => openPublic([handle!], 20_000));
  const [strangerTry, tryStranger] = useAttempt(() => strangerRead(handle!));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-20 flex items-end justify-center bg-ink/35"
      role="dialog"
      aria-modal="true"
      aria-labelledby="peek-title"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="flex max-h-[88dvh] w-full max-w-[520px] flex-col gap-3.5 overflow-auto rounded-t-[22px] bg-bg px-4 pt-5 pb-7">
        <h2 id="peek-title" className="m-0 text-[22px] font-bold tracking-[-0.02em]">
          Try to peek
        </h2>
        {!live ? (
          <p className={TEXT}>This is a practice hunt: it lives in this page, so there is nothing to protect. Start a hunt on Ethereum to try this for real.</p>
        ) : (
          <>
            <p className={TEXT}>
              Where it hides right now is stored on Ethereum, in{' '}
              <a href={addressUrl(SEPOLIA.arena)} target="_blank" rel="noreferrer">
                the game's contract
              </a>
              , as encrypted data. Anyone can see this:
            </p>
            <div className={cn('rounded-control bg-paper px-3.5 py-3 leading-[1.45]', mono)}>{handle ?? 'Reading…'}</div>
            <p className={TEXT}>Only the contract may compute with it. Try to get the square out of it:</p>
            <button type="button" className={button('quiet')} disabled={!handle || publicTry.state === 'trying'} onClick={tryPublic}>
              Ask for it in public
            </button>
            <Outcome attempt={publicTry} />
            <button type="button" className={button('quiet')} disabled={!handle || strangerTry.state === 'trying'} onClick={tryStranger}>
              Ask as a stranger with your own key
            </button>
            <Outcome attempt={strangerTry} />
            <p className={TEXT}>
              On a normal blockchain this would be a lookup: our test bot reads the unencrypted version of this game and catches it 25 times out of
              25. Here the record opens only when the hunt ends, so everyone can check it.
            </p>
          </>
        )}
        <p className={TEXT}>
          <a href={docUrl('docs/trust-model.md')} target="_blank" rel="noreferrer">
            What this does and does not prove
          </a>
          {' · '}
          <a href={docUrl('docs/examiner.md')} target="_blank" rel="noreferrer">
            Check any hunt yourself
          </a>
        </p>
        <button type="button" className={button()} onClick={onClose}>
          Back to the hunt
        </button>
      </div>
    </div>
  );
}
