import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canBuy, currentMonth, currentPlan, extendedUntil, MAX_PAYMENT, planPrice, PlanId, PLANS } from '../src/utils/plans.js';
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
  assert.equal(extendedUntil({ plan: 'DECOUVERTE', planUntil: null }, 'PRO', 12, now).toISOString().slice(0, 10), '2027-12-31');
  assert.equal(extendedUntil({ plan: 'PRO', planUntil: new Date('2026-12-01') }, 'PRO', 1, now).toISOString().slice(0, 10), '2027-01-31');
});

test('passage à une offre plus grande : la valeur du temps restant est gardée', () => {
  const now = new Date('2026-12-01T12:00:00Z');
  // 70 jours de Commerce à 15 000 = 30 jours de Pro à 35 000, en plus du mois acheté
  const until = extendedUntil({ plan: 'COMMERCE', planUntil: new Date(now.getTime() + 70 * 86_400_000) }, 'PRO', 1, now);
  assert.equal(until.toISOString().slice(0, 10), '2027-01-31');
  // Vers une offre plus petite (administration seulement), rien n'est converti
  assert.equal(extendedUntil({ plan: 'PRO', planUntil: until }, 'COMMERCE', 1, now).toISOString().slice(0, 10), '2027-01-01');
});

test('durées : plus on paie longtemps, moins le mois coûte cher', () => {
  assert.deepEqual([1, 3, 6, 12].map((m) => planPrice('COMMERCE', m)), [15000, 40500, 76500, 144000]);
  assert.deepEqual([1, 3, 6, 12].map((m) => planPrice('PRO', m)), [35000, 94500, 178500, 336000]);
  assert.equal(planPrice('PRO', 2), null);
  for (const id of Object.keys(PLANS) as PlanId[]) assert.ok(planPrice(id, 6)! <= MAX_PAYMENT);
});
