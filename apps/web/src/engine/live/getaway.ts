import { ACTION_CODE, RULES, type Action, type Band, type Cell } from '@blackops/rules';
import { AbiCoder, Interface, Wallet, decodeBase64, encodeBase64, getBytes, hexlify, keccak256, type TransactionReceipt } from 'ethers';
import { SEPOLIA } from '../../config';
import type { TurnOutcome, TurnStage, Verdict } from '../types';
import { Sender, race } from './chain';
import { afterCompute, clearValue, openPublic, readClue, relayer, type Opened } from './fhe';
import { isPlaytest } from '../../playtest';
import { ensureGas, guestWallet } from './wallet';

export const getaway = new Interface([
  'function seal(address seat, bytes32[8] cells, bytes inputProof) returns (uint64)',
  'function play(uint64 chaseId, uint8 dest, uint8 action, bytes proof, bytes seatSig)',
  'function finish(uint64 chaseId, bool hit, bytes proof)',
  'function close(uint64 chaseId)',
  'function audit(uint64 chaseId, bytes cleartexts, bytes decryptionProof)',
  'function chaseOf(uint64 chaseId) view returns (tuple(address hider, address seat, address hunter, uint64 sealedAt, uint64 lastTurnAt, uint8 hunterAt, uint8 turn, uint8 netsUsed, uint8 status, uint8 verdict, bool opened, bytes32 legal))',
  'function turnOf(uint64 chaseId, uint256 index) view returns (uint8 hunter, uint8 action, bytes32 result, bytes32 hit)',
  'function recordHandles(uint64 chaseId) view returns (bytes32[])',
  'function routeHandles(uint64 chaseId) view returns (bytes32[8])',
  'event ChaseSealed(uint64 indexed chaseId, address indexed hider, address seat, bytes32 legal)',
  'event TurnPlayed(uint64 indexed chaseId, uint8 turn, uint8 hunter, uint8 action, bytes32 result, bytes32 hit)',
  'event RecordOpened(uint64 indexed chaseId, uint8 turns, bytes32[] record)',
  'event ChaseEnded(uint64 indexed chaseId, uint8 status)',
  'event ChaseAudited(uint64 indexed chaseId, bool consistent, uint256 firstMismatch)',
]);

// Sepolia receipts (docs/results/getaway-sepolia-2026-12-02.json): seal 5.04M, scan 1.62M, net 1.19M, and a scan
// on turn 8, which opens the record, 3.45M; finish ≤ 2.1M, audit ≤ 1.05M. Unused gas is not charged.
const GAS = { seal: 8_000_000n, play: 4_000_000n, finish: 4_000_000n, audit: 2_500_000n, close: 300_000n } as const;
const SEAL_GAS = GAS.seal + GAS.close;
const CHASE_GAS = 8n * GAS.play + GAS.finish + GAS.audit;
/** GetawayArena.TURN_WINDOW and JOIN_WINDOW, in seconds. */
export const TURN_WINDOW = 24 * 3600;
export const JOIN_WINDOW = 7 * 24 * 3600;

export const STATUS = ['none', 'sealed', 'active', 'caught', 'escaped', 'gaveUp', 'timedOut', 'closed'] as const;
export type ChaseStatus = (typeof STATUS)[number];
export const isEnded = (s: ChaseStatus): boolean => s === 'caught' || s === 'escaped' || s === 'gaveUp' || s === 'timedOut';

export interface ChaseInfo {
  readonly hider: string;
  readonly seat: string;
  readonly hunter: string | null;
  readonly sealedAt: number;
  readonly lastTurnAt: number;
  readonly hunterAt: Cell;
  readonly turn: number;
  readonly status: ChaseStatus;
  /** The onchain audit's verdict, once anyone has submitted one. */
  readonly verdict: 'none' | 'consistent' | 'inconsistent';
  readonly opened: boolean;
  readonly legal: string;
}

// ───────────────────────────── ids and links ─────────────────────────────

/** GetawayArena.chaseIdOf: known before the seal is mined, so the link can be shared at once. */
export const chaseIdOf = (hider: string, seat: string): bigint =>
  BigInt(keccak256(AbiCoder.defaultAbiCoder().encode(['address', 'address'], [hider, seat]))) >> 192n;
export const idText = (id: bigint): string => id.toString(16).padStart(16, '0');
export const parseId = (text: string): bigint | null => (/^[0-9a-f]{16}$/.test(text) ? BigInt(`0x${text}`) : null);

const base64Url = (bytes: Uint8Array) => encodeBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromBase64Url = (text: string) => decodeBase64(text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4));

/**
 * The challenge link: the chase ID in the path, the seat key and the sender's name in the #fragment, which
 * browsers never send to a server. Nothing in it says anything about the route. A playtester's link puts the friend
 * in playtest mode too.
 */
export function linkFor(id: bigint, seatKey: string, name: string): string {
  const mode = isPlaytest() ? '?playtest=1' : '';
  return `${location.origin}/getaway/${idText(id)}${mode}#s=${base64Url(getBytes(seatKey))}${name ? `&n=${encodeURIComponent(name)}` : ''}`;
}

export function readFragment(hash: string): { seatKey: string | null; name: string | null } {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  let seatKey: string | null = null;
  try {
    const bytes = fromBase64Url(params.get('s') ?? '');
    if (bytes.length === 32) seatKey = hexlify(bytes);
  } catch {
    seatKey = null;
  }
  const name = params.get('n')?.trim().slice(0, 24) || null;
  return { seatKey, name };
}

// ───────────────────────────── reads ─────────────────────────────

async function view(fn: 'chaseOf' | 'turnOf' | 'recordHandles' | 'routeHandles', args: unknown[]) {
  const raw = await race((p) => p.call({ to: SEPOLIA.getaway, data: getaway.encodeFunctionData(fn, args) }));
  return getaway.decodeFunctionResult(fn, raw);
}

/** The encrypted square the hider holds on `turn` (0-based): public as a handle, readable by nobody while the chase runs. */
export async function routeHandle(id: bigint, turn: number): Promise<string> {
  const [handles] = await view('routeHandles', [id]);
  return (handles as string[])[Math.min(turn, RULES.maxTurns - 1)]!;
}

export async function readChase(id: bigint): Promise<ChaseInfo> {
  const [c] = await view('chaseOf', [id]);
  const hunter = c.hunter as string;
  return {
    hider: c.hider as string,
    seat: c.seat as string,
    hunter: /^0x0+$/.test(hunter) ? null : hunter,
    sealedAt: Number(c.sealedAt),
    lastTurnAt: Number(c.lastTurnAt),
    hunterAt: Number(c.hunterAt),
    turn: Number(c.turn),
    status: STATUS[Number(c.status)] ?? 'none',
    verdict: (['none', 'consistent', 'inconsistent'] as const)[Number(c.verdict)] ?? 'none',
    opened: c.opened as boolean,
    legal: c.legal as string,
  };
}

/** The chase once a node has its seal: right after a receipt, a lagging node can still answer with an empty one. */
export async function sealedChase(id: bigint, waitMs = 60_000): Promise<ChaseInfo> {
  const deadline = Date.now() + waitMs;
  for (;;) {
    const info = await readChase(id);
    if (info.status !== 'none' || Date.now() > deadline) return info;
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
}

/** A turn as everyone sees it: where the hunter went, what they did, and the public hit bit with its proof. */
export interface PublicTurn {
  readonly turn: number;
  readonly dest: Cell;
  readonly action: Action;
  readonly hit: boolean;
  readonly result: string;
  readonly proof: string;
}

const turnLogs = (id: bigint, from: number, to: number) => Promise.all(Array.from({ length: to - from }, (_, k) => view('turnOf', [id, from + k])));
const moveOf = (l: Awaited<ReturnType<typeof view>>): { dest: Cell; action: Action } => ({
  dest: Number(l.hunter),
  action: Number(l.action) === ACTION_CODE.catch ? 'catch' : 'scan',
});

/** The hunter's moves, which are public: enough to watch a chase, or to replay an opened record. */
export async function readMoves(id: bigint, from: number, to: number): Promise<{ dest: Cell; action: Action }[]> {
  return (await turnLogs(id, from, to)).map(moveOf);
}

/** Turns with their public hit bits. One decryption covers them all, so `proof` checks only against all of them. */
export async function readTurns(id: bigint, from: number, to: number): Promise<PublicTurn[]> {
  const logs = await turnLogs(id, from, to);
  if (!logs.length) return [];
  const hits = logs.map((l) => l.hit as string);
  const opened = await openPublic(hits);
  return logs.map((l, k) => ({
    turn: from + k + 1,
    ...moveOf(l),
    hit: clearValue(opened, hits[k]!) === 1n,
    result: l.result as string,
    proof: opened.decryptionProof,
  }));
}

/** The last turn alone, so its proof is the one `finish` checks. */
export const lastTurn = async (id: bigint, info: ChaseInfo): Promise<PublicTurn> => (await readTurns(id, info.turn - 1, info.turn))[0]!;

export async function legalOf(info: ChaseInfo): Promise<{ legal: boolean; proof: string }> {
  const opened = await openPublic([info.legal], 180_000);
  return { legal: clearValue(opened, info.legal) === 1n, proof: opened.decryptionProof };
}

export interface ChaseRecord {
  readonly route: readonly Cell[];
  /** Per turn: the band, or the net result. */
  readonly results: readonly number[];
  readonly hits: readonly boolean[];
  readonly legal: boolean;
  readonly opened: Opened;
  /** Read from this browser's copy rather than opened from the network. */
  readonly kept: boolean;
}

const cellOf = (mask: bigint): Cell => mask.toString(2).length - 1;

const RECORDS_KEY = 'unseen.getaway.records.v1';

/**
 * An ended chase's record never changes once opened, so this browser keeps the KMS's answer, proof included: a second
 * visit replays it at once instead of loading the SDK and asking the relayer again.
 */
function keptRecords(): Record<string, { handles: string[]; opened: Opened }> {
  try {
    return JSON.parse(localStorage.getItem(RECORDS_KEY) ?? '{}') as Record<string, { handles: string[]; opened: Opened }>;
  } catch {
    return {};
  }
}

function keepRecord(id: bigint, handles: string[], opened: Opened): void {
  const kept = Object.entries(keptRecords()).filter(([key]) => key !== idText(id)).slice(-19);
  const entry = { handles, opened };
  try {
    localStorage.setItem(RECORDS_KEY, JSON.stringify(Object.fromEntries([...kept, [idText(id), entry]]), (_, v: unknown) => (typeof v === 'bigint' ? v.toString() : v)));
  } catch {
    // Without storage the next visit opens it again.
  }
}

function decode(handles: readonly string[], opened: Opened, kept: boolean): ChaseRecord {
  const values = handles.map((h) => clearValue(opened, h));
  const turns = (values.length - 9) / 2;
  return {
    legal: values[0] === 1n,
    route: values.slice(1, 9).map(cellOf),
    results: Array.from({ length: turns }, (_, t) => Number(values[9 + 2 * t])),
    hits: Array.from({ length: turns }, (_, t) => values[10 + 2 * t] === 1n),
    opened,
    kept,
  };
}

/**
 * The opened record, with the KMS proof over every value (docs/getaway-spec.md §5). This browser's copy is used only
 * for the very handles the chain holds now; `fromCopy: false` opens it from the network again.
 */
export async function openRecord(id: bigint, fromCopy = true): Promise<ChaseRecord> {
  const [handles] = await view('recordHandles', [id]);
  const list = [...(handles as string[])];
  const kept = fromCopy ? keptRecords()[idText(id)] : undefined;
  if (kept?.handles.join() === list.join()) {
    try {
      return decode(list, kept.opened, true);
    } catch {
      // A damaged copy: open it again.
    }
  }
  const opened = await openPublic(list, 300_000);
  keepRecord(id, list, opened);
  return decode(list, opened, false);
}

// ───────────────────────────── the sender ─────────────────────────────

export interface SealedInput {
  readonly handles: Uint8Array[];
  readonly inputProof: Uint8Array;
}

/** Encrypts the route in this browser. Only ciphertexts and a proof they are well formed ever leave it. */
export async function encryptRoute(route: readonly Cell[], hider: string): Promise<SealedInput> {
  const fhe = await relayer();
  const input = fhe.createEncryptedInput(SEPOLIA.getaway, hider);
  for (const c of route) input.add8(c);
  return input.encrypt();
}

/** This browser's guest, topped up for a seal (and a withdrawal). */
export async function senderReady(): Promise<Sender> {
  const sender = new Sender(guestWallet());
  await ensureGas(sender, SEAL_GAS);
  return sender;
}

export function sealRoute(sender: Sender, seat: string, input: SealedInput, onSent: (hash: string) => void): Promise<TransactionReceipt> {
  return sender.send(SEPOLIA.getaway, getaway.encodeFunctionData('seal', [seat, input.handles, input.inputProof]), GAS.seal, onSent);
}

/** Withdraws a chase nobody started (the sender), or one past JOIN_WINDOW (anyone). Nothing is opened. */
export async function closeChase(id: bigint): Promise<string> {
  const sender = new Sender(guestWallet());
  await ensureGas(sender, GAS.close);
  return (await sender.send(SEPOLIA.getaway, getaway.encodeFunctionData('close', [id]), GAS.close)).hash;
}

/** Ends a chase from its last public hit bit: anyone may, once it is caught, played out, or TURN_WINDOW has passed. */
export async function endChase(id: bigint, info: ChaseInfo): Promise<string> {
  const sender = new Sender(guestWallet());
  const [last] = await Promise.all([lastTurn(id, info), ensureGas(sender, GAS.finish)]);
  return (await sender.send(SEPOLIA.getaway, getaway.encodeFunctionData('finish', [id, last.hit, last.proof]), GAS.finish)).hash;
}

export async function auditChase(id: bigint, record: ChaseRecord): Promise<Verdict> {
  try {
    const sender = new Sender(guestWallet());
    await ensureGas(sender, GAS.audit);
    const receipt = await sender.send(
      SEPOLIA.getaway,
      getaway.encodeFunctionData('audit', [id, record.opened.abiEncodedClearValues, record.opened.decryptionProof]),
      GAS.audit
    );
    for (const log of receipt.logs) {
      const parsed = log.address.toLowerCase() === SEPOLIA.getaway.toLowerCase() ? getaway.parseLog(log) : null;
      if (parsed?.name !== 'ChaseAudited') continue;
      return parsed.args.consistent
        ? { state: 'consistent', tx: receipt.hash }
        : { state: 'inconsistent', tx: receipt.hash, word: Number(parsed.args.firstMismatch) };
    }
    return { state: 'failed', error: 'The audit left no verdict.' };
  } catch (error) {
    return { state: 'failed', error: (error as Error).message };
  }
}

/** What the sender's browser keeps: the plan (it is theirs) and the seat key, to share the link again. */
export interface SentChase {
  readonly id: string;
  readonly seatKey: string;
  readonly route: readonly Cell[];
  readonly name: string;
  readonly forName: string | null;
  readonly sealTx: string | null;
  readonly at: number;
}

const SENT_KEY = 'unseen.getaway.sent.v1';

export function sentChases(): SentChase[] {
  try {
    return JSON.parse(localStorage.getItem(SENT_KEY) ?? '[]') as SentChase[];
  } catch {
    return [];
  }
}

export function rememberSent(chase: SentChase): void {
  try {
    localStorage.setItem(SENT_KEY, JSON.stringify([chase, ...sentChases().filter((c) => c.id !== chase.id)].slice(0, 30)));
  } catch {
    // Without storage the sender can still watch through the link while this tab is open.
  }
}

export const sentChase = (id: bigint): SentChase | null => sentChases().find((c) => c.id === idText(id)) ?? null;

// ───────────────────────────── the hunter ─────────────────────────────

interface HuntSave {
  readonly seatKey: string | null;
  readonly name: string;
  readonly outcomes: readonly TurnOutcome[];
}

const HUNTS_KEY = 'unseen.getaway.hunts.v1';

function loadHunts(): Record<string, HuntSave> {
  try {
    return JSON.parse(localStorage.getItem(HUNTS_KEY) ?? '{}') as Record<string, HuntSave>;
  } catch {
    return {};
  }
}

export function savedHunt(id: bigint): HuntSave | null {
  return loadHunts()[idText(id)] ?? null;
}

function saveHunt(id: bigint, save: HuntSave): void {
  try {
    localStorage.setItem(HUNTS_KEY, JSON.stringify({ ...loadHunts(), [idText(id)]: save }));
  } catch {
    // Without storage a reload rebuilds the turns from the chain.
  }
}

/** Keeps the seat key from the link, so the address bar can drop it. */
export function keepSeat(id: bigint, seatKey: string | null, name: string | null): HuntSave {
  const saved = savedHunt(id);
  const next = { seatKey: seatKey ?? saved?.seatKey ?? null, name: name ?? saved?.name ?? '', outcomes: saved?.outcomes ?? [] };
  saveHunt(id, next);
  return next;
}

interface Settled {
  readonly hit: boolean;
  readonly proof: string;
}

interface InFlight {
  readonly dest: Cell;
  readonly action: Action;
  hash?: string;
  receipt?: TransactionReceipt;
}

/** The friend's side: claims the seat on turn 1, then plays HuntArena's turns against the sealed route. */
export class ChaseSession {
  readonly sender = new Sender(guestWallet());
  private outcomes: TurnOutcome[];
  private legal: Promise<Settled> | null = null;
  private gas: Promise<void> | null = null;
  private lastTurn: Promise<Settled> | null = null;
  private inFlight: InFlight | null = null;

  constructor(
    readonly id: bigint,
    readonly name: string,
    private readonly seatKey: string | null,
    outcomes: readonly TurnOutcome[]
  ) {
    this.outcomes = [...outcomes];
  }

  get turns(): readonly TurnOutcome[] {
    return this.outcomes;
  }

  get address(): string {
    return this.sender.address;
  }

  /**
   * Everything the next turn needs, fetched while the hunter reads the rules: the SDK and the legality proof
   * before turn 1, or the turns this browser missed when it comes back. False: the route breaks the rules.
   * A new hunter's gas arrives in the background: the hunt can start before it lands, only turn 1 waits for it.
   */
  async prepare(info: ChaseInfo): Promise<boolean> {
    void relayer().catch(() => undefined);
    if (info.status !== 'sealed') {
      await Promise.all([this.funded(), this.catchUp(info)]);
      return true;
    }
    void this.funded().catch(() => undefined);
    this.legal ??= legalOf(info).then(({ legal, proof }) => ({ hit: legal, proof }));
    this.legal.catch(() => {
      this.legal = null;
    });
    return (await this.legal).hit;
  }

  private funded(): Promise<void> {
    this.gas ??= ensureGas(this.sender, CHASE_GAS);
    this.gas.catch(() => {
      this.gas = null;
    });
    return this.gas;
  }

  /** After a reload: turns the chain has that this browser did not record. */
  private async catchUp(info: ChaseInfo): Promise<void> {
    if (info.turn > this.outcomes.length) {
      for (const t of await readTurns(this.id, this.outcomes.length, info.turn)) {
        const band = t.action === 'scan' ? ((await readClue(this.sender.wallet, t.result, SEPOLIA.getaway)) as Band) : null;
        this.outcomes.push({ turn: t.turn, dest: t.dest, action: t.action, band, hit: t.hit });
      }
      this.persist();
    }
    if (this.outcomes.length) this.lastTurn = this.settle(this.outcomes.length - 1);
  }

  private persist(): void {
    saveHunt(this.id, { seatKey: this.seatKey, name: this.name, outcomes: this.outcomes });
  }

  private settle(index: number, handle?: string): Promise<Settled> {
    const settled = (async () => {
      const hitHandle = handle ?? ((await view('turnOf', [this.id, index])).hit as string);
      const opened = await openPublic([hitHandle]);
      return { hit: clearValue(opened, hitHandle) === 1n, proof: opened.decryptionProof };
    })();
    settled.catch(() => undefined);
    return settled;
  }

  private async seatSig(): Promise<string> {
    if (!this.seatKey) throw new Error('This link is missing its seat key.');
    const claim = AbiCoder.defaultAbiCoder().encode(['uint256', 'address', 'uint64', 'address'], [SEPOLIA.chainId, SEPOLIA.getaway, this.id, this.address]);
    return new Wallet(this.seatKey).signMessage(getBytes(keccak256(claim)));
  }

  async play(dest: Cell, action: Action, onStage: (stage: TurnStage) => void): Promise<TurnOutcome> {
    if (!this.inFlight || this.inFlight.dest !== dest || this.inFlight.action !== action) this.inFlight = { dest, action };
    const flight = this.inFlight;

    if (!flight.receipt) {
      onStage('sending');
      if (flight.hash) {
        onStage('sealing');
        flight.receipt = await this.sender.confirm(flight.hash);
      } else {
        const first = this.outcomes.length === 0;
        if (this.lastTurn) this.lastTurn = this.lastTurn.catch(() => this.settle(this.outcomes.length - 1));
        const ready = first ? this.legal : this.lastTurn;
        if (!ready) throw new Error('The chase is not ready yet.');
        const [{ proof }] = await Promise.all([ready, this.funded()]);
        const seatSig = first ? await this.seatSig() : '0x';
        flight.receipt = await this.sender.send(
          SEPOLIA.getaway,
          getaway.encodeFunctionData('play', [this.id, dest, ACTION_CODE[action], proof, seatSig]),
          GAS.play,
          (hash) => {
            flight.hash = hash;
            onStage('sealing');
          }
        );
      }
    }

    const played = eventOf(flight.receipt, 'TurnPlayed');
    const turn = Number(played.turn);
    onStage('listening');
    await afterCompute();
    this.lastTurn = this.settle(turn - 1, played.hit as string);
    let outcome: TurnOutcome;
    if (action === 'scan') {
      const band = (await readClue(this.sender.wallet, played.result as string, SEPOLIA.getaway)) as Band;
      // A scan hit is always HOT: any other clue is a miss, so the public proof can arrive later.
      const hit = band === 3 ? (await this.lastTurn).hit : false;
      outcome = { turn, dest, action, band, hit, tx: flight.receipt.hash };
    } else {
      outcome = { turn, dest, action, band: null, hit: (await this.lastTurn).hit, tx: flight.receipt.hash };
    }
    this.inFlight = null;
    this.outcomes.push(outcome);
    this.persist();
    return outcome;
  }

  /** Records how it ended: a catch, an escape after turn 8, or the hunter giving up. Opens the record. */
  async finish(): Promise<string> {
    if (this.lastTurn) this.lastTurn = this.lastTurn.catch(() => this.settle(this.outcomes.length - 1));
    const last = await this.lastTurn!;
    return (await this.sender.send(SEPOLIA.getaway, getaway.encodeFunctionData('finish', [this.id, last.hit, last.proof]), GAS.finish)).hash;
  }
}

function eventOf(receipt: TransactionReceipt, name: string) {
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== SEPOLIA.getaway.toLowerCase()) continue;
    const parsed = getaway.parseLog(log);
    if (parsed?.name === name) return parsed.args;
  }
  throw new Error(`${name} missing from ${receipt.hash}`);
}
