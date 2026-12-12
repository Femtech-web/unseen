import { Wallet } from 'ethers';
import type { Sender } from './chain';
import { dripMessage, type DripRefusal } from './drip-request';
import { timed } from './waits';

const KEY = 'unseen.guest.v1';

let memory: Wallet | null = null;

/**
 * The guest player: a throwaway key kept in this browser, so playing needs no wallet, no prompts and no
 * faucet. It only ever holds a few cents of test ETH for gas.
 */
export function guestWallet(): Wallet {
  if (memory) return memory;
  try {
    const stored = localStorage.getItem(KEY);
    if (stored) return (memory = new Wallet(stored));
  } catch {
    // Storage blocked (private window): the guest lasts for this tab.
  }
  memory = new Wallet(Wallet.createRandom().privateKey);
  try {
    localStorage.setItem(KEY, memory.privateKey);
  } catch {
    // As above.
  }
  return memory;
}

/** Why a guest could not get its gas: the drip's own answer, or what went wrong on the way to it. */
export type GasProblem = DripRefusal | 'unreachable' | 'unconfirmed';

export class NeedsGas extends Error {
  constructor(
    readonly address: string,
    readonly problem: GasProblem,
  ) {
    super(`gas: ${problem}`);
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Asks for a top-up, signed by the guest so the drip funds only the key that asks. Null: it went out, or none was needed. */
async function askDrip(wallet: Wallet): Promise<GasProblem | null> {
  try {
    const at = Math.floor(Date.now() / 1000);
    const signature = await wallet.signMessage(dripMessage(wallet.address, at));
    const response = await fetch('/api/drip', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ address: wallet.address, at, signature }),
    });
    if (response.ok) return null;
    const body = (await response.json().catch(() => ({}))) as { refusal?: DripRefusal };
    return body.refusal ?? 'failed';
  } catch {
    return 'unreachable';
  }
}

/** Tops the guest up from the game's gas drip when it cannot pay for a whole hunt. */
export async function ensureGas(sender: Sender, huntGas: bigint): Promise<void> {
  if (await sender.canAfford(huntGas)) return;
  await timed('drip', () => topUp(sender, huntGas));
}

async function topUp(sender: Sender, huntGas: bigint): Promise<void> {
  let problem = await askDrip(sender.wallet);
  // Only a hiccup is worth a second try: a spent budget or a busy connection will say the same thing again.
  if (problem === 'failed' || problem === 'unreachable') {
    await sleep(3_000);
    problem = await askDrip(sender.wallet);
  }
  if (problem) throw new NeedsGas(sender.address, problem);
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    if (await sender.canAfford(huntGas)) return;
    await sleep(2_000);
  }
  throw new NeedsGas(sender.address, 'unconfirmed');
}
