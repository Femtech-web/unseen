import { Wallet, type BaseWallet } from 'ethers';
import { SEPOLIA } from '../../config';
import { reportWait, timed, type Wait } from './waits';

type Sdk = typeof import('@zama-fhe/relayer-sdk/web');
type Instance = Awaited<ReturnType<Sdk['createInstance']>>;
export type Opened = Awaited<ReturnType<Instance['publicDecrypt']>>;

/** The relayer has gone silent mid-request before (a 300 s headers timeout): cap each attempt, then retry. */
const ATTEMPT_TIMEOUT_MS = 20_000;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

let instance: Promise<Instance> | null = null;
/** The SDK once it has loaded: only a loaded one is replaced after an attempt that got no answer. */
let loaded: Instance | null = null;
let started = false;

/** Whether the SDK has finished loading in this page. The first load in a browser downloads Zama's keys (~20 s). */
export const relayerLoaded = (): boolean => started;

/** Zama's relayer SDK, loaded once and only when a live hunt needs it. */
export function relayer(): Promise<Instance> {
  instance ??= timed('sdk', async () => {
    const sdk = await import('@zama-fhe/relayer-sdk/web');
    // Cross-origin isolated pages (next.config.ts) prove encrypted inputs on every core; others fall back to one.
    await sdk.initSDK(self.crossOriginIsolated ? { thread: navigator.hardwareConcurrency } : undefined);
    const created = await sdk.createInstance({ ...sdk.SepoliaConfig, network: SEPOLIA.rpcUrls[0] });
    started = true;
    loaded = created;
    return created;
  }).catch((error: unknown) => {
    instance = null;
    throw error;
  });
  return instance;
}

/** An attempt cut off at ATTEMPT_TIMEOUT_MS, as opposed to one the relayer answered with an error. */
const CUT = new Error('no answer');

/**
 * Each attempt is cut off after ATTEMPT_TIMEOUT_MS, and the next one starts from a fresh SDK: on Sepolia on 2026-12-12 a
 * page's retries kept getting no answer for ten minutes while the same values decrypted in 3 s from a new instance, and
 * a reload recovered at once.
 */
async function patiently<T>(what: Wait['what'], attempt: (signal: AbortSignal) => Promise<T>, totalMs: number): Promise<T> {
  const at = performance.now();
  const deadline = Date.now() + totalMs;
  const attempts: { ms: number; end: 'answer' | 'error' | 'cut' }[] = [];
  const done = (ok: boolean) => reportWait({ what, at: Math.round(at), ms: Math.round(performance.now() - at), ok, attempts });
  for (;;) {
    const started = performance.now();
    const took = () => Math.round(performance.now() - started);
    const abort = new AbortController();
    try {
      const pending = attempt(abort.signal);
      pending.catch(() => undefined);
      const value = await Promise.race([pending, sleep(ATTEMPT_TIMEOUT_MS).then(() => Promise.reject(CUT))]);
      attempts.push({ ms: took(), end: 'answer' });
      done(true);
      return value;
    } catch (error) {
      attempts.push({ ms: took(), end: error === CUT ? 'cut' : 'error' });
      if (error === CUT) {
        abort.abort();
        if (loaded) {
          loaded = null;
          instance = null;
        }
      }
      if (Date.now() > deadline) {
        done(false);
        throw error === CUT ? new Error('no answer') : error;
      }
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
  await relayer();
  const values = await patiently(
    'clue',
    async (signal) => {
      const fhe = await relayer();
      const p = await permitFor(wallet, fhe);
      return fhe.userDecrypt(
        [{ handle, contractAddress }],
        p.privateKey,
        p.publicKey,
        p.signature,
        CLUE_CONTRACTS,
        wallet.address,
        p.start,
        p.days,
        { signal }
      );
    },
    45_000
  );
  return Number(valueOf(values as Record<string, unknown>, handle));
}

/**
 * Zama's coprocessors compute a turn's ciphertexts after its block, and the relayer answers a decryption on polls a
 * few seconds apart. Asked for the moment the receipt arrives, a decryption often misses the first poll; asked
 * 1.2 s later it made it 12 times out of 12 and answered a second sooner at the median
 * (docs/results/decrypt-timing-sepolia-2026-12-11.json).
 */
export const afterCompute = (): Promise<void> => sleep(1_200);

/** Public decryption with the KMS proof the contract checks. Refused for anything not marked public. */
export async function openPublic(handles: readonly string[], totalMs = 60_000): Promise<Opened> {
  await relayer();
  return patiently('public', async (signal) => (await relayer()).publicDecrypt([...handles], { signal }), totalMs);
}

export function clearValue(opened: Opened, handle: string): bigint {
  const value = valueOf(opened.clearValues as Record<string, unknown>, handle);
  return typeof value === 'boolean' ? (value ? 1n : 0n) : BigInt(value as bigint | number | string);
}

/**
 * Asks for a user decryption of `handle` as `wallet` (a brand-new stranger by default), once, with no retries. The
 * KMS checks the contract's ACL, so for anyone the contract has not allowed it must refuse.
 */
export async function askToRead(handle: string, contract: string, wallet: BaseWallet = Wallet.createRandom()): Promise<unknown> {
  const fhe = await relayer();
  const { publicKey, privateKey } = fhe.generateKeypair();
  const start = Math.floor(Date.now() / 1000);
  const typed = fhe.createEIP712(publicKey, [contract], start, 1);
  const signature = await wallet.signTypedData(
    typed.domain,
    { UserDecryptRequestVerification: [...typed.types.UserDecryptRequestVerification] },
    typed.message
  );
  return fhe.userDecrypt(
    [{ handle, contractAddress: contract }],
    privateKey,
    publicKey,
    signature.replace(/^0x/, ''),
    [contract],
    wallet.address,
    start,
    1
  );
}
