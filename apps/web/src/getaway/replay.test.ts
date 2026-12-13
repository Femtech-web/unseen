// The Getaway replay's explanation of each turn: where the hider was, and why the hunter's square did or did not
// count. Uses real Sepolia chases (route and moves from the opened record).
//   make test-replay
import assert from 'node:assert/strict';
import { test } from 'node:test';
import en from '../i18n/locales/en.json';
import es from '../i18n/locales/es.json';
import fr from '../i18n/locales/fr.json';
import ko from '../i18n/locales/ko.json';
import vi from '../i18n/locales/vi.json';
import zhHans from '../i18n/locales/zh-Hans.json';
import { replay, routeTurns, turnNote, turnsLabel, type Move } from './route';

/** A1 is the top-left square, as the examiner names them. */
const at = (name: string): number => 'ABCDEFGH'.indexOf(name[0]!) + 8 * (Number(name.slice(1)) - 1);
const route = (...names: string[]) => names.map(at);
const moves = (...steps: string[]): Move[] => steps.map((s) => ({ dest: at(s.replace('*', '')), action: s.endsWith('*') ? 'catch' : 'scan' }));

const ROUTE = route('A1', 'B1', 'C1', 'C2', 'C3', 'D3', 'E3', 'E4');

test('chase 6359cbfae0304568: the friend walked the route backwards and every square was the wrong turn', () => {
  const results = replay(ROUTE, moves('A6', 'B5', 'D5', 'E4', 'E3', 'C3', 'C1', 'C2'));
  assert.ok(results.every((r) => !r.hit));
  assert.deepEqual(
    results.map((r) => turnNote(ROUTE, r)),
    [
      null,
      null,
      null,
      { kind: 'ahead', square: '8' },
      { kind: 'ahead', square: '7' },
      { kind: 'left', square: '5' }, // the closest call: one square from D3, on the square left a turn earlier
      { kind: 'left', square: '3' },
      { kind: 'left', square: '4' },
    ]
  );
});

test('chase a1ea8bf430b59e74: a net on a square already left misses', () => {
  const results = replay(ROUTE, moves('A6', 'B5', 'D5', 'E4', 'D3', 'C2', 'C3*', 'C1'));
  assert.equal(results[6]!.action, 'catch');
  assert.equal(results[6]!.hit, false);
  assert.deepEqual(turnNote(ROUTE, results[6]!), { kind: 'left', square: '5' });
  assert.deepEqual(turnNote(ROUTE, results[4]!), { kind: 'ahead', square: '6' });
});

test('a net beside the hider catches it, and says so', () => {
  const [beside, onIt] = replay(route('A1', 'B1'), moves('A2*', 'B1*'));
  assert.equal(beside!.hit, true);
  assert.deepEqual(turnNote(route('A1', 'B1'), beside!), { kind: 'netNext' });
  assert.equal(onIt!.hit, true);
  assert.equal(turnNote(route('A1', 'B1'), onIt!), null);
});

test('stepping onto the hider needs no note; neither does a square off the route', () => {
  const r = route('A1', 'B1', 'C1');
  const [found, off] = replay(r, moves('A1', 'H8'));
  assert.equal(found!.hit, true);
  assert.equal(turnNote(r, found!), null);
  assert.equal(turnNote(r, off!), null);
});

test('waits are labelled as the board numbers them, and a square left and revisited later counts as left', () => {
  const r = route('A1', 'B1', 'B1', 'C1', 'B1');
  assert.deepEqual(routeTurns(r).get(at('B1')), [2, 3, 5]);
  assert.equal(turnsLabel([2, 3, 5]), '2·3·5');
  assert.equal(turnsLabel([1, 2, 3, 4]), '1–4');
  const fourth = replay(r, moves('H8', 'H8', 'H8', 'B1'))[3]!;
  assert.equal(fourth.hit, false);
  assert.deepEqual(turnNote(r, fourth), { kind: 'left', square: '2·3·5' });
});

test('every language explains every turn, for the hunter, the hider and anyone watching', () => {
  const locales: Record<string, Record<string, unknown>> = { en, es, fr, ko, vi, 'zh-Hans': zhHans };
  for (const [locale, messages] of Object.entries(locales))
    for (const role of ['hunter', 'hider', 'viewer'])
      for (const part of ['where', 'left', 'ahead', 'netNext', 'rule']) {
        const message = messages[`getaway.replay.${role}.${part}`];
        assert.equal(typeof message, 'string', `${locale}: getaway.replay.${role}.${part}`);
        if (part === 'left' || part === 'ahead') assert.match(message as string, /\{square\}/);
        if (part === 'where') assert.match(message as string, /\{turn\}/);
      }
});
