import assert from 'node:assert/strict';
import { test } from 'node:test';
import jwt from 'jsonwebtoken';
import { createResetToken, isResetTokenValid, resetTokenUserId } from '../src/utils/reset-token.js';

const user = { id: 'u1', password: 'hash-1' };

test('lien de réinitialisation : valable une fois, pour un seul compte', () => {
  const token = createResetToken('s', user);
  assert.equal(resetTokenUserId(token), 'u1');
  assert.equal(isResetTokenValid('s', token, user), true);
  assert.equal(isResetTokenValid('s', token, { ...user, password: 'hash-2' }), false);
  assert.equal(isResetTokenValid('s', token, { ...user, id: 'u2' }), false);
  assert.equal(isResetTokenValid('autre', token, user), false);
});

test('refuse un lien expiré, une session et un texte quelconque', () => {
  const expired = jwt.sign({ sub: 'u1' }, 'reset:s:hash-1', { expiresIn: -1 });
  assert.equal(isResetTokenValid('s', expired, user), false);
  assert.equal(isResetTokenValid('s', jwt.sign({ userId: 'u1' }, 's'), user), false);
  assert.equal(resetTokenUserId('nimporte'), null);
});
