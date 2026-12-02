import { manhattan } from '@blackops/rules';
import { useEffect, useState } from 'react';
import { useSeconds } from '../components/HuntHud';
import { SEPOLIA, addressUrl } from '../config';
import { auditChase, idText, openRecord, readMoves, type ChaseInfo, type ChaseRecord } from '../engine/live/getaway';
import type { TurnOutcome, Verdict } from '../engine/types';
import { cn } from '../ui/cn';
import { button, clue as clueClass, clueLine, clueWaiting, clueWord, elapsed, link, panel, shimmer } from '../ui/styles';
import { Check, Checks, Questions, Replay, SMALL, cap, firstLine, verdictTone, type Role } from './parts';
import { recordConsistent, replay, type Move } from './route';

interface Props {
  id: bigint;
  info: ChaseInfo;
  role: Role;
  names: { hider: string; hunter: string };
  /** The sender's own plan, to check the opened route against. */
  planned: readonly number[] | null;
  /** The clues this browser heard, to check against the opened record. */
  heard: readonly TurnOutcome[] | null;
  /** Who a rematch or a return challenge is for. */
  rematchFor: string | null;
  onChange: () => void;
}

function headline(role: Role, info: ChaseInfo, names: Props['names']): string {
  const n = info.turn;
  if (role === 'hunter')
    return {
      caught: `You caught ${names.hider} on turn ${n}!`,
      escaped: `${cap(names.hider)} got away.`,
      gaveUp: `You gave up after turn ${n}.`,
      timedOut: `Time ran out after turn ${n}.`,
    }[info.status as 'caught']!;
  if (role === 'hider')
    return {
      caught: `${cap(names.hunter)} caught you on turn ${n}.`,
      escaped: `You got away from ${names.hunter}!`,
      gaveUp: `${cap(names.hunter)} gave up after turn ${n}.`,
      timedOut: `${cap(names.hunter)} ran out of time after turn ${n}.`,
    }[info.status as 'caught']!;
  return {
    caught: `Caught on turn ${n}.`,
    escaped: 'The hider got away.',
    gaveUp: `The hunter gave up after turn ${n}.`,
    timedOut: `The hunter ran out of time after turn ${n}.`,
  }[info.status as 'caught']!;
}

const sameClues = (heard: readonly TurnOutcome[], record: ChaseRecord) =>
  heard.every((o, t) => record.hits[t] === o.hit && (o.action !== 'scan' || record.results[t] === o.band));

/** The end of a chase: the opened route, replayed against the hunter's moves and checked three ways. */
export function Result({ id, info, role, names, planned, heard, rematchFor, onChange }: Props) {
  const [opened, setOpened] = useState<{ record: ChaseRecord; moves: Move[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [audit, setAudit] = useState<Verdict | null>(null);
  const [startedAt] = useState(() => performance.now());
  const seconds = useSeconds(opened || error ? null : startedAt);

  useEffect(() => {
    let live = true;
    setError(null);
    Promise.all([openRecord(id), readMoves(id, 0, info.turn)])
      .then(([record, moves]) => live && setOpened({ record, moves }))
      .catch((e: unknown) => live && setError(firstLine(e)));
    return () => {
      live = false;
    };
  }, [id, info.turn, attempt]);

  if (!opened)
    return (
      <section className={panel}>
        <div className={clueClass} role="status" aria-live="polite">
          <span className={clueWaiting}>{error ? 'The route did not open' : 'Opening the sealed route…'}</span>
          <span className={clueLine}>
            {error ?? 'Zama’s decryption network opens it, with a proof anyone can check.'} {!error && <span className={elapsed}>{seconds} s</span>}
          </span>
          {!error && <div className={shimmer} />}
        </div>
        {error && (
          <button type="button" className={button()} onClick={() => setAttempt(attempt + 1)}>
            Try again
          </button>
        )}
      </section>
    );

  const { record, moves } = opened;
  const results = replay(record.route, moves);
  const caught = info.status === 'caught';
  const closest = results.reduce<(typeof results)[number] | null>(
    (best, r) => (!best || manhattan(r.target, r.dest) < manhattan(best.target, best.dest) ? r : best),
    null
  );
  const consistent = recordConsistent(record, moves);
  const onchain: Verdict | null =
    audit ?? (info.verdict === 'none' ? null : info.verdict === 'consistent' ? { state: 'consistent', tx: '' } : { state: 'inconsistent', tx: '', word: 0 });
  const runAudit = () => {
    setAudit({ state: 'checking' });
    void auditChase(id, record).then((v) => {
      setAudit(v);
      onChange();
    });
  };
  const winner = (role === 'hunter') === caught && role !== 'viewer';

  return (
    <section className={panel}>
      <div className={clueClass}>
        <div className={clueWord(winner ? 'found' : undefined, SMALL)}>{headline(role, info, names)}</div>
        {!caught && closest && (
          <div className={clueLine}>
            Closest call: turn {closest.turn}, {manhattan(closest.target, closest.dest)} square{manhattan(closest.target, closest.dest) === 1 ? '' : 's'} apart.
          </div>
        )}
      </div>
      <Replay role={role} names={names} route={record.route} results={results} caught={caught} />
      <Checks>
        <Check tone={consistent ? 'ok' : 'bad'}>
          {consistent
            ? 'This browser replayed the opened route: every answer the contract gave follows the rules.'
            : 'This browser replayed the opened route and an answer does not follow the rules.'}
        </Check>
        {heard && heard.length > 0 && (
          <Check tone={sameClues(heard, record) ? 'ok' : 'bad'}>
            {sameClues(heard, record) ? 'Every clue you heard matches the sealed route.' : 'A clue you heard does not match the sealed route.'}
          </Check>
        )}
        {planned && (
          <Check tone={planned.every((c, k) => record.route[k] === c) ? 'ok' : 'bad'}>
            {planned.every((c, k) => record.route[k] === c) ? 'The opened route is the one you planned.' : 'The opened route is not the one you planned.'}
          </Check>
        )}
        <Check tone={verdictTone(onchain)}>
          {!onchain
            ? 'Not yet checked on Ethereum.'
            : onchain.state === 'checking'
              ? 'The contract is replaying the record on Ethereum…'
              : onchain.state === 'consistent'
                ? 'Checked on Ethereum: the contract verified the decryption proof and replayed every turn.'
                : onchain.state === 'inconsistent'
                  ? 'Checked on Ethereum: the record does not follow the rules.'
                  : `The check did not go through: ${onchain.state === 'failed' ? firstLine(onchain.error) : ''}`}
        </Check>
      </Checks>
      {(!onchain || onchain.state === 'failed') && (
        <button type="button" className={button('quiet')} onClick={runAudit}>
          Check it on Ethereum
        </button>
      )}
      {role === 'hunter' && (
        <a className={cn(button(), 'text-center no-underline')} href={`/getaway?for=${encodeURIComponent(names.hider)}`}>
          Now you hide: plan one for {names.hider}
        </a>
      )}
      {role === 'hider' && (
        <a className={cn(button(), 'text-center no-underline')} href={`/getaway${rematchFor ? `?for=${encodeURIComponent(rematchFor)}` : ''}`}>
          Rematch: plan another getaway
        </a>
      )}
      {role === 'viewer' && (
        <a className={cn(button(), 'text-center no-underline')} href="/getaway">
          Plan your own getaway
        </a>
      )}
      <a className={cn(link(), 'self-center')} href={addressUrl(SEPOLIA.getaway)} target="_blank" rel="noreferrer">
        Every move is on Etherscan
      </a>
      {role !== 'viewer' && <Questions role={role} report={{ chase: idText(id), status: info.status, turns: info.turn, consistent }} />}
    </section>
  );
}
