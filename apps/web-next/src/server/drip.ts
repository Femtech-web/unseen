// The gas drip: tops up a guest key with just enough Sepolia ETH for ten hunts, so nobody needs a faucet or
// a wallet. The only secret is DRIP_KEY, a testnet-only key, read by the route in src/app/api/drip.
import { JsonRpcProvider, Wallet, getAddress, isAddress } from 'ethers';

const CHAIN_ID = 11155111;
const RPC_URL = process.env.DRIP_RPC_URL ?? 'https://ethereum-sepolia-rpc.publicnode.com';
/** A full 8-turn hunt at HuntArena v3's gas limits (apps/web/src/engine/live/arena.ts). */
const HUNT_GAS = 37_600_000n;
const HUNTS_PER_TOP_UP = 10n;
/** One top-up never exceeds 1/20 of what the drip holds, whatever fees do. */
const RESERVE_SHARE = 20n;
/** Several people often share one Wi-Fi, and every new browser is a new guest: keep this loose. */
const PER_CALLER_PER_HOUR = 30;
const SEND_ATTEMPTS = 3;
const MIN_TIP = 1_000_000n;

// Best effort: lives as long as one warm instance. RESERVE_SHARE is the hard bound on abuse.
const recent = new Map<string, number[]>();

export interface DripResult {
  readonly status: number;
  readonly body: Record<string, unknown>;
}

export async function topUp(rawAddress: unknown, caller: string, key: string | undefined): Promise<DripResult> {
  if (!key) return { status: 503, body: { error: 'The gas drip is not set up.' } };
  if (typeof rawAddress !== 'string' || !isAddress(rawAddress)) return { status: 400, body: { error: 'Send a player address.' } };
  const to = getAddress(rawAddress);

  const provider = new JsonRpcProvider(RPC_URL, CHAIN_ID, { staticNetwork: true });
  const drip = new Wallet(key, provider);
  const [block, balance, reserve] = await Promise.all([provider.getBlock('latest'), provider.getBalance(to), provider.getBalance(drip.address)]);
  const maxFeePerGas = (block?.baseFeePerGas ?? 0n) * 3n + MIN_TIP;
  const amount = HUNT_GAS * HUNTS_PER_TOP_UP * maxFeePerGas;
  if (balance * 2n >= amount) return { status: 200, body: { funded: false } };
  if (amount > reserve / RESERVE_SHARE) return { status: 503, body: { error: 'Network fees are too high for the gas drip right now.' } };

  const cutoff = Date.now() - 3_600_000;
  const sends = (recent.get(caller) ?? []).filter((t) => t > cutoff);
  if (sends.length >= PER_CALLER_PER_HOUR) return { status: 429, body: { error: 'Too many top-ups from this connection. Try again later.' } };
  sends.push(Date.now());
  recent.set(caller, sends);

  for (let attempt = 1; ; attempt++) {
    try {
      const tx = await drip.sendTransaction({ to, value: amount, maxFeePerGas, maxPriorityFeePerGas: MIN_TIP, chainId: CHAIN_ID });
      return { status: 200, body: { funded: true, hash: tx.hash, amount: amount.toString() } };
    } catch (error) {
      // Two top-ups at once can pick the same nonce, and public nodes lag: send again with a fresh one.
      if (attempt >= SEND_ATTEMPTS) throw error;
      await new Promise((resolve) => setTimeout(resolve, 700 * attempt));
    }
  }
}

