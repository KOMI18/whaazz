import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canBuy, currentMonth, currentPlan, extendedUntil } from '../src/utils/plans.js';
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

test('achat : renouveler ou monter, jamais écraser une offre plus grande ou sans échéance', () => {
  const now = new Date('2026-12-31T12:00:00Z');
  const later = new Date('2027-01-10T12:00:00Z');
  assert.equal(canBuy({ plan: 'DECOUVERTE', planUntil: null }, 'DECOUVERTE', now), false);
  assert.equal(canBuy({ plan: 'DECOUVERTE', planUntil: null }, 'COMMERCE', now), true);
  assert.equal(canBuy({ plan: 'PRO', planUntil: later }, 'PRO', now), true);
  assert.equal(canBuy({ plan: 'PRO', planUntil: later }, 'COMMERCE', now), false);
  assert.equal(canBuy({ plan: 'PRO', planUntil: new Date('2026-12-01') }, 'COMMERCE', now), true);
  assert.equal(canBuy({ plan: 'BUSINESS', planUntil: null }, 'BUSINESS', now), false);
  assert.equal(extendedUntil({ plan: 'PRO', planUntil: later }, 'PRO', 1, now).toISOString().slice(0, 10), '2027-02-10');
  assert.equal(extendedUntil({ plan: 'COMMERCE', planUntil: later }, 'PRO', 1, now).toISOString().slice(0, 10), '2027-01-31');
});
