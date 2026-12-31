import assert from 'node:assert/strict';
import test from 'node:test';
import { computeWallet, netReceived } from '../src/utils/wallet.js';

const now = Date.UTC(2027, 0, 20);
const ago = (days: number) => new Date(now - days * 86_400_000);

test('montant net : celui de Genuka Pay, sinon une estimation', () => {
  assert.equal(netReceived(10_000, [{ status: 'FAILED', net_amount: null }, { status: 'SUCCESS', net_amount: '9675' }]), 9675);
  assert.equal(netReceived(10_000), 9675);
  assert.equal(netReceived(10_000, [{ status: 'SUCCESS', net_amount: null }]), 9675);
  assert.equal(netReceived(10_000, [{ status: 'SUCCESS', net_amount: 99_999 }]), 10_000);
});

test('solde : les paiements récents ne sont pas retirables', () => {
  const credits = [{ amount: 5000, at: ago(20) }, { amount: 3000, at: ago(2) }];
  const w = computeWallet(credits, 1000, 14, now);
  assert.deepEqual([w.total, w.available, w.held], [7000, 4000, 3000]);
  assert.equal(w.nextRelease?.getTime(), now + 12 * 86_400_000);
  assert.equal(computeWallet(credits, 5000, 14, now).available, 0);
  assert.equal(computeWallet([], 0, 14, now).nextRelease, null);
});
