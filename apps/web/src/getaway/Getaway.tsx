import { type Cell, type Mask } from '@blackops/rules';
import { Wallet, type TransactionReceipt } from 'ethers';
import { useEffect, useRef, useState } from 'react';
import { Board } from '../components/Board';
import { Coach, useSeconds } from '../components/HuntHud';
import { TopBar } from '../components/TopBar';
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
import { rich, t, useLocale, type MessageKey } from '../i18n';
import { cn } from '../ui/cn';
import {
  app,
  button,
  clue as clueClass,
  clueLine,
  clueWord,
  elapsed,
  field,
  fine,
  hint,
  input,
  lede,
  link as linkClass,
  narrow,
  panel,
  split,
  splitBoard,
  splitRest,
  splitTop,
  stack,
  title,
} from '../ui/styles';
import { dismissTip, showTip, useTipSeen } from '../ui/tips';
import { Check, Checks, Headline, LIST, RouteMarks, SMALL, STRIP, ShareLink, TOOL, TxLink, firstLine, friendName, loadName, named, saveName } from './parts';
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

/** `?for=Name` plans a getaway for someone; `?plan` (from Help) opens the planner. */
function initial(): Screen {
  const params = new URLSearchParams(location.search);
  const forName = params.get('for')?.trim().slice(0, 24) || null;
  return forName || params.has('plan') ? { kind: 'plan', forName } : { kind: 'home' };
}

export function Getaway() {
  useLocale();
  const [screen, setScreen] = useState<Screen>(initial);
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [screen.kind]);
  return (
    <main className={app}>
      <TopBar
        badge={{ text: t('getaway.badge.challenge'), live: true }}
        language
        help={screen.kind === 'home' ? 'home' : 'plan'}
        onReplayPlan={() => {
          showTip('plan');
          if (screen.kind !== 'plan') setScreen({ kind: 'plan', forName: null });
        }}
      />
      {screen.kind === 'home' && <Home onPlan={() => setScreen({ kind: 'plan', forName: null })} />}
      {screen.kind === 'plan' && <Plan forName={screen.forName} onSent={(draft) => setScreen({ kind: 'share', draft })} />}
      {screen.kind === 'share' && <Share draft={screen.draft} onAnother={() => setScreen({ kind: 'plan', forName: screen.draft.forName })} />}
    </main>
  );
}

function statusLine(sent: SentChase, info: ChaseInfo | null): string {
  const them = named(friendName(sent.forName));
  if (!info) return '…';
  switch (info.status) {
    case 'none':
      return t(Date.now() - sent.at > 10 * 60_000 ? 'getaway.status.neverSealed' : 'getaway.status.sealing');
    case 'sealed':
      return t('getaway.status.waiting', them);
    case 'active':
      return t('getaway.status.turn', { ...them, turn: Math.min(info.turn + 1, STEPS), total: STEPS });
    case 'closed':
      return t('getaway.status.closed');
    default:
      return t(`getaway.status.${info.status}`, { turn: info.turn });
  }
}

function Home({ onPlan }: { onPlan: () => void }) {
  useLocale();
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
    <section className={cn(stack, narrow)}>
      <h1 className={title}>{t('getaway.home.title')}</h1>
      <p className={lede}>{t('getaway.home.lede')}</p>
      <ol className={cn(LIST, 'list-decimal')}>
        <li>{t('getaway.home.step1')}</li>
        <li>{t('getaway.home.step2')}</li>
        <li>{t('getaway.home.step3')}</li>
      </ol>
      <button type="button" className={button('yellow')} onClick={onPlan}>
        {t('getaway.home.plan')}
      </button>
      {sent.length > 0 && (
        <div className="flex flex-col gap-2">
          <strong className="text-[15px]">{t('getaway.home.yours')}</strong>
          {sent.slice(0, 8).map((s) => (
            <a
              key={s.id}
              href={`/getaway/${s.id}`}
              className="flex items-center justify-between gap-3 rounded-[14px] border border-line bg-bg p-3.5 text-[15px] text-ink no-underline"
            >
              <span className="flex flex-col gap-0.5">
                <b>{s.forName ? t('getaway.home.for', { name: s.forName }) : t('getaway.home.forFriend')}</b>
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
        {t('getaway.home.fine')}
        <br />
        {t('getaway.home.pass')} ·{' '}
        <a href={docUrl('docs/getaway-design.md')} target="_blank" rel="noreferrer">
          {t('getaway.home.how')}
        </a>
      </p>
    </section>
  );
}

type Sealing = { stage: 'idle' } | { stage: 'encrypting' | 'sending'; since: number } | { stage: 'failed'; error: string; address?: string };

function Plan({ forName, onSent }: { forName: string | null; onSent: (draft: Draft) => void }) {
  useLocale();
  const [route, setRoute] = useState<Cell[]>([]);
  const [name, setName] = useState(loadName);
  const [sealing, setSealing] = useState<Sealing>({ stage: 'idle' });
  const touring = !useTipSeen('plan');
  /** Encryption starts once all 8 squares are placed and is redone if the plan changes: sealing then takes a second. */
  const prepared = useRef<{ key: string; input: Promise<SealedInput> } | null>(null);
  const sender = useRef<Promise<Sender> | null>(null);
  const head = route.at(-1);
  const legal: Mask = head === undefined ? HIDEOUTS : nextSquares(head);
  const done = route.length === STEPS;
  const seconds = useSeconds(sealing.stage === 'encrypting' || sealing.stage === 'sending' ? sealing.since : null);

  // The SDK and the guest's gas are fetched while the route is planned, so sealing never waits for them. Test ETH is
  // sponsored, so it waits for the first square: someone only looking around costs nothing.
  useEffect(() => void relayer().catch(() => undefined), []);
  const planning = route.length > 0;
  useEffect(() => {
    if (!planning || sender.current) return;
    sender.current = senderReady();
    sender.current.catch(() => {
      sender.current = null;
    });
  }, [planning]);
  useEffect(() => {
    if (!done) return;
    const key = route.join('.');
    if (prepared.current?.key !== key) {
      const encrypted = encryptRoute(route, guestWallet().address);
      encrypted.catch(() => undefined);
      prepared.current = { key, input: encrypted };
    }
  }, [done, route]);

  const tap = (c: Cell) => {
    if (!done && sealing.stage === 'idle') setRoute([...route, c]);
  };

  const fail = (error: unknown) => {
    prepared.current = null;
    setSealing(error instanceof NeedsGas ? { stage: 'failed', error: t(`gas.${error.problem}`), address: error.address } : { stage: 'failed', error: firstLine(error) });
  };

  const seal = async () => {
    const hider = name.trim();
    saveName(hider);
    dismissTip('plan');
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
    route.length === 0 ? t('getaway.plan.hideout') : done ? t('getaway.plan.done') : t('getaway.plan.turn', { turn: route.length + 1 });
  const busy = sealing.stage === 'encrypting' || sealing.stage === 'sending';
  /** The first plan is coached: the hideout, then turn 2, then the rest, then what sealing means. */
  const tourStep = route.length === 0 ? 1 : route.length === 1 ? 2 : done ? 4 : 3;
  const skipTour = () => dismissTip('plan');

  return (
    <section className={split}>
      <div className={splitTop}>
        <div className={clueClass}>
          <div className={clueWord(undefined, SMALL)}>{forName ? t('getaway.plan.titleFor', { name: forName }) : t('getaway.plan.title')}</div>
          <div className={clueLine} aria-live="polite">
            {prompt}
          </div>
        </div>
        {touring && !busy && (
          <Coach
            step={tourStep}
            total={4}
            text={t(`getaway.plan.tour${tourStep}` as MessageKey)}
            onSkip={skipTour}
            skipLabel={tourStep === 4 ? t('common.gotIt') : undefined}
          />
        )}
      </div>
      <div className={splitBoard}>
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
          label={t('getaway.plan.board')}
          onActivate={tap}
          onMode={() => undefined}
        />
        <RouteMarks route={route} />
      </div>
      <div className={splitRest}>
        <div className={STRIP}>
          <span className="[&_b]:text-ink [&_b]:tabular-nums">{rich('getaway.plan.count', { count: route.length, total: STEPS })}</span>
          <span className="flex flex-none gap-3.5 whitespace-nowrap">
            <button type="button" className={cn(linkClass(), TOOL)} disabled={!route.length || busy} onClick={() => setRoute(route.slice(0, -1))}>
              {t('getaway.plan.undo')}
            </button>
            <button type="button" className={cn(linkClass(), TOOL)} disabled={!route.length || busy} onClick={() => setRoute([])}>
              {t('getaway.plan.restart')}
            </button>
          </span>
        </div>
        {!done && !touring && <p className={hint(false)}>{t('getaway.plan.pace')}</p>}
        {!touring && !busy && (
          <button type="button" className={cn(linkClass(), 'self-center')} onClick={() => showTip('plan')}>
            {t('getaway.plan.showTips')}
          </button>
        )}
        {done && (
          <>
            <label className={field}>
              <span>{t('getaway.plan.name')}</span>
              <input
                className={input}
                value={name}
                maxLength={24}
                placeholder={t('getaway.plan.namePlaceholder')}
                disabled={busy}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <button type="button" className={button('yellow')} disabled={busy} onClick={seal}>
              {t(busy ? (sealing.stage === 'encrypting' ? 'getaway.plan.encrypting' : 'getaway.plan.sending') : 'getaway.plan.seal')}
            </button>
            {busy && (
              <p className={hint(false)}>
                {t(sealing.stage === 'encrypting' ? 'getaway.plan.encryptingNote' : 'getaway.plan.sendingNote')}{' '}
                <span className={elapsed}>{t('common.seconds', { count: seconds })}</span>
              </p>
            )}
            {sealing.stage === 'failed' && (
              <p className={hint(true)}>
                {sealing.error}
                {sealing.address && (
                  <span className="block">
                    {t('hunt.failed.fund')} <span className="font-mono text-[12px] break-all">{sealing.address}</span>
                  </span>
                )}
              </p>
            )}
          </>
        )}
      </div>
    </section>
  );
}

type Step = 'busy' | 'ok' | 'bad';

function Share({ draft: initialDraft, onAnother }: { draft: Draft; onAnother: () => void }) {
  useLocale();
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
    <section className={cn(panel, narrow)}>
      <Headline
        word={draft.forName ? t('getaway.share.title', { name: draft.forName }) : t('getaway.share.titleFriend')}
        line={t('getaway.share.line')}
      />
      <ShareLink link={link} message={t('getaway.message')} />
      <Checks>
        <Check tone="ok">{rich('getaway.share.sent', undefined, { tx: (chunk) => <TxLink hash={draft.sealTx}>{chunk}</TxLink> })}</Check>
        <Check tone={sealed === 'ok' ? 'ok' : sealed === 'bad' ? 'bad' : 'busy'}>
          {sealed === 'bad' ? t('getaway.share.sealFailed', { error: error ?? '' }) : t('getaway.share.sealed')}
        </Check>
        <Check tone={checked === 'idle' ? 'idle' : checked === 'ok' ? 'ok' : checked === 'bad' ? 'bad' : 'busy'}>
          {t(checked === 'bad' ? 'getaway.share.illegal' : 'getaway.share.legal')}
        </Check>
      </Checks>
      {sealed === 'bad' && !error?.includes('reverted') && (
        <button type="button" className={button()} onClick={() => setDraft({ ...draft, receipt: draft.sender.confirm(draft.sealTx) })}>
          {t('getaway.share.checkAgain')}
        </button>
      )}
      <p className={hint(false)}>{t('getaway.share.closeNow')}</p>
      <a className={cn(button('quiet'), 'text-center no-underline')} href={`/getaway/${idText(draft.id)}`}>
        {t('getaway.share.watch')}
      </a>
      <button type="button" className={cn(linkClass(), 'self-center')} onClick={onAnother}>
        {t('getaway.share.another')}
      </button>
    </section>
  );
}
