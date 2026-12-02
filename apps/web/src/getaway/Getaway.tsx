import { type Cell, type Mask } from '@blackops/rules';
import { Wallet, type TransactionReceipt } from 'ethers';
import { useEffect, useRef, useState } from 'react';
import { Board } from '../components/Board';
import { useSeconds } from '../components/HuntHud';
import { docUrl } from '../config';
import { Sender } from '../engine/live/chain';
import { relayer } from '../engine/live/fhe';
import {
  chaseIdOf,
  encryptRoute,
  idText,
  legalOf,
  linkFor,
  readChase,
  rememberSent,
  sealedChase,
  sealRoute,
  senderReady,
  sentChases,
  type ChaseInfo,
  type SealedInput,
  type SentChase,
} from '../engine/live/getaway';
import { NeedsGas, guestWallet } from '../engine/live/wallet';
import { cn } from '../ui/cn';
import { app, button, clue as clueClass, clueLine, clueWord, elapsed, field, fine, hint, input, lede, link as linkClass, panel, stack, title } from '../ui/styles';
import { Check, Checks, Header, Headline, LIST, RouteMarks, SMALL, STRIP, ShareLink, TOOL, TxLink, firstLine, loadName, saveName } from './parts';
import { HIDEOUTS, STEPS, map, nextSquares } from './route';

interface Draft {
  readonly id: bigint;
  readonly seatKey: string;
  readonly route: readonly Cell[];
  readonly name: string;
  readonly forName: string | null;
  readonly sealTx: string;
  readonly receipt: Promise<TransactionReceipt>;
  readonly sender: Sender;
}

type Screen = { kind: 'home' } | { kind: 'plan'; forName: string | null } | { kind: 'share'; draft: Draft };

const MESSAGE = "I'm hiding somewhere in the city. You have 8 turns to catch me:";

function initial(): Screen {
  const forName = new URLSearchParams(location.search).get('for')?.trim().slice(0, 24) || null;
  return forName ? { kind: 'plan', forName } : { kind: 'home' };
}

export function Getaway() {
  const [screen, setScreen] = useState<Screen>(initial);
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [screen.kind]);
  return (
    <main className={app}>
      <Header tag="Challenge a friend" />
      {screen.kind === 'home' && <Home onPlan={() => setScreen({ kind: 'plan', forName: null })} />}
      {screen.kind === 'plan' && <Plan forName={screen.forName} onSent={(draft) => setScreen({ kind: 'share', draft })} />}
      {screen.kind === 'share' && <Share draft={screen.draft} onAnother={() => setScreen({ kind: 'plan', forName: screen.draft.forName })} />}
    </main>
  );
}

function statusLine(sent: SentChase, info: ChaseInfo | null): string {
  const them = sent.forName ?? 'your friend';
  if (!info) return '…';
  switch (info.status) {
    case 'none':
      return Date.now() - sent.at > 10 * 60_000 ? 'Never sealed' : 'Sealing…';
    case 'sealed':
      return `Waiting for ${them} to start`;
    case 'active':
      return `${them[0]!.toUpperCase()}${them.slice(1)} is on turn ${Math.min(info.turn + 1, STEPS)} of ${STEPS}`;
    case 'caught':
      return `Caught on turn ${info.turn}`;
    case 'escaped':
      return 'You got away';
    case 'gaveUp':
      return `They gave up after turn ${info.turn}`;
    case 'timedOut':
      return 'They ran out of time';
    case 'closed':
      return 'Withdrawn';
  }
}

function Home({ onPlan }: { onPlan: () => void }) {
  const [sent] = useState(sentChases);
  const [infos, setInfos] = useState<Record<string, ChaseInfo>>({});
  useEffect(() => {
    for (const s of sent.slice(0, 8)) {
      readChase(BigInt(`0x${s.id}`))
        .then((info) => setInfos((all) => ({ ...all, [s.id]: info })))
        .catch(() => undefined);
    }
  }, [sent]);

  return (
    <section className={stack}>
      <h1 className={title}>Hide from a friend.</h1>
      <p className={lede}>Plan an escape through the city, eight moves ahead, and send a link. Your friend gets eight turns to catch you, with only hot and cold to go on.</p>
      <ol className={cn(LIST, 'list-decimal')}>
        <li>Pick a hideout, then where you'll be on each turn.</li>
        <li>Your route is sealed on Ethereum. Send the link, then close the app if you like.</li>
        <li>Your friend hunts you. Watch the chase as it happens.</li>
      </ol>
      <button type="button" className={button('yellow')} onClick={onPlan}>
        Plan a getaway
      </button>
      {sent.length > 0 && (
        <div className="flex flex-col gap-2">
          <strong className="text-[15px]">Your getaways</strong>
          {sent.slice(0, 8).map((s) => (
            <a
              key={s.id}
              href={`/getaway/${s.id}`}
              className="flex items-center justify-between gap-3 rounded-[14px] border border-line bg-bg p-3.5 text-[15px] text-ink no-underline"
            >
              <span className="flex flex-col gap-0.5">
                <b>{s.forName ? `For ${s.forName}` : 'For a friend'}</b>
                <span className="text-[13px] text-ink-2">{statusLine(s, infos[s.id] ?? null)}</span>
              </span>
              <span className="text-ink-3" aria-hidden="true">
                ›
              </span>
            </a>
          ))}
        </div>
      )}
      <p className={fine}>
        Your route is encrypted in this browser and sealed on Ethereum. The contract answers your friend's clues from it, and nobody else can read it until
        the chase ends, not even us. You know your own route, of course.
        <br />
        Live on the Sepolia test network, with a free guest pass. ·{' '}
        <a href={docUrl('docs/getaway-design.md')} target="_blank" rel="noreferrer">
          how it works
        </a>
      </p>
    </section>
  );
}

type Sealing = { stage: 'idle' } | { stage: 'encrypting' | 'sending'; since: number } | { stage: 'failed'; error: string; address?: string };

function Plan({ forName, onSent }: { forName: string | null; onSent: (draft: Draft) => void }) {
  const [route, setRoute] = useState<Cell[]>([]);
  const [name, setName] = useState(loadName);
  const [sealing, setSealing] = useState<Sealing>({ stage: 'idle' });
  /** Encryption starts once all 8 squares are placed and is redone if the plan changes: sealing then takes a second. */
  const prepared = useRef<{ key: string; input: Promise<SealedInput> } | null>(null);
  const sender = useRef<Promise<Sender> | null>(null);
  const head = route.at(-1);
  const legal: Mask = head === undefined ? HIDEOUTS : nextSquares(head);
  const done = route.length === STEPS;
  const seconds = useSeconds(sealing.stage === 'encrypting' || sealing.stage === 'sending' ? sealing.since : null);

  useEffect(() => {
    void relayer().catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!done) return;
    const key = route.join('.');
    if (prepared.current?.key !== key) {
      const encrypted = encryptRoute(route, guestWallet().address);
      encrypted.catch(() => undefined);
      prepared.current = { key, input: encrypted };
    }
    if (!sender.current) {
      sender.current = senderReady();
      sender.current.catch(() => {
        sender.current = null;
      });
    }
  }, [done, route]);

  const tap = (c: Cell) => {
    if (!done && sealing.stage === 'idle') setRoute([...route, c]);
  };

  const fail = (error: unknown) => {
    prepared.current = null;
    setSealing(error instanceof NeedsGas ? { stage: 'failed', error: error.reason, address: error.address } : { stage: 'failed', error: firstLine(error) });
  };

  const seal = async () => {
    const hider = name.trim();
    saveName(hider);
    setSealing({ stage: 'encrypting', since: performance.now() });
    try {
      const key = route.join('.');
      if (prepared.current?.key !== key) prepared.current = { key, input: encryptRoute(route, guestWallet().address) };
      sender.current ??= senderReady();
      const [ready, encrypted] = await Promise.all([sender.current, prepared.current.input]);
      setSealing({ stage: 'sending', since: performance.now() });
      const seat = Wallet.createRandom();
      const id = chaseIdOf(ready.address, seat.address);
      let sent = false;
      const receipt = sealRoute(ready, seat.address, encrypted, (hash) => {
        sent = true;
        rememberSent({ id: idText(id), seatKey: seat.privateKey, route, name: hider, forName, sealTx: hash, at: Date.now() });
        onSent({ id, seatKey: seat.privateKey, route, name: hider, forName, sealTx: hash, receipt, sender: ready });
      });
      receipt.catch((error: unknown) => {
        if (!sent) fail(error);
      });
    } catch (error) {
      fail(error);
    }
  };

  const prompt =
    route.length === 0
      ? 'Pick your hideout: tap one of the dotted squares.'
      : done
        ? 'Your getaway is planned.'
        : `Turn ${route.length + 1}: where will you be? Tap a dotted square, or your own square to wait there.`;
  const busy = sealing.stage === 'encrypting' || sealing.stage === 'sending';

  return (
    <section className={panel}>
      <div className={clueClass}>
        <div className={clueWord(undefined, SMALL)}>{forName ? `A getaway for ${forName}` : 'Plan your getaway'}</div>
        <div className={clueLine} aria-live="polite">
          {prompt}
        </div>
      </div>
      <div className="relative">
        <Board
          hunter={head ?? -1}
          legal={done ? 0n : legal}
          planned={null}
          mode="scan"
          possible={null}
          outcomes={[]}
          trail={route}
          courier={null}
          ring={null}
          interactive={!done}
          thinking={false}
          focusSignal={0}
          label="Plan your route"
          onActivate={tap}
          onMode={() => undefined}
        />
        <RouteMarks route={route} />
      </div>
      <div className={STRIP}>
        <span>
          <b className="text-ink tabular-nums">{route.length}</b> of {STEPS} planned
        </span>
        <span className="flex flex-none gap-3.5 whitespace-nowrap">
          <button type="button" className={cn(linkClass(), TOOL)} disabled={!route.length || busy} onClick={() => setRoute(route.slice(0, -1))}>
            Undo
          </button>
          <button type="button" className={cn(linkClass(), TOOL)} disabled={!route.length || busy} onClick={() => setRoute([])}>
            Start over
          </button>
        </span>
      </div>
      {!done && <p className={hint(false)}>Your friend starts in the bottom-left corner and moves up to 2 streets a turn. You move 1.</p>}
      {done && (
        <>
          <label className={field}>
            <span>Your name, so your friend knows who they're chasing</span>
            <input className={input} value={name} maxLength={24} placeholder="Your name" disabled={busy} onChange={(e) => setName(e.target.value)} />
          </label>
          <button type="button" className={button('yellow')} disabled={busy} onClick={seal}>
            {busy ? (sealing.stage === 'encrypting' ? 'Encrypting your route…' : 'Sealing it on Ethereum…') : 'Seal it and get the link'}
          </button>
          {busy && (
            <p className={hint(false)}>
              {sealing.stage === 'encrypting' ? 'Your route is encrypted here, in this browser.' : 'The link appears the moment it is sent.'}{' '}
              <span className={elapsed}>{seconds} s</span>
            </p>
          )}
          {sealing.stage === 'failed' && (
            <p className={hint(true)}>
              {sealing.error}
              {sealing.address && <span className="block font-mono text-[12px] break-all">{sealing.address}</span>}
            </p>
          )}
        </>
      )}
    </section>
  );
}

type Step = 'busy' | 'ok' | 'bad';

function Share({ draft: initialDraft, onAnother }: { draft: Draft; onAnother: () => void }) {
  const [draft, setDraft] = useState(initialDraft);
  const [sealed, setSealed] = useState<Step>('busy');
  const [checked, setChecked] = useState<Step | 'idle'>('idle');
  const [error, setError] = useState<string | null>(null);
  const link = linkFor(draft.id, draft.seatKey, draft.name);

  useEffect(() => {
    let live = true;
    setSealed('busy');
    setError(null);
    draft.receipt
      .then(async () => {
        if (!live) return;
        setSealed('ok');
        setChecked('busy');
        const { legal } = await legalOf(await sealedChase(draft.id));
        if (live) setChecked(legal ? 'ok' : 'bad');
      })
      .catch((e: unknown) => {
        if (!live) return;
        setSealed('bad');
        setError(firstLine(e));
      });
    return () => {
      live = false;
    };
  }, [draft]);

  return (
    <section className={panel}>
      <Headline word={`Send it to ${draft.forName ?? 'a friend'}`} line="They get 8 turns to catch you. You can watch every move." />
      <ShareLink link={link} message={MESSAGE} />
      <Checks>
        <Check tone="ok">
          Sent to Ethereum. <TxLink hash={draft.sealTx}>transaction</TxLink>
        </Check>
        <Check tone={sealed === 'ok' ? 'ok' : sealed === 'bad' ? 'bad' : 'busy'}>
          {sealed === 'bad' ? `The seal did not go through: ${error}` : 'Sealed on Ethereum. Nobody else can read your route, not even us.'}
        </Check>
        <Check tone={checked === 'idle' ? 'idle' : checked === 'ok' ? 'ok' : checked === 'bad' ? 'bad' : 'busy'}>
          {checked === 'bad' ? 'This route breaks the rules. Plan another one.' : 'Checked: your route follows the rules. The contract checked it without reading it.'}
        </Check>
      </Checks>
      {sealed === 'bad' && !error?.includes('reverted') && (
        <button type="button" className={button()} onClick={() => setDraft({ ...draft, receipt: draft.sender.confirm(draft.sealTx) })}>
          Check again
        </button>
      )}
      <p className={hint(false)}>You can close this page now: your friend's clues come from your sealed route, not from you.</p>
      <a className={cn(button('quiet'), 'text-center no-underline')} href={`/getaway/${idText(draft.id)}`}>
        Watch the chase
      </a>
      <button type="button" className={cn(linkClass(), 'self-center')} onClick={onAnother}>
        Plan another
      </button>
    </section>
  );
}
