// Does thinking win? Reference players of rising skill, run over the real rules for all three Solo Hunt levels and
// for Getaway, plus the checks for unfair starts, dominant openings and routes that always escape.
//   make skill   (pnpm --filter @blackops/scripts skill --hunts 2000 --seed 1 --out ../docs/results/skill-<date>.json)
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  BAND_COUNT,
  Belief,
  CELLS,
  DIRS,
  DISTRICT_ONE,
  LEVEL_ORDER,
  RULES,
  cells,
  deductionHunter,
  has,
  legalDestinations,
  netMask,
  playTurn,
  randomHunter,
  scanBand,
  seededRng,
  startHunt,
  step,
  streetDistance,
  type Action,
  type Band,
  type Cell,
  type HunterPolicy,
  type HunterView,
  type Level,
  type Mask,
  type Rng,
} from '@blackops/rules';

const { values } = parseArgs({
  args: process.argv.slice(2).filter((a) => a !== '--'),
  options: { hunts: { type: 'string', default: '3000' }, seed: { type: 'string', default: '1' }, out: { type: 'string' } },
});
const HUNTS = Number(values.hunts);
const SEED = Number(values.seed);
const map = DISTRICT_ONE;
const pct = (x: number) => `${(100 * x).toFixed(1)}%`;

/** What any probability over the city offers a policy: Solo's exact Belief, or Getaway's uniform one. */
interface Dist {
  prob(c: Cell): number;
  support(): Cell[];
}

/**
 * A careful newcomer: reads only the yellow squares, the way the board shows them (every square counts the same),
 * and takes the game's own hints. Steps onto yellow when it can, nets when one net covers all of it or a lone
 * square is only in net reach, otherwise walks toward the yellow.
 */
function follow(view: HunterView, dist: Dist): { dest: Cell; action: Action } {
  const yellow = dist.support();
  const legal = cells(legalDestinations(view.map, view.hunter));
  const covers = (d: Cell) => yellow.filter((c) => has(netMask(d), c)).length;
  const bestNet = legal.reduce((a, b) => (covers(b) > covers(a) ? b : a));
  const lastTurn = view.turn === view.level.maxTurns - 1;
  if (view.netsLeft > 0 && (covers(bestNet) === yellow.length || (lastTurn && covers(bestNet) > 0))) return { dest: bestNet, action: 'catch' };
  const onYellow = legal.filter((d) => yellow.includes(d));
  if (onYellow.length) return { dest: onYellow.reduce((a, b) => (dist.prob(b) > dist.prob(a) ? b : a)), action: 'scan' };
  const pull = (d: Cell) => yellow.reduce((s, c) => s + streetDistance(view.map, d, c), 0);
  return { dest: legal.reduce((a, b) => (pull(b) < pull(a) ? b : a)), action: 'scan' };
}

const followerHunter: HunterPolicy = { name: 'yellow-follower', listens: true, decide: (view, belief) => follow(view, belief) };

// ─────────────────────────────── Solo Hunt ───────────────────────────────

interface SoloRun {
  captured: boolean;
  turns: number;
  spawn: number;
  nets: number;
  netHits: number;
}

/**
 * Paired runs: hunt `i` gets the same hideout and the same target draws whichever policy plays it, from a stream of its
 * own; a policy's own randomness comes from a second stream. So two policies differ only by how they play.
 */
const streams = (i: number) => ({ draws: seededRng(SEED * 1_000_003 + i), choices: seededRng((SEED * 1_000_003 + i) ^ 0x9e3779b9) });

function soloHunt(level: Level, policy: HunterPolicy, i: number, opening?: Cell): SoloRun {
  const { draws, choices } = streams(i);
  const spawn = i % map.spawns.length;
  let state = startHunt(map, spawn, level);
  const belief = Belief.initial(map);
  let nets = 0;
  let netHits = 0;
  while (state.status === 'active') {
    const decision = opening !== undefined && state.turn === 0 ? { dest: opening, action: 'scan' as const } : policy.decide(state, belief, choices);
    const next = playTurn(state, decision.dest, decision.action, Math.floor(draws() * RULES.drawBound));
    if (decision.action === 'catch') nets++;
    if (decision.action === 'catch' && next.record.hit) netHits++;
    if (decision.action === 'scan') {
      if (policy.listens) belief.observeScan(decision.dest, next.record.result as Band);
      if (next.state.status !== 'captured') belief.observeStepMiss(decision.dest);
    } else if (!next.record.hit) belief.observeCatchMiss(decision.dest);
    if (next.state.status === 'active') belief.advance(map, decision.dest, level);
    state = next.state;
  }
  return { captured: state.status === 'captured', turns: state.turn, spawn, nets, netHits };
}

function summarize(runs: SoloRun[] | GetawayRun[]) {
  const caught = runs.filter((r) => r.captured);
  const byTurn = new Array<number>(RULES.maxTurns).fill(0);
  for (const r of caught) byTurn[r.turns - 1]!++;
  return {
    captureRate: caught.length / runs.length,
    meanTurns: caught.length ? caught.reduce((s, r) => s + r.turns, 0) / caught.length : null,
    lastThreeTurnsShare: caught.length ? byTurn.slice(-3).reduce((a, b) => a + b, 0) / caught.length : null,
    netsPerHunt: runs.reduce((s, r) => s + r.nets, 0) / runs.length,
    capturesByTurn: byTurn,
  };
}

const solo = LEVEL_ORDER.map((level) => {
  const policies = [randomHunter, followerHunter, deductionHunter(0.5, false), deductionHunter(0.5), deductionHunter(0.8)];
  const all = policies.map((policy) => Array.from({ length: HUNTS }, (_, i) => soloHunt(level, policy, i)));
  const reports = policies.map((policy, k) => {
    const runs = all[k]!;
    const bySpawn = map.spawns.map((_, s) => summarize(runs.filter((r) => r.spawn === s)).captureRate);
    const nets = runs.reduce((n, r) => n + r.nets, 0);
    const netAccuracy = nets ? runs.reduce((n, r) => n + r.netHits, 0) / nets : null;
    return { policy: policy.name, ...summarize(runs), netAccuracy, bySpawn };
  });
  // The same hunts, played by the yellow-follower and the deduction bot: who catches what the other misses?
  const [follower, deduction] = [all[1]!, all[3]!];
  const paired = { both: 0, onlyFollower: 0, onlyDeduction: 0, neither: 0 };
  follower.forEach((f, i) => {
    const d = deduction[i]!;
    paired[f.captured && d.captured ? 'both' : f.captured ? 'onlyFollower' : d.captured ? 'onlyDeduction' : 'neither']++;
  });
  // Every first step a player can take, followed by strong play: does one opening dominate?
  const strong = deductionHunter(0.5);
  const openings = cells(legalDestinations(map, map.hunterStart)).map((cell) => {
    const runs = Array.from({ length: Math.max(400, HUNTS / 4) }, (_, i) => soloHunt(level, strong, i, cell));
    return { cell, captureRate: summarize(runs).captureRate };
  });
  return { level: level.id, reports, paired, openings };
});

// ─────────────────────────────── Getaway ───────────────────────────────
// Mirrors apps/web/src/getaway/route.ts (and GetawayArena): turn t is answered from route[t].

const neighbours = (c: Cell): Cell[] => DIRS.map((d) => step(c, d, map.walk)).filter((n): n is Cell => n !== null);
const stayOrStep = (c: Cell): Cell[] => [c, ...neighbours(c)];

/** The hunter's view of a hider who may wait or take any street each turn, all equally likely. */
class Spread implements Dist {
  private p = new Float64Array(CELLS);
  constructor() {
    for (const s of map.spawns) this.p[s] = 1 / map.spawns.length;
  }
  prob = (c: Cell) => this.p[c]!;
  support = () => Array.from({ length: CELLS }, (_, c) => c).filter((c) => this.p[c]! > 1e-12);
  massIn = (m: Mask) => this.support().reduce((s, c) => s + (has(m, c) ? this.p[c]! : 0), 0);
  private keep(ok: (c: Cell) => boolean) {
    let total = 0;
    for (let c = 0; c < CELLS; c++) if (!ok(c)) this.p[c] = 0;
    for (const v of this.p) total += v;
    for (let c = 0; c < CELLS; c++) this.p[c]! /= total;
  }
  observe(dest: Cell, action: Action, band: Band | null) {
    if (action === 'scan') this.keep((c) => c !== dest && scanBand(c, dest) === band);
    else this.keep((c) => !has(netMask(dest), c));
  }
  advance() {
    const next = new Float64Array(CELLS);
    for (let c = 0; c < CELLS; c++) {
      if (this.p[c] === 0) continue;
      const to = stayOrStep(c);
      for (const n of to) next[n]! += this.p[c]! / to.length;
    }
    this.p = next;
  }
}

type GetawayHunter = { name: string; decide: (view: HunterView, dist: Spread, rng: Rng) => { dest: Cell; action: Action } };

/** Same scoring as the Solo deduction bot: expected entropy left after the clue, a pull toward the mass, nets at 50%. */
function deduce(view: HunterView, dist: Spread): { dest: Cell; action: Action } {
  const legal = cells(legalDestinations(map, view.hunter));
  const net = legal.reduce((a, b) => (dist.massIn(netMask(b)) > dist.massIn(netMask(a)) ? b : a));
  const turnsLeft = view.level.maxTurns - view.turn;
  if (view.netsLeft > 0 && (dist.massIn(netMask(net)) >= 0.5 || view.netsLeft >= turnsLeft)) return { dest: net, action: 'catch' };
  const support = dist.support();
  let best = { dest: view.hunter, score: Infinity };
  for (const dest of legal) {
    const masses = new Array<number>(BAND_COUNT).fill(0);
    for (const c of support) masses[scanBand(c, dest)]! += dist.prob(c);
    let expected = 0;
    for (let band = 0; band < BAND_COUNT; band++) {
      if (masses[band]! <= 0) continue;
      for (const c of support) {
        if (scanBand(c, dest) !== band) continue;
        const q = dist.prob(c) / masses[band]!;
        expected -= masses[band]! * q * Math.log2(q);
      }
    }
    const distance = support.reduce((s, c) => s + dist.prob(c) * streetDistance(map, dest, c), 0);
    const score = expected + 0.05 * distance - 4 * dist.prob(dest);
    if (score < best.score) best = { dest, score };
  }
  return { dest: best.dest, action: 'scan' };
}

const hunters: GetawayHunter[] = [
  { name: 'random', decide: (view, _d, rng) => randomHunter.decide(view, Belief.initial(map), rng) },
  { name: 'yellow-follower', decide: (view, dist) => follow(view, dist) },
  { name: 'deduction', decide: (view, dist) => deduce(view, dist) },
];

const pick = <T>(xs: readonly T[], rng: Rng): T => xs[Math.floor(rng() * xs.length)]!;
const far = (c: Cell) => streetDistance(map, map.hunterStart, c);

/** Hider styles a first-time planner might use. Every route they make is legal. */
const hiders: { name: string; route: (rng: Rng) => Cell[] }[] = [
  { name: 'stays put', route: (rng) => new Array<Cell>(RULES.maxTurns).fill(pick(map.spawns, rng)) },
  {
    name: 'wanders',
    route: (rng) => {
      const r = [pick(map.spawns, rng)];
      while (r.length < RULES.maxTurns) r.push(pick(stayOrStep(r.at(-1)!), rng));
      return r;
    },
  },
  {
    name: 'keeps moving',
    route: (rng) => {
      const r = [pick(map.spawns, rng)];
      while (r.length < RULES.maxTurns) {
        const options = neighbours(r.at(-1)!).filter((n) => n !== r.at(-2));
        r.push(pick(options.length ? options : stayOrStep(r.at(-1)!), rng));
      }
      return r;
    },
  },
  {
    name: 'runs away',
    route: (rng) => {
      const r = [pick(map.spawns, rng)];
      while (r.length < RULES.maxTurns) {
        const options = stayOrStep(r.at(-1)!);
        const top = Math.max(...options.map(far));
        r.push(pick(options.filter((o) => far(o) === top), rng));
      }
      return r;
    },
  },
  {
    name: 'mixes it up',
    route: (rng) => {
      const r = [pick(map.spawns, rng)];
      while (r.length < RULES.maxTurns) r.push(rng() < 0.35 ? r.at(-1)! : pick(neighbours(r.at(-1)!), rng));
      return r;
    },
  },
];

interface GetawayRun {
  captured: boolean;
  turns: number;
  nets: number;
}

function chase(route: readonly Cell[], hunter: GetawayHunter, rng: Rng): GetawayRun {
  const dist = new Spread();
  let view: HunterView = { map, level: LEVEL_ORDER[0]!, hunter: map.hunterStart, turn: 0, netsLeft: RULES.nets };
  let nets = 0;
  for (let t = 0; t < RULES.maxTurns; t++) {
    const { dest, action } = hunter.decide(view, dist, rng);
    const target = route[t]!;
    const hit = action === 'scan' ? target === dest : has(netMask(dest), target);
    if (action === 'catch') nets++;
    if (hit) return { captured: true, turns: t + 1, nets };
    dist.observe(dest, action, action === 'scan' ? scanBand(target, dest) : null);
    dist.advance();
    view = { ...view, hunter: dest, turn: t + 1, netsLeft: view.netsLeft - (action === 'catch' ? 1 : 0) };
  }
  return { captured: false, turns: RULES.maxTurns, nets };
}

const getaway = hiders.map((hider) => ({
  hider: hider.name,
  vs: hunters.map((hunter) => {
    const runs = Array.from({ length: HUNTS }, (_, i) => chase(hider.route(streams(i).draws), hunter, streams(i).choices));
    return { hunter: hunter.name, ...summarize(runs) };
  }),
}));

// Every legal route against the deduction hunter (deterministic given the route): is there a hideout or a
// route shape that always escapes?
function* allRoutes(): Generator<Cell[]> {
  const walk = function* (r: Cell[]): Generator<Cell[]> {
    if (r.length === RULES.maxTurns) yield r;
    else for (const n of stayOrStep(r.at(-1)!)) yield* walk([...r, n]);
  };
  for (const s of map.spawns) yield* walk([s]);
}
const strong = hunters[2]!;
const byHideout = new Map<Cell, { routes: number; escaped: number }>();
const byWaits = new Map<number, { routes: number; escaped: number }>();
let routes = 0;
let escaped = 0;
for (const route of allRoutes()) {
  const run = chase(route, strong, seededRng(SEED));
  const waits = route.slice(1).filter((c, k) => c === route[k]).length;
  for (const [table, key] of [
    [byHideout, route[0]!],
    [byWaits, waits],
  ] as const) {
    const row = table.get(key) ?? { routes: 0, escaped: 0 };
    row.routes++;
    if (!run.captured) row.escaped++;
    table.set(key, row);
  }
  routes++;
  if (!run.captured) escaped++;
}
const allLegal = {
  routes,
  escapeRateVsDeduction: escaped / routes,
  byHideout: [...byHideout].map(([cell, r]) => ({ cell, routes: r.routes, escapeRate: r.escaped / r.routes })),
  byWaits: [...byWaits].sort(([a], [b]) => a - b).map(([waits, r]) => ({ waits, routes: r.routes, escapeRate: r.escaped / r.routes })),
};

// ─────────────────────────────── report ───────────────────────────────

console.log(`Solo Hunt, ${HUNTS} hunts per policy, seed ${SEED}`);
for (const l of solo) {
  console.log(`\n${l.level}`);
  console.log('  policy            capture  mean turns  last 3 turns  nets/hunt  net hits  by hideout');
  for (const r of l.reports)
    console.log(
      `  ${r.policy.padEnd(16)} ${pct(r.captureRate).padStart(7)}  ${(r.meanTurns?.toFixed(2) ?? '-').padStart(10)}  ${(r.lastThreeTurnsShare === null ? '-' : pct(r.lastThreeTurnsShare)).padStart(12)}  ${r.netsPerHunt.toFixed(2).padStart(9)}  ${(r.netAccuracy === null ? '-' : pct(r.netAccuracy)).padStart(8)}  ${r.bySpawn.map((x) => pct(x)).join(' ')}`
    );
  console.log(`  same hunts, follower vs deduction@0.5: both ${l.paired.both}, only follower ${l.paired.onlyFollower}, only deduction ${l.paired.onlyDeduction}, neither ${l.paired.neither}`);
  const rates = l.openings.map((o) => o.captureRate);
  console.log(`  openings (strong play after): ${l.openings.length} first steps, ${pct(Math.min(...rates))} to ${pct(Math.max(...rates))}`);
}
console.log(`\nGetaway, ${HUNTS} chases per pairing`);
console.log(`  hider style     ${hunters.map((h) => h.name.padStart(16)).join('')}`);
for (const g of getaway) console.log(`  ${g.hider.padEnd(14)} ${g.vs.map((v) => pct(v.captureRate).padStart(16)).join('')}`);
console.log(`\nAll ${routes} legal routes vs deduction: ${pct(allLegal.escapeRateVsDeduction)} escape`);
console.log(`  by hideout: ${allLegal.byHideout.map((h) => `${h.cell}:${pct(h.escapeRate)}`).join(' ')}`);
console.log(`  by waits:   ${allLegal.byWaits.map((w) => `${w.waits}:${pct(w.escapeRate)}`).join(' ')}`);

if (values.out) {
  const out = resolve(process.cwd(), values.out);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify({ map: map.id, rules: RULES, hunts: HUNTS, seed: SEED, solo, getaway, allLegal }, null, 2) + '\n');
  console.log(`\nwrote ${out}`);
}

