import assert from 'node:assert/strict';
import { test } from 'node:test';
import { currentMonth, currentPlan } from '../src/utils/plans.js';
import { cleanContacts, shouldReply } from '../src/utils/reply-rules.js';

test('offre expirée ou inconnue : retour à Découverte', () => {
  const now = new Date('2026-12-31T12:00:00Z');
  assert.equal(currentPlan({ plan: 'PRO', planUntil: null }, now).id, 'PRO');
  assert.equal(currentPlan({ plan: 'PRO', planUntil: new Date('2027-01-01') }, now).id, 'PRO');
  assert.equal(currentPlan({ plan: 'PRO', planUntil: new Date('2026-12-30') }, now).id, 'DECOUVERTE');
  assert.equal(currentPlan({ plan: 'toString', planUntil: null }, now).id, 'DECOUVERTE');
  assert.equal(currentMonth(new Date('2026-12-31T23:30:00Z')), '2027-01');
});

test('contacts : à qui l\'agent répond', () => {
  const list = ['699000001', '237677000002'];
  assert.equal(shouldReply('ALL', list, ''), true);
  assert.equal(shouldReply('PAUSED', [], '237699000001'), false);
  assert.equal(shouldReply('ONLY', list, '237699000001'), true);
  assert.equal(shouldReply('ONLY', list, '237677000002'), true);
  assert.equal(shouldReply('ONLY', list, '237699999999'), false);
  assert.equal(shouldReply('EXCEPT', list, '237699000001'), false);
  assert.equal(shouldReply('EXCEPT', list, '237699999999'), true);
  assert.equal(shouldReply('ONLY', list, ''), false);
});

test('nettoyage des numéros', () => {
  assert.deepEqual(cleanContacts(['+237 699 00 00 01', '00237699000001']), ['237699000001']);
  assert.equal(cleanContacts(['12']), null);
  assert.equal(cleanContacts('699000001'), null);
});
