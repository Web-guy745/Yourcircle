import test from 'node:test';
import assert from 'node:assert/strict';
import { splitEqual, splitWeighted, formatMoney, parseMoneyToCents, netDebts, debtsFromEvents, rotationSchedule, aggregateProgress, TEMPLATES } from '../src/lib/logic.js';

test('splitEqual sums exactly with remainder first', () => {
  assert.deepEqual(splitEqual(24000, 4), [6000, 6000, 6000, 6000]);
  assert.deepEqual(splitEqual(100, 3), [34, 33, 33]);
  assert.equal(splitEqual(999, 7).reduce((a, b) => a + b, 0), 999);
});
test('splitWeighted sums exactly', () => {
  const parts = splitWeighted(1000, [1, 2, 3]);
  assert.equal(parts.reduce((a, b) => a + b, 0), 1000);
});
test('money formatting is global dollar style', () => {
  assert.equal(formatMoney(24000), '$240');
  assert.equal(formatMoney(1234), '$12.34');
  assert.equal(parseMoneyToCents('$240'), 24000);
  assert.equal(parseMoneyToCents('nope'), null);
});
test('netDebts collapses a cycle', () => {
  const payments = netDebts([
    { from: 'a', to: 'b', cents: 1000 },
    { from: 'b', to: 'c', cents: 1000 },
    { from: 'c', to: 'a', cents: 1000 },
  ]);
  assert.deepEqual(payments, []);
});
test('debtsFromEvents uses unpaid shares only', () => {
  const debts = debtsFromEvents([{ kind: 'split', payerId: 'ada', shares: [
    { memberId: 'ada', cents: 6000, paid: true },
    { memberId: 'you', cents: 6000, paid: false },
    { memberId: 'zara', cents: 6000, paid: true },
  ] }]);
  assert.deepEqual(debts, [{ from: 'you', to: 'ada', cents: 6000 }]);
});
test('rotation schedule pot and order', () => {
  const rounds = rotationSchedule(['a', 'b', 'c'], 5000);
  assert.equal(rounds.length, 3);
  assert.equal(rounds[0].potCents, 15000);
  assert.equal(rounds[2].recipientId, 'c');
});
test('aggregate progress label', () => {
  assert.equal(aggregateProgress(2, 5).label, '2 of 5 in · 40%');
});
test('templates use global wording', () => {
  const text = JSON.stringify(TEMPLATES).toLowerCase();
  assert.ok(!text.includes('ajo'));
  assert.ok(text.includes('savings rotation'));
});
