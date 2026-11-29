// Experiment: does a fourth scan band (COOL 4–5 vs COLD 6+) fix the dead first turn without killing skill?
import {
  Belief,
  DISTRICT_ONE,
  RULES,
  cells,
  legalDestinations,
  manhattan,
  moveTarget,
  netMask,
  has,
  seededRng,
  startHunt,
  playTurn,
  deductionHunter,
  type HunterView,
} from '@blackops/rules';

type Bands = number[]; // inclusive upper radii, e.g. [1,3] → 3 bands, [1,3,5] → 4 bands
const bandOf = (t: number, h: number, b: Bands) => {
  const d = manhattan(t, h);
  const i = b.findIndex((r) => d <= r);
  return i === -1 ? b.length : i;
};

function run(b: Bands, maxTurns: number, listens: boolean, hunts: number, seed: number) {
  const rng = seededRng(seed);
  let caught = 0,
    turnsSum = 0,
    deadFirst = 0,
    coldStreak = 0,
    scans = 0,
    farScans = 0;
  for (let i = 0; i < hunts; i++) {
    let s = startHunt(DISTRICT_ONE, Math.floor(rng() * 8));
    let p = new Float64Array(64);
    for (const c of DISTRICT_ONE.spawns) p[c] = 1 / 8;
    let netsLeft = RULES.nets;
    for (let t = 0; t < maxTurns; t++) {
      // greedy deduction: net if mass ≥ .5 or nets would go unused, else scan where expected entropy is lowest
      const view: HunterView = { map: DISTRICT_ONE, level: s.level, hunter: s.hunter, turn: t, netsLeft };
      const dests = cells(legalDestinations(DISTRICT_ONE, s.hunter));
      let bestNet = { d: s.hunter, m: -1 };
      for (const d of dests) {
        let m = 0;
        for (let c = 0; c < 64; c++) if (has(netMask(d), c)) m += p[c]!;
        if (m > bestNet.m) bestNet = { d, m };
      }
      const mustUse = netsLeft > 0 && netsLeft >= maxTurns - t;
      let dest: number, action: 'scan' | 'catch';
      if (netsLeft > 0 && (bestNet.m >= 0.5 || mustUse)) {
        dest = bestNet.d;
        action = 'catch';
      } else {
        let best = { d: s.hunter, e: Infinity };
        for (const d of dests) {
          const mass = new Array(b.length + 1).fill(0);
          for (let c = 0; c < 64; c++) if (p[c]! > 0) mass[bandOf(c, d, b)] += p[c]!;
          let e = 0;
          for (let k = 0; k <= b.length; k++) {
            if (mass[k] <= 0) continue;
            let h = 0;
            for (let c = 0; c < 64; c++)
              if (p[c]! > 0 && bandOf(c, d, b) === k) {
                const q = p[c]! / mass[k];
                h -= q * Math.log2(q);
              }
            e += mass[k] * h;
          }
          let dist = 0;
          for (let c = 0; c < 64; c++) dist += p[c]! * manhattan(d, c);
          if (e + 0.05 * dist < best.e) best = { d, e: e + 0.05 * dist };
        }
        dest = best.d;
        action = 'scan';
      }
      const draw = Math.floor(rng() * 4);
      const before = s.target;
      const hit = action === 'catch' && has(netMask(dest), before);
      if (action === 'scan') {
        scans++;
        const band = bandOf(before, dest, b);
        if (band === b.length) farScans++;
        if (t === 0 && band === b.length) deadFirst++;
        if (listens) for (let c = 0; c < 64; c++) if (bandOf(c, dest, b) !== band) p[c] = 0;
      } else {
        netsLeft--;
        if (!hit) for (let c = 0; c < 64; c++) if (has(netMask(dest), c)) p[c] = 0;
      }
      if (hit) {
        caught++;
        turnsSum += t + 1;
        break;
      }
      const tot = p.reduce((a, v) => a + v, 0);
      p = Float64Array.from(p, (v) => v / tot);
      const q = new Float64Array(64);
      for (let c = 0; c < 64; c++) if (p[c]! > 0) for (let r = 0; r < 4; r++) q[moveTarget(DISTRICT_ONE, c, dest, r)]! += p[c]! / 4;
      p = q;
      s = { ...s, hunter: dest, target: moveTarget(DISTRICT_ONE, before, dest, draw), turn: t + 1 };
    }
  }
  return {
    capture: ((100 * caught) / hunts).toFixed(1) + '%',
    turns: (turnsSum / Math.max(1, caught)).toFixed(2),
    coldFirstScan: ((100 * deadFirst) / hunts).toFixed(0) + '%',
    coldShare: ((100 * farScans) / Math.max(1, scans)).toFixed(0) + '%',
  };
}
for (const [name, b] of [
  ['3 bands (≤1, 2–3, 4+)', [1, 3]],
  ['4 bands (≤1, 2–3, 4–5, 6+)', [1, 3, 5]],
] as [string, Bands][]) {
  for (const turns of [10, 8]) {
    console.log(
      name.padEnd(28),
      `${turns} turns`,
      'listen',
      JSON.stringify(run(b, turns, true, 2000, 3)),
      'deaf',
      run(b, turns, false, 2000, 3).capture
    );
  }
}
