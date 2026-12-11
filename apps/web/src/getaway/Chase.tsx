import { RULES, type Cell } from '@blackops/rules';
import { computeAddress } from 'ethers';
import { useEffect, useState, type ReactNode } from 'react';
import { Board } from '../components/Board';
import { Coach } from '../components/HuntHud';
import { TopBar } from '../components/TopBar';
import {
  JOIN_WINDOW,
  TURN_WINDOW,
  closeChase,
  endChase,
  isEnded,
  keepSeat,
  linkFor,
  parseId,
  readChase,
  readFragment,
  readMoves,
  savedHunt,
  sentChase,
  type ChaseInfo,
  type SentChase,
} from '../engine/live/getaway';
import { guestWallet } from '../engine/live/wallet';
import { sentences, t, useLocale, type MessageKey } from '../i18n';
import { cn } from '../ui/cn';
import { app, button, hint, lede, link, narrow, split, splitBoard, splitRest, splitTop, stack, title } from '../ui/styles';
import { dismissTip, useTipSeen } from '../ui/tips';
import { cellName } from '../words';
import { Hunt } from './Hunt';
import { Check, Checks, Headline, NetPips, RouteMarks, STRIP, ShareLink, TOOL, firstLine, friendName, named, turnLine, type Role } from './parts';
import { Result } from './Result';
import { STEPS, map, replay, type Move } from './route';

const POLL_MS = 6_000;
/** How long a hunter's page waits for a seal it was told about before saying it never came. */
const NEVER_SEALED_MS = 10 * 60_000;

const STAGE: Record<ChaseInfo['status'], number> = { none: 0, sealed: 1, active: 2, caught: 3, escaped: 3, gaveUp: 3, timedOut: 3, closed: 3 };
/** How far along a chase is. Reads race several nodes and a lagging one can answer first: never step back. */
const behind = (next: ChaseInfo, current: ChaseInfo | null) =>
  !!current &&
  (STAGE[next.status] < STAGE[current.status] ||
    (STAGE[next.status] === STAGE[current.status] && (next.turn < current.turn || (next.verdict === 'none' && current.verdict !== 'none'))));

const same = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
const nowSeconds = () => Math.floor(Date.now() / 1000);

/** The chase as the chain has it, re-read every few seconds until nothing more can change. */
function useChase(id: bigint | null) {
  const [info, setInfo] = useState<ChaseInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (id === null) return;
    let live = true;
    let timer = 0;
    const poll = async () => {
      try {
        const next = await readChase(id);
        if (!live) return;
        setInfo((current) => (behind(next, current) ? current : next));
        setError(null);
        if (next.status === 'closed' || (isEnded(next.status) && next.verdict !== 'none')) return;
      } catch (e) {
        if (live) setError(firstLine(e));
      }
      if (live) timer = window.setTimeout(poll, POLL_MS);
    };
    void poll();
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [id, tick]);
  return { info, error, refresh: () => setTick((t) => t + 1) };
}

/** The hunter's moves so far, re-read whenever the turn count moves. */
function useMoves(id: bigint, turns: number): Move[] {
  const [moves, setMoves] = useState<Move[]>([]);
  useEffect(() => {
    let live = true;
    if (turns > 0)
      readMoves(id, 0, turns)
        .then((m) => live && setMoves(m))
        .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [id, turns]);
  return moves;
}

interface Seat {
  readonly seatKey: string | null;
  readonly name: string;
  readonly outcomes: ReturnType<typeof keepSeat>['outcomes'];
}

/** Who this browser is in the chase: the sender (it kept the plan), the friend (it has the seat key), or anyone else. */
function whoAmI(id: bigint): { sent: SentChase | null; seat: Seat | null } {
  const sent = sentChase(id);
  if (sent) return { sent, seat: null };
  const fragment = readFragment(location.hash);
  if (!fragment.seatKey && !savedHunt(id)) return { sent: null, seat: null };
  return { sent: null, seat: keepSeat(id, fragment.seatKey, fragment.name) };
}

export function Chase({ idText }: { idText: string }) {
  useLocale();
  const id = parseId(idText.toLowerCase());
  const [{ sent, seat }] = useState(() => (id === null ? { sent: null, seat: null } : whoAmI(id)));
  const [openedAt] = useState(Date.now);
  const { info, error, refresh } = useChase(id);
  const me = guestWallet().address;

  // The seat key is kept in this browser; the address bar, history and screenshots need not show it.
  useEffect(() => {
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  }, []);

  const role: Role = sent || same(info?.hider, me) ? 'hider' : seat && (seat.seatKey || same(info?.hunter, me)) ? 'hunter' : 'viewer';
  return (
    <main className={app}>
      <TopBar
        badge={{ text: t(`getaway.badge.${role}`), live: true }}
        language
        help={info && (isEnded(info.status) || info.status === 'closed') ? 'result' : role === 'hunter' ? 'hunt' : 'watch'}
      />
      {id === null ? (
        <Note title={t('getaway.note.broken')} line={t('getaway.note.brokenLine')} />
      ) : !info ? (
        <Note
          title={t(error ? 'getaway.note.silent' : 'getaway.note.finding')}
          line={error ?? t('getaway.note.reading')}
          busy={!error}
        />
      ) : (
        <Body id={id} info={info} role={role} sent={sent} seat={seat} openedAt={openedAt} me={me} refresh={refresh} />
      )}
    </main>
  );
}

function Body({
  id,
  info,
  role,
  sent,
  seat,
  openedAt,
  me,
  refresh,
}: {
  id: bigint;
  info: ChaseInfo;
  role: Role;
  sent: SentChase | null;
  seat: Seat | null;
  openedAt: number;
  me: string;
  refresh: () => void;
}) {
  /** The other player's name, as this side knows it. */
  const other = role === 'hider' ? friendName(sent?.forName) : role === 'hunter' ? friendName(seat?.name) : '';

  if (isEnded(info.status))
    return (
      <Result
        id={id}
        info={info}
        role={role}
        other={other}
        planned={sent?.route ?? null}
        heard={role === 'hunter' ? savedHunt(id)?.outcomes ?? null : null}
        rematchFor={(role === 'hider' ? sent?.forName : role === 'hunter' ? seat?.name : null) || null}
        onChange={refresh}
      />
    );
  if (info.status === 'closed')
    return (
      <Note
        title={t('getaway.note.withdrawn')}
        line={t(role === 'hider' ? 'getaway.note.withdrawnHider' : 'getaway.note.withdrawnOther')}
        action={<PlanLink role={role} sent={sent} />}
      />
    );
  if (role === 'hider') return <Watch id={id} info={info} sent={sent} refresh={refresh} />;

  const expired = info.status === 'sealed' && nowSeconds() >= info.sealedAt + JOIN_WINDOW;
  if (role === 'hunter' && seat) {
    if (seat.seatKey && info.status !== 'none' && !same(computeAddress(seat.seatKey), info.seat))
      return <Note title={t('getaway.note.mismatch')} line={t('getaway.note.mismatchLine')} />;
    if (info.status === 'none')
      return Date.now() - openedAt > NEVER_SEALED_MS ? (
        <Note title={t('getaway.note.neverSealed')} line={t('getaway.note.neverSealedLine', named(other))} />
      ) : (
        <Note title={t('getaway.note.beingSealed', named(other))} line={t('getaway.note.beingSealedLine')} busy />
      );
    if (expired) return <Expired id={id} refresh={refresh} />;
    if (info.status === 'sealed' || same(info.hunter, me))
      return <Hunt id={id} info={info} name={seat.name} seatKey={seat.seatKey} saved={seat.outcomes} onEnded={refresh} />;
    return (
      <>
        <Note title={t('getaway.note.otherDevice')} line={t('getaway.note.otherDeviceLine')} />
        <Spectate id={id} info={info} refresh={refresh} />
      </>
    );
  }

  if (info.status === 'none') return <Note title={t('getaway.note.none')} line={t('getaway.note.noneLine')} busy />;
  if (expired) return <Expired id={id} refresh={refresh} />;
  if (info.status === 'sealed') return <Note title={t('getaway.note.waitingHunter')} line={t('getaway.note.waitingHunterLine')} />;
  return <Spectate id={id} info={info} refresh={refresh} />;
}

function Note({ title: heading, line, busy = false, action }: { title: string; line: string; busy?: boolean; action?: ReactNode }) {
  return (
    <section className={cn(stack, narrow)}>
      <h1 className={title}>{heading}</h1>
      <p className={lede} role="status" aria-live="polite">
        {line}
      </p>
      {busy && <div className="h-1 overflow-hidden rounded-full bg-paper after:block after:h-full after:w-1/3 after:animate-pulse after:bg-ink-3 after:content-['']" />}
      {action ?? (
        <a className={cn(button('quiet'), 'text-center no-underline')} href="/getaway">
          {t('getaway.planOwn')}
        </a>
      )}
    </section>
  );
}

function PlanLink({ role, sent }: { role: Role; sent: SentChase | null }) {
  const href = role === 'hider' && sent?.forName ? `/getaway?for=${encodeURIComponent(sent.forName)}` : '/getaway';
  return (
    <a className={cn(button(), 'text-center no-underline')} href={href}>
      {t(role === 'hider' ? 'getaway.planAnother' : 'getaway.planOwn')}
    </a>
  );
}

/** A button that only acts on its second tap. */
function Confirm({ label, again, busy, onConfirm }: { label: string; again: string; busy: boolean; onConfirm: () => void }) {
  const [armed, setArmed] = useState(false);
  return (
    <button type="button" className={cn(link(), TOOL, 'self-center')} disabled={busy} onClick={() => (armed ? onConfirm() : setArmed(true))}>
      {busy ? t('getaway.sending') : armed ? again : label}
    </button>
  );
}

function useAct(refresh: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = (act: () => Promise<string>) => {
    setBusy(true);
    setError(null);
    act()
      .then(refresh)
      .catch((e: unknown) => setError(firstLine(e)))
      .finally(() => setBusy(false));
  };
  return { busy, error, run };
}

function Expired({ id, refresh }: { id: bigint; refresh: () => void }) {
  const { busy, error, run } = useAct(refresh);
  return (
    <section className={cn(stack, narrow)}>
      <h1 className={title}>{t('getaway.expired.title')}</h1>
      <p className={lede}>{t('getaway.expired.line')}</p>
      {error && <p className={hint(true)}>{error}</p>}
      <Confirm label={t('getaway.expired.close')} again={t('getaway.expired.closeAgain')} busy={busy} onConfirm={() => run(() => closeChase(id))} />
      <a className={cn(button('quiet'), 'text-center no-underline')} href="/getaway">
        {t('getaway.planOwn')}
      </a>
    </section>
  );
}

/** Anyone can record a capture, a played-out chase, or a hunter who went quiet for TURN_WINDOW. */
function Finishable({ id, info, caught, refresh }: { id: bigint; info: ChaseInfo; caught: boolean | null; refresh: () => void }) {
  const { busy, error, run } = useAct(refresh);
  const timedOut = nowSeconds() >= info.lastTurnAt + TURN_WINDOW;
  if (!caught && info.turn < STEPS && !timedOut) return null;
  const what: MessageKey = caught ? 'getaway.finish.caught' : info.turn >= STEPS ? 'getaway.finish.played' : 'getaway.finish.quiet';
  return (
    <div className="flex flex-col gap-2 rounded-card bg-paper p-4 text-[15px] leading-[1.45]">
      <span>{sentences(t(what), t('getaway.finish.anyone'))}</span>
      {error && <span className={hint(true)}>{error}</span>}
      <button type="button" className={button()} disabled={busy} onClick={() => run(() => endChase(id, info))}>
        {t(busy ? 'getaway.finish.recording' : 'getaway.hunt.record')}
      </button>
    </div>
  );
}

/**
 * The sender's view while the chase is open: the friend's public moves over the plan this browser kept. The
 * clues shown are computed here from that plan, which the sender knows anyway; nothing secret is read.
 */
function Watch({ id, info, sent, refresh }: { id: bigint; info: ChaseInfo; sent: SentChase | null; refresh: () => void }) {
  const moves = useMoves(id, info.turn);
  const { busy, error, run } = useAct(refresh);
  const tip = !useTipSeen('watch');
  const them = named(friendName(sent?.forName));
  const route = sent?.route ?? null;
  const results = route && moves.length === info.turn ? replay(route, moves) : [];
  const caught = route ? (results.at(-1)?.hit ?? false) : null;
  const now: Cell | null = route ? route[Math.min(info.turn, STEPS - 1)]! : null;

  const last = results.at(-1);
  const [word, line] =
    info.status === 'none'
      ? sent && Date.now() - sent.at > NEVER_SEALED_MS
        ? [t('getaway.watch.neverSealed'), t('getaway.watch.neverSealedLine')]
        : [t('getaway.watch.sealing'), t('getaway.watch.sealingLine')]
      : info.status === 'sealed'
        ? [t('getaway.watch.waiting', them), t('getaway.watch.waitingLine')]
        : caught && last
          ? [t('getaway.hunt.caught'), turnLine('hider', them.name, last)]
          : [
              t('getaway.watch.turn', { ...them, turn: Math.min(info.turn + 1, STEPS), total: STEPS }),
              last ? turnLine('hider', them.name, last) : t('getaway.watch.firstMove'),
            ];

  return (
    <section className={split}>
      <div className={splitTop}>
        <Headline word={word} line={line} />
        {tip && route && info.status === 'active' && (
          <Coach
            text={t('getaway.watch.tip', them)}
            onSkip={() => dismissTip('watch')}
            skipLabel={t('common.gotIt')}
          />
        )}
      </div>
      {route && (
        <div className={splitBoard}>
          <Board
            hunter={info.turn ? info.hunterAt : map.hunterStart}
            legal={0n}
            planned={null}
            mode="scan"
            possible={null}
            outcomes={results}
            trail={route}
            courier={info.status === 'active' ? now : null}
            caught={caught ?? false}
            ring={null}
            interactive={false}
            thinking={false}
            focusSignal={0}
            label={t('getaway.watch.board')}
            onActivate={() => undefined}
            onMode={() => undefined}
          />
          <RouteMarks route={route} start={false} />
        </div>
      )}
      <div className={splitRest}>
        {info.status === 'active' && (
          <div className={STRIP}>
            <span>{route ? t('getaway.watch.legend', them) : t('getaway.watch.noPlan')}</span>
            <NetPips left={RULES.nets - moves.filter((m) => m.action === 'catch').length} />
          </div>
        )}
        {info.status === 'sealed' && sent && <ShareLink link={linkFor(id, sent.seatKey, sent.name)} message={t('getaway.message')} />}
        {info.status === 'active' && <Finishable id={id} info={info} caught={caught} refresh={refresh} />}
        <Checks>
          <Check tone={info.status === 'none' ? 'busy' : 'ok'}>
            {t(info.status === 'none' ? 'getaway.watch.sealWait' : 'getaway.share.sealed')}
          </Check>
          {info.status === 'active' && <Check tone="ok">{t('getaway.watch.fromRoute', them)}</Check>}
        </Checks>
        {error && <p className={hint(true)}>{error}</p>}
        {info.status === 'sealed' && (
          <Confirm label={t('getaway.watch.withdraw')} again={t('getaway.watch.withdrawAgain')} busy={busy} onConfirm={() => run(() => closeChase(id))} />
        )}
      </div>
    </section>
  );
}

/** Anyone else's view of a live chase: the hunter's public moves. The clues are private, so none are shown. */
function Spectate({ id, info, refresh }: { id: bigint; info: ChaseInfo; refresh: () => void }) {
  const moves = useMoves(id, info.turn);
  return (
    <section className={split}>
      <div className={splitTop}>
        <Headline word={t('getaway.turnOf', { turn: Math.min(info.turn + 1, STEPS), total: STEPS })} line={t('getaway.spectate.line')} />
      </div>
      <div className={splitBoard}>
        <Board
          hunter={info.turn ? info.hunterAt : map.hunterStart}
          legal={0n}
          planned={null}
          mode="scan"
          possible={null}
          outcomes={[]}
          trail={null}
          courier={null}
          ring={null}
          interactive={false}
          thinking={false}
          focusSignal={0}
          label={t('getaway.board.chase')}
          onActivate={() => undefined}
          onMode={() => undefined}
        />
      </div>
      <div className={splitRest}>
        {moves.length > 0 && (
          <ol className="m-0 flex list-none flex-col gap-1 p-0 text-[14px] text-ink-2">
            {moves.map((m, k) => (
              <li key={k}>{t(m.action === 'scan' ? 'getaway.spectate.scan' : 'getaway.spectate.net', { turn: k + 1, cell: cellName(m.dest) })}</li>
            ))}
          </ol>
        )}
        <Finishable id={id} info={info} caught={null} refresh={refresh} />
      </div>
    </section>
  );
}
