import { JsonRpcProvider, Transaction, type TransactionReceipt, type Wallet } from 'ethers';
import { SEPOLIA } from '../../config';
import { timed } from './waits';

const providers = SEPOLIA.rpcUrls.map((url) => new JsonRpcProvider(url, SEPOLIA.chainId, { staticNetwork: true, batchMaxCount: 1 }));

/** The first answer any node gives. */
export function race<T>(read: (provider: JsonRpcProvider) => Promise<T>): Promise<T> {
  return Promise.any(providers.map(read));
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const RECEIPT_TIMEOUT_MS = 180_000;
/** 0.001 gwei. Sepolia's base fee sits near zero, and nodes suggest tips that are far higher than needed. */
const MIN_TIP = 1_000_000n;

export class TxFailed extends Error {
  constructor(readonly hash: string, message: string) {
    super(message);
  }
}

/**
 * Sends a guest's transactions without wallet prompts. Gas limits and fees are explicit and nonces are local:
 * public nodes lag, so nothing is estimated or re-read between turns, and receipts come from whichever node
 * has the block first.
 */
export class Sender {
  private nonce: number | null = null;

  constructor(readonly wallet: Wallet) {}

  get address(): string {
    return this.wallet.address;
  }

  balance(): Promise<bigint> {
    return race((p) => p.getBalance(this.wallet.address));
  }

  /** Enough ETH for `gas` units at today's fees. */
  async canAfford(gas: bigint): Promise<boolean> {
    const [balance, fees] = await Promise.all([this.balance(), liveFees()]);
    return balance >= gas * fees.maxFeePerGas;
  }

  send(to: string, data: string, gasLimit: bigint, onSent?: (hash: string) => void): Promise<TransactionReceipt> {
    return timed('tx', () => this.sendNow(to, data, gasLimit, onSent));
  }

  private async sendNow(to: string, data: string, gasLimit: bigint, onSent?: (hash: string) => void): Promise<TransactionReceipt> {
    const [fees, nonce] = await Promise.all([liveFees(), this.nextNonce()]);
    const signed = await this.wallet.signTransaction({
      type: 2,
      chainId: SEPOLIA.chainId,
      to,
      data,
      nonce,
      gasLimit,
      ...fees,
    });
    const hash = Transaction.from(signed).hash!;
    try {
      await Promise.any(providers.map((p) => p.broadcastTransaction(signed)));
    } catch (error) {
      this.nonce = null;
      throw error;
    }
    this.nonce = nonce + 1;
    onSent?.(hash);
    return this.confirm(hash);
  }

  /** Waits for a transaction already broadcast: used again when a wait timed out but the transaction may still land. */
  async confirm(hash: string): Promise<TransactionReceipt> {
    const receipt = await waitForReceipt(hash);
    if (receipt.status !== 1) throw new TxFailed(hash, 'The transaction was reverted.');
    return receipt;
  }

  private async nextNonce(): Promise<number> {
    if (this.nonce !== null) return this.nonce;
    const counts = await Promise.allSettled(providers.map((p) => p.getTransactionCount(this.wallet.address, 'pending')));
    return Math.max(0, ...counts.flatMap((c) => (c.status === 'fulfilled' ? [c.value] : [])));
  }
}

export async function liveFees(): Promise<{ maxFeePerGas: bigint; maxPriorityFeePerGas: bigint }> {
  const block = await race((p) => p.getBlock('latest'));
  return { maxFeePerGas: (block?.baseFeePerGas ?? 0n) * 3n + MIN_TIP, maxPriorityFeePerGas: MIN_TIP };
}

async function waitForReceipt(hash: string): Promise<TransactionReceipt> {
  const deadline = Date.now() + RECEIPT_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const receipt = await race((p) => p.getTransactionReceipt(hash).then((r) => r ?? Promise.reject(new Error('pending')))).catch(() => null);
    if (receipt) return receipt;
    await sleep(1_000);
  }
  throw new TxFailed(hash, 'Sepolia did not confirm the transaction in time.');
}
