#!/usr/bin/env node
// Independent examiner for GetawayArena chases. Written from docs/getaway-spec.md alone: it imports nothing from
// the contracts or packages/rules, needs no keys and no dependencies (Node 18+), and reads only public Sepolia data.
//
//   node examiner/getaway.mjs --chase 6255531982d9eadb   examine one chase (its ID in hex)
//   node examiner/getaway.mjs --all                      every chase
//   node examiner/getaway.mjs --all --json out.json
//   node examiner/getaway.mjs --self-test <id>           does it catch a forged record?

import { writeFileSync } from 'node:fs';

const ARENA = '0xd443F20568719b44D112621E8c2144fAa51d828C';
const ARENA_BLOCK = 12254945;
const ACL = '0xf0Ffdc93b7E186bC2f8CB3dAA75D86d1930A433D';
const RPCS = ['https://sepolia.gateway.tenderly.co', 'https://ethereum-sepolia-rpc.publicnode.com'];

// Spec §2.
const STEPS = 8;
const MOVE_RANGE = 2;
const NETS = 3;
const RADII = [1, 3, 5];
const NET_RADIUS = 1;
const JOIN_WINDOW = 604_800;
const TURN_WINDOW = 86_400;
const STATUS = ['None', 'Sealed', 'Active', 'Caught', 'Escaped', 'GaveUp', 'TimedOut', 'Closed'];
const VERDICT = ['none', 'consistent', 'inconsistent'];
// secp256k1's n / 2: the seat signature's `s` must not exceed it (spec §4).
const HALF_N = 0x7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0n;

// ─────────────────────────────── keccak-256 ───────────────────────────────
// The chase ID and the seat claim are keccak-256 hashes (spec §4). Node has SHA3-256, which pads differently.

const MASK64 = (1n << 64n) - 1n;
const ROUND = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n, 0x000000000000808bn, 0x0000000080000001n,
  0x8000000080008081n, 0x8000000000008009n, 0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
  0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n, 0x8000000000008002n, 0x8000000000000080n,
  0x000000000000800an, 0x800000008000000an, 0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
];
// Rotation of lane (x, y), at index x + 5y.
const ROTATE = [0, 1, 62, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43, 25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14];
const rotl = (v, n) => (n === 0 ? v : ((v << BigInt(n)) | (v >> BigInt(64 - n))) & MASK64);

function permute(s) {
  for (let round = 0; round < 24; round++) {
    const c = [0, 1, 2, 3, 4].map((x) => s[x] ^ s[x + 5] ^ s[x + 10] ^ s[x + 15] ^ s[x + 20]);
    for (let x = 0; x < 5; x++) {
      const d = c[(x + 4) % 5] ^ rotl(c[(x + 1) % 5], 1);
      for (let y = 0; y < 25; y += 5) s[x + y] ^= d;
    }
    const b = new Array(25);
    for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) b[y + 5 * ((2 * x + 3 * y) % 5)] = rotl(s[x + 5 * y], ROTATE[x + 5 * y]);
    for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) s[x + 5 * y] = b[x + 5 * y] ^ (~b[((x + 1) % 5) + 5 * y] & MASK64 & b[((x + 2) % 5) + 5 * y]);
    s[0] ^= ROUND[round];
  }
}

/** keccak-256 of bytes, as 64 hex digits. */
function keccak(bytes) {
  const rate = 136;
  const padded = new Uint8Array(Math.ceil((bytes.length + 1) / rate) * rate);
  padded.set(bytes);
  padded[bytes.length] ^= 0x01;
  padded[padded.length - 1] ^= 0x80;
  const s = new Array(25).fill(0n);
  for (let at = 0; at < padded.length; at += rate) {
    for (let i = 0; i < rate / 8; i++) {
      let lane = 0n;
      for (let b = 7; b >= 0; b--) lane = (lane << 8n) | BigInt(padded[at + 8 * i + b]);
      s[i] ^= lane;
    }
    permute(s);
  }
  let out = '';
  for (let i = 0; i < 4; i++) for (let b = 0; b < 8; b++) out += Number((s[i] >> BigInt(8 * b)) & 0xffn).toString(16).padStart(2, '0');
  return out;
}

const hexBytes = (hex) => Uint8Array.from((hex.replace(/^0x/, '').match(/../g) ?? []).map((h) => parseInt(h, 16)));
const text = (s) => new TextEncoder().encode(s);
const selector = (signature) => '0x' + keccak(text(signature)).slice(0, 8);
const topic = (signature) => '0x' + keccak(text(signature));

const SELECTOR = Object.fromEntries(
  Object.entries({
    walk: 'walk()',
    hunterStart: 'hunterStart()',
    hideouts: 'hideouts()',
    joinWindow: 'JOIN_WINDOW()',
    turnWindow: 'TURN_WINDOW()',
    chaseOf: 'chaseOf(uint64)',
    turnOf: 'turnOf(uint64,uint256)',
    routeHandles: 'routeHandles(uint64)',
    recordHandles: 'recordHandles(uint64)',
    seal: 'seal(address,bytes32[8],bytes)',
    play: 'play(uint64,uint8,uint8,bytes,bytes)',
    finish: 'finish(uint64,bool,bytes)',
    close: 'close(uint64)',
    audit: 'audit(uint64,bytes,bytes)',
    isAllowed: 'isAllowed(bytes32,address)',
    isAllowedForDecryption: 'isAllowedForDecryption(bytes32)',
  }).map(([k, v]) => [k, selector(v)]),
);
const TOPIC = {
  ChaseSealed: topic('ChaseSealed(uint64,address,address,bytes32)'),
  SeatTaken: topic('SeatTaken(uint64,address)'),
  TurnPlayed: topic('TurnPlayed(uint64,uint8,uint8,uint8,bytes32,bytes32)'),
  RecordOpened: topic('RecordOpened(uint64,uint8,bytes32[])'),
  ChaseEnded: topic('ChaseEnded(uint64,uint8)'),
  ChaseAudited: topic('ChaseAudited(uint64,bool,uint256)'),
};

// ─────────────────────────────── chain access ───────────────────────────────

async function rpc(method, params) {
  let last;
  for (const url of RPCS) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
        const body = await res.json();
        if (body.result !== undefined) return body.result;
        last = new Error(`${method}: ${JSON.stringify(body.error)}`);
      } catch (error) {
        last = error;
      }
      await new Promise((r) => setTimeout(r, 600));
    }
  }
  throw last;
}

const word = (n) => BigInt(n).toString(16).padStart(64, '0');
const words = (hex) => (hex.startsWith('0x') ? hex.slice(2) : hex).match(/.{64}/g) ?? [];
const toBig = (w) => BigInt('0x' + w);
const toAddress = (w) => '0x' + w.slice(24);
const same = (a, b) => a.toLowerCase() === b.toLowerCase();
const call = (to, data) => rpc('eth_call', [{ to, data }, 'latest']);
const read = async (name, ...args) => words(await call(ARENA, SELECTOR[name] + args.map(word).join('')));
const idHex = (id) => id.toString(16).padStart(16, '0');

/** A dynamic `bytes` or `T[]` argument at a word offset within ABI data: where its items start, and how many. */
function dynamicAt(all, offsetWord) {
  const start = Number(toBig(all[offsetWord])) / 32;
  return { start: start + 1, length: Number(toBig(all[start])) };
}

const blockTimes = new Map();
async function timeOf(blockNumber) {
  if (!blockTimes.has(blockNumber)) blockTimes.set(blockNumber, Number((await rpc('eth_getBlockByNumber', [blockNumber, false])).timestamp));
  return blockTimes.get(blockNumber);
}

async function logs(topic0, chaseId) {
  const latest = Number(await rpc('eth_blockNumber', []));
  const out = [];
  for (let from = ARENA_BLOCK; from <= latest; from += 9_000) {
    const to = Math.min(latest, from + 8_999);
    const topics = chaseId === undefined ? [topic0] : [topic0, '0x' + word(chaseId)];
    out.push(...(await rpc('eth_getLogs', [{ address: ARENA, fromBlock: '0x' + from.toString(16), toBlock: '0x' + to.toString(16), topics }])));
  }
  return out;
}

/** Ethereum's ecrecover precompile, asked through eth_call: public computation, no local curve code. */
async function ecrecover(digest, v, r, s) {
  const out = await call('0x0000000000000000000000000000000000000001', '0x' + digest + word(v) + r + s);
  return words(out).length ? toAddress(words(out)[0]) : null;
}

// ──────────────────────────────── the rules ────────────────────────────────
// Implemented from docs/getaway-spec.md §1, §3 and §4.

const rowOf = (c) => Math.floor(c / 8);
const colOf = (c) => c % 8;
const distance = (a, b) => Math.abs(rowOf(a) - rowOf(b)) + Math.abs(colOf(a) - colOf(b));
const has = (mask, c) => ((mask >> BigInt(c)) & 1n) === 1n;
const cellName = (c) => `${'ABCDEFGH'[colOf(c)]}${rowOf(c) + 1}`;

function neighbours(c) {
  const out = [];
  if (rowOf(c) > 0) out.push(c - 8);
  if (rowOf(c) < 7) out.push(c + 8);
  if (colOf(c) > 0) out.push(c - 1);
  if (colOf(c) < 7) out.push(c + 1);
  return out;
}

function reachable(walk, from, steps) {
  let frontier = new Set([from]);
  for (let i = 0; i < steps; i++) {
    const next = new Set(frontier);
    for (const c of frontier) for (const n of neighbours(c)) if (has(walk, n)) next.add(n);
    frontier = next;
  }
  return frontier;
}

function isLegal(d, route) {
  if (!has(d.hideouts, route[0])) return false;
  for (let k = 1; k < STEPS; k++) if (route[k] !== route[k - 1] && !(neighbours(route[k - 1]).includes(route[k]) && has(d.walk, route[k]))) return false;
  return true;
}

/** The answer to one turn (spec §4, turn rules 7 and 8). */
function answer(target, dest, action) {
  const hit = action === 0 ? target === dest : distance(target, dest) <= NET_RADIUS;
  const result = action === 0 ? RADII.filter((r) => distance(target, dest) <= r).length : hit ? 1 : 0;
  return { hit, result };
}

/**
 * Spec §5 over a signed record: the words that disagree with the rules, in the order the spec's `firstMismatch`
 * uses, plus the route and the hits they imply.
 */
export function replay(d, turns, values) {
  const mismatch = [];
  const route = [];
  for (let k = 0; k < STEPS; k++) {
    const m = values[1 + k];
    if (m === undefined || m === 0n || m > MASK64 || (m & (m - 1n)) !== 0n) mismatch.push(1 + k);
    else route.push(m.toString(2).length - 1);
  }
  if (mismatch.length) return { mismatch, route: null, hits: [] };
  const legal = isLegal(d, route);
  if (values[0] !== (legal ? 1n : 0n)) mismatch.push(0);
  const hits = turns.map((t, k) => {
    const { hit, result } = answer(route[k], t.dest, t.action);
    if (values[9 + 2 * k] !== BigInt(result)) mismatch.push(9 + 2 * k);
    if (values[10 + 2 * k] !== (hit ? 1n : 0n)) mismatch.push(10 + 2 * k);
    return hit;
  });
  if (values.length !== 1 + STEPS + 2 * turns.length) mismatch.push(`length ${values.length}`);
  return { mismatch, route, legal, hits };
}

// ───────────────────────────────── examine ─────────────────────────────────

class Report {
  constructor(chaseId) {
    this.chase = idHex(chaseId);
    this.checks = [];
  }
  check(name, ok, detail = '') {
    this.checks.push({ name, ok: Boolean(ok), detail });
    return Boolean(ok);
  }
  get passed() {
    return this.checks.every((c) => c.ok);
  }
}

async function district() {
  const [walk, start, hideouts, join, turn] = await Promise.all(['walk', 'hunterStart', 'hideouts', 'joinWindow', 'turnWindow'].map((n) => read(n)));
  const chainId = BigInt(await rpc('eth_chainId', []));
  return { walk: toBig(walk[0]), hunterStart: Number(toBig(start[0])), hideouts: toBig(hideouts[0]), joinWindow: Number(toBig(join[0])), turnWindow: Number(toBig(turn[0])), chainId };
}

/** The seat's claim for `hunter` (spec §4): EIP-191 over keccak256(abi.encode(chainId, arena, chaseId, hunter)). */
function seatDigest(d, chaseId, hunter) {
  const claim = keccak(hexBytes(word(d.chainId) + word(BigInt(ARENA)) + word(chaseId) + word(BigInt(hunter))));
  return keccak(new Uint8Array([...text('\x19Ethereum Signed Message:\n32'), ...hexBytes(claim)]));
}

export async function examine(chaseId, d) {
  const report = new Report(chaseId);
  const w = await read('chaseOf', chaseId);
  const chase = {
    hider: toAddress(w[0]),
    seat: toAddress(w[1]),
    hunter: toAddress(w[2]),
    sealedAt: Number(toBig(w[3])),
    lastTurnAt: Number(toBig(w[4])),
    hunterAt: Number(toBig(w[5])),
    turns: Number(toBig(w[6])),
    nets: Number(toBig(w[7])),
    status: STATUS[Number(toBig(w[8]))],
    verdict: VERDICT[Number(toBig(w[9]))],
    opened: toBig(w[10]) === 1n,
    legal: '0x' + w[11],
  };
  report.status = chase.status;
  report.turns = chase.turns;
  if (!report.check('the chase exists', chase.status !== 'None')) return report;

  // The seal (spec §4).
  const [sealed, ...again] = await logs(TOPIC.ChaseSealed, chaseId);
  const sw = sealed ? words(sealed.data) : [];
  report.check(
    'one ChaseSealed event, naming the stored hider, seat and legality handle',
    sealed && again.length === 0 && same(toAddress(sealed.topics[2].slice(2)), chase.hider) && same(toAddress(sw[0]), chase.seat) && same('0x' + sw[1], chase.legal),
  );
  report.check('the chase ID is the first 8 bytes of keccak256(hider, seat)', BigInt('0x' + keccak(hexBytes(word(BigInt(chase.hider)) + word(BigInt(chase.seat)))).slice(0, 16)) === chaseId);
  if (sealed) {
    const tx = await rpc('eth_getTransactionByHash', [sealed.transactionHash]);
    report.check('sealed by the hider, at the recorded time', same(tx.from, chase.hider) && tx.input.startsWith(SELECTOR.seal) && (await timeOf(sealed.blockNumber)) === chase.sealedAt);
  }

  // The turns: events, storage and transactions agree, and every move is legal (spec §4, turn rules 1–6).
  const turns = [];
  for (let t = 0; t < chase.turns; t++) {
    const tw = await read('turnOf', chaseId, t);
    turns.push({ dest: Number(toBig(tw[0])), action: Number(toBig(tw[1])), result: '0x' + tw[2], hit: '0x' + tw[3] });
  }
  const played = await logs(TOPIC.TurnPlayed, chaseId);
  report.check(
    'one TurnPlayed per turn, numbered 1, 2, 3 … and matching the stored turns',
    played.length === turns.length &&
      played.every((l, i) => {
        const pw = words(l.data);
        return Number(toBig(pw[0])) === i + 1 && Number(toBig(pw[1])) === turns[i].dest && Number(toBig(pw[2])) === turns[i].action && '0x' + pw[3] === turns[i].result && '0x' + pw[4] === turns[i].hit;
      }),
    `${played.length} events, ${turns.length} stored`,
  );
  let at = d.hunterStart;
  let illegal = null;
  for (const [i, t] of turns.entries()) {
    if (!reachable(d.walk, at, MOVE_RANGE).has(t.dest) || (t.action !== 0 && t.action !== 1)) illegal ??= i + 1;
    at = t.dest;
  }
  const nets = turns.filter((t) => t.action === 1).length;
  report.check(`every move is within ${MOVE_RANGE} street steps, with a known action`, illegal === null && chase.hunterAt === at, illegal ? `turn ${illegal}` : '');
  report.check(`at most ${NETS} nets and ${STEPS} turns`, nets <= NETS && nets === chase.nets && turns.length <= STEPS, `${nets} nets, ${turns.length} turns`);

  if (played.length) {
    // The seat (spec §4): turn 1's caller presented the seat key's signature naming them; later turns are theirs.
    const txs = await Promise.all(played.map((l) => rpc('eth_getTransactionByHash', [l.transactionHash])));
    const [taken] = await logs(TOPIC.SeatTaken, chaseId);
    report.check('the seat was taken by turn 1, by its caller, who is not the hider', taken && taken.transactionHash === played[0].transactionHash && same(toAddress(taken.topics[2].slice(2)), chase.hunter) && same(txs[0].from, chase.hunter) && !same(chase.hunter, chase.hider));
    const pw = words(txs[0].input.slice(10));
    const sig = dynamicAt(pw, 4);
    const sigHex = pw.slice(sig.start).join('').slice(0, 2 * sig.length);
    const r = sigHex.slice(0, 64);
    const s = sigHex.slice(64, 128);
    const v = parseInt(sigHex.slice(128, 130), 16);
    const signer = sig.length === 65 && toBig(s) <= HALF_N ? await ecrecover(seatDigest(d, chaseId, chase.hunter), v, r, s) : null;
    report.check("turn 1 carried the seat key's signature for this hunter and chase (EIP-191, low s)", signer && same(signer, chase.seat));
    report.check('every later turn was sent by the hunter', txs.every((tx) => same(tx.from, chase.hunter)));

    // In time (spec §4, turn rule 2).
    const times = await Promise.all(played.map((l) => timeOf(l.blockNumber)));
    const late = times.findIndex((t, i) => (i === 0 ? t >= chase.sealedAt + d.joinWindow : t >= times[i - 1] + d.turnWindow));
    report.check('turn 1 within JOIN_WINDOW of the seal, each later turn within TURN_WINDOW of the one before', late === -1 && times.at(-1) === chase.lastTurnAt, late >= 0 ? `turn ${late + 1}` : '');
  }

  const routeHandles = (await read('routeHandles', chaseId)).map((x) => '0x' + x);
  const aclAllowed = async (h, who) => toBig(words(await call(ACL, SELECTOR.isAllowed + h.slice(2) + word(BigInt(who))))[0]) === 1n;
  const publicly = async (h) => toBig(words(await call(ACL, SELECTOR.isAllowedForDecryption + h.slice(2)))[0]) === 1n;

  if (chase.status === 'Closed') {
    // Spec §4, close: the hider at any time, anyone after JOIN_WINDOW; nothing opens.
    const [ended] = await logs(TOPIC.ChaseEnded, chaseId);
    const tx = ended && (await rpc('eth_getTransactionByHash', [ended.transactionHash]));
    const closedAt = ended && (await timeOf(ended.blockNumber));
    report.check('closed before any turn, by the hider or after JOIN_WINDOW', ended && turns.length === 0 && tx.input.startsWith(SELECTOR.close) && (same(tx.from, chase.hider) || closedAt >= chase.sealedAt + d.joinWindow));
    report.check('no record was opened', (await logs(TOPIC.RecordOpened, chaseId)).length === 0 && !chase.opened);
    report.check('the route stays sealed: not open to public decryption', !(await Promise.all(routeHandles.map(publicly))).some(Boolean));
    return report;
  }

  if (!chase.opened) {
    // Still in play (spec §6, who may decrypt): only the arena may use the route; each clue is the hunter's alone.
    report.check('live route: only the arena may compute with it', (await Promise.all(routeHandles.map((h) => aclAllowed(h, ARENA)))).every(Boolean));
    report.check('live route: neither the hider nor the hunter may decrypt it', !(await Promise.all(routeHandles.flatMap((h) => [aclAllowed(h, chase.hider), aclAllowed(h, chase.hunter)]))).some(Boolean));
    report.check('live route: not open to public decryption', !(await Promise.all(routeHandles.map(publicly))).some(Boolean));
    report.check('the legality bit is public', await publicly(chase.legal));
    for (const [i, t] of turns.entries()) {
      const clue = t.action === 0 ? (await aclAllowed(t.result, chase.hunter)) && !(await aclAllowed(t.result, chase.hider)) : !(await aclAllowed(t.result, chase.hunter));
      report.check(`turn ${i + 1}: ${t.action === 0 ? 'the clue is the hunter’s alone' : 'the net result is the arena’s alone'}; the hit bit is public`, clue && !(await publicly(t.result)) && (await publicly(t.hit)));
    }
    if (chase.status === 'Sealed' && Date.now() / 1000 >= chase.sealedAt + d.joinWindow) report.note = 'past JOIN_WINDOW: anyone may close it';
    if (chase.status === 'Active' && Date.now() / 1000 >= chase.lastTurnAt + d.turnWindow) report.note = 'past TURN_WINDOW: anyone may end it as TimedOut';
    return report;
  }

  // Opened (spec §5): on turn 8, or by finish.
  const [opened, ...openedAgain] = await logs(TOPIC.RecordOpened, chaseId);
  const ow = words(opened.data);
  const arr = dynamicAt(ow, 1);
  const handles = ow.slice(arr.start, arr.start + arr.length).map((x) => '0x' + x);
  const expected = [chase.legal, ...routeHandles, ...turns.flatMap((t) => [t.result, t.hit])];
  report.check('the record opened once, listing exactly the stored handles in the specified order', openedAgain.length === 0 && Number(toBig(ow[0])) === turns.length && handles.length === expected.length && handles.every((h, i) => h === expected[i]));
  report.check('every handle in the record is open to public decryption', (await Promise.all(handles.map(publicly))).every(Boolean));

  const [ended] = await logs(TOPIC.ChaseEnded, chaseId);
  let finishHit = null;
  if (chase.status !== 'Active') {
    const tx = ended && (await rpc('eth_getTransactionByHash', [ended.transactionHash]));
    const fw = tx ? words(tx.input.slice(10)) : [];
    finishHit = tx ? toBig(fw[1]) === 1n : null;
    const endedAt = ended && (await timeOf(ended.blockNumber));
    const rule = {
      Caught: () => finishHit === true,
      Escaped: () => finishHit === false && turns.length === STEPS,
      GaveUp: () => finishHit === false && turns.length < STEPS && same(tx.from, chase.hunter),
      TimedOut: () => finishHit === false && turns.length < STEPS && !same(tx.from, chase.hunter) && endedAt >= chase.lastTurnAt + d.turnWindow,
    }[chase.status];
    report.check(`ended as ${chase.status} by a finish call that the spec allows`, ended && tx.input.startsWith(SELECTOR.finish) && STATUS[Number(toBig(words(ended.data)[0]))] === chase.status && rule?.());
  }

  const [audited] = await logs(TOPIC.ChaseAudited, chaseId);
  if (!audited) {
    report.check('audited onchain', false, 'no audit yet: anyone can submit one from the chase page');
    return report;
  }
  // The audit transaction carried the KMS-signed cleartexts; it only succeeded because checkSignatures accepted them.
  const tx = await rpc('eth_getTransactionByHash', [audited.transactionHash]);
  const aw = words(tx.input.slice(10));
  report.check('the audit call is for this chase', tx.input.startsWith(SELECTOR.audit) && toBig(aw[0]) === chaseId);
  const clear = dynamicAt(aw, 1);
  const values = aw.slice(clear.start, clear.start + clear.length / 32).map(toBig);
  const verdict = words(audited.data);
  report.audit = { tx: audited.transactionHash, consistent: toBig(verdict[0]) === 1n, firstMismatch: toBig(verdict[1]) };

  const { mismatch, route, hits } = replay(d, turns, values);
  report.route = route;
  report.values = values;
  report.moves = turns.map((t) => ({ dest: t.dest, action: t.action }));
  report.check('every route cell, clue and hit follows the spec, replayed independently', mismatch.length === 0, mismatch.slice(0, 3).map((m) => `word ${m}`).join(', '));
  // Spec §4, finish: a hit ends the chase, so only the last turn may hit. An opened chase still Active is one
  // whose 8th turn opened the record before anyone called finish.
  const firstHit = hits.indexOf(true);
  const implied = firstHit >= 0 ? (firstHit === turns.length - 1 ? ['Caught'] : []) : turns.length === STEPS ? ['Escaped'] : ['GaveUp', 'TimedOut'];
  report.check(`the status (${chase.status}) is what the record implies`, implied.includes(chase.status) || (chase.status === 'Active' && turns.length === STEPS && implied.length > 0), implied.join(' or ') || 'a hit before the last turn');
  if (finishHit !== null) report.check('the finish call’s hit bit is the record’s last hit', finishHit === (hits.at(-1) ?? false));
  const first = mismatch.length === 0 ? (1n << 256n) - 1n : typeof mismatch[0] === 'number' ? BigInt(mismatch[0]) : null;
  report.check(
    'the contract reached the same verdict, at the same word',
    report.audit.consistent === (mismatch.length === 0) && (first === null || report.audit.firstMismatch === first),
    report.audit.consistent ? 'consistent' : `inconsistent at word ${report.audit.firstMismatch}`,
  );
  report.check('the contract records the same verdict', chase.verdict === (report.audit.consistent ? 'consistent' : 'inconsistent'));
  return report;
}

// ───────────────────────────────── output ─────────────────────────────────

function print(report) {
  console.log(`\nChase ${report.chase}${report.status ? `: ${report.status}, ${report.turns} turns` : ''}`);
  for (const c of report.checks) console.log(`  ${c.ok ? '✓' : '✗'} ${c.name}${c.detail ? ` (${c.detail})` : ''}`);
  if (report.note) console.log(`  note: ${report.note}`);
  if (report.route) console.log(`  route: ${report.route.map(cellName).join(' → ')}`);
  if (report.audit) console.log(`  audit: ${report.audit.tx}`);
}

/**
 * Does the examiner catch cheating? Takes a real audited chase and forges its signed record one value at a time:
 * the legality bit, every other value of every clue and hit, every other cell for every route word, a word that is
 * not a single cell, and a truncated record. A forged clue, hit or legality bit must always be caught. A forged
 * route cell can only be caught if some clue or the legality bit depended on it; the rest are reported as such.
 */
async function selfTest(chaseId, d) {
  const report = await examine(chaseId, d);
  if (!report.values) {
    console.log(`chase ${idHex(chaseId)} has no audited record to test with`);
    return 2;
  }
  const { values, moves } = report;
  const honest = replay(d, moves, values);
  const caughtBy = (forged) => replay(d, moves, forged).mismatch.length > 0;
  const tally = { legal: [0, 0], clues: [0, 0], playedCells: [0, 0], laterCells: [0, 0] };
  const tryOne = (kind, i, value) => {
    const forged = [...values];
    forged[i] = value;
    tally[kind][1]++;
    if (caughtBy(forged)) tally[kind][0]++;
  };
  tryOne('legal', 0, values[0] ^ 1n);
  moves.forEach((m, k) => {
    for (let v = 0n; v <= (m.action === 0 ? 3n : 1n); v++) if (v !== values[9 + 2 * k]) tryOne('clues', 9 + 2 * k, v);
    tryOne('clues', 10 + 2 * k, values[10 + 2 * k] ^ 1n);
  });
  for (let k = 0; k < STEPS; k++) for (let c = 0; c < 64; c++) if (1n << BigInt(c) !== values[1 + k]) tryOne(k < moves.length ? 'playedCells' : 'laterCells', 1 + k, 1n << BigInt(c));
  const twoCells = caughtBy(values.map((v, i) => (i === 1 ? v | (v === 1n ? 2n : 1n) : v)));
  const truncated = caughtBy(values.slice(0, -1));

  const line = ([caught, total]) => `${caught}/${total}`;
  console.log(`chase ${idHex(chaseId)} (${report.status}, ${moves.length} turns): honest record ${honest.mismatch.length === 0 ? 'passes' : 'FAILS'}`);
  console.log(`  legality bit flipped: ${line(tally.legal)} caught`);
  console.log(`  every other clue and hit value: ${line(tally.clues)} caught`);
  console.log(`  every other cell for a route word the turns used: ${line(tally.playedCells)} caught; the rest explain every clue and the legality bit equally well`);
  console.log(`  every other cell for a route word after the last turn: ${line(tally.laterCells)} caught; the rest keep the route legal, and no clue depended on them`);
  console.log(`  a route word naming two cells: ${twoCells ? 'caught' : 'MISSED'}; truncated record: ${truncated ? 'caught' : 'MISSED'}`);
  const strict = tally.legal[0] === tally.legal[1] && tally.clues[0] === tally.clues[1] && twoCells && truncated;
  return honest.mismatch.length === 0 && strict ? 0 : 1;
}

async function main() {
  // The hash the rules depend on, checked against its published test vectors before anything else.
  if (keccak(new Uint8Array()) !== 'c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470' || keccak(text('abc')) !== '4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45') {
    throw new Error('keccak-256 self-check failed');
  }
  const args = process.argv.slice(2);
  const d = await district();
  if (d.joinWindow !== JOIN_WINDOW || d.turnWindow !== TURN_WINDOW) console.log(`warning: the deployed windows (${d.joinWindow} s, ${d.turnWindow} s) differ from the spec's table`);
  const at = (flag) => {
    const i = args.indexOf(flag);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const parse = (hex) => BigInt('0x' + hex.replace(/^0x/, ''));
  if (at('--self-test')) process.exit(await selfTest(parse(at('--self-test')), d));
  const ids = at('--chase') ? [parse(at('--chase'))] : args.includes('--all') ? (await logs(TOPIC.ChaseSealed)).map((l) => toBig(l.topics[1].slice(2))) : [];
  if (ids.length === 0) {
    console.log('usage: node examiner/getaway.mjs --chase <id> | --all [--json <file>] | --self-test <id>');
    process.exit(2);
  }
  const reports = [];
  for (const id of ids) {
    const report = await examine(id, d);
    reports.push(report);
    print(report);
  }
  const replayed = reports.filter((r) => r.values);
  const failed = reports.filter((r) => r.checks.some((c) => !c.ok && c.name !== 'audited onchain'));
  const counts = Object.fromEntries(STATUS.slice(1).map((s) => [s, reports.filter((r) => r.status === s).length]).filter(([, n]) => n));
  console.log(`\n${reports.length} chase(s) examined ${JSON.stringify(counts)}, ${replayed.length} replayed from their signed record, ${failed.length} with a failed check.`);
  if (at('--json')) {
    writeFileSync(
      at('--json'),
      JSON.stringify({ examinedAt: new Date().toISOString(), arena: ARENA, spec: 'docs/getaway-spec.md', reports }, (_, v) => (typeof v === 'bigint' ? v.toString() : v), 2) + '\n',
    );
  }
  process.exit(failed.length ? 1 : 0);
}

main().catch((error) => {
  console.error(error);
  process.exit(2);
});
