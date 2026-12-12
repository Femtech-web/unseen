// The gas drip: tops up a guest key with enough Sepolia ETH for a few hunts, so nobody needs a faucet or a wallet.
// The only secret is DRIP_KEY, a testnet-only key, read by the route in src/app/api/drip.
//
// What bounds it, strongest first (docs/trust-model.md, "The gas drip"):
//  - a daily budget counted from the drip's own nonce onchain: nothing to lose on a restart, the same on every instance;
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
/** In any 24 hours: at most this many top-ups, and at most this share of what the drip holds. */
export const DAILY_TOP_UPS = 80;
const DAILY_SHARE = 5n;
const DAY_BLOCKS = 7_200;
/** Several people often share one Wi-Fi, and every new browser is a new guest: keep this loose. */
const PER_CALLER_PER_HOUR = 30;
/** How long a signed request stays good, so a clock a few minutes off still works. */
const SIGNATURE_WINDOW_S = 600;
/** A top-up is mined within a minute or two; until then the guest still looks empty, so a reload must not pay twice. */
const RECENT_MS = 180_000;
const SEND_ATTEMPTS = 3;
const MIN_TIP = 1_000_000n;

/** What the drip reads and does onchain. Tests pass a fake. */
export interface DripChain {
  readonly address: string;
  head(): Promise<{ number: number; baseFee: bigint }>;
  balance(address: string): Promise<bigint>;
  /** How many transactions the drip had sent as of `block`. It sends nothing but top-ups. */
  sent(block: number | 'latest'): Promise<number>;
  send(to: string, value: bigint, maxFeePerGas: bigint): Promise<string>;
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
    balance: (address) => race((p) => p.getBalance(address)),
    sent: (block) => race((p) => p.getTransactionCount(drip.address, block)),
    send: async (to, value, maxFeePerGas) =>
      (await drip.sendTransaction({ to, value, maxFeePerGas, maxPriorityFeePerGas: MIN_TIP, chainId: CHAIN_ID })).hash,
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

export async function topUp(request: DripRequest, caller: string, chain: DripChain | null, now = Date.now()): Promise<DripResult> {
  if (!chain) return refuse(503, 'off');
  const to = signer(request, now);
  if (!to) return refuse(400, 'invalid');
  forget(now);
  // The same guest asking twice (a reload, two tabs) shares one top-up.
  const earlier = funding.get(to);
  if (earlier && now - earlier.at < RECENT_MS) return earlier.result;
  const result = send(to, caller, chain, now);
  funding.set(to, { at: now, result });
  // Only a top-up that went out is shared; anything else is checked afresh next time.
  const drop = () => funding.get(to)?.result === result && funding.delete(to);
  result.then((r) => ('refusal' in r.body || !r.body.funded) && drop(), drop);
  return result;
}

async function send(to: string, caller: string, chain: DripChain, now: number): Promise<DripResult> {
  const [head, balance, reserve, sentNow] = await Promise.all([chain.head(), chain.balance(to), chain.balance(chain.address), chain.sent('latest')]);
  const maxFeePerGas = head.baseFee * 3n + MIN_TIP;
  const full = HUNT_GAS * HUNTS_PER_TOP_UP * maxFeePerGas;
  if (balance * 2n >= full) return { status: 200, body: { funded: false } };
  const amount = full - balance;
  if (amount > reserve / RESERVE_SHARE) return refuse(503, 'fees');

  const today = sentNow - (await chain.sent(Math.max(0, head.number - DAY_BLOCKS)));
  if (today >= DAILY_TOP_UPS || BigInt(today + 1) * full > reserve / DAILY_SHARE) return refuse(429, 'budget');

  const sends = (callers.get(caller) ?? []).filter((t) => t > now - 3_600_000);
  if (sends.length >= PER_CALLER_PER_HOUR) return refuse(429, 'busy');
  sends.push(now);
  callers.set(caller, sends);

  for (let attempt = 1; ; attempt++) {
    try {
      const hash = await chain.send(to, amount, maxFeePerGas);
      return { status: 200, body: { funded: true, hash, amount: amount.toString() } };
    } catch (error) {
      // Two top-ups at once can pick the same nonce, and public nodes lag: send again with a fresh one.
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
