#!/usr/bin/env node
// Independent examiner for HuntArena hunts. Written from docs/spec.md alone: it imports nothing from the
// contracts or packages/rules, needs no keys and no dependencies (Node 18+), and reads only public Sepolia data.
//
//   node examiner/examine.mjs --hunt 8          examine one hunt
//   node examiner/examine.mjs --all             every hunt, plus randomness frequencies
//   node examiner/examine.mjs --all --json out.json

import { writeFileSync } from 'node:fs';

const ARENA = '0xdf6B3f81C81c6172d836050Ce8C39efb4681eD11';
const ARENA_BLOCK = 12238184;
const ACL = '0xf0Ffdc93b7E186bC2f8CB3dAA75D86d1930A433D';
// Archive-capable first: some public nodes prune old logs.
const RPCS = ['https://sepolia.gateway.tenderly.co', 'https://ethereum-sepolia-rpc.publicnode.com'];

// keccak256 of each signature (spec §5); check them with any keccak tool.
const SELECTOR = {
  walk: '0xfc98512e',
  hunterStart: '0xfbf48b68',
  spawns: '0x8291de53',
  huntCount: '0x47a279a6',
  huntOf: '0x08842e30',
  turnOf: '0xd8147025',
  targetHandle: '0x3fcc166c',
  audit: '0xc347027b',
  isAllowed: '0x82027b6d',
  isAllowedForDecryption: '0xc0d02943',
};
const TOPIC = {
  HuntStarted: '0x857db0f02c8e43f9cb1d4cac317e98f47a7913aa8d34eb39cee6ec11897764c5',
  TurnPlayed: '0x4d085873cb860bfcd292015f34ce54641f1976c090ae4e2139498c18bcdb90de',
  HuntEnded: '0x28c3ac2e080fa051b23c0d69ebf991c6798d538607d465eb7d0296ef9839b8f1',
  HuntAudited: '0x913c358b94dcb8bc81910ea7eef079e9c82b45ec69f60d450eb1616febfc7f53',
};
const STATUS = ['none', 'active', 'captured', 'escaped', 'abandoned'];
const LEVEL = ['Package', 'Lookout', 'Courier'];

// Spec §2.
const MAX_TURNS = 8;
const NETS = 3;
const SPAWN_COUNT = 8;
const DRAW_BOUND = 4;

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
const call = (to, data) => rpc('eth_call', [{ to, data }, 'latest']);

/** A dynamic `bytes` or `T[]` argument at a word offset within ABI data. */
function dynamicAt(all, offsetWord) {
  const start = Number(toBig(all[offsetWord])) / 32;
  const length = Number(toBig(all[start]));
  return { start: start + 1, length };
}

async function logs(topic, huntId) {
  const latest = Number(await rpc('eth_blockNumber', []));
  const out = [];
  for (let from = ARENA_BLOCK; from <= latest; from += 9_000) {
    const to = Math.min(latest, from + 8_999);
    const found = await rpc('eth_getLogs', [{ address: ARENA, fromBlock: '0x' + from.toString(16), toBlock: '0x' + to.toString(16), topics: [topic, '0x' + word(huntId)] }]);
    out.push(...found);
  }
  return out;
}

// ──────────────────────────────── the rules ────────────────────────────────
// Implemented from docs/spec.md §1–§3.

const rowOf = (c) => Math.floor(c / 8);
const colOf = (c) => c % 8;
const distance = (a, b) => Math.abs(rowOf(a) - rowOf(b)) + Math.abs(colOf(a) - colOf(b));
const isStreet = (walk, c) => ((walk >> BigInt(c)) & 1n) === 1n;

function neighbour(c, dir) {
  const r = rowOf(c) + [-1, 0, 1, 0][dir];
  const k = colOf(c) + [0, 1, 0, -1][dir];
  return r < 0 || r > 7 || k < 0 || k > 7 ? null : r * 8 + k;
}

function reachable(walk, from, steps) {
  let frontier = new Set([from]);
  for (let i = 0; i < steps; i++) {
    const next = new Set(frontier);
    for (const c of frontier) for (let dir = 0; dir < 4; dir++) {
      const n = neighbour(c, dir);
      if (n !== null && isStreet(walk, n)) next.add(n);
    }
    frontier = next;
  }
  return frontier;
}

function move(walk, target, hunter, draw) {
  for (let k = 0; k < 4; k++) {
    const n = neighbour(target, (draw + k) % 4);
    if (n !== null && isStreet(walk, n) && distance(n, hunter) > 1) return n;
  }
  return target;
}

const runs = (level, target, hunter) => (level === 0 ? false : level === 2 ? true : distance(target, hunter) <= 3);

/** Spec §3–§4 over a signed record: the words that disagree with the rules, the true path, the draws, the hits. */
export function replay(d, level, turns, values) {
  const mismatch = [];
  const spawnIndex = Number(values[0]);
  if (spawnIndex >= SPAWN_COUNT) return { mismatch: ['word 0 (spawn index)'], path: [], draws: [], hits: 0, spawnIndex };
  let target = d.spawns[spawnIndex];
  if (values[1] !== 1n << BigInt(target)) mismatch.push('word 1 (start)');
  const path = [target];
  const draws = [];
  let hits = 0;
  turns.forEach((t, k) => {
    const base = 2 + 4 * k;
    const draw = Number(values[base]);
    draws.push(draw);
    if (draw >= DRAW_BOUND) mismatch.push(`word ${base} (draw)`);
    const hit = t.action === 0 ? target === t.dest : distance(target, t.dest) <= 1;
    const result = t.action === 0 ? [1, 3, 5].filter((r) => distance(target, t.dest) <= r).length : hit ? 1 : 0;
    if (values[base + 1] !== BigInt(result)) mismatch.push(`word ${base + 1} (turn ${k + 1} result)`);
    if (values[base + 2] !== (hit ? 1n : 0n)) mismatch.push(`word ${base + 2} (turn ${k + 1} hit)`);
    if (!hit && draw < DRAW_BOUND && runs(level, target, t.dest)) target = move(d.walk, target, t.dest, draw);
    if (values[base + 3] !== 1n << BigInt(target)) mismatch.push(`word ${base + 3} (turn ${k + 1} position)`);
    if (hit) hits++;
    path.push(target);
  });
  if (values.length !== 2 + 4 * turns.length) mismatch.push(`record length ${values.length}`);
  return { mismatch, path, draws, hits, spawnIndex };
}

// ───────────────────────────────── examine ─────────────────────────────────

class Report {
  constructor(huntId) {
    this.huntId = huntId;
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
  const [walk, start, spawns] = await Promise.all([call(ARENA, SELECTOR.walk), call(ARENA, SELECTOR.hunterStart), call(ARENA, SELECTOR.spawns)]);
  const spawnMask = toBig(words(spawns)[0]);
  return {
    walk: toBig(words(walk)[0]),
    hunterStart: Number(toBig(words(start)[0])),
    spawns: Array.from({ length: SPAWN_COUNT }, (_, k) => Number((spawnMask >> BigInt(8 * k)) & 0xffn)),
  };
}

export async function examine(huntId, d) {
  const report = new Report(huntId);
  const of = words(await call(ARENA, SELECTOR.huntOf + word(huntId)));
  const hunt = { player: toAddress(of[0]), level: Number(toBig(of[1])), turns: Number(toBig(of[3])), nets: Number(toBig(of[4])), status: STATUS[Number(toBig(of[5]))], verdict: Number(toBig(of[6])) };
  report.hunt = hunt;
  if (!report.check('the hunt exists', hunt.status !== 'none')) return report;

  const turns = [];
  for (let t = 0; t < hunt.turns; t++) {
    const w = words(await call(ARENA, SELECTOR.turnOf + word(huntId) + word(t)));
    turns.push({ dest: Number(toBig(w[0])), action: Number(toBig(w[1])), draw: '0x' + w[2], result: '0x' + w[3], hit: '0x' + w[4], after: '0x' + w[5] });
  }

  // Sequencing: what the events say happened, in order, matches the stored turns.
  const [started] = await logs(TOPIC.HuntStarted, huntId);
  report.check('started by the recorded player, at the recorded level', started && toAddress(started.topics[2].slice(2)) === hunt.player && Number(toBig(words(started.data)[0])) === hunt.level);
  const played = (await logs(TOPIC.TurnPlayed, huntId)).map((l) => {
    const w = words(l.data);
    return { turn: Number(toBig(w[0])), dest: Number(toBig(w[1])), action: Number(toBig(w[2])), result: '0x' + w[3], hit: '0x' + w[4] };
  });
  report.check(
    'one TurnPlayed per turn, numbered 1, 2, 3 … and matching the stored turns',
    played.length === turns.length && played.every((p, i) => p.turn === i + 1 && p.dest === turns[i].dest && p.action === turns[i].action && p.result === turns[i].result && p.hit === turns[i].hit),
    `${played.length} events, ${turns.length} stored`,
  );

  // Legal play (spec §3.1–3.2).
  let at = d.hunterStart;
  let illegal = null;
  for (const [i, t] of turns.entries()) {
    if (!reachable(d.walk, at, 2).has(t.dest) || (t.action !== 0 && t.action !== 1)) illegal ??= i + 1;
    at = t.dest;
  }
  const nets = turns.filter((t) => t.action === 1).length;
  report.check('every move is within 2 street steps, with a known action', illegal === null, illegal ? `turn ${illegal}` : '');
  report.check(`at most ${NETS} nets and ${MAX_TURNS} turns`, nets <= NETS && nets === hunt.nets && turns.length <= MAX_TURNS, `${nets} nets, ${turns.length} turns`);

  if (hunt.status === 'active') {
    // Still in play: the secret must be unreadable by anyone, including the player (spec §5).
    const target = '0x' + words(await call(ARENA, SELECTOR.targetHandle + word(huntId)))[0];
    const allowed = async (h, who) => toBig(words(await call(ACL, SELECTOR.isAllowed + h.slice(2) + word(BigInt(who))))[0]) === 1n;
    const publicly = async (h) => toBig(words(await call(ACL, SELECTOR.isAllowedForDecryption + h.slice(2)))[0]) === 1n;
    report.check('live target: the player may not decrypt it', !(await allowed(target, hunt.player)));
    report.check('live target: not open to public decryption', !(await publicly(target)));
    report.check('live target: only the arena may compute with it', await allowed(target, ARENA));
    for (const [i, t] of turns.entries()) {
      if (t.action === 0) report.check(`turn ${i + 1}: the clue is the player's alone`, (await allowed(t.result, hunt.player)) && !(await publicly(t.result)));
      report.check(`turn ${i + 1}: position and draw stay sealed`, !(await publicly(t.after)) && !(await publicly(t.draw)));
    }
    return report;
  }

  // Ended: the record must match the stored handles (spec §4).
  const [ended] = await logs(TOPIC.HuntEnded, huntId);
  if (!report.check('the hunt ended onchain and opened its record', ended)) return report;
  const ew = words(ended.data);
  const arr = dynamicAt(ew, 2);
  const handles = ew.slice(arr.start, arr.start + arr.length).map((w) => '0x' + w);
  const expected = [];
  for (const t of turns) expected.push(t.draw, t.result, t.hit, t.after);
  report.check('the record lists exactly the stored handles, in order', handles.length === 2 + 4 * turns.length && handles.slice(2).every((h, i) => h === expected[i]));
  report.check('ended with the recorded status and turn count', STATUS[Number(toBig(ew[0]))] === hunt.status && Number(toBig(ew[1])) === turns.length);

  const [audited] = await logs(TOPIC.HuntAudited, huntId);
  if (!audited) {
    report.check('audited onchain', false, 'no audit yet: anyone can submit one (contracts/evm/scripts/settle.ts)');
    return report;
  }
  // The audit transaction carried the KMS-signed cleartexts; it only succeeded because checkSignatures accepted them.
  const tx = await rpc('eth_getTransactionByHash', [audited.transactionHash]);
  const aw = words(tx.input.slice(10));
  report.check('the audit call is for this hunt', tx.input.startsWith(SELECTOR.audit) && toBig(aw[0]) === BigInt(huntId));
  const clear = dynamicAt(aw, 1);
  const values = aw.slice(clear.start, clear.start + clear.length / 32).map(toBig);
  report.audit = { tx: audited.transactionHash, onchainVerdict: toBig(words(audited.data)[0]) === 1n ? 'consistent' : 'inconsistent' };

  // Replay (spec §3) over the signed values.
  const { mismatch, path, draws, hits, spawnIndex } = replay(d, hunt.level, turns, values);
  report.spawnIndex = spawnIndex;
  report.path = path;
  report.draws = draws;
  report.values = values;
  report.turnInputs = turns.map((t) => ({ dest: t.dest, action: t.action }));
  report.check('spawn index is in 0–7', spawnIndex < SPAWN_COUNT, String(spawnIndex));
  report.check('every clue, hit and move follows the spec, replayed independently', mismatch.length === 0, mismatch.slice(0, 3).join(', '));

  // Win and loss (spec §3, End).
  const lastHit = turns.length > 0 && values[4 + 4 * (turns.length - 1)] === 1n;
  const outcome =
    hunt.status === 'captured' ? lastHit && hits === 1 : hunt.status === 'escaped' ? hits === 0 && turns.length === MAX_TURNS : hits === 0;
  report.check(`the status (${hunt.status}) is what the record implies`, outcome);
  report.check('the contract reached the same verdict', report.audit.onchainVerdict === (mismatch.length === 0 ? 'consistent' : 'inconsistent'), report.audit.onchainVerdict);
  return report;
}

// ───────────────────────────────── output ─────────────────────────────────

function print(report) {
  const h = report.hunt;
  console.log(`\nHunt ${report.huntId}${h ? `: ${LEVEL[h.level] ?? '?'}, ${h.status}, ${h.turns} turns` : ''}`);
  for (const c of report.checks) console.log(`  ${c.ok ? '✓' : '✗'} ${c.name}${c.detail ? ` (${c.detail})` : ''}`);
  if (report.path) console.log(`  path: ${report.path.map((c) => `${'ABCDEFGH'[c % 8]}${Math.floor(c / 8) + 1}`).join(' → ')}`);
  if (report.audit) console.log(`  audit: ${report.audit.tx}`);
}

/**
 * Does the examiner catch cheating? Takes a real audited hunt and changes one signed value at a time: every
 * change must show up as a mismatch, or the examiner would have passed a forged record.
 */
async function selfTest(huntId, d) {
  const report = await examine(huntId, d);
  if (!report.values) {
    console.log(`hunt ${huntId} has no audited record to test with`);
    return 2;
  }
  const honest = replay(d, report.hunt.level, report.turnInputs, report.values);
  let caught = 0;
  const inert = [];
  const missed = [];
  report.values.forEach((value, i) => {
    const forged = [...report.values];
    forged[i] = i === 0 ? (value + 1n) % BigInt(SPAWN_COUNT) : value === 0n ? 1n : value === 1n ? 0n : value ^ 1n;
    const result = replay(d, report.hunt.level, report.turnInputs, forged);
    if (result.mismatch.length > 0) caught++;
    // A draw the rules never consulted (the Package, a capture turn) or that picks the same exit changes nothing:
    // no replay can see it, and only the KMS signature the audit checked vouches for it.
    else if (i >= 2 && (i - 2) % 4 === 0 && result.path.every((c, k) => c === honest.path[k])) inert.push(i);
    else missed.push(i);
  });
  const shorter = replay(d, report.hunt.level, report.turnInputs, report.values.slice(0, -1)).mismatch.length > 0;
  console.log(`hunt ${huntId}: honest record ${honest.mismatch.length === 0 ? 'passes' : 'FAILS'}`);
  console.log(`  ${caught}/${report.values.length} single-value forgeries caught by replay`);
  if (inert.length) console.log(`  ${inert.length} changed a draw the hunt never depended on (words ${inert.join(', ')}): only the KMS signature vouches for those`);
  console.log(`  ${missed.length} forgeries missed${missed.length ? ` (words ${missed.join(', ')})` : ''}`);
  console.log(`  truncated record ${shorter ? 'caught' : 'MISSED'}`);
  return honest.mismatch.length === 0 && missed.length === 0 && shorter ? 0 : 1;
}

/** Pearson's chi-square of counts against a uniform distribution. */
function chiSquare(counts) {
  const total = counts.reduce((a, b) => a + b, 0);
  const expected = total / counts.length;
  return counts.reduce((sum, n) => sum + (n - expected) ** 2 / expected, 0);
}

async function main() {
  const args = process.argv.slice(2);
  const jsonAt = args.indexOf('--json');
  const huntAt = args.indexOf('--hunt');
  const d = await district();
  const count = Number(toBig(words(await call(ARENA, SELECTOR.huntCount))[0]));
  const selfAt = args.indexOf('--self-test');
  if (selfAt >= 0) process.exit(await selfTest(Number(args[selfAt + 1]), d));
  const ids = huntAt >= 0 ? [Number(args[huntAt + 1])] : args.includes('--all') ? Array.from({ length: count }, (_, i) => i + 1) : [];
  if (ids.length === 0) {
    console.log('usage: node examiner/examine.mjs --hunt <id> | --all [--json <file>] | --self-test <id>');
    process.exit(2);
  }

  const reports = [];
  for (const id of ids) {
    const report = await examine(id, d);
    reports.push(report);
    print(report);
  }

  const audited = reports.filter((r) => r.draws);
  const spawnCounts = Array(SPAWN_COUNT).fill(0);
  const drawCounts = Array(DRAW_BOUND).fill(0);
  for (const r of audited) {
    spawnCounts[r.spawnIndex]++;
    for (const x of r.draws) drawCounts[x]++;
  }
  if (audited.length > 1) {
    console.log(`\nRandomness across ${audited.length} audited hunts (a frequency check, not a proof):`);
    console.log(`  spawn index counts ${JSON.stringify(spawnCounts)}  chi² = ${chiSquare(spawnCounts).toFixed(2)} (7 degrees of freedom; 14.07 is the 5% line)`);
    console.log(`  draw counts ${JSON.stringify(drawCounts)}  chi² = ${chiSquare(drawCounts).toFixed(2)} (3 degrees of freedom; 7.81 is the 5% line)`);
  }

  const failed = reports.filter((r) => !r.passed && r.hunt?.status !== 'active' && r.checks.some((c) => !c.ok && c.name !== 'audited onchain'));
  console.log(`\n${reports.length} hunt(s) examined, ${audited.length} replayed from their signed record, ${failed.length} with a failed check.`);
  if (jsonAt >= 0) {
    writeFileSync(
      args[jsonAt + 1],
      JSON.stringify({ examinedAt: new Date().toISOString(), arena: ARENA, spec: 'docs/spec.md', reports, randomness: { spawnCounts, drawCounts } }, (_, v) => (typeof v === 'bigint' ? v.toString() : v), 2) + '\n',
    );
  }
  process.exit(failed.length ? 1 : 0);
}

main().catch((error) => {
  console.error(error);
  process.exit(2);
});
