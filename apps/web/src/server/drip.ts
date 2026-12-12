// The gas drip: tops up a guest key with enough Sepolia ETH for a few hunts, so nobody needs a faucet or a wallet.
// The only secret is DRIP_KEY, a testnet-only key, read by the route in src/app/api/drip.
//
// What bounds it, strongest first (docs/adr/002-gasless-play.md):
//  - a daily budget read from the chain, with each top-up's nonce as its place in the day's queue. Ethereum mines one
//    transaction per nonce, so however many server instances race, no more top-ups can land than the budget allows;
//  - small top-ups, only to a key that signs for itself and is nearly empty;
//  - per-connection and per-address limits in memory: best effort, they last as long as one warm instance.
import { JsonRpcProvider, Wallet, getAddress, isAddress, verifyMessage } from 'ethers';
import { dripMessage, type DripRefusal } from '../engine/live/drip-request';

const CHAIN_ID = 11155111;
const RPC_URLS = process.env.DRIP_RPC_URL
  ? [process.env.DRIP_RPC_URL]
  : ['https://ethereum-sepolia-rpc.publicnode.com', 'https://sepolia.gateway.tenderly.co'];
/** A full 8-turn hunt at HuntArena v3's gas limits (apps/web/src/engine/live/arena.ts). */
export const HUNT_GAS = 37_600_000n;
/** Three hunts at full gas limits and the highest fee the page offers. A full real hunt uses about 22M gas, so at least four. */
export const HUNTS_PER_TOP_UP = 3n;
/** One top-up never exceeds 1/20 of what the drip holds, whatever fees do. */
const RESERVE_SHARE = 20n;
/** In any 7,200 blocks (24 hours): at most this many top-ups, and at most this share of what the drip held. */
export const DAILY_TOP_UPS = 80;
const DAILY_SHARE = 5n;
export const DAY_BLOCKS = 7_200;
/** Several people often share one Wi-Fi, and every new browser is a new guest: keep this loose. */
const PER_CALLER_PER_HOUR = 30;
/** How long a signed request stays good, so a clock a few minutes off still works. */
const SIGNATURE_WINDOW_S = 600;
/** A top-up is mined within a minute or two; until then the guest still looks empty, so a reload must not pay twice. */
const RECENT_MS = 180_000;
/** After this long, a top-up the network has never heard of lost its nonce to another instance's: send it again. */
const LOST_MS = 60_000;
const SEND_ATTEMPTS = 3;
const MIN_TIP = 1_000_000n;

/** What the drip reads and does onchain. Tests pass a fake. */
export interface DripChain {
  readonly address: string;
  head(): Promise<{ number: number; baseFee: bigint }>;
  balance(address: string, block: number): Promise<bigint>;
  /** The drip's transaction count as of `block`, or with the ones still waiting to be mined. It sends only top-ups. */
  sent(block: number | 'pending'): Promise<number>;
  send(to: string, value: bigint, maxFeePerGas: bigint, nonce: number): Promise<string>;
  /** Whether the network has the transaction, waiting or mined. */
  known(hash: string): Promise<boolean>;
}

let live: { key: string; chain: DripChain } | null = null;

export function liveChain(key: string): DripChain {
  if (live?.key === key) return live.chain;
  const providers = RPC_URLS.map((url) => new JsonRpcProvider(url, CHAIN_ID, { staticNetwork: true, batchMaxCount: 1 }));
  const race = <T>(read: (p: JsonRpcProvider) => Promise<T>) => Promise.any(providers.map(read));
  const drip = new Wallet(key, providers[0]);
  const chain: DripChain = {
    address: drip.address,
    head: async () => {
      const block = await race((p) => p.getBlock('latest').then((b) => b ?? Promise.reject(new Error('no block'))));
      return { number: block.number, baseFee: block.baseFeePerGas ?? 0n };
    },
    balance: (address, block) => race((p) => p.getBalance(address, block)),
    sent: async (block) => {
      if (block !== 'pending') return race((p) => p.getTransactionCount(drip.address, block));
      // Nodes see different waiting transactions: the highest count is the first nonce nobody has used.
      const counts = await Promise.allSettled(providers.map((p) => p.getTransactionCount(drip.address, 'pending')));
      const seen = counts.flatMap((c) => (c.status === 'fulfilled' ? [c.value] : []));
      if (!seen.length) throw new Error('no node answered');
      return Math.max(...seen);
    },
    send: async (to, value, maxFeePerGas, nonce) =>
      (await drip.sendTransaction({ to, value, nonce, maxFeePerGas, maxPriorityFeePerGas: MIN_TIP, chainId: CHAIN_ID })).hash,
    known: async (hash) => {
      const found = await Promise.allSettled(providers.map((p) => p.getTransaction(hash)));
      return found.some((f) => f.status === 'fulfilled' && f.value !== null);
    },
  };
  live = { key, chain };
  return chain;
}

export interface DripRequest {
  readonly address?: unknown;
  readonly at?: unknown;
  readonly signature?: unknown;
}

export interface DripResult {
  readonly status: number;
  readonly body: { funded: boolean; hash?: string; amount?: string } | { refusal: DripRefusal };
}

const refuse = (status: number, refusal: DripRefusal): DripResult => ({ status, body: { refusal } });

const callers = new Map<string, number[]>();
const funding = new Map<string, { at: number; result: Promise<DripResult> }>();

/**
 * Who is asking, for the per-connection limit only. Vercel's edge overwrites X-Forwarded-For with the client's address;
 * anywhere else it can be forged, so the last entry (the one the nearest proxy added) is used and nothing relies on it.
 */
export function callerOf(headers: Headers): string {
  return headers.get('x-forwarded-for')?.split(',').at(-1)?.trim().slice(0, 64) || 'unknown';
}

/** The address that signed this request just now, if it is the one it asks for. */
function signer(request: DripRequest, now: number): string | null {
  const { address, at, signature } = request;
  if (typeof address !== 'string' || !isAddress(address) || typeof signature !== 'string' || signature.length > 200) return null;
  if (typeof at !== 'number' || !Number.isSafeInteger(at) || Math.abs(now / 1000 - at) > SIGNATURE_WINDOW_S) return null;
  const to = getAddress(address);
  try {
    return verifyMessage(dripMessage(to, at), signature) === to ? to : null;
  } catch {
    return null;
  }
}

/** A top-up this instance sent that the network no longer has: it lost its nonce to another instance's. */
async function lost(earlier: { at: number; result: Promise<DripResult> }, chain: DripChain, now: number): Promise<boolean> {
  if (now - earlier.at < LOST_MS) return false;
  const result = await earlier.result.catch(() => null);
  const hash = result && 'funded' in result.body ? result.body.hash : undefined;
  return !!hash && !(await chain.known(hash));
}

export async function topUp(request: DripRequest, caller: string, chain: DripChain | null, now = Date.now()): Promise<DripResult> {
  if (!chain) return refuse(503, 'off');
  const to = signer(request, now);
  if (!to) return refuse(400, 'invalid');
  forget(now);
  // The same guest asking twice (a reload, two tabs) shares one top-up.
  const earlier = funding.get(to);
  if (earlier && now - earlier.at < RECENT_MS && !(await lost(earlier, chain, now))) return earlier.result;
  const result = send(to, caller, chain, now);
  funding.set(to, { at: now, result });
  // Only a top-up that went out is shared; anything else is checked afresh next time.
  const drop = () => funding.get(to)?.result === result && funding.delete(to);
  result.then((r) => ('refusal' in r.body || !r.body.funded) && drop(), drop);
  return result;
}

async function send(to: string, caller: string, chain: DripChain, now: number): Promise<DripResult> {
  for (let attempt = 1; ; attempt++) {
    const head = await chain.head();
    const dayAgo = Math.max(0, head.number - DAY_BLOCKS);
    const [balance, reserve, mined, reserveThen, minedThen, waiting] = await Promise.all([
      chain.balance(to, head.number),
      chain.balance(chain.address, head.number),
      chain.sent(head.number),
      chain.balance(chain.address, dayAgo),
      chain.sent(dayAgo),
      chain.sent('pending'),
    ]);
    const maxFeePerGas = head.baseFee * 3n + MIN_TIP;
    const full = HUNT_GAS * HUNTS_PER_TOP_UP * maxFeePerGas;
    if (balance * 2n >= full) return { status: 200, body: { funded: false } };
    const amount = full - balance;
    if (amount > reserve / RESERVE_SHARE) return refuse(503, 'fees');

    // This top-up's place in the day's queue. Its nonce is unique onchain, so two instances racing for the last place
    // pick the same nonce and only one transaction can be mined; the other tries one place later and is refused.
    const nonce = Math.max(waiting, mined);
    if (nonce - minedThen >= DAILY_TOP_UPS) return refuse(429, 'budget');
    // Spending already mined comes from the balances, exactly; top-ups still waiting count at their full price. A refill
    // raises the reference, so a drip that was empty a day ago can give at once.
    const spent = reserveThen > reserve ? reserveThen - reserve : 0n;
    const waitingCost = BigInt(nonce - mined + 1) * full;
    if (spent + waitingCost > (reserveThen > reserve ? reserveThen : reserve) / DAILY_SHARE) return refuse(429, 'budget');

    if (attempt === 1) {
      const sends = (callers.get(caller) ?? []).filter((t) => t > now - 3_600_000);
      if (sends.length >= PER_CALLER_PER_HOUR) return refuse(429, 'busy');
      sends.push(now);
      callers.set(caller, sends);
    }

    try {
      const hash = await chain.send(to, amount, maxFeePerGas, nonce);
      return { status: 200, body: { funded: true, hash, amount: amount.toString() } };
    } catch (error) {
      // Most often another top-up took this nonce first, or a node lagged: check everything again one place later.
      if (attempt >= SEND_ATTEMPTS) throw error;
      await new Promise((resolve) => setTimeout(resolve, 700 * attempt));
    }
  }
}

/** Keeps the in-memory limits small however many callers and guests come by. */
function forget(now: number): void {
  for (const [address, f] of funding) if (now - f.at >= RECENT_MS) funding.delete(address);
  if (callers.size < 1_000) return;
  for (const [caller, times] of callers) if (times.every((t) => t <= now - 3_600_000)) callers.delete(caller);
}

/** For tests: a fresh instance. */
export function resetDrip(): void {
  callers.clear();
  funding.clear();
}
