import { Wallet } from 'ethers';
import type { Sender } from './chain';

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
  constructor(readonly address: string) {
    super('This guest needs a little Sepolia ETH to play.');
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Tops the guest up from the game's gas drip when it cannot pay for a whole hunt. */
export async function ensureGas(sender: Sender, huntGas: bigint): Promise<void> {
  if (await sender.canAfford(huntGas)) return;
  const response = await fetch('/api/drip', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ address: sender.address }),
  }).catch(() => null);
  if (!response?.ok) throw new NeedsGas(sender.address);
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    if (await sender.canAfford(huntGas)) return;
    await sleep(2_000);
  }
  throw new NeedsGas(sender.address);
}
