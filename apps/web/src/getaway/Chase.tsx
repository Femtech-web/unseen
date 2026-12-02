import { RULES, manhattan, type Cell } from '@blackops/rules';
import { computeAddress } from 'ethers';
import { useEffect, useState, type ReactNode } from 'react';
import { Board } from '../components/Board';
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
import { cn } from '../ui/cn';
import { app, button, hint, lede, link, panel, stack, title } from '../ui/styles';
import { bandOf, cellName } from '../words';
import { Hunt } from './Hunt';
import { Check, Checks, Header, Headline, NetPips, RouteMarks, STRIP, ShareLink, TOOL, cap, firstLine, type Role } from './parts';
import { Result } from './Result';
import { STEPS, map, replay, type Move, type TurnResult } from './route';

const POLL_MS = 6_000;
/** How long a hunter's page waits for a seal it was told about before saying it never came. */
const NEVER_SEALED_MS = 10 * 60_000;
const MESSAGE = "I'm hiding somewhere in the city. You have 8 turns to catch me:";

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
  const tag = role === 'hider' ? 'Your getaway' : role === 'hunter' ? 'Your hunt' : 'Getaway';
  return (
    <main className={app}>
      <Header tag={tag} />
      {id === null ? (
        <Note title="This link is broken." line="Ask your friend to send it again." />
      ) : !info ? (
        <Note title={error ? 'Sepolia is not answering.' : 'Finding the chase…'} line={error ?? 'Reading it from Ethereum.'} busy={!error} />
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
  const names = {
    hider: role === 'hider' ? 'you' : seat?.name ?? 'the hider',
    hunter: role === 'hider' ? sent?.forName ?? 'your friend' : role === 'hunter' ? 'you' : 'the hunter',
  };

  if (isEnded(info.status))
    return (
      <Result
        id={id}
        info={info}
        role={role}
        names={names}
        planned={sent?.route ?? null}
        heard={role === 'hunter' ? savedHunt(id)?.outcomes ?? null : null}
        rematchFor={sent?.forName ?? null}
        onChange={refresh}
      />
    );
  if (info.status === 'closed')
    return (
      <Note
        title="This getaway was withdrawn."
        line={role === 'hider' ? 'Nobody started it, and your route was never opened.' : 'It was closed before anyone played, and its route stays sealed.'}
        action={<PlanLink role={role} sent={sent} />}
      />
    );
  if (role === 'hider') return <Watch id={id} info={info} sent={sent} refresh={refresh} />;

  const expired = info.status === 'sealed' && nowSeconds() >= info.sealedAt + JOIN_WINDOW;
  if (role === 'hunter' && seat) {
    if (seat.seatKey && info.status !== 'none' && !same(computeAddress(seat.seatKey), info.seat))
      return <Note title="This link does not match the chase." line="Part of it may have been cut off. Ask your friend to send it again." />;
    if (info.status === 'none')
      return Date.now() - openedAt > NEVER_SEALED_MS ? (
        <Note title="This route was never sealed." line={`Ask ${seat.name} to send it again.`} />
      ) : (
        <Note title={`${cap(seat.name)}'s route is being sealed…`} line="It takes about 15 seconds. This page carries on by itself." busy />
      );
    if (expired) return <Expired id={id} refresh={refresh} />;
    if (info.status === 'sealed' || same(info.hunter, me))
      return <Hunt id={id} info={info} name={seat.name} seatKey={seat.seatKey} saved={seat.outcomes} onEnded={refresh} />;
    return (
      <>
        <Note title="This chase has already started on another device." line="Only the device that took the first turn can play it. You can still follow it here." />
        <Spectate id={id} info={info} refresh={refresh} />
      </>
    );
  }

  if (info.status === 'none') return <Note title="No getaway with this link yet." line="If it was just sent, it appears within a minute." busy />;
  if (expired) return <Expired id={id} refresh={refresh} />;
  if (info.status === 'sealed') return <Note title="This getaway is waiting for its hunter." line="Only the person with the full link can start it." />;
  return <Spectate id={id} info={info} refresh={refresh} />;
}

function Note({ title: heading, line, busy = false, action }: { title: string; line: string; busy?: boolean; action?: ReactNode }) {
  return (
    <section className={stack}>
      <h1 className={title}>{heading}</h1>
      <p className={lede} role="status" aria-live="polite">
        {line}
      </p>
      {busy && <div className="h-1 overflow-hidden rounded-full bg-paper after:block after:h-full after:w-1/3 after:animate-pulse after:bg-ink-3 after:content-['']" />}
      {action ?? (
        <a className={cn(button('quiet'), 'text-center no-underline')} href="/getaway">
          Plan your own getaway
        </a>
      )}
    </section>
  );
}

function PlanLink({ role, sent }: { role: Role; sent: SentChase | null }) {
  const href = role === 'hider' && sent?.forName ? `/getaway?for=${encodeURIComponent(sent.forName)}` : '/getaway';
  return (
    <a className={cn(button(), 'text-center no-underline')} href={href}>
      {role === 'hider' ? 'Plan another getaway' : 'Plan your own getaway'}
    </a>
  );
}

/** A button that only acts on its second tap. */
function Confirm({ label, again, busy, onConfirm }: { label: string; again: string; busy: boolean; onConfirm: () => void }) {
  const [armed, setArmed] = useState(false);
  return (
    <button type="button" className={cn(link(), TOOL, 'self-center')} disabled={busy} onClick={() => (armed ? onConfirm() : setArmed(true))}>
      {busy ? 'Sending…' : armed ? again : label}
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
    <section className={stack}>
      <h1 className={title}>This getaway expired.</h1>
      <p className={lede}>Nobody started it within a week. Its route stays sealed for good.</p>
      {error && <p className={hint(true)}>{error}</p>}
      <Confirm label="Close it" again="Tap again to close it" busy={busy} onConfirm={() => run(() => closeChase(id))} />
      <a className={cn(button('quiet'), 'text-center no-underline')} href="/getaway">
        Plan your own getaway
      </a>
    </section>
  );
}

/** Anyone can record a capture, a played-out chase, or a hunter who went quiet for TURN_WINDOW. */
function Finishable({ id, info, caught, refresh }: { id: bigint; info: ChaseInfo; caught: boolean | null; refresh: () => void }) {
  const { busy, error, run } = useAct(refresh);
  const timedOut = nowSeconds() >= info.lastTurnAt + TURN_WINDOW;
  if (!caught && info.turn < STEPS && !timedOut) return null;
  const what = caught ? 'The hunter caught the hider.' : info.turn >= STEPS ? 'All 8 turns are played.' : 'The hunter has not played for a day.';
  return (
    <div className="flex flex-col gap-2 rounded-card bg-paper p-4 text-[15px] leading-[1.45]">
      <span>{what} Anyone can record the result, which opens the sealed route.</span>
      {error && <span className={hint(true)}>{error}</span>}
      <button type="button" className={button()} disabled={busy} onClick={() => run(() => endChase(id, info))}>
        {busy ? 'Recording…' : 'Record the result'}
      </button>
    </div>
  );
}

function lastLine(results: readonly TurnResult[], them: string): string {
  const r = results.at(-1)!;
  if (r.hit) return r.action === 'scan' ? `Turn ${r.turn}: ${them} stepped right onto you.` : `Turn ${r.turn}: ${them} netted you.`;
  const away = manhattan(r.target, r.dest);
  const squares = `${away} square${away === 1 ? '' : 's'} away`;
  return r.action === 'scan'
    ? `Turn ${r.turn}: ${them} heard ${bandOf(r.band!).word}, ${squares}.`
    : `Turn ${r.turn}: ${them} threw a net and missed by ${away} square${away === 1 ? '' : 's'}.`;
}

/**
 * The sender's view while the chase is open: the friend's public moves over the plan this browser kept. The
 * clues shown are computed here from that plan, which the sender knows anyway; nothing secret is read.
 */
function Watch({ id, info, sent, refresh }: { id: bigint; info: ChaseInfo; sent: SentChase | null; refresh: () => void }) {
  const moves = useMoves(id, info.turn);
  const { busy, error, run } = useAct(refresh);
  const them = sent?.forName ?? 'your friend';
  const Them = cap(them);
  const route = sent?.route ?? null;
  const results = route && moves.length === info.turn ? replay(route, moves) : [];
  const caught = route ? (results.at(-1)?.hit ?? false) : null;
  const now: Cell | null = route ? route[Math.min(info.turn, STEPS - 1)]! : null;

  const [word, line] =
    info.status === 'none'
      ? sent && Date.now() - sent.at > NEVER_SEALED_MS
        ? ['Never sealed', 'The seal transaction did not land. Plan it again and send the new link.']
        : ['Sealing your route…', 'Your link already works: it waits for the seal.']
      : info.status === 'sealed'
        ? [`Waiting for ${them}`, 'They have a week to start. Your route stays sealed until they play.']
        : caught
          ? ['Caught!', lastLine(results, them)]
          : [`${Them}'s turn ${Math.min(info.turn + 1, STEPS)} of ${STEPS}`, results.length ? lastLine(results, them) : 'Their first move is on its way.'];

  return (
    <section className={panel}>
      <Headline word={word} line={line} />
      {route && (
        <div className="relative">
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
            label="Your getaway"
            onActivate={() => undefined}
            onMode={() => undefined}
          />
          <RouteMarks route={route} start={false} />
        </div>
      )}
      {info.status === 'active' && (
        <div className={STRIP}>
          <span>{route ? `Numbers: your plan. Yellow: where you are now. Black dot: ${them}.` : 'Your plan is not stored in this browser.'}</span>
          <NetPips left={RULES.nets - moves.filter((m) => m.action === 'catch').length} />
        </div>
      )}
      {info.status === 'sealed' && sent && <ShareLink link={linkFor(id, sent.seatKey, sent.name)} message={MESSAGE} />}
      {info.status === 'active' && <Finishable id={id} info={info} caught={caught} refresh={refresh} />}
      <Checks>
        <Check tone={info.status === 'none' ? 'busy' : 'ok'}>
          {info.status === 'none' ? 'Waiting for the seal to land on Ethereum.' : 'Sealed on Ethereum. Nobody else can read your route, not even us.'}
        </Check>
        {info.status === 'active' && <Check tone="ok">{Them}'s clues come from your sealed route. You don't need to be here.</Check>}
      </Checks>
      {error && <p className={hint(true)}>{error}</p>}
      {info.status === 'sealed' && (
        <Confirm label="Withdraw this getaway" again="Tap again: the link stops working" busy={busy} onConfirm={() => run(() => closeChase(id))} />
      )}
    </section>
  );
}

/** Anyone else's view of a live chase: the hunter's public moves. The clues are private, so none are shown. */
function Spectate({ id, info, refresh }: { id: bigint; info: ChaseInfo; refresh: () => void }) {
  const moves = useMoves(id, info.turn);
  return (
    <section className={panel}>
      <Headline word={`Turn ${Math.min(info.turn + 1, STEPS)} of ${STEPS}`} line="You can see where the hunter goes. Only they hear the clues." />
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
        label="The chase"
        onActivate={() => undefined}
        onMode={() => undefined}
      />
      {moves.length > 0 && (
        <ol className="m-0 flex list-none flex-col gap-1 p-0 text-[14px] text-ink-2">
          {moves.map((m, t) => (
            <li key={t}>
              Turn {t + 1}: {m.action === 'scan' ? `stepped to ${cellName(m.dest)} and listened` : `threw a net at ${cellName(m.dest)}`}
            </li>
          ))}
        </ol>
      )}
      <Finishable id={id} info={info} caught={null} refresh={refresh} />
    </section>
  );
}
