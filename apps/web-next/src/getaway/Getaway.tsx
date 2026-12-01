import { RULES, colOf, has, legalDestinations, manhattan, netMask, rowOf, type Action, type Cell, type Mask } from '@blackops/rules';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Board } from '../components/Board';
import { cn } from '../ui/cn';
import {
  app,
  badge,
  button,
  clue as clueClass,
  clueLine,
  clueWord,
  field,
  fine,
  hint,
  input,
  lede,
  link as linkClass,
  panel,
  row,
  segment,
  segmentNote,
  segmented,
  stack,
  title,
  type Tone,
} from '../ui/styles';
import { bandOf } from '../words';
import {
  HIDEOUTS,
  Possible,
  STEPS,
  challengeFromLocation,
  linkFor,
  map,
  nextSquares,
  playTurn,
  replay,
  type Challenge,
  type Move,
  type TurnResult,
} from './route';

type Screen =
  | { kind: 'intro' }
  | { kind: 'plan'; forName?: string | undefined }
  | { kind: 'share'; challenge: Challenge }
  | { kind: 'hunt'; challenge: Challenge }
  | { kind: 'over'; challenge: Challenge; results: TurnResult[] }
  | { kind: 'watch'; challenge: Challenge; results: TurnResult[] };

const NAME_KEY = 'getaway.name.v1';
const loadName = () => {
  try {
    return localStorage.getItem(NAME_KEY) ?? '';
  } catch {
    return '';
  }
};
const saveName = (name: string) => {
  try {
    localStorage.setItem(NAME_KEY, name);
  } catch {
    // The name is simply asked for again.
  }
};

/** What the playtest needs, kept in memory and copied out by the tester. */
const session = { openedAt: Date.now(), events: [] as { at: number; what: string; detail?: unknown }[] };
const log = (what: string, detail?: unknown) => session.events.push({ at: Math.round((Date.now() - session.openedAt) / 100) / 10, what, detail });

const SMALL = 'text-[24px]';
const STRIP = 'flex items-center justify-between text-[13px] text-ink-2';
const LIST = 'm-0 flex flex-col gap-2 pl-5 text-[15px] leading-[1.45]';
const TOOL = 'disabled:cursor-default disabled:opacity-40';
const QUESTION = 'text-[14px] text-ink-2';
/** A square button beside a full-width one, for stepping a replay. */
const NARROW =
  'flex-[0_0_52px] rounded-[14px] border-0 bg-paper py-[15px] text-[16px] font-[650] text-ink disabled:cursor-default disabled:opacity-50';

function NetPips({ left }: { left: number }) {
  return (
    <span className="inline-flex items-center gap-1.25" aria-label={`${left} nets left`}>
      {Array.from({ length: RULES.nets }, (_, k) => (
        <span key={k} className={cn('size-2.25 rounded-full border-[1.5px] border-ink', k < left && 'bg-ink')} />
      ))}
    </span>
  );
}

function initialScreen(): Screen {
  const challenge = challengeFromLocation();
  if (!challenge) return { kind: 'intro' };
  if (challenge.moves) return { kind: 'watch', challenge, results: replay(challenge.route, challenge.moves) };
  return { kind: 'hunt', challenge };
}

export function Getaway() {
  const [screen, setScreen] = useState<Screen>(initialScreen);
  // A link opened in a tab that already shows the page changes only the #fragment.
  useEffect(() => {
    const onHash = () => setScreen(initialScreen());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => {
    log(`screen:${screen.kind}`);
    window.scrollTo({ top: 0 });
  }, [screen]);

  return (
    <main className={app}>
      <header className="flex min-h-11 items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-[17px] font-bold tracking-[-0.01em]">
          <span
            className="grid size-6.5 place-items-center rounded-lg bg-yellow after:size-2 after:rounded-full after:bg-ink after:content-['']"
            aria-hidden="true"
          />
          <span>Getaway</span>
        </div>
        <span className={badge(false)}>Prototype</span>
      </header>
      {screen.kind === 'intro' && <Intro onPlan={() => setScreen({ kind: 'plan' })} />}
      {screen.kind === 'plan' && <Plan forName={screen.forName} onDone={(challenge) => setScreen({ kind: 'share', challenge })} />}
      {screen.kind === 'share' && <Share challenge={screen.challenge} onAnother={() => setScreen({ kind: 'plan', forName: screen.challenge.hunter })} />}
      {screen.kind === 'hunt' && <Hunt challenge={screen.challenge} onOver={(results) => setScreen({ kind: 'over', challenge: screen.challenge, results })} />}
      {(screen.kind === 'over' || screen.kind === 'watch') && (
        <After
          role={screen.kind === 'over' ? 'hunter' : 'hider'}
          challenge={screen.challenge}
          results={screen.results}
          onPlan={(forName) => setScreen({ kind: 'plan', forName })}
        />
      )}
    </main>
  );
}

function Intro({ onPlan }: { onPlan: () => void }) {
  return (
    <section className={stack}>
      <h1 className={title}>Hide from a friend.</h1>
      <p className={lede}>
        Plan an escape through the city, eight moves ahead. Send the link. Your friend gets eight turns to catch you, with only "hot" and "cold" to go on.
      </p>
      <ol className={cn(LIST, 'list-decimal')}>
        <li>Pick a hideout, then where you'll be on each turn.</li>
        <li>Send the link to a friend.</li>
        <li>Watch the chase when they send it back.</li>
      </ol>
      <button type="button" className={button('yellow')} onClick={onPlan}>
        Plan a getaway
      </button>
      <p className={fine}>
        A prototype of a two-player mode for <a href="/">Unseen</a>. Here your route rides inside the link. In the real game it would be sealed on
        Ethereum, so nobody, not even us, could read it until the chase ends.
      </p>
    </section>
  );
}

/** Numbers each square with the turns the hider is there (2·3 means: waits there on turns 2 and 3). */
function RouteMarks({ route }: { route: readonly Cell[] }) {
  const at = new Map<Cell, number[]>();
  route.forEach((c, k) => at.set(c, [...(at.get(c) ?? []), k + 1]));
  return (
    <div className="pointer-events-none absolute inset-0 grid grid-cols-8 grid-rows-8 gap-1 p-1.5" aria-hidden="true">
      <span
        className="self-center justify-self-center text-[10px] font-semibold text-ink-3"
        style={{ gridRow: rowOf(map.hunterStart) + 1, gridColumn: colOf(map.hunterStart) + 1 }}
      >
        friend
      </span>
      {[...at].map(([c, turns]) => (
        <span
          key={c}
          className="z-4 mt-0.75 ml-1 self-start justify-self-start text-[11px] font-[750] text-ink tabular-nums"
          style={{ gridRow: rowOf(c) + 1, gridColumn: colOf(c) + 1 }}
        >
          {turns.join('·')}
        </span>
      ))}
    </div>
  );
}

function Plan({ forName, onDone }: { forName?: string | undefined; onDone: (c: Challenge) => void }) {
  const [route, setRoute] = useState<Cell[]>([]);
  const [name, setName] = useState(loadName);
  const started = useRef(Date.now());
  const head = route.at(-1);
  const legal: Mask = head === undefined ? HIDEOUTS : nextSquares(head);
  const done = route.length === STEPS;

  const tap = (c: Cell) => {
    if (done) return;
    if (route.length === 0) log('plan:first-tap', { ms: Date.now() - started.current });
    setRoute([...route, c]);
  };

  const prompt =
    route.length === 0
      ? 'Pick your hideout: tap one of the dotted squares.'
      : done
        ? 'Your getaway is planned.'
        : `Turn ${route.length + 1}: where will you be? Tap a dotted square, or your own square to wait there.`;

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
          <button type="button" className={cn(linkClass(), TOOL)} disabled={!route.length} onClick={() => setRoute(route.slice(0, -1))}>
            Undo
          </button>
          <button type="button" className={cn(linkClass(), TOOL)} disabled={!route.length} onClick={() => setRoute([])}>
            Start over
          </button>
        </span>
      </div>
      {!done && <p className={hint(false)}>Your friend starts in the bottom-left corner and moves up to 2 streets a turn. You move 1.</p>}
      {done && (
        <>
          <label className={field}>
            <span>Your name, so your friend knows who they're chasing</span>
            <input className={input} value={name} maxLength={24} placeholder="Your name" onChange={(e) => setName(e.target.value)} />
          </label>
          <button
            type="button"
            className={button('yellow')}
            onClick={() => {
              const hider = name.trim() || 'A friend';
              saveName(name.trim());
              log('plan:done', { ms: Date.now() - started.current, route });
              onDone({ hider, route, hunter: forName });
            }}
          >
            Get the link
          </button>
        </>
      )}
    </section>
  );
}

function ShareLink({ link, message, onShared }: { link: string; message: string; onShared?: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${message} ${link}`);
      setCopied(true);
      onShared?.();
    } catch {
      setCopied(false);
    }
  };
  const canShare = typeof navigator.share === 'function';
  return (
    <div className="flex flex-col gap-2">
      <input
        className="w-full rounded-control border border-line bg-bg px-3.5 py-3 text-[13px] text-ink-2"
        readOnly
        value={link}
        onFocus={(e) => e.target.select()}
        aria-label="Link"
      />
      <div className={row}>
        {canShare && (
          <button
            type="button"
            className={button('yellow')}
            onClick={() =>
              navigator
                .share({ text: message, url: link })
                .then(onShared)
                .catch(() => undefined)
            }
          >
            Share…
          </button>
        )}
        <button type="button" className={button(canShare ? 'quiet' : 'yellow')} onClick={copy}>
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </div>
  );
}

function Share({ challenge, onAnother }: { challenge: Challenge; onAnother: () => void }) {
  const link = linkFor({ hider: challenge.hider, route: challenge.route });
  return (
    <section className={panel}>
      <div className={clueClass}>
        <div className={clueWord(undefined, SMALL)}>Send it to {challenge.hunter ?? 'a friend'}</div>
        <div className={clueLine}>They get 8 turns to catch you. When they finish, they can send you a link to watch the chase.</div>
      </div>
      <ShareLink link={link} message="I'm hiding somewhere in the city. You have 8 turns to catch me:" onShared={() => log('share:hider')} />
      <button type="button" className={button('quiet')} onClick={onAnother}>
        Plan another
      </button>
      <p className={fine}>Prototype: your route rides inside the link. In the real game it would be sealed on Ethereum, so nobody could read it.</p>
    </section>
  );
}

function Hunt({ challenge, onOver }: { challenge: Challenge; onOver: (results: TurnResult[]) => void }) {
  const [begun, setBegun] = useState(false);
  const [results, setResults] = useState<TurnResult[]>([]);
  const [mode, setMode] = useState<Action>('scan');
  const [thinking, setThinking] = useState(false);
  const [warned, setWarned] = useState<Cell | null>(null);
  const begunAt = useRef(0);
  const hunter = results.at(-1)?.dest ?? map.hunterStart;
  const netsLeft = RULES.nets - results.filter((r) => r.action === 'catch').length;
  const possible = useMemo(() => {
    const p = new Possible();
    for (const r of results) {
      p.observe(r);
      if (!r.hit) p.advance();
    }
    return p.cells();
  }, [results]);
  const latest = results.at(-1);

  if (!begun)
    return (
      <section className={stack}>
        <h1 className={title}>{challenge.hider} is hiding.</h1>
        <p className={lede}>They planned 8 moves ahead and can't change them now. Catch them within 8 turns.</p>
        <ul className={cn(LIST, 'list-disc')}>
          <li>
            They start at one of the 8 hideouts, the <b>yellow</b> squares. Each turn they wait or move one street.
          </li>
          <li>
            Each turn you move up to 2 streets, then <b>Step &amp; listen</b> (hot, warm, cool or cold: how close they are) or <b>Throw a net</b> (5
            squares, 3 nets).
          </li>
          <li>Step right onto them, or net them, and you win.</li>
        </ul>
        <button
          type="button"
          className={button('yellow')}
          onClick={() => {
            begunAt.current = Date.now();
            log('hunt:begin');
            setBegun(true);
          }}
        >
          Start the hunt
        </button>
      </section>
    );

  const act = (dest: Cell) => {
    if (thinking) return;
    if (mode === 'catch' && ![...possible].some((c) => has(netMask(dest), c)) && warned !== dest) {
      setWarned(dest);
      return;
    }
    setWarned(null);
    setThinking(true);
    if (!results.length) log('hunt:first-move', { ms: Date.now() - begunAt.current });
    const move: Move = { dest, action: mode };
    window.setTimeout(() => {
      const r = playTurn(challenge.route, results.length, move);
      const next = [...results, r];
      log('hunt:turn', { turn: r.turn, action: r.action, band: r.band, hit: r.hit });
      setResults(next);
      setThinking(false);
      if (mode === 'catch' && netsLeft === 1) setMode('scan');
      if (r.hit || next.length === STEPS) window.setTimeout(() => onOver(next), r.hit ? 900 : 500);
    }, 600);
  };

  const clue: { word: string; tone?: Tone; line: string } = !latest
    ? { word: 'Where to?', line: 'The yellow squares are where they could be. Move toward them and listen.' }
    : latest.hit
      ? { word: 'Caught!', tone: 'found', line: `Turn ${latest.turn}.` }
      : latest.action === 'scan'
        ? {
            word: bandOf(latest.band!).word,
            tone: bandOf(latest.band!).cls as Tone,
            line: `They were ${bandOf(latest.band!).range}. Then they made their next move.`,
          }
        : { word: 'Missed', line: 'Not under the net. Then they made their next move.' };

  return (
    <section className={panel}>
      <div className={STRIP}>
        <span>
          Turn <b className="text-ink tabular-nums">{Math.min(results.length + 1, STEPS)}</b> of {STEPS}
        </span>
        <NetPips left={netsLeft} />
      </div>
      <div className={clueClass} aria-live="polite">
        <div className={clueWord(clue.tone)}>{clue.word}</div>
        <div className={clueLine}>{clue.line}</div>
      </div>
      <Board
        hunter={hunter}
        legal={latest?.hit ? 0n : legalDestinations(map, hunter)}
        planned={null}
        mode={mode}
        possible={possible}
        outcomes={results}
        trail={null}
        courier={latest?.hit ? latest.target : null}
        caught={latest?.hit ?? false}
        ring={null}
        interactive={!thinking && !latest?.hit}
        thinking={thinking}
        focusSignal={0}
        label={`Hunt ${challenge.hider}`}
        onActivate={act}
        onMode={setMode}
      />
      <div className="flex flex-col gap-2.5">
        <div className={segmented} role="group" aria-label="Action">
          <button type="button" className={segment(mode === 'scan')} onClick={() => setMode('scan')}>
            Step &amp; listen
            <small className={segmentNote}>hot or cold</small>
          </button>
          <button type="button" className={segment(mode === 'catch')} disabled={netsLeft === 0} onClick={() => setMode('catch')}>
            Throw net
            <small className={segmentNote}>{netsLeft} left</small>
          </button>
        </div>
        <p className={hint(warned !== null)}>
          {warned !== null
            ? 'They cannot be under that net. Tap it again to throw anyway.'
            : mode === 'catch'
              ? 'Tap a dotted square to throw the net there (it covers the squares around it).'
              : 'Tap a dotted square to step there and listen.'}
        </p>
      </div>
    </section>
  );
}

const direction = (from: Cell, to: Cell) => {
  const dr = rowOf(to) - rowOf(from);
  const dc = colOf(to) - colOf(from);
  return dr < 0 ? 'up' : dr > 0 ? 'down' : dc < 0 ? 'left' : 'right';
};

function chaseLine(role: 'hunter' | 'hider', c: Challenge, results: readonly TurnResult[], step: number): string {
  const you = role === 'hunter';
  const hunterName = c.hunter ?? 'Your friend';
  if (step === 0) return you ? `Where ${c.hider} started.` : 'Your hideout.';
  const r = results[step - 1]!;
  const away = manhattan(r.target, r.dest);
  const squares = `${away} square${away === 1 ? '' : 's'}`;
  const who = you ? 'you' : hunterName;
  if (r.hit) return r.action === 'scan' ? `Turn ${r.turn}: ${who} stepped right onto ${you ? c.hider : 'you'}.` : `Turn ${r.turn}: ${who} netted ${you ? c.hider : 'you'}.`;
  const did = r.action === 'scan' ? `${who} heard ${bandOf(r.band!).word}, ${squares} away` : `${who} threw a net and missed by ${squares}`;
  const next = c.route[step];
  const then = next === undefined ? '' : next === r.target ? ` Then ${you ? 'they' : 'you'} waited.` : ` Then ${you ? 'they' : 'you'} moved ${direction(r.target, next)}.`;
  return `Turn ${r.turn}: ${did}.${then}`;
}

function After({
  role,
  challenge,
  results,
  onPlan,
}: {
  role: 'hunter' | 'hider';
  challenge: Challenge;
  results: TurnResult[];
  onPlan: (forName?: string | undefined) => void;
}) {
  const [step, setStep] = useState(results.length);
  const [playing, setPlaying] = useState(false);
  const [name, setName] = useState(loadName);
  const caught = results.at(-1)?.hit ?? false;
  const closest = results.reduce<TurnResult | null>((best, r) => (!best || manhattan(r.target, r.dest) < manhattan(best.target, best.dest) ? r : best), null);
  const hunterName = challenge.hunter ?? 'Your friend';

  useEffect(() => {
    if (!playing) return;
    if (step >= results.length) {
      setPlaying(false);
      return;
    }
    const t = window.setTimeout(() => setStep(step + 1), 1100);
    return () => window.clearTimeout(t);
  }, [playing, step, results.length]);

  const headline =
    role === 'hunter'
      ? caught
        ? `You caught ${challenge.hider} on turn ${results.length}!`
        : `${challenge.hider} got away.`
      : caught
        ? `${hunterName} caught you on turn ${results.length}.`
        : `You got away from ${hunterName}!`;
  const at = step === 0 ? challenge.route[0]! : challenge.route[step - 1]!;
  const play = () => {
    if (playing) return setPlaying(false);
    if (step >= results.length) setStep(0);
    setPlaying(true);
  };

  return (
    <section className={panel}>
      <div className={clueClass}>
        <div className={clueWord((role === 'hunter') === caught ? 'found' : undefined, SMALL)}>{headline}</div>
        {!caught && closest && (
          <div className={clueLine}>
            Closest call: turn {closest.turn}, {manhattan(closest.target, closest.dest)} square{manhattan(closest.target, closest.dest) === 1 ? '' : 's'}{' '}
            apart.
          </div>
        )}
      </div>
      <Board
        hunter={step === 0 ? map.hunterStart : results[step - 1]!.dest}
        legal={0n}
        planned={null}
        mode="scan"
        possible={null}
        outcomes={results.slice(0, step)}
        trail={challenge.route.slice(0, Math.max(1, step))}
        courier={at}
        caught={caught && step === results.length}
        ring={null}
        interactive={false}
        thinking={false}
        focusSignal={0}
        label="The chase"
        onActivate={() => undefined}
        onMode={() => undefined}
      />
      <p className="m-0 leading-[1.4] text-ink" aria-live="polite">
        {chaseLine(role, challenge, results, step)}
      </p>
      <div className="flex items-center gap-2.5">
        <button type="button" className={button('quiet')} onClick={play}>
          {playing ? 'Pause' : 'Play the chase'}
        </button>
        <button type="button" className={NARROW} disabled={step === 0} onClick={() => setStep(step - 1)} aria-label="Previous turn">
          ‹
        </button>
        <button type="button" className={NARROW} disabled={step >= results.length} onClick={() => setStep(step + 1)} aria-label="Next turn">
          ›
        </button>
      </div>

      {role === 'hunter' ? (
        <>
          <label className={field}>
            <span>Your name</span>
            <input className={input} value={name} maxLength={24} placeholder="Your name" onChange={(e) => setName(e.target.value)} />
          </label>
          <ShareLink
            link={linkFor({ ...challenge, hunter: name.trim() || 'Your friend', moves: results.map(({ dest, action }) => ({ dest, action })) })}
            message={caught ? `Caught you on turn ${results.length}! Watch the chase:` : 'You got away… watch how close it was:'}
            onShared={() => {
              saveName(name.trim());
              log('share:result');
            }}
          />
          <button
            type="button"
            className={button()}
            onClick={() => {
              saveName(name.trim());
              onPlan(challenge.hider);
            }}
          >
            Now you hide: plan one for {challenge.hider}
          </button>
        </>
      ) : (
        <button type="button" className={button()} onClick={() => onPlan(challenge.hunter)}>
          Rematch: plan another getaway
        </button>
      )}
      <Questions role={role} challenge={challenge} results={results} />
    </section>
  );
}

function Questions({ role, challenge, results }: { role: 'hunter' | 'hider'; challenge: Challenge; results: TurnResult[] }) {
  const [fun, setFun] = useState('');
  const [better, setBetter] = useState('');
  const [again, setAgain] = useState('');
  const [note, setNote] = useState('');
  const [copied, setCopied] = useState(false);
  const report = () =>
    JSON.stringify({
      prototype: 'getaway-1',
      role,
      hider: challenge.hider,
      hunter: challenge.hunter,
      caught: results.at(-1)?.hit ?? false,
      turns: results.length,
      route: challenge.route,
      moves: results.map((r) => [r.dest, r.action]),
      answers: { fun, better, again, note },
      events: session.events,
    });
  const choice = (value: string, set: (v: string) => void, options: string[], label: string) => (
    <div className="flex gap-1.5 rounded-[14px] bg-paper p-1" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o}
          type="button"
          aria-pressed={value === o}
          className={cn('flex-1 rounded-[11px] border-0 px-1 py-2.5 text-[14px] font-[650]', value === o ? 'bg-bg shadow-card' : 'bg-transparent')}
          onClick={() => set(o)}
        >
          {o}
        </button>
      ))}
    </div>
  );
  return (
    <div className="flex flex-col gap-3 border-t border-line pt-3.5">
      <strong>Three quick questions for the playtest</strong>
      <span className={QUESTION}>How fun was that? (1 to 5)</span>
      {choice(fun, setFun, ['1', '2', '3', '4', '5'], 'Fun, 1 to 5')}
      <span className={QUESTION}>Which was more fun?</span>
      {choice(better, setBetter, ['Hiding', 'Hunting', 'Same', 'Tried one'], 'Which was more fun')}
      <span className={QUESTION}>Would you send one to someone else?</span>
      {choice(again, setAgain, ['Yes', 'Maybe', 'No'], 'Would you send one')}
      <textarea
        className={cn(input, 'mt-1.5')}
        rows={2}
        placeholder="Best or worst moment (optional)"
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <button
        type="button"
        className={button('quiet')}
        onClick={() =>
          navigator.clipboard
            .writeText(report())
            .then(() => setCopied(true))
            .catch(() => setCopied(false))
        }
      >
        {copied ? 'Copied: paste it back to whoever sent you this' : 'Copy my answers'}
      </button>
    </div>
  );
}
