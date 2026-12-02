import { Wallet } from 'ethers';
import { SEPOLIA } from '../../config';

type Sdk = typeof import('@zama-fhe/relayer-sdk/web');
type Instance = Awaited<ReturnType<Sdk['createInstance']>>;
export type Opened = Awaited<ReturnType<Instance['publicDecrypt']>>;

/** The relayer has gone silent mid-request before (a 300 s headers timeout): cap each attempt, then retry. */
const ATTEMPT_TIMEOUT_MS = 20_000;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let instance: Promise<Instance> | null = null;

/** Zama's relayer SDK, loaded once and only when a live hunt needs it. */
export function relayer(): Promise<Instance> {
  instance ??= (async () => {
    const sdk = await import('@zama-fhe/relayer-sdk/web');
    // Cross-origin isolated pages (next.config.ts) prove encrypted inputs on every core; others fall back to one.
    await sdk.initSDK(self.crossOriginIsolated ? { thread: navigator.hardwareConcurrency } : undefined);
    return sdk.createInstance({ ...sdk.SepoliaConfig, network: SEPOLIA.rpcUrls[0] });
  })().catch((error: unknown) => {
    instance = null;
    throw error;
  });
  return instance;
}

async function patiently<T>(attempt: () => Promise<T>, totalMs: number): Promise<T> {
  const deadline = Date.now() + totalMs;
  for (;;) {
    try {
      const pending = attempt();
      pending.catch(() => undefined);
      return await Promise.race([pending, sleep(ATTEMPT_TIMEOUT_MS).then(() => Promise.reject(new Error('no answer')))]);
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await sleep(800);
    }
  }
}

interface Permit {
  readonly publicKey: string;
  readonly privateKey: string;
  readonly signature: string;
  readonly start: number;
  readonly days: number;
}

let permit: Promise<Permit> | null = null;
/** Both game contracts: one signature covers Solo Hunt's clues and Getaway's. */
const CLUE_CONTRACTS = [SEPOLIA.arena, SEPOLIA.getaway];

/** One signature lets this guest read its own clues for a day, so a clue costs a single relayer call. */
function permitFor(wallet: Wallet, fhe: Instance): Promise<Permit> {
  permit ??= (async () => {
    const { publicKey, privateKey } = fhe.generateKeypair();
    const start = Math.floor(Date.now() / 1000);
    const days = 1;
    const typed = fhe.createEIP712(publicKey, CLUE_CONTRACTS, start, days);
    const signature = await wallet.signTypedData(
      typed.domain,
      { UserDecryptRequestVerification: [...typed.types.UserDecryptRequestVerification] },
      typed.message
    );
    return { publicKey, privateKey, signature: signature.replace(/^0x/, ''), start, days };
  })().catch((error: unknown) => {
    permit = null;
    throw error;
  });
  return permit;
}

const valueOf = (values: Record<string, unknown>, handle: string): unknown => values[handle] ?? values[handle.toLowerCase()];

/** A clue only this guest may read: user decryption through the relayer, checked against the ACL by the KMS. */
export async function readClue(wallet: Wallet, handle: string, contractAddress: string = SEPOLIA.arena): Promise<number> {
  const fhe = await relayer();
  const p = await permitFor(wallet, fhe);
  const values = await patiently(
    () =>
      fhe.userDecrypt(
        [{ handle, contractAddress }],
        p.privateKey,
        p.publicKey,
        p.signature,
        CLUE_CONTRACTS,
        wallet.address,
        p.start,
        p.days
      ),
    45_000
  );
  return Number(valueOf(values as Record<string, unknown>, handle));
}

/** Public decryption with the KMS proof the contract checks. Refused for anything not marked public. */
export async function openPublic(handles: readonly string[], totalMs = 60_000): Promise<Opened> {
  const fhe = await relayer();
  return patiently(() => fhe.publicDecrypt([...handles]), totalMs);
}

export function clearValue(opened: Opened, handle: string): bigint {
  const value = valueOf(opened.clearValues as Record<string, unknown>, handle);
  return typeof value === 'boolean' ? (value ? 1n : 0n) : BigInt(value as bigint | number | string);
}

/** Asks for a user decryption as a brand-new stranger key. The KMS checks the ACL and must refuse. */
export async function strangerRead(handle: string): Promise<unknown> {
  const stranger = Wallet.createRandom();
  const fhe = await relayer();
  const { publicKey, privateKey } = fhe.generateKeypair();
  const start = Math.floor(Date.now() / 1000);
  const typed = fhe.createEIP712(publicKey, [SEPOLIA.arena], start, 1);
  const signature = await stranger.signTypedData(
    typed.domain,
    { UserDecryptRequestVerification: [...typed.types.UserDecryptRequestVerification] },
    typed.message
  );
  return fhe.userDecrypt(
    [{ handle, contractAddress: SEPOLIA.arena }],
    privateKey,
    publicKey,
    signature.replace(/^0x/, ''),
    [SEPOLIA.arena],
    stranger.address,
    start,
    1
  );
}
