import { RULES, has, legalDestinations, netMask, type Action, type Cell } from '@blackops/rules';
import { useEffect, useMemo, useState } from 'react';
import { Board } from '../components/Board';
import { useSeconds } from '../components/HuntHud';
import { ChaseSession, TURN_WINDOW, type ChaseInfo } from '../engine/live/getaway';
import { NeedsGas } from '../engine/live/wallet';
import type { TurnOutcome, TurnStage } from '../engine/types';
import { cn } from '../ui/cn';
import {
  button,
  clue as clueClass,
  clueLine,
  clueWaiting,
  clueWord,
  elapsed,
  hint,
  lede,
  link,
  mono,
  segment,
  segmentNote,
  segmented,
  shimmer,
  stack,
  title,
  type Tone,
} from '../ui/styles';
import { bandOf, cellName } from '../words';
import { Check, Checks, LIST, NetPips, STRIP, TOOL, cap, firstLine } from './parts';
import { STEPS, map, possibleAfter } from './route';

type Ready = { state: 'busy' } | { state: 'ok' } | { state: 'illegal' } | { state: 'failed'; error: string; address?: string };

interface Pending {
  readonly dest: Cell;
  readonly action: Action;
  readonly stage: TurnStage;
  readonly sentAt: number;
}

interface Props {
  id: bigint;
  info: ChaseInfo;
  name: string;
  seatKey: string | null;
  saved: readonly TurnOutcome[];
  /** The chase has ended onchain: show the reveal. */
  onEnded: () => void;
}

/** The friend's side: the rules while the chase gets ready, then up to 8 live turns against the sealed route. */
export function Hunt({ id, info, name, seatKey, saved, onEnded }: Props) {
  const [session] = useState(() => new ChaseSession(id, name, seatKey, saved));
  const [ready, setReady] = useState<Ready>({ state: 'busy' });
  const [attempt, setAttempt] = useState(0);
  const [begun, setBegun] = useState(info.status !== 'sealed');
  const [outcomes, setOutcomes] = useState<readonly TurnOutcome[]>(saved);
  const [pending, setPending] = useState<Pending | null>(null);
  const [mode, setMode] = useState<Action>('scan');
  const [warned, setWarned] = useState<Cell | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ending, setEnding] = useState<'idle' | 'confirm' | 'busy'>('idle');
  const [startedAt] = useState(() => performance.now());
  /** When the last turn landed: the next one is open for TURN_WINDOW after it. */
  const [lastAt, setLastAt] = useState(info.lastTurnAt * 1000);
  const seconds = useSeconds(ready.state === 'busy' ? startedAt : null);
  const turnSeconds = useSeconds(pending?.sentAt ?? null);

  const latest = outcomes.at(-1);
  const over = (latest?.hit ?? false) || outcomes.length === STEPS;
  const hunter = latest?.dest ?? map.hunterStart;
  const netsLeft = RULES.nets - outcomes.filter((o) => o.action === 'catch').length;
  const possible = useMemo(() => possibleAfter(outcomes), [outcomes]);

  const end = () => {
    setEnding('busy');
    setError(null);
    session
      .finish()
      .then(onEnded)
      .catch((e: unknown) => {
        setEnding('idle');
        setError(`The result was not recorded: ${firstLine(e)}`);
      });
  };

  useEffect(() => {
    let live = true;
    setReady({ state: 'busy' });
    session
      .prepare(info)
      .then((legal) => {
        if (!live) return;
        setOutcomes([...session.turns]);
        setReady({ state: legal ? 'ok' : 'illegal' });
      })
      .catch((e: unknown) => {
        if (!live) return;
        setReady(e instanceof NeedsGas ? { state: 'failed', error: e.reason, address: e.address } : { state: 'failed', error: firstLine(e) });
      });
    return () => {
      live = false;
    };
    // The chase as it was when the page opened: later polls must not restart this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, attempt]);

  // Back after a capture or the 8th turn that nobody recorded: record it now.
  useEffect(() => {
    if (ready.state === 'ok' && begun && over && ending === 'idle' && !pending) end();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready.state]);

  const act = (dest: Cell) => {
    if (pending || ending === 'busy' || over) return;
    if (mode === 'catch' && ![...possible].some((c) => has(netMask(dest), c)) && warned !== dest) {
      setWarned(dest);
      return;
    }
    setWarned(null);
    setError(null);
    setEnding('idle');
    const action = mode;
    setPending({ dest, action, stage: 'sending', sentAt: performance.now() });
    session
      .play(dest, action, (stage) => setPending((p) => p && { ...p, stage }))
      .then((outcome) => {
        const next = [...session.turns];
        setOutcomes(next);
        setPending(null);
        setLastAt(Date.now());
        if (action === 'catch' && netsLeft === 1) setMode('scan');
        if (outcome.hit || next.length === STEPS) end();
      })
      .catch((e: unknown) => {
        setPending(null);
        setError(`That turn did not go through: ${firstLine(e)} Tap ${cellName(dest)} again to try again.`);
      });
  };

  if (!begun) {
    const stuck = ready.state === 'failed' || ready.state === 'illegal';
    return (
      <section className={stack}>
        <h1 className={title}>{cap(name)} is hiding.</h1>
        <p className={lede}>They planned 8 moves ahead and sealed them on Ethereum, so they can't change them now. Catch them within 8 turns.</p>
        <ul className={cn(LIST, 'list-disc')}>
          <li>
            They start at one of the 8 hideouts, the <b>yellow</b> squares. Each turn they wait or move one street.
          </li>
          <li>
            Each turn you move up to 2 streets, then <b>Step &amp; listen</b> (hot, warm, cool or cold: how close they are) or <b>Throw a net</b> (5 squares,
            3 nets).
          </li>
          <li>Step right onto them, or net them, and you win. You have a day for each turn.</li>
        </ul>
        <Checks>
          <Check tone="ok">
            {cap(name)}'s route is sealed on Ethereum. Only {name} knows it, and your clues come from it.
          </Check>
          <Check tone={ready.state === 'ok' ? 'ok' : ready.state === 'busy' ? 'busy' : 'bad'}>
            {ready.state === 'illegal'
              ? "This route breaks the rules, so the chase can't start. Ask them to plan again."
              : ready.state === 'failed'
                ? `Not ready: ${ready.error}`
                : 'The contract checked the route follows the rules, without reading it.'}
            {ready.state === 'failed' && ready.address && <span className={cn(mono, 'block')}>{ready.address}</span>}
          </Check>
        </Checks>
        {ready.state === 'failed' ? (
          <button type="button" className={button()} onClick={() => setAttempt(attempt + 1)}>
            Try again
          </button>
        ) : (
          <button type="button" className={button('yellow')} disabled={ready.state !== 'ok'} onClick={() => setBegun(true)}>
            {ready.state === 'busy' ? (
              <>
                Getting the chase ready… <span className="tabular-nums opacity-60">{seconds} s</span>
              </>
            ) : stuck ? (
              'This chase cannot start'
            ) : (
              'Start the hunt'
            )}
          </button>
        )}
        {ready.state === 'busy' && <p className={hint(false)}>Your free guest pass pays for every turn. No wallet, no sign-up.</p>}
      </section>
    );
  }

  const clue = pending
    ? null
    : !latest
      ? { word: 'Where to?', line: 'The yellow squares are where they could be. Move toward them and listen.' }
      : latest.hit
        ? { word: latest.action === 'catch' ? 'Netted!' : 'Caught!', tone: 'found' as Tone, line: `Turn ${latest.turn}.` }
        : latest.action === 'scan'
          ? { word: bandOf(latest.band!).word, tone: bandOf(latest.band!).cls as Tone, line: `They were ${bandOf(latest.band!).range}. Then they made their next move.` }
          : { word: 'Missed', line: 'Not under the net. Then they made their next move.' };
  const deadline = lastAt ? new Date(lastAt + TURN_WINDOW * 1000) : null;

  return (
    <section className="flex flex-col gap-3.5">
      <div className={STRIP}>
        <span>
          Turn <b className="text-ink tabular-nums">{Math.min(outcomes.length + 1, STEPS)}</b> of {STEPS}
        </span>
        <NetPips left={netsLeft} />
      </div>
      <div className={clueClass} role="status" aria-live="polite">
        {pending ? (
          <>
            <span className={clueWaiting}>
              {pending.stage === 'sending'
                ? 'Sending your move'
                : pending.stage === 'sealing'
                  ? 'Your move lands on Ethereum'
                  : pending.action === 'scan'
                    ? 'Listening for your clue'
                    : 'Checking your net'}
              …
            </span>
            <span className={clueLine}>
              {pending.action === 'scan' ? 'Only you will hear the answer.' : 'Everyone sees whether a net lands.'}{' '}
              <span className={elapsed}>{turnSeconds} s</span>
            </span>
            <div className={shimmer} />
          </>
        ) : ending === 'busy' ? (
          <>
            <span className={clueWord(latest?.hit ? 'found' : undefined)}>{latest?.hit ? clue!.word : over ? 'That was turn 8' : 'Giving up'}</span>
            <span className={clueLine}>Recording the result and opening the sealed route…</span>
            <div className={shimmer} />
          </>
        ) : (
          <>
            <span className={clueWord(clue!.tone)}>{clue!.word}</span>
            <span className={clueLine}>{clue!.line}</span>
          </>
        )}
      </div>
      <Board
        hunter={pending?.dest ?? hunter}
        legal={over ? 0n : legalDestinations(map, hunter)}
        planned={pending?.dest ?? null}
        mode={mode}
        possible={latest?.hit ? null : possible}
        outcomes={outcomes}
        trail={null}
        courier={latest?.hit && latest.action === 'scan' ? latest.dest : null}
        caught={latest?.hit ?? false}
        ring={null}
        interactive={!pending && !over && ending !== 'busy'}
        thinking={pending !== null}
        focusSignal={0}
        label={`Hunt ${name}`}
        onActivate={act}
        onMode={setMode}
      />
      {!over && (
        <div className="flex flex-col gap-2.5">
          <div className={segmented} role="radiogroup" aria-label="When you tap a square">
            <button type="button" role="radio" aria-checked={mode === 'scan'} className={segment(mode === 'scan')} onClick={() => setMode('scan')}>
              Step &amp; listen
              <small className={segmentNote}>hot or cold</small>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={mode === 'catch'}
              className={segment(mode === 'catch')}
              disabled={netsLeft === 0}
              onClick={() => setMode('catch')}
            >
              Throw net
              <small className={segmentNote}>{netsLeft} left</small>
            </button>
          </div>
          <p className={hint(warned !== null || error !== null)} aria-live="polite">
            {error ??
              (warned !== null
                ? 'They cannot be under that net. Tap it again to throw anyway.'
                : pending
                  ? 'Your clue comes from their sealed route. Nobody else can hear it.'
                  : mode === 'catch'
                    ? 'Tap a dotted square to throw the net there (it covers the squares around it).'
                    : 'Tap a dotted square to step there and listen.')}
          </p>
        </div>
      )}
      {over && error && <p className={hint(true)}>{error}</p>}
      {over && ending === 'idle' && (
        <button type="button" className={button()} onClick={end}>
          Record the result
        </button>
      )}
      {!over && outcomes.length > 0 && !pending && ending !== 'busy' && (
        <div className={STRIP}>
          <span>{deadline && `Your next turn is open until ${deadline.toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}.`}</span>
          <button type="button" className={cn(link(), TOOL, 'flex-none')} onClick={() => (ending === 'confirm' ? end() : setEnding('confirm'))}>
            {ending === 'confirm' ? 'Tap again to give up' : 'Give up'}
          </button>
        </div>
      )}
    </section>
  );
}
