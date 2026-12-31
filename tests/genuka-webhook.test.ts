import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { validWebhookSignature } from '../src/services/genuka-pay.service.js';

test('webhook Genuka Pay : seule la signature exacte du corps brut est acceptée', () => {
  const body = Buffer.from('{"id":"é1"}');
  const good = crypto.createHmac('sha256', 's').update(body).digest('hex');
  assert.equal(validWebhookSignature('s', body, good), true);
  assert.equal(validWebhookSignature('s', Buffer.from('{"id":"é2"}'), good), false);
  assert.equal(validWebhookSignature('autre', body, good), false);
  assert.equal(validWebhookSignature('', body, crypto.createHmac('sha256', '').update(body).digest('hex')), false);
  assert.equal(validWebhookSignature('s', body, undefined), false);
  assert.equal(validWebhookSignature('s', undefined, good), false);
});
