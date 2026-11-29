import { useEffect, useRef } from 'react';
import { SEPOLIA, addressUrl, txUrl } from '../config';
import type { Model } from '../hunt/useHunt';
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

type Tone = 'ok' | 'bad' | 'busy' | 'idle';

function Check({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return (
    <li className={`check ${tone}`}>
      <span className="check-icon" aria-hidden="true">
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
    <section className="panel" aria-labelledby="verdict">
      <h2 id="verdict" className={`verdict ${model.status}`} ref={heading} tabIndex={-1}>
        {verdict}
      </h2>
      {p.newBest && <p className="best">Your best on {model.level.name} so far.</p>}
      {reveal && model.status !== 'captured' && closest && (
        <p className="clue-line">
          Closest call: turn {closest.turn}, {closest.away} square{closest.away === 1 ? '' : 's'} away. Step through the replay to see it.
        </p>
      )}

      {reveal && (
        <div className="replay-bar">
          <button type="button" className="icon-button" aria-label="Previous turn" onClick={() => p.onStep(-1)}>
            ‹
          </button>
          <button type="button" className="icon-button" aria-label={p.replaying ? 'Pause' : 'Play the replay'} onClick={p.onReplayToggle}>
            {p.replaying ? '❚❚' : '▶'}
          </button>
          <button type="button" className="icon-button" aria-label="Next turn" onClick={() => p.onStep(1)}>
            ›
          </button>
          <span className="chase-line" aria-live="polite">
            {chaseLine(reveal.records, model.level, p.step)}
          </span>
        </div>
      )}

      <ul className="checks">
        {live && (
          <Check tone={opening ? (ending?.error ? 'bad' : 'busy') : 'ok'}>
            {opening ? `${openLabel}…` : 'The sealed record is open: where it really was, every turn.'}
            {ending?.error && (
              <>
                <small>{ending.error}</small>
                <button type="button" className="link" onClick={p.onRetry}>
                  Try again
                </button>
              </>
            )}
          </Check>
        )}
        {reveal && live && (
          <Check tone={reveal.cluesTrue && reveal.replayConsistent ? 'ok' : 'bad'}>
            {reveal.cluesTrue && reveal.replayConsistent ? 'Every clue you heard was true.' : 'Something in the record does not match the rules.'}
            <small>Checked in this browser against the opened record.</small>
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
                <small>{ending.verdict.error}</small>
              </>
            )}
          </Check>
        )}
        {!live && reveal && (
          <Check tone="idle">Practice hunt: it lived in this page. On Ethereum nobody can see it, and every hunt is checked onchain.</Check>
        )}
      </ul>

      {p.onNext && (
        <button type="button" className="button yellow" onClick={p.onNext}>
          Next level
        </button>
      )}
      <div className="row">
        <button type="button" className={p.onNext ? 'button quiet' : 'button'} onClick={p.onAgain}>
          Play again
        </button>
        <button type="button" className="button quiet" onClick={p.onHome}>
          Menu
        </button>
      </div>

      {live && model.session && (
        <details className="evidence">
          <summary>See the evidence</summary>
          <ol>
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
