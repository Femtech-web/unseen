import { useEffect, useRef } from 'react';
import { SEPOLIA, addressUrl, txUrl } from '../config';
import type { Model } from '../hunt/useHunt';
import { cn } from '../ui/cn';
import { button, clueLine, iconButton, link, panel, row, verdict as verdictClass } from '../ui/styles';
import { LEVEL_COPY, chaseLine, closestCall } from '../words';
import { Feedback } from './Feedback';

interface Props {
  model: Model;
  step: number;
  steps: number;
  replaying: boolean;
  onReplayToggle: () => void;
  onStep: (delta: number) => void;
  onNext: (() => void) | null;
  onAgain: () => void;
  onHome: () => void;
  onRetry: () => void;
  /** This capture beat the player's best on this level. */
  newBest: boolean;
}

export type CheckTone = 'ok' | 'bad' | 'busy' | 'idle';

/** A check's second line: why, or what went wrong. */
const NOTE = 'block text-[13px] text-ink-3';

const ICON: Record<CheckTone, string> = {
  ok: 'bg-ok text-white',
  bad: 'bg-hot text-white',
  busy: "bg-paper text-ink-3 after:size-2.5 after:animate-spin-fast after:rounded-full after:border-2 after:border-ink-3 after:border-t-transparent after:content-['']",
  idle: 'bg-paper text-ink-3',
};

export function Check({ tone, children }: { tone: CheckTone; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2.5 text-[15px] leading-[1.4]">
      <span className={cn('grid size-5.5 flex-none place-items-center rounded-full text-[12px] font-extrabold', ICON[tone])} aria-hidden="true">
        {tone === 'ok' ? '✓' : tone === 'bad' ? '!' : ''}
      </span>
      <span>{children}</span>
    </li>
  );
}

export function Reveal(p: Props) {
  const { model } = p;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const ending = model.ending;
  const reveal = ending?.reveal ?? null;
  const live = model.session?.engine === 'live';
  const last = model.outcomes.at(-1);
  const thing = LEVEL_COPY[model.level.id].thing;
  const verdict =
    model.status === 'captured' ? `${last?.action === 'catch' ? 'Caught' : 'Found'} it on turn ${model.outcomes.length}!` : `The ${thing} got away.`;

  const closest = reveal ? closestCall(reveal.records) : null;
  const opening = !ending || ending.stage !== 'done';
  const openLabel =
    ending?.stage === 'closing' ? 'Closing the hunt on Ethereum' : ending?.stage === 'opening' ? 'Opening the sealed record' : 'Replaying it';

  return (
    <section className={panel} aria-labelledby="verdict">
      <h2 id="verdict" className={cn(verdictClass, model.status === 'captured' && 'text-ok')} ref={heading} tabIndex={-1}>
        {verdict}
      </h2>
      {p.newBest && (
        <p className="m-0 self-start rounded-full bg-yellow-soft px-3 py-1 text-[14px] font-[650] text-yellow-ink">Your best on {model.level.name} so far.</p>
      )}
      {reveal && model.status !== 'captured' && closest && (
        <p className={clueLine}>
          Closest call: turn {closest.turn}, {closest.away} square{closest.away === 1 ? '' : 's'} away. Step through the replay to see it.
        </p>
      )}

      {reveal && (
        <div className="flex items-center gap-2.5 text-[14px] text-ink-2">
          <button type="button" className={iconButton} aria-label="Previous turn" onClick={() => p.onStep(-1)}>
            ‹
          </button>
          <button type="button" className={iconButton} aria-label={p.replaying ? 'Pause' : 'Play the replay'} onClick={p.onReplayToggle}>
            {p.replaying ? '❚❚' : '▶'}
          </button>
          <button type="button" className={iconButton} aria-label="Next turn" onClick={() => p.onStep(1)}>
            ›
          </button>
          <span className="flex-1 leading-[1.4] text-ink" aria-live="polite">
            {chaseLine(reveal.records, model.level, p.step)}
          </span>
        </div>
      )}

      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {live && (
          <Check tone={opening ? (ending?.error ? 'bad' : 'busy') : 'ok'}>
            {opening ? `${openLabel}…` : 'The sealed record is open: where it really was, every turn.'}
            {ending?.error && (
              <>
                <small className={NOTE}>{ending.error}</small>
                <button type="button" className={link()} onClick={p.onRetry}>
                  Try again
                </button>
              </>
            )}
          </Check>
        )}
        {reveal && live && (
          <Check tone={reveal.cluesTrue && reveal.replayConsistent ? 'ok' : 'bad'}>
            {reveal.cluesTrue && reveal.replayConsistent ? 'Every clue you heard was true.' : 'Something in the record does not match the rules.'}
            <small className={NOTE}>Checked in this browser against the opened record.</small>
          </Check>
        )}
        {reveal && live && ending?.verdict && (
          <Check
            tone={
              ending.verdict.state === 'consistent'
                ? 'ok'
                : ending.verdict.state === 'checking'
                ? 'busy'
                : ending.verdict.state === 'inconsistent'
                ? 'bad'
                : 'idle'
            }
          >
            {ending.verdict.state === 'checking' && 'The contract is re-running the rules over the record…'}
            {ending.verdict.state === 'consistent' && (
              <>
                Checked onchain: every move and clue followed the rules.{' '}
                <a href={txUrl(ending.verdict.tx)} target="_blank" rel="noreferrer">
                  See the proof
                </a>
              </>
            )}
            {ending.verdict.state === 'inconsistent' && (
              <>
                The contract found a mismatch.{' '}
                <a href={txUrl(ending.verdict.tx)} target="_blank" rel="noreferrer">
                  See it
                </a>
              </>
            )}
            {ending.verdict.state === 'failed' && (
              <>
                Could not run the onchain check yet. Anyone can run it later.
                <small className={NOTE}>{ending.verdict.error}</small>
              </>
            )}
          </Check>
        )}
        {!live && reveal && (
          <Check tone="idle">Practice hunt: it lived in this page. On Ethereum nobody can see it, and every hunt is checked onchain.</Check>
        )}
      </ul>

      {p.onNext && (
        <button type="button" className={button('yellow')} onClick={p.onNext}>
          Next level
        </button>
      )}
      <div className={row}>
        <button type="button" className={button(p.onNext ? 'quiet' : 'ink')} onClick={p.onAgain}>
          Play again
        </button>
        <button type="button" className={button('quiet')} onClick={p.onHome}>
          Menu
        </button>
      </div>

      {live && model.session && (
        <details className="border-t border-line pt-3 text-[14px]">
          <summary className="cursor-pointer font-semibold">See the evidence</summary>
          <ol className="mt-2.5 mb-0 flex list-decimal flex-col gap-1.5 pl-4.5 text-ink-2">
            <li>
              Hunt #{String(model.session.huntId)} on{' '}
              <a href={addressUrl(SEPOLIA.arena)} target="_blank" rel="noreferrer">
                HuntArena
              </a>
              . Its hiding place came from encrypted onchain randomness.
            </li>
            {model.session.startTx && (
              <li>
                <a href={txUrl(model.session.startTx)} target="_blank" rel="noreferrer">
                  Start
                </a>
                : hidden as a ciphertext only the contract may use.
              </li>
            )}
            {model.outcomes.map((o) =>
              o.tx ? (
                <li key={o.turn}>
                  <a href={txUrl(o.tx)} target="_blank" rel="noreferrer">
                    Turn {o.turn}
                  </a>
                  : {o.action === 'scan' ? 'your clue was readable by you alone' : 'your net was settled with a KMS proof'}.
                </li>
              ) : null
            )}
            {reveal?.finishTx && (
              <li>
                <a href={txUrl(reveal.finishTx)} target="_blank" rel="noreferrer">
                  Finish
                </a>
                : the hunt closed and its whole record became public.
              </li>
            )}
            {ending?.verdict?.state === 'consistent' && (
              <li>
                <a href={txUrl(ending.verdict.tx)} target="_blank" rel="noreferrer">
                  Audit
                </a>
                : Zama's KMS signatures checked, then the rules replayed onchain.
              </li>
            )}
          </ol>
        </details>
      )}

      <Feedback />
    </section>
  );
}
