import { manhattan } from '@blackops/rules';
import { useEffect, useState } from 'react';
import { GiveFeedback } from '../components/Feedback';
import { useSeconds } from '../components/HuntHud';
import { CLOSE, WhoKnew } from '../components/Reveal';
import { SEPOLIA, addressUrl } from '../config';
import { auditChase, idText, openRecord, readMoves, type ChaseInfo, type ChaseRecord } from '../engine/live/getaway';
import type { TurnOutcome, Verdict } from '../engine/types';
import { t, useLocale, type MessageKey } from '../i18n';
import { isPlaytest } from '../playtest';
import { cn } from '../ui/cn';
import {
  button,
  clue as clueClass,
  clueLine,
  clueWaiting,
  clueWord,
  elapsed,
  link,
  narrow,
  panel,
  shimmer,
  split,
  splitLast,
  splitTop,
} from '../ui/styles';
import { Check, Checks, Questions, Replay, SMALL, firstLine, named, verdictTone, type Role } from './parts';
import { recordConsistent, replay, type Move } from './route';

interface Props {
  id: bigint;
  info: ChaseInfo;
  role: Role;
  /** The other player's name (unused by a viewer). */
  other: string;
  /** The sender's own plan, to check the opened route against. */
  planned: readonly number[] | null;
  /** The clues this browser heard, to check against the opened record. */
  heard: readonly TurnOutcome[] | null;
  /** The name a rematch or a return challenge is for, if one was given. */
  rematchFor: string | null;
  onChange: () => void;
}

type Ending = 'caught' | 'escaped' | 'gaveUp' | 'timedOut';

const KNEW: Record<Role, readonly MessageKey[]> = {
  hunter: ['knew.getaway.hunter.hider', 'knew.getaway.hunter.you', 'knew.getaway.hunter.contract', 'knew.getaway.hunter.public', 'knew.getaway.now'],
  hider: ['knew.getaway.hider.you', 'knew.getaway.hider.hunter', 'knew.getaway.hider.contract', 'knew.getaway.hider.public', 'knew.getaway.now'],
  viewer: [
    'knew.getaway.viewer.hider',
    'knew.getaway.viewer.hunter',
    'knew.getaway.viewer.contract',
    'knew.getaway.viewer.public',
    'knew.getaway.now',
  ],
};

/** Passes the chase's public page on: no seat key, so whoever opens it can only watch the replay. */
function ShareResult({ id }: { id: bigint }) {
  const [copied, setCopied] = useState(false);
  const url = `${location.origin}/getaway/${idText(id)}`;
  const text = t('getaway.result.shareText');
  const share = () =>
    typeof navigator.share === 'function'
      ? navigator.share({ text, url }).catch(() => undefined)
      : navigator.clipboard
          .writeText(`${text} ${url}`)
          .then(() => setCopied(true))
          .catch(() => undefined);
  return (
    <button type="button" className={button('quiet')} onClick={share}>
      {t(copied ? 'getaway.result.copied' : 'getaway.result.share')}
    </button>
  );
}

const sameClues = (heard: readonly TurnOutcome[], record: ChaseRecord) =>
  heard.every((o, t) => record.hits[t] === o.hit && (o.action !== 'scan' || record.results[t] === o.band));

/** The end of a chase: the opened route, replayed against the hunter's moves and checked three ways. */
export function Result({ id, info, role, other, planned, heard, rematchFor, onChange }: Props) {
  useLocale();
  const [opened, setOpened] = useState<{ record: ChaseRecord; moves: Move[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [audit, setAudit] = useState<Verdict | null>(null);
  const [startedAt] = useState(() => performance.now());
  const [playtest] = useState(isPlaytest);
  const seconds = useSeconds(opened || error ? null : startedAt);

  useEffect(() => {
    let live = true;
    setError(null);
    Promise.all([openRecord(id), readMoves(id, 0, info.turn)])
      // A copy kept in this browser that no longer replays cleanly is damaged: open the record from the network again.
      .then(async ([record, moves]) => ({ record: record.kept && !recordConsistent(record, moves) ? await openRecord(id, false) : record, moves }))
      .then((loaded) => live && setOpened(loaded))
      .catch((e: unknown) => live && setError(firstLine(e)));
    return () => {
      live = false;
    };
  }, [id, info.turn, attempt]);

  const runAudit = (record: ChaseRecord) => {
    setAudit({ state: 'checking' });
    void auditChase(id, record).then((v) => {
      setAudit(v);
      onChange();
    });
  };
  // The hunter's browser recorded the ending, so it also asks the contract to check it: nobody has to press a button.
  useEffect(() => {
    if (opened && role === 'hunter' && info.verdict === 'none' && !audit) runAudit(opened.record);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened]);

  if (!opened)
    return (
      <section className={cn(panel, narrow)}>
        <div className={clueClass} role="status" aria-live="polite">
          <span className={clueWaiting}>{t(error ? 'getaway.result.openFailed' : 'getaway.result.opening')}</span>
          <span className={clueLine}>
            {error ?? t('getaway.result.openingLine')} {!error && <span className={elapsed}>{t('common.seconds', { count: seconds })}</span>}
          </span>
          {!error && <div className={shimmer} />}
        </div>
        {error && (
          <button type="button" className={button()} onClick={() => setAttempt(attempt + 1)}>
            {t('common.tryAgain')}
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
  const fromChain: Verdict | null =
    info.verdict === 'none' ? null : info.verdict === 'consistent' ? { state: 'consistent', tx: '' } : { state: 'inconsistent', tx: '', word: 0 };
  // Our own verdict carries its transaction; otherwise the chain's wins over a failed or pending attempt of ours
  // (another browser may have audited first, which makes our attempt revert).
  const onchain: Verdict | null = audit?.state === 'consistent' || audit?.state === 'inconsistent' ? audit : fromChain ?? audit;
  const winner = (role === 'hunter') === caught && role !== 'viewer';

  return (
    <section className={split}>
      <div className={splitTop}>
        <div className={clueClass}>
          <div className={clueWord(winner ? 'found' : undefined, SMALL)}>
            {t(`getaway.result.${role}.${info.status as Ending}`, { ...named(other), turn: info.turn })}
          </div>
          {!caught && closest && manhattan(closest.target, closest.dest) <= CLOSE && (
            <div className={clueLine}>{t('getaway.result.closest', { turn: closest.turn, count: manhattan(closest.target, closest.dest) })}</div>
          )}
        </div>
      </div>
      <Replay role={role} other={other} route={record.route} results={results} caught={caught} />
      <div className={splitLast}>
        <Checks>
          <Check tone={consistent ? 'ok' : 'bad'}>{t(consistent ? 'getaway.result.consistent' : 'getaway.result.inconsistent')}</Check>
          {heard && heard.length > 0 && (
            <Check tone={sameClues(heard, record) ? 'ok' : 'bad'}>
              {t(sameClues(heard, record) ? 'getaway.result.heard' : 'getaway.result.heardMismatch')}
            </Check>
          )}
          {planned && (
            <Check tone={planned.every((c, k) => record.route[k] === c) ? 'ok' : 'bad'}>
              {t(planned.every((c, k) => record.route[k] === c) ? 'getaway.result.planned' : 'getaway.result.notPlanned')}
            </Check>
          )}
          <Check tone={verdictTone(onchain)}>
            {!onchain
              ? t('getaway.result.unchecked')
              : onchain.state === 'checking'
              ? t('getaway.result.checking')
              : onchain.state === 'consistent'
              ? t('getaway.result.checked')
              : onchain.state === 'inconsistent'
              ? t('getaway.result.checkedBad')
              : t('getaway.result.checkFailed', { error: onchain.state === 'failed' ? firstLine(onchain.error) : '' })}
          </Check>
        </Checks>
        {(!onchain || onchain.state === 'failed') && (
          <button type="button" className={button('quiet')} onClick={() => runAudit(record)}>
            {t('getaway.result.check')}
          </button>
        )}
        {role === 'hunter' && (
          <a
            className={cn(button('yellow'), 'text-center no-underline')}
            href={`/getaway${rematchFor ? `?for=${encodeURIComponent(rematchFor)}` : ''}`}
          >
            {t('getaway.result.swap', { name: other })}
          </a>
        )}
        {role === 'hider' && (
          <a
            className={cn(button('yellow'), 'text-center no-underline')}
            href={`/getaway${rematchFor ? `?for=${encodeURIComponent(rematchFor)}` : ''}`}
          >
            {t('getaway.result.rematch')}
          </a>
        )}
        {role === 'viewer' && (
          <a className={cn(button('yellow'), 'text-center no-underline')} href="/getaway">
            {t('getaway.planOwn')}
          </a>
        )}
        {role !== 'viewer' && <ShareResult id={id} />}
        <WhoKnew lines={KNEW[role]} vars={named(other)} />
        <a className={cn(link(), 'self-center')} href={addressUrl(SEPOLIA.getaway)} target="_blank" rel="noreferrer">
          {t('getaway.result.etherscan')}
        </a>
        {playtest ? (
          role !== 'viewer' && <Questions role={role} report={{ chase: idText(id), status: info.status, turns: info.turn, consistent }} />
        ) : (
          <GiveFeedback about={`Getaway · ${role} · ${info.status} after ${info.turn} turns`} />
        )}
      </div>
    </section>
  );
}
