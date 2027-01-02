import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dayOf, lastDays } from '../src/utils/days.js';

test('jours à Douala : minuit local et changement d’année', () => {
  assert.equal(dayOf(new Date('2026-12-31T22:59:00Z')), '2026-12-31');
  assert.equal(dayOf(new Date('2026-12-31T23:00:00Z')), '2027-01-01');
  assert.deepEqual(lastDays(3, new Date('2026-12-31T23:30:00Z')), ['2026-12-30', '2026-12-31', '2027-01-01']);
});
