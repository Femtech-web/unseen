// The gas drip against a fake chain: what it sends, to whom, and when it refuses.
//   make test-drip
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { Wallet } from 'ethers';
import { dripMessage } from '../engine/live/drip-request';
import { DAILY_TOP_UPS, HUNTS_PER_TOP_UP, HUNT_GAS, callerOf, resetDrip, topUp, type DripChain, type DripRequest } from './drip';

const BASE_FEE = 21n;
const MAX_FEE = BASE_FEE * 3n + 1_000_000n;
const FULL = HUNT_GAS * HUNTS_PER_TOP_UP * MAX_FEE;

/** Sepolia as the drip sees it, with every send recorded. */
function fakeChain(o: { reserve?: bigint; sentToday?: number; failSends?: number } = {}) {
  const balances = new Map<string, bigint>();
  const sends: { to: string; value: bigint }[] = [];
  let failures = o.failSends ?? 0;
  const before = 40;
  const chain: DripChain = {
    address: '0x7EB81626F5DB8e5F7C99603d648459F1Ff7A1E00',
    head: async () => ({ number: 1_000_000, baseFee: BASE_FEE }),
    balance: async (a) => (a === chain.address ? (o.reserve ?? 10n ** 17n) : (balances.get(a) ?? 0n)),
    sent: async (block) => (block === 'latest' ? before + (o.sentToday ?? 0) + sends.length : before),
    // Like Sepolia, a top-up is not in the guest's balance until it is mined: these never are.
    send: async (to, value) => {
      if (failures-- > 0) throw new Error('nonce too low');
      sends.push({ to, value });
      return `0x${String(sends.length).padStart(64, '0')}`;
    },
  };
  return { chain, sends, balances };
}

async function signed(wallet = Wallet.createRandom(), at = Math.floor(Date.now() / 1000)): Promise<DripRequest> {
  return { address: wallet.address, at, signature: await wallet.signMessage(dripMessage(wallet.address, at)) };
}

beforeEach(resetDrip);

test('a new guest gets three full hunts of gas, once', async () => {
  const { chain, sends } = fakeChain();
  const result = await topUp(await signed(), '1.1.1.1', chain);
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { funded: true, hash: `0x${'1'.padStart(64, '0')}`, amount: FULL.toString() });
  assert.equal(sends.length, 1);
});

test('a guest that can still pay for a hunt and a half gets nothing', async () => {
  const { chain, sends, balances } = fakeChain();
  const request = await signed();
  balances.set(request.address as string, FULL / 2n);
  assert.deepEqual((await topUp(request, '1.1.1.1', chain)).body, { funded: false });
  assert.equal(sends.length, 0);
});

test('a nearly empty guest is topped up to the same three hunts, not beyond', async () => {
  const { chain, sends, balances } = fakeChain();
  const request = await signed();
  balances.set(request.address as string, FULL / 4n);
  await topUp(request, '1.1.1.1', chain);
  assert.equal(sends[0]!.value, FULL - FULL / 4n);
});

test('the drip is off without its key', async () => {
  assert.deepEqual(await topUp(await signed(), '1.1.1.1', null), { status: 503, body: { refusal: 'off' } });
});

test('only the key being funded can ask, and only just now', async () => {
  const { chain, sends } = fakeChain();
  const guest = Wallet.createRandom();
  const other = Wallet.createRandom();
  const now = Math.floor(Date.now() / 1000);
  const cases: DripRequest[] = [
    {},
    { address: guest.address },
    { address: 'not an address', at: now, signature: '0x' },
    { address: guest.address, at: now, signature: '0x1234' },
    // Someone else's address, signed by the asker: an arbitrary address cannot be funded.
    { address: guest.address, at: now, signature: await other.signMessage(dripMessage(guest.address, now)) },
    await signed(guest, now - 3_600),
    await signed(guest, now + 3_600),
    { ...(await signed(guest)), at: String(now) },
    { ...(await signed(guest)), signature: 'f'.repeat(5_000) },
  ];
  for (const request of cases) assert.deepEqual(await topUp(request, '1.1.1.1', chain), { status: 400, body: { refusal: 'invalid' } });
  assert.equal(sends.length, 0);
});

test('the same guest asking twice at once, or again after a reload, is paid once', async () => {
  const { chain, sends } = fakeChain();
  const guest = Wallet.createRandom();
  const [a, b] = await Promise.all([topUp(await signed(guest), '1.1.1.1', chain), topUp(await signed(guest), '2.2.2.2', chain)]);
  const reload = await topUp(await signed(guest), '1.1.1.1', chain, Date.now() + 60_000);
  assert.equal(sends.length, 1);
  assert.deepEqual(a, b);
  assert.deepEqual(reload, a);
  // Once the window has passed it is checked afresh (here the top-up never landed, so it pays again).
  await topUp(await signed(guest, Math.floor(Date.now() / 1000) + 200), '1.1.1.1', chain, Date.now() + 200_000);
  assert.equal(sends.length, 2);
});

test(`at most ${DAILY_TOP_UPS} top-ups in any 24 hours, counted onchain`, async () => {
  const { chain, sends } = fakeChain({ sentToday: DAILY_TOP_UPS - 1 });
  assert.equal((await topUp(await signed(), '1.1.1.1', chain)).status, 200);
  assert.deepEqual(await topUp(await signed(), '2.2.2.2', chain), { status: 429, body: { refusal: 'budget' } });
  assert.equal(sends.length, 1);
});

test('at most a fifth of what the drip holds goes out in any 24 hours', async () => {
  // A fifth of 20 top-ups' worth: room for exactly four today.
  const { chain, sends } = fakeChain({ reserve: FULL * 20n });
  for (const ip of ['1.1.1.1', '2.2.2.2', '3.3.3.3', '4.4.4.4']) assert.equal((await topUp(await signed(), ip, chain)).status, 200);
  assert.deepEqual((await topUp(await signed(), '5.5.5.5', chain)).body, { refusal: 'budget' });
  assert.equal(sends.length, 4);
});

test('no single top-up takes more than a twentieth of the drip, whatever fees do', async () => {
  const { chain } = fakeChain({ reserve: FULL * 19n });
  assert.deepEqual(await topUp(await signed(), '1.1.1.1', chain), { status: 503, body: { refusal: 'fees' } });
});

test('one connection gets 30 top-ups an hour, for 30 different guests; others are unaffected', async () => {
  const { chain, sends } = fakeChain();
  for (let i = 0; i < 30; i++) assert.equal((await topUp(await signed(), 'cafe-wifi', chain)).status, 200);
  assert.deepEqual(await topUp(await signed(), 'cafe-wifi', chain), { status: 429, body: { refusal: 'busy' } });
  assert.equal((await topUp(await signed(), 'home', chain)).status, 200);
  const later = Date.now() + 3_601_000;
  assert.equal((await topUp(await signed(undefined, Math.floor(later / 1000)), 'cafe-wifi', chain, later)).status, 200, 'an hour later');
  assert.equal(sends.length, 32);
});

test('a refusal is not remembered: the same guest is checked again next time', async () => {
  const state = { sentToday: DAILY_TOP_UPS };
  const { chain, sends } = fakeChain(state);
  const guest = Wallet.createRandom();
  assert.equal((await topUp(await signed(guest), '1.1.1.1', chain)).status, 429);
  state.sentToday = 0;
  assert.equal((await topUp(await signed(guest), '1.1.1.1', chain)).status, 200);
  assert.equal(sends.length, 1);
});

test('a send that keeps failing is retried, then reported', async () => {
  assert.equal((await topUp(await signed(), '1.1.1.1', fakeChain({ failSends: 2 }).chain)).status, 200);
  await assert.rejects(topUp(await signed(), '1.1.1.1', fakeChain({ failSends: 3 }).chain));
});

test('50 connections asking for 400 fresh guests in a day take under a fifth of the drip', async () => {
  // Today's numbers (2026-12-12): 0.0538 ETH in the drip; a guest that is funded spends it, so the reserve falls.
  const start = 53_802_475_892_936_400n;
  let reserve = start;
  const { chain } = fakeChain();
  let sent = 0;
  const drained: DripChain = {
    ...chain,
    balance: async (a) => (a === chain.address ? reserve : 0n),
    sent: async (block) => (block === 'latest' ? sent : 0),
    send: async (_to, value) => {
      reserve -= value;
      return `0x${String(++sent).padStart(64, '0')}`;
    },
  };
  for (let i = 0; i < 400; i++) await topUp(await signed(), `attacker-${i % 50}`, drained);
  assert.ok(sent <= DAILY_TOP_UPS, `${sent} top-ups`);
  assert.ok(reserve * 5n >= start * 4n, `${reserve} of ${start} left`);
});

test('the connection is the last forwarded hop, never a long or empty header', () => {
  assert.equal(callerOf(new Headers({ 'x-forwarded-for': '6.6.6.6, 10.0.0.1, 203.0.113.9' })), '203.0.113.9');
  assert.equal(callerOf(new Headers({ 'x-forwarded-for': `${'9'.repeat(500)}` })), '9'.repeat(64));
  assert.equal(callerOf(new Headers()), 'unknown');
  assert.equal(callerOf(new Headers({ 'x-forwarded-for': ' , ' })), 'unknown');
});
