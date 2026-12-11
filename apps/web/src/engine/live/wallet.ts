import { Wallet } from 'ethers';
import type { Sender } from './chain';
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

export class NeedsGas extends Error {
  constructor(
    readonly address: string,
    readonly reason: string,
  ) {
    super(reason);
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function askDrip(address: string): Promise<string | null> {
  try {
    const response = await fetch('/api/drip', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address }) });
    if (response.ok) return null;
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    return body.error ?? `The gas drip answered ${response.status}.`;
  } catch {
    return 'Could not reach the gas drip.';
  }
}

/** Tops the guest up from the game's gas drip when it cannot pay for a whole hunt. */
export async function ensureGas(sender: Sender, huntGas: bigint): Promise<void> {
  if (await sender.canAfford(huntGas)) return;
  await timed('drip', () => topUp(sender, huntGas));
}

async function topUp(sender: Sender, huntGas: bigint): Promise<void> {
  let refusal = await askDrip(sender.address);
  if (refusal) {
    await sleep(3_000);
    refusal = await askDrip(sender.address);
  }
  if (refusal) throw new NeedsGas(sender.address, refusal);
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    if (await sender.canAfford(huntGas)) return;
    await sleep(2_000);
  }
  throw new NeedsGas(sender.address, 'The top-up was sent but Sepolia has not confirmed it yet.');
}
