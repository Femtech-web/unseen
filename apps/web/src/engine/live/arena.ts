import {
  ACTION_CODE,
  DISTRICT_ONE,
  LEVELS,
  checkTranscript,
  levelByCode,
  type Action,
  type Band,
  type Cell,
  type Level,
  type LevelId,
  type TranscriptCheck,
  type TurnInput,
} from '@blackops/rules';
import { Interface, type TransactionReceipt } from 'ethers';
import { SEPOLIA } from '../../config';
import type { MessageKey } from '../../i18n';
import { replayRecord } from '../../hunt/record';
import type { HuntEngine, HuntSession, Reveal, RevealStage, TurnOutcome, TurnStage, Verdict } from '../types';
import { Sender, race } from './chain';
import { afterCompute, clearValue, openPublic, readClue, relayer, type Opened } from './fhe';
import { ensureGas, guestWallet } from './wallet';

export const arena = new Interface([
  'function startHunt(uint8 level) returns (uint256)',
  'function play(uint256 huntId, uint8 dest, uint8 action, bytes previousMiss)',
  'function finish(uint256 huntId, bool hit, bytes proof)',
  'function audit(uint256 huntId, bytes cleartexts, bytes decryptionProof)',
  'function targetHandle(uint256 huntId) view returns (bytes32)',
  'function transcriptHandles(uint256 huntId) view returns (bytes32[])',
  'function huntOf(uint256 huntId) view returns (address player, uint8 level, uint8 hunter, uint8 turn, uint8 netsUsed, uint8 status, uint8 verdict)',
  'function turnOf(uint256 huntId, uint256 index) view returns (uint8 hunter, uint8 action, bytes32 draw, bytes32 result, bytes32 hit, bytes32 targetAfter)',
  'event HuntStarted(uint256 indexed huntId, address indexed player, uint8 level)',
  'event TurnPlayed(uint256 indexed huntId, uint8 turn, uint8 hunter, uint8 action, bytes32 result, bytes32 hit)',
  'event HuntEnded(uint256 indexed huntId, uint8 status, uint8 turns, bytes32[] transcript)',
  'event HuntAudited(uint256 indexed huntId, bool consistent, uint256 firstMismatch)',
]);

// Sepolia receipts, rules v3 (2026-11-29): startHunt 1.09M, play ≤ 2.66M, finish ≤ 2.82M at 6 turns,
// audit ≤ 1.00M. Limits carry headroom for 8-turn hunts; unused gas is not charged.
const GAS = { startHunt: 1_600_000n, play: 3_600_000n, finish: 5_000_000n, audit: 2_200_000n } as const;
const HUNT_GAS = GAS.startHunt + 8n * GAS.play + GAS.finish + GAS.audit;
const ACTIVE = 1;

function event(receipt: TransactionReceipt, name: string) {
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== SEPOLIA.arena.toLowerCase()) continue;
    const parsed = arena.parseLog(log);
    if (parsed?.name === name) return parsed.args;
  }
  throw new Error(`${name} missing from ${receipt.hash}`);
}

async function view(fn: 'huntOf' | 'turnOf' | 'targetHandle' | 'transcriptHandles', args: unknown[]) {
  const raw = await race((p) => p.call({ to: SEPOLIA.arena, data: arena.encodeFunctionData(fn, args) }));
  return arena.decodeFunctionResult(fn, raw);
}

/** The encrypted square the target is on now: a handle anyone can read, a value nobody can. */
export const targetHandle = async (huntId: bigint): Promise<string> => (await view('targetHandle', [huntId]))[0] as string;

const HUNT_STATUS = ['none', 'active', 'captured', 'escaped', 'abandoned'] as const;
const AUDIT = ['none', 'consistent', 'inconsistent'] as const;

/** A hunt as anyone can read it from the chain: no wallet, nothing private. */
export interface PublicHunt {
  readonly level: Level;
  readonly status: (typeof HUNT_STATUS)[number];
  readonly turns: number;
  readonly verdict: (typeof AUDIT)[number];
}

export async function readHunt(huntId: bigint): Promise<PublicHunt> {
  const h = await view('huntOf', [huntId]);
  return {
    level: levelByCode(Number(h.level)),
    status: HUNT_STATUS[Number(h.status)] ?? 'none',
    turns: Number(h.turn),
    verdict: AUDIT[Number(h.verdict)] ?? 'none',
  };
}

/** Opens a finished hunt's record (public once it ends) and replays it in this browser. */
export async function openHunt(huntId: bigint, hunt: PublicHunt): Promise<TranscriptCheck> {
  const [handles] = await view('transcriptHandles', [huntId]);
  const list = [...(handles as string[])];
  const turns = await Promise.all(Array.from({ length: hunt.turns }, (_, t) => view('turnOf', [huntId, t])));
  const opened = await openPublic(list, 300_000);
  return replayRecord(
    hunt.level,
    turns.map((r) => ({ hunter: Number(r.hunter), action: Number(r.action) })),
    list.map((h) => clearValue(opened, h))
  );
}

/** A live hunt as this browser remembers it, so a reload can pick it up where it was. */
export interface SavedHunt {
  readonly huntId: string;
  readonly level: LevelId;
  readonly startTx: string;
  readonly outcomes: readonly TurnOutcome[];
}

const SAVE_KEY = 'unseen.live.v1';

function save(hunt: SavedHunt | null): void {
  try {
    if (hunt) localStorage.setItem(SAVE_KEY, JSON.stringify(hunt));
    else localStorage.removeItem(SAVE_KEY);
  } catch {
    // Without storage a reload simply starts over.
  }
}

/** HuntArena on Sepolia, played by this browser's guest key. */
export class LiveEngine implements HuntEngine {
  readonly kind = 'live';
  private gas: Promise<void> | null = null;

  /** A first hunt's SDK and gas, fetched as the guided hunt ends, so the real one starts sooner. */
  warmUp(): void {
    void relayer().catch(() => undefined);
    void this.funded().catch(() => undefined);
  }

  private funded(): Promise<void> {
    this.gas ??= ensureGas(new Sender(guestWallet()), HUNT_GAS);
    this.gas.catch(() => {
      this.gas = null;
    });
    return this.gas;
  }

  async start(level: Level, onProgress: (message: MessageKey) => void): Promise<HuntSession> {
    const sender = new Sender(guestWallet());
    onProgress('progress.pass');
    await this.funded();
    // Each hunt spends gas: the next start checks the balance again.
    this.gas = null;
    void relayer().catch(() => undefined);
    onProgress('progress.hiding');
    const receipt = await sender.send(SEPOLIA.arena, arena.encodeFunctionData('startHunt', [level.code]), GAS.startHunt);
    const session = new LiveSession(level, sender, event(receipt, 'HuntStarted').huntId as bigint, receipt.hash, []);
    session.persist();
    return session;
  }

  /** The unfinished live hunt this browser left behind, if the chain agrees it is still open. */
  static async unfinished(): Promise<SavedHunt | null> {
    let saved: SavedHunt | null = null;
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      saved = raw ? (JSON.parse(raw) as SavedHunt) : null;
    } catch {
      return null;
    }
    if (!saved) return null;
    try {
      const onchain = await view('huntOf', [BigInt(saved.huntId)]);
      if (Number(onchain.status) === ACTIVE && (onchain.player as string).toLowerCase() === guestWallet().address.toLowerCase()) return saved;
    } catch {
      return saved;
    }
    save(null);
    return null;
  }

  static forget(): void {
    save(null);
  }

  resume(saved: SavedHunt): HuntSession {
    return new LiveSession(LEVELS[saved.level], new Sender(guestWallet()), BigInt(saved.huntId), saved.startTx, saved.outcomes);
  }
}

interface Settled {
  readonly hit: boolean;
  readonly proof: string;
}

/** A turn whose transaction went out: a retry continues it rather than playing the turn twice. */
interface InFlight {
  readonly dest: Cell;
  readonly action: Action;
  hash?: string;
  receipt?: TransactionReceipt;
}

class LiveSession implements HuntSession {
  readonly engine = 'live';
  private readonly outcomes: TurnOutcome[];
  /** The latest turn's public outcome. Its proof rides along with the next turn, or with finish. */
  private lastTurn: Promise<Settled> | null = null;
  private inFlight: InFlight | null = null;
  /** Set by finish: the handles of the hunt's whole hidden record, then their KMS-signed values. */
  private transcript: string[] | null = null;
  private opened: Opened | null = null;
  private finishTx: string | null = null;

  constructor(
    readonly level: Level,
    private readonly sender: Sender,
    readonly huntId: bigint,
    readonly startTx: string,
    outcomes: readonly TurnOutcome[]
  ) {
    this.outcomes = [...outcomes];
    if (this.outcomes.length > 0) this.lastTurn = this.settle(this.outcomes.length - 1);
  }

  persist(): void {
    save({ huntId: this.huntId.toString(), level: this.level.id, startTx: this.startTx, outcomes: this.outcomes });
  }

  /** The public outcome of turn `index`, with its KMS proof, read back from the chain. */
  private settle(index: number, handle?: string): Promise<Settled> {
    const settled = (async () => {
      const hitHandle = handle ?? ((await view('turnOf', [this.huntId, index])).hit as string);
      const opened = await openPublic([hitHandle]);
      return { hit: clearValue(opened, hitHandle) === 1n, proof: opened.decryptionProof };
    })();
    settled.catch(() => undefined);
    return settled;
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
        // A failed proof fetch is retried here, not by replaying the previous turn.
        if (this.lastTurn) this.lastTurn = this.lastTurn.catch(() => this.settle(this.outcomes.length - 1));
        const previousMiss = this.lastTurn ? (await this.lastTurn).proof : '0x';
        flight.receipt = await this.sender.send(
          SEPOLIA.arena,
          arena.encodeFunctionData('play', [this.huntId, dest, ACTION_CODE[action], previousMiss]),
          GAS.play,
          (hash) => {
            flight.hash = hash;
            onStage('sealing');
          }
        );
      }
    }

    const receipt = flight.receipt;
    const played = event(receipt, 'TurnPlayed');
    const turn = Number(played.turn);
    onStage('listening');
    await afterCompute();
    this.lastTurn = this.settle(turn - 1, played.hit as string);

    let outcome: TurnOutcome;
    if (action === 'scan') {
      const band = (await readClue(this.sender.wallet, played.result as string)) as Band;
      // Standing on it is distance 0, always HOT: any other clue is a miss, so the public proof can arrive later.
      const hit = band === 3 ? (await this.lastTurn).hit : false;
      outcome = { turn, dest, action, band, hit, tx: receipt.hash };
    } else {
      outcome = { turn, dest, action, band: null, hit: (await this.lastTurn).hit, tx: receipt.hash };
    }
    this.inFlight = null;
    this.outcomes.push(outcome);
    this.persist();
    return outcome;
  }

  async reveal(onStage: (stage: RevealStage) => void): Promise<Reveal> {
    if (!this.transcript) {
      onStage('closing');
      if (this.lastTurn) this.lastTurn = this.lastTurn.catch(() => this.settle(this.outcomes.length - 1));
      const last = await this.lastTurn!;
      const receipt = await this.sender.send(SEPOLIA.arena, arena.encodeFunctionData('finish', [this.huntId, last.hit, last.proof]), GAS.finish);
      this.finishTx = receipt.hash;
      this.transcript = [...(event(receipt, 'HuntEnded').transcript as string[])];
      save(null);
    }
    if (!this.opened) {
      onStage('opening');
      this.opened = await openPublic(this.transcript, 300_000);
    }

    onStage('replaying');
    const opened = this.opened;
    const inputs: TurnInput[] = this.outcomes.map((o) => ({ dest: o.dest, action: o.action }));
    const check = checkTranscript(
      DISTRICT_ONE,
      this.level,
      inputs,
      this.transcript.map((h) => clearValue(opened, h))
    );
    const cluesTrue = this.outcomes.every((o, t) => o.band === null || check.records[t]?.result === o.band);
    return {
      spawnIndex: check.spawnIndex,
      records: check.records,
      cluesTrue,
      replayConsistent: check.consistent,
      ...(this.finishTx ? { finishTx: this.finishTx } : {}),
    };
  }

  async verify(): Promise<Verdict> {
    const values = this.opened;
    if (!values) return { state: 'failed', error: 'The hunt record is not open yet.' };
    try {
      const receipt = await this.sender.send(
        SEPOLIA.arena,
        arena.encodeFunctionData('audit', [this.huntId, values.abiEncodedClearValues, values.decryptionProof]),
        GAS.audit
      );
      const audited = event(receipt, 'HuntAudited');
      return audited.consistent
        ? { state: 'consistent', tx: receipt.hash }
        : { state: 'inconsistent', tx: receipt.hash, word: Number(audited.firstMismatch) };
    } catch (error) {
      return { state: 'failed', error: (error as Error).message };
    }
  }
}
