import { RULES, has, legalDestinations, netMask, type Action, type Cell } from '@blackops/rules';
import { useEffect, useMemo, useState } from 'react';
import { Board } from '../components/Board';
import { ActionBar, Coach, suggestion, useSeconds } from '../components/HuntHud';
import { Peek, type PeekTarget } from '../components/Peek';
import { Tooltip } from '../components/Settings';
import { EyeIcon } from '../components/TopBar';
import { SEPOLIA } from '../config';
import { relayerLoaded } from '../engine/live/fhe';
import { ChaseSession, TURN_WINDOW, routeHandle, type ChaseInfo } from '../engine/live/getaway';
import { NeedsGas } from '../engine/live/wallet';
import type { TurnOutcome, TurnStage } from '../engine/types';
import { formatWhen, rich, sentences, t, useLocale, type MessageKey } from '../i18n';
import { cn } from '../ui/cn';
import {
  button,
  clue as clueClass,
  clueLine,
  clueWaiting,
  clueWord,
  elapsed,
  hint,
  iconButton,
  lede,
  link,
  mono,
  narrow,
  shimmer,
  split,
  splitBoard,
  splitRest,
  splitTop,
  stack,
  title,
  type Tone,
} from '../ui/styles';
import { dismissTip, useTipSeen } from '../ui/tips';
import { bandOf, cellName } from '../words';
import { Check, Checks, LIST, NetPips, STRIP, TOOL, firstLine, friendName, named } from './parts';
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
  /** The name the hider gave, if any. */
  name: string;
  seatKey: string | null;
  saved: readonly TurnOutcome[];
  /** The chase has ended onchain: show the reveal. */
  onEnded: () => void;
}

const PENDING: Record<TurnStage, MessageKey> = {
  sending: 'clue.sending',
  sealing: 'getaway.hunt.landing',
  listening: 'clue.listening',
};

/** The friend's side: what the seal guarantees while the chase gets ready, then up to 8 live turns against the sealed route. */
export function Hunt({ id, info, name, seatKey, saved, onEnded }: Props) {
  useLocale();
  const [session] = useState(() => new ChaseSession(id, name, seatKey, saved));
  const [ready, setReady] = useState<Ready>({ state: 'busy' });
  const [attempt, setAttempt] = useState(0);
  const [begun, setBegun] = useState(info.status !== 'sealed');
  const [outcomes, setOutcomes] = useState<readonly TurnOutcome[]>(saved);
  const [pending, setPending] = useState<Pending | null>(null);
  const [mode, setMode] = useState<Action>('scan');
  const [warned, setWarned] = useState<Cell | null>(null);
  /** Where the hunter means to go next, marked while a turn confirms. */
  const [planned, setPlanned] = useState<Cell | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ending, setEnding] = useState<'idle' | 'confirm' | 'busy'>('idle');
  const [peek, setPeek] = useState(false);
  const coached = useTipSeen('hunt');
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
  const legal = over ? 0n : legalDestinations(map, pending?.dest ?? hunter);
  const shown = friendName(name);
  const vars = named(shown);
  const turn = outcomes.length;
  const peekTarget = useMemo<PeekTarget>(
    () => ({ kind: 'route', contract: SEPOLIA.getaway, name: shown, load: () => routeHandle(id, turn) }),
    [id, shown, turn]
  );

  const end = () => {
    setEnding('busy');
    setError(null);
    session
      .finish()
      .then(onEnded)
      .catch((e: unknown) => {
        setEnding('idle');
        setError(t('getaway.hunt.notRecorded', { error: firstLine(e) }));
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
        setReady(e instanceof NeedsGas ? { state: 'failed', error: t(`gas.${e.problem}`), address: e.address } : { state: 'failed', error: firstLine(e) });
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
    if (pending) return setPlanned(dest);
    if (ending === 'busy' || over) return;
    if (mode === 'catch' && ![...possible].some((c) => has(netMask(dest), c)) && warned !== dest) {
      setWarned(dest);
      return;
    }
    setWarned(null);
    setError(null);
    setEnding('idle');
    setPlanned(null);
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
        setError(t('getaway.hunt.turnFailed', { error: firstLine(e), cell: cellName(dest) }));
      });
  };

  const peekPanel = peek && <Peek target={peekTarget} onClose={() => setPeek(false)} />;

  if (!begun) {
    const stuck = ready.state === 'failed' || ready.state === 'illegal';
    return (
      <section className={cn(stack, narrow)}>
        <h1 className={title}>{t('getaway.hunt.title', vars)}</h1>
        <p className={lede}>{t('getaway.hunt.lede', vars)}</p>
        <Checks>
          <Check tone="ok">{rich('getaway.hunt.sealed')}</Check>
          <Check tone="ok">{rich('getaway.hunt.fixed', vars)}</Check>
          <Check tone="ok">{rich('getaway.hunt.hidden')}</Check>
          <Check tone="ok">{rich('getaway.hunt.offline', vars)}</Check>
          <Check tone={ready.state === 'ok' ? 'ok' : ready.state === 'busy' ? 'busy' : 'bad'}>
            {ready.state === 'illegal'
              ? t('getaway.hunt.illegal')
              : ready.state === 'failed'
                ? t('getaway.hunt.notReady', { error: ready.error })
                : t('getaway.hunt.legal')}
            {ready.state === 'failed' && ready.address && (
              <span className="block">
                {t('hunt.failed.fund')} <span className={mono}>{ready.address}</span>
              </span>
            )}
          </Check>
        </Checks>
        <button type="button" className={cn(link(), 'flex items-center gap-1.5 self-start')} onClick={() => setPeek(true)}>
          <EyeIcon />
          {t('getaway.hunt.peek')}
        </button>
        <strong className="text-[15px]">{t('getaway.hunt.rules')}</strong>
        <ul className={cn(LIST, 'list-disc')}>
          <li>{rich('getaway.hunt.ruleHideouts')}</li>
          <li>{rich('getaway.hunt.ruleTurn')}</li>
          <li>{t('getaway.hunt.ruleWin')}</li>
        </ul>
        {ready.state === 'failed' ? (
          <button type="button" className={button()} onClick={() => setAttempt(attempt + 1)}>
            {t('common.tryAgain')}
          </button>
        ) : (
          <button type="button" className={button('yellow')} disabled={ready.state !== 'ok'} onClick={() => setBegun(true)}>
            {ready.state === 'busy' ? (
              <>
                {t('getaway.hunt.getting')} <span className="tabular-nums opacity-60">{t('common.seconds', { count: seconds })}</span>
              </>
            ) : stuck ? (
              t('getaway.hunt.cannot')
            ) : (
              t('getaway.hunt.start')
            )}
          </button>
        )}
        {ready.state === 'busy' && (
          <p className={hint(false)}>{sentences(t('getaway.hunt.pass'), !relayerLoaded() && seconds >= 3 && t('getaway.hunt.loading'))}</p>
        )}
        {peekPanel}
      </section>
    );
  }

  const clue: { word: string; tone?: Tone; line: string } | null = pending
    ? null
    : !latest
      ? { word: t('getaway.hunt.where'), line: t('getaway.hunt.whereLine') }
      : latest.hit
        ? { word: t(latest.action === 'catch' ? 'getaway.hunt.netted' : 'getaway.hunt.caught'), tone: 'found', line: t('getaway.hunt.onTurn', { turn: latest.turn }) }
        : latest.action === 'scan'
          ? { word: bandOf(latest.band!).word, tone: bandOf(latest.band!).cls, line: sentences(t(`getaway.hunt.band.${latest.band!}`), t('getaway.hunt.moved')) }
          : { word: t('clue.missed'), line: sentences(t('getaway.hunt.notUnder'), t('getaway.hunt.moved')) };
  const deadline = lastAt ? new Date(lastAt + TURN_WINDOW * 1000) : null;
  const coach = coached || over ? null : !latest ? 1 : 2;
  const finishCoaching = () => dismissTip('hunt');

  return (
    <section className={split}>
      <div className={splitTop}>
        <div className={STRIP}>
          <span className="[&_b]:text-ink [&_b]:tabular-nums">{rich('hunt.turn', { turn: Math.min(turn + 1, STEPS), total: STEPS })}</span>
          <span className="flex items-center gap-3">
            <NetPips left={netsLeft} />
            {!over && (
              <Tooltip label={t('getaway.hunt.peek')}>
                <button type="button" className={iconButton} aria-label={t('getaway.hunt.peek')} onClick={() => setPeek(true)}>
                  <EyeIcon />
                </button>
              </Tooltip>
            )}
          </span>
        </div>
        <div className={clueClass} role="status" aria-live="polite">
          {pending ? (
            <>
              <span className={clueWaiting}>{t(pending.stage === 'listening' && pending.action === 'catch' ? 'clue.checkingNet' : PENDING[pending.stage])}…</span>
              <span className={clueLine}>
                {t(pending.action === 'scan' ? 'clue.onlyYou' : 'clue.netPublic')}{' '}
                <span className={elapsed}>{t('common.seconds', { count: turnSeconds })}</span>
              </span>
              <div className={shimmer} />
            </>
          ) : ending === 'busy' ? (
            <>
              <span className={clueWord(latest?.hit ? 'found' : undefined)}>
                {latest?.hit ? clue!.word : t(over ? 'getaway.hunt.lastTurn' : 'getaway.hunt.givingUp')}
              </span>
              <span className={clueLine}>{t('getaway.hunt.recording')}</span>
              <div className={shimmer} />
            </>
          ) : (
            <>
              <span className={clueWord(clue!.tone)}>{clue!.word}</span>
              <span className={clueLine}>{clue!.line}</span>
            </>
          )}
        </div>
        {coach && (
          <Coach
            step={coach}
            total={2}
            text={t(coach === 1 ? 'getaway.hunt.coach1' : 'getaway.hunt.coach2', vars)}
            onSkip={finishCoaching}
            skipLabel={coach === 2 ? t('common.gotIt') : undefined}
          />
        )}
      </div>
      <div className={splitBoard}>
        <Board
          hunter={pending?.dest ?? hunter}
          legal={legal}
          planned={over ? null : planned}
          mode={mode}
          possible={latest?.hit ? null : possible}
          outcomes={outcomes}
          trail={null}
          courier={latest?.hit && latest.action === 'scan' ? latest.dest : null}
          caught={latest?.hit ?? false}
          ring={null}
          interactive={!over && ending !== 'busy' && !peek}
          thinking={pending !== null}
          focusSignal={0}
          label={t('getaway.hunt.board', vars)}
          onActivate={act}
          onMode={setMode}
        />
      </div>
      <div className={splitRest}>
        {!over && (
          <ActionBar
            mode={mode}
            netsLeft={netsLeft}
            phase={pending ? 'pending' : 'choose'}
            hot={latest?.action === 'scan' && latest.band === 3}
            warning={warned !== null || error !== null}
            tip={suggestion(possible, legal, netsLeft)}
            line={error ?? (warned !== null ? t('getaway.hunt.emptyNet') : null)}
            onMode={setMode}
          />
        )}
        {over && error && <p className={hint(true)}>{error}</p>}
        {over && ending === 'idle' && (
          <button type="button" className={button()} onClick={end}>
            {t('getaway.hunt.record')}
          </button>
        )}
        {!over && outcomes.length > 0 && !pending && ending !== 'busy' && (
          <div className={STRIP}>
            <span>{deadline && t('getaway.hunt.deadline', { when: formatWhen(deadline, { weekday: 'short', hour: 'numeric', minute: '2-digit' }) })}</span>
            <button type="button" className={cn(link(), TOOL, 'flex-none')} onClick={() => (ending === 'confirm' ? end() : setEnding('confirm'))}>
              {t(ending === 'confirm' ? 'getaway.hunt.giveUpConfirm' : 'getaway.hunt.giveUp')}
            </button>
          </div>
        )}
        {peekPanel}
      </div>
    </section>
  );
}
