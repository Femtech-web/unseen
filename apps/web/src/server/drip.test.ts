// The gas drip against a fake chain: what it sends, to whom, and when it refuses, including server instances racing.
//   make test-drip
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { Wallet } from 'ethers';
import { dripMessage } from '../engine/live/drip-request';
import { DAILY_TOP_UPS, HUNTS_PER_TOP_UP, HUNT_GAS, callerOf, resetDrip, topUp, type DripChain, type DripRequest } from './drip';

const BASE_FEE = 21n;
const MAX_FEE = BASE_FEE * 3n + 1_000_000n;
const FULL = HUNT_GAS * HUNTS_PER_TOP_UP * MAX_FEE;
const DRIP = '0x7EB81626F5DB8e5F7C99603d648459F1Ff7A1E00';
const HEAD = 1_000_000;
/** The drip's nonce 7,200 blocks ago. */
const DAY_AGO = 40;

interface Tx {
  readonly to: string;
  readonly value: bigint;
  readonly nonce: number;
  readonly hash: string;
}

/**
 * Sepolia as the drip sees it. Top-ups wait until `mine()`, and one transaction per nonce is ever mined: the first to
 * arrive wins, later ones for the same nonce are dropped. `split` is the hard case for racing instances: each one's node
 * has not seen the other's waiting top-up, so both are accepted.
 */
function fakeChain(o: { reserve?: bigint; reserveDayAgo?: bigint; sentToday?: number; failSends?: number; split?: boolean } = {}) {
  const state = { reserve: o.reserve ?? 10n ** 17n, mined: DAY_AGO + (o.sentToday ?? 0) };
  const reserveDayAgo = o.reserveDayAgo ?? state.reserve;
  const balances = new Map<string, bigint>();
  const sends: Tx[] = [];
  const landed: Tx[] = [];
  const dropped = new Set<string>();
  let failures = o.failSends ?? 0;
  const waiting = () => sends.filter((t) => t.nonce >= state.mined && !dropped.has(t.hash));
  const chain: DripChain = {
    address: DRIP,
    head: async () => ({ number: HEAD, baseFee: BASE_FEE }),
    balance: async (a, block) => (a === DRIP ? (block < HEAD ? reserveDayAgo : state.reserve) : (balances.get(a) ?? 0n)),
    sent: async (block) =>
      block === 'pending' ? (o.split ? state.mined : Math.max(state.mined, ...waiting().map((t) => t.nonce + 1))) : block < HEAD ? DAY_AGO : state.mined,
    send: async (to, value, _fee, nonce) => {
      if (failures-- > 0) throw new Error('could not coalesce error');
      if (nonce < state.mined) throw new Error('nonce too low');
      if (!o.split && waiting().some((t) => t.nonce === nonce)) throw new Error('already known');
      const tx = { to, value, nonce, hash: `0x${String(sends.length + 1).padStart(64, '0')}` };
      sends.push(tx);
      return tx.hash;
    },
    known: async (hash) => sends.some((t) => t.hash === hash) && !dropped.has(hash),
  };
  const mine = () => {
    for (let next = waiting().filter((t) => t.nonce === state.mined); next.length; next = waiting().filter((t) => t.nonce === state.mined)) {
      const [winner, ...losers] = next;
      landed.push(winner!);
      state.reserve -= winner!.value;
      balances.set(winner!.to, (balances.get(winner!.to) ?? 0n) + winner!.value);
      for (const t of losers) dropped.add(t.hash);
      state.mined++;
    }
    for (const t of sends) if (t.nonce < state.mined && !landed.includes(t)) dropped.add(t.hash);
  };
  return { chain, state, sends, landed, balances, mine };
}

async function signed(wallet = Wallet.createRandom(), at = Math.floor(Date.now() / 1000)): Promise<DripRequest> {
  return { address: wallet.address, at, signature: await wallet.signMessage(dripMessage(wallet.address, at)) };
}

const funded = (r: { body: object }) => 'funded' in r.body && r.body.funded === true;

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

test(`at most ${DAILY_TOP_UPS} top-ups in any 24 hours, counted by the drip's nonce`, async () => {
  const { chain, sends } = fakeChain({ sentToday: DAILY_TOP_UPS - 1 });
  assert.equal((await topUp(await signed(), '1.1.1.1', chain)).status, 200);
  assert.deepEqual(await topUp(await signed(), '2.2.2.2', chain), { status: 429, body: { refusal: 'budget' } });
  assert.equal(sends.length, 1);
});

test('at most a fifth of what the drip held a day ago: mined spending exactly, waiting top-ups at full price', async () => {
  // 19 top-ups' worth already mined today, out of a fifth of 100: room for one more.
  const { chain, sends } = fakeChain({ reserveDayAgo: FULL * 100n, reserve: FULL * 81n, sentToday: 19 });
  assert.equal((await topUp(await signed(), '1.1.1.1', chain)).status, 200);
  assert.deepEqual((await topUp(await signed(), '2.2.2.2', chain)).body, { refusal: 'budget' });
  assert.equal(sends.length, 1);
});

test('a refill counts at once: a drip that was empty a day ago can give today', async () => {
  const { chain } = fakeChain({ reserveDayAgo: 0n, reserve: FULL * 50n });
  assert.equal((await topUp(await signed(), '1.1.1.1', chain)).status, 200);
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
  const { chain, state, sends } = fakeChain({ sentToday: DAILY_TOP_UPS });
  const guest = Wallet.createRandom();
  assert.equal((await topUp(await signed(guest), '1.1.1.1', chain)).status, 429);
  state.mined = DAY_AGO;
  assert.equal((await topUp(await signed(guest), '1.1.1.1', chain)).status, 200);
  assert.equal(sends.length, 1);
});

test('a send that keeps failing is retried, then reported', async () => {
  assert.equal((await topUp(await signed(), '1.1.1.1', fakeChain({ failSends: 2 }).chain)).status, 200);
  await assert.rejects(topUp(await signed(), '1.1.1.1', fakeChain({ failSends: 3 }).chain));
});

// ── Instances racing ──────────────────────────────────────────────────────────────────────────────────────────────

for (const split of [false, true]) {
  const nodes = split ? "each instance's node has not seen the other's top-up" : 'the nodes share what is waiting';
  test(`two instances racing for the last top-up of the day: only one lands (${nodes})`, async () => {
    const { chain, landed, mine } = fakeChain({ sentToday: DAILY_TOP_UPS - 1, split });
    const [a, b] = await Promise.all([topUp(await signed(), 'instance-a', chain), topUp(await signed(), 'instance-b', chain)]);
    mine();
    assert.equal(landed.length, 1);
    // Shared nodes: the second sees the first and is refused. Split nodes: both were sent with the same nonce, and the
    // chain dropped one.
    assert.equal([a, b].filter(funded).length, split ? 2 : 1);
  });

  test(`two instances racing for the last fifth of the day's budget: only one lands (${nodes})`, async () => {
    const { chain, landed, mine } = fakeChain({ reserveDayAgo: FULL * 100n, reserve: FULL * 81n, sentToday: 19, split });
    await Promise.all([topUp(await signed(), 'instance-a', chain), topUp(await signed(), 'instance-b', chain)]);
    mine();
    assert.equal(landed.length, 1);
  });
}

test('a top-up that lost its nonce to another instance is sent again when its guest asks a minute later', async () => {
  const { chain, landed, mine } = fakeChain({ split: true });
  const [winner, loser] = [Wallet.createRandom(), Wallet.createRandom()];
  await Promise.all([topUp(await signed(winner), 'instance-a', chain), topUp(await signed(loser), 'instance-b', chain)]);
  mine();
  assert.equal(landed.length, 1);
  const later = Date.now() + 61_000;
  const again = await topUp(await signed(landed[0]!.to === winner.address ? loser : winner, Math.floor(later / 1000)), 'instance-b', chain, later);
  assert.ok(funded(again));
  mine();
  assert.equal(landed.length, 2);
});

test('and when the day is spent, the lost one is refused rather than paid over the budget', async () => {
  const { chain, landed, mine } = fakeChain({ sentToday: DAILY_TOP_UPS - 1, split: true });
  const guests = [Wallet.createRandom(), Wallet.createRandom()];
  await Promise.all(guests.map(async (g, i) => topUp(await signed(g), `instance-${i}`, chain)));
  mine();
  const loser = guests.find((g) => g.address !== landed[0]!.to)!;
  const later = Date.now() + 61_000;
  assert.deepEqual((await topUp(await signed(loser, Math.floor(later / 1000)), 'instance-1', chain, later)).body, { refusal: 'budget' });
  assert.equal(landed.length, 1);
});

test('50 connections asking for 400 fresh guests in a day, with a block between requests, take under a fifth of the drip', async () => {
  // Today's numbers (2026-12-12): 0.0538 ETH in the drip.
  const start = 53_802_475_892_936_400n;
  const { chain, state, landed, mine } = fakeChain({ reserve: start, sentToday: 0 });
  for (let i = 0; i < 400; i++) {
    await topUp(await signed(), `attacker-${i % 50}`, chain);
    mine();
  }
  assert.ok(landed.length <= DAILY_TOP_UPS, `${landed.length} top-ups`);
  assert.ok(state.reserve * 5n >= start * 4n, `${state.reserve} of ${start} left`);
});

test('the connection is the last forwarded hop, never a long or empty header', () => {
  assert.equal(callerOf(new Headers({ 'x-forwarded-for': '6.6.6.6, 10.0.0.1, 203.0.113.9' })), '203.0.113.9');
  assert.equal(callerOf(new Headers({ 'x-forwarded-for': `${'9'.repeat(500)}` })), '9'.repeat(64));
  assert.equal(callerOf(new Headers()), 'unknown');
  assert.equal(callerOf(new Headers({ 'x-forwarded-for': ' , ' })), 'unknown');
});
