// The public Solo Hunt page: a finished hunt replayed from its public moves and opened record, and told to someone
// watching. Fixtures are real Sepolia hunts; their record words are the cleartexts of each hunt's onchain audit.
//   make test-hunt-page
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DISTRICT_ONE, LEVELS, manhattan } from '@blackops/rules';
import en from '../i18n/locales/en.json';
import es from '../i18n/locales/es.json';
import fr from '../i18n/locales/fr.json';
import ko from '../i18n/locales/ko.json';
import vi from '../i18n/locales/vi.json';
import zhHans from '../i18n/locales/zh-Hans.json';
import { chaseLine } from '../words';
import { frameAt, replayRecord } from './record';

/** Hunt 13 (audit 0x548d…208e): the Package, found on turn 7. */
const HUNT_13 = {
  level: LEVELS.package,
  moves: [
    { hunter: 40, action: 0 },
    { hunter: 33, action: 0 },
    { hunter: 35, action: 0 },
    { hunter: 36, action: 0 },
    { hunter: 36, action: 0 },
    { hunter: 20, action: 0 },
    { hunter: 18, action: 0 },
  ],
  clear: [
    3n,
    262144n,
    1n,
    1n,
    0n,
    262144n,
    2n,
    2n,
    0n,
    262144n,
    0n,
    2n,
    0n,
    262144n,
    1n,
    1n,
    0n,
    262144n,
    1n,
    1n,
    0n,
    262144n,
    0n,
    2n,
    0n,
    262144n,
    2n,
    3n,
    1n,
    262144n,
  ],
};

/** Hunt 5 (audit 0xfe23…4336): the Courier, which moves every turn, found on turn 5. */
const HUNT_5 = {
  level: LEVELS.courier,
  moves: [
    { hunter: 40, action: 0 },
    { hunter: 33, action: 0 },
    { hunter: 35, action: 0 },
    { hunter: 37, action: 0 },
    { hunter: 30, action: 0 },
  ],
  clear: [5n, 1073741824n, 0n, 0n, 0n, 2147483648n, 0n, 0n, 0n, 8388608n, 1n, 0n, 0n, 2147483648n, 1n, 2n, 0n, 1073741824n, 1n, 3n, 1n, 1073741824n],
};

test('hunt 13 replays consistently from its public moves and opened record', () => {
  const check = replayRecord(HUNT_13.level, HUNT_13.moves, HUNT_13.clear);
  assert.equal(check.consistent, true);
  assert.equal(check.records.length, 7);
  assert.equal(check.records.at(-1)!.hit, true);
  assert.ok(check.records.slice(0, -1).every((r) => !r.hit));
  assert.ok(
    check.records.every((r) => r.targetAfter === DISTRICT_ONE.spawns[check.spawnIndex]),
    'the Package never moves'
  );
});

test('hunt 5: the Courier moves every turn, and the replay follows it', () => {
  const check = replayRecord(HUNT_5.level, HUNT_5.moves, HUNT_5.clear);
  assert.equal(check.consistent, true);
  const moved = check.records.slice(0, -1).filter((r) => r.targetAfter !== r.targetBefore).length;
  assert.ok(moved > 0);
  for (let step = 0; step <= check.records.length; step++) {
    const f = frameAt(check, step);
    assert.equal(f.trail.length, step + 1);
    assert.equal(f.outcomes.length, step);
    assert.equal(f.hunter, step === 0 ? DISTRICT_ONE.hunterStart : HUNT_5.moves[step - 1]!.hunter);
    assert.equal(f.target, step === 0 ? DISTRICT_ONE.spawns[check.spawnIndex] : check.records[step - 1]!.targetAfter);
  }
});

test('a forged record word is caught by the replay', () => {
  const forged = [...HUNT_13.clear];
  forged[3] = forged[3]! + 1n; // turn 1's clue
  assert.equal(replayRecord(HUNT_13.level, HUNT_13.moves, forged).consistent, false);
  assert.equal(replayRecord(HUNT_13.level, HUNT_13.moves.slice(0, 6), HUNT_13.clear).consistent, false);
});

test('the lines speak to the viewer about "the hunter", and the player still hears "you"', () => {
  const check = replayRecord(HUNT_5.level, HUNT_5.moves, HUNT_5.clear);
  const first = check.records[0]!;
  const away = manhattan(first.targetBefore, first.hunter);
  const viewer = chaseLine(check.records, HUNT_5.level, 1, 'viewer');
  assert.match(viewer, /^Turn 1: the hunter heard \w+, \d+ squares? away\. It moved \w+\.$/);
  assert.ok(viewer.includes(`${away} square`));
  assert.match(chaseLine(check.records, HUNT_5.level, 1), /^Turn 1: you heard /);
  assert.equal(chaseLine(check.records, HUNT_5.level, check.records.length, 'viewer'), 'Turn 5: the hunter stepped right onto it.');
  assert.equal(chaseLine(check.records, HUNT_5.level, check.records.length), 'Turn 5: you stepped right onto it.');
});

test('every language has the page and the viewer lines', () => {
  const keys = Object.keys(en).filter((k) => k.startsWith('hunt.public.') || k.startsWith('replay.viewer.') || k.startsWith('knew.solo.viewer.'));
  assert.equal(keys.length, 21);
  const locales: Record<string, Record<string, unknown>> = { es, fr, ko, vi, 'zh-Hans': zhHans };
  for (const [locale, messages] of Object.entries(locales)) for (const key of keys) assert.ok(key in messages, `${locale}: ${key}`);
});
