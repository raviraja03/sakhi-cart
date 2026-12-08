import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { env } from '../src/config/env.js';
import { hashIdentifier, maskDestination, normalizePhone, parseIdentifier, slugify } from '../src/modules/auth/normalize.js';
import { passwordProblem, hashPassword, verifyPassword } from '../src/modules/auth/passwords.js';
import { generateRefreshToken, hashRefreshToken, signAccessToken, verifyAccessToken } from '../src/modules/auth/tokens.js';

describe('identifier normalisation', () => {
  it('accepts Indian and international mobile formats', () => {
    for (const v of ['9876543210', '98765 43210', '+91 98765-43210', '919876543210', '+919876543210']) {
      assert.equal(normalizePhone(v), '+919876543210', v);
    }
    assert.equal(normalizePhone('+14155550123'), '+14155550123');
    for (const v of ['12345', '5876543210', 'abc', '+0123456789', '']) assert.equal(normalizePhone(v), null, v);
  });

  it('tells e-mail from phone and lower-cases e-mail', () => {
    assert.deepEqual(parseIdentifier('  Asha@Example.COM '), { type: 'email', value: 'asha@example.com' });
    assert.deepEqual(parseIdentifier('9876543210'), { type: 'phone', value: '+919876543210' });
    assert.equal(parseIdentifier('not an identifier'), null);
    assert.equal(parseIdentifier('a@b'), null);
  });

  it('masks destinations and never exposes them in a hash', () => {
    assert.equal(maskDestination({ type: 'email', value: 'asha@example.com' }), 'a***@example.com');
    assert.equal(maskDestination({ type: 'phone', value: '+919876543210' }), '+91******10');
    assert.match(hashIdentifier('Asha@Example.com'), /^[0-9a-f]{64}$/);
    assert.equal(hashIdentifier('A@b.co'), hashIdentifier('a@b.co'));
    assert.equal(slugify('  Sunehri Dhaaga Collective! '), 'sunehri-dhaaga-collective');
  });
});

describe('passwords', () => {
  it('enforces length, byte limit and obvious weaknesses', () => {
    assert.match(passwordProblem('short'), /at least 10/);
    assert.match(passwordProblem('a'.repeat(73)), /at most 72/);
    assert.match(passwordProblem('ü'.repeat(40)), /at most 72/, 'multi-byte characters count as bytes');
    assert.match(passwordProblem('aaaaaaaaaaaa'), /repeat/);
    assert.match(passwordProblem('asha-is-great-1', { identifiers: ['asha@example.com'] }), /include your name/);
    assert.equal(passwordProblem('Correct-Horse-9!'), null);
    assert.match(passwordProblem('Correct-Ho1', { kind: 'staff' }), /at least 12/);
  });

  it('hashes with bcrypt and verifies without revealing missing accounts', async () => {
    const hash = await hashPassword('Correct-Horse-9!');
    assert.notEqual(hash, 'Correct-Horse-9!');
    assert.match(hash, /^\$2[aby]\$/);
    assert.equal(await verifyPassword('Correct-Horse-9!', hash), true);
    assert.equal(await verifyPassword('wrong', hash), false);
    assert.equal(await verifyPassword('anything', null), false, 'unknown user is always false');
  });
});

describe('tokens', () => {
  const claims = { userId: '11111111-1111-4111-8111-111111111111', sessionId: '22222222-2222-4222-8222-222222222222', audience: 'customer' };

  it('signs short-lived tokens that carry identity only, no roles or permissions', () => {
    const payload = verifyAccessToken(signAccessToken(claims));
    assert.equal(payload.sub, claims.userId);
    assert.equal(payload.sid, claims.sessionId);
    assert.equal(payload.aud, 'customer');
    assert.ok(payload.exp - payload.iat <= 3600, 'access tokens are short-lived');
    assert.equal(payload.roles, undefined);
    assert.equal(payload.permissions, undefined);
  });

  it('rejects tampered, foreign-secret, "none" algorithm and expired tokens', () => {
    const good = signAccessToken(claims);
    const [h, p, s] = good.split('.');
    assert.throws(() => verifyAccessToken(`${h}.${p}.${s.slice(0, -2)}xx`), /Invalid authentication token/);
    assert.throws(() => verifyAccessToken(jwt.sign({ sid: 'x', aud: 'admin' }, 'a-different-secret-of-sufficient-length-123456', { subject: 'u', issuer: 'sakhi-cart-api' })), /Invalid/);
    const none = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${p}.`;
    assert.throws(() => verifyAccessToken(none), /Invalid/);
    const expired = jwt.sign({ sid: 's', aud: 'customer' }, env.auth.accessSecret, { subject: 'u', issuer: 'sakhi-cart-api', expiresIn: -5 });
    assert.throws(() => verifyAccessToken(expired), (e) => e.code === 'TOKEN_EXPIRED' && e.status === 401);
    const wrongIssuer = jwt.sign({ sid: 's', aud: 'customer' }, env.auth.accessSecret, { subject: 'u', issuer: 'someone-else' });
    assert.throws(() => verifyAccessToken(wrongIssuer), /Invalid/);
  });

  it('creates unguessable single-use refresh tokens stored only as hashes', () => {
    const a = generateRefreshToken();
    assert.ok(a.length >= 43);
    assert.notEqual(a, generateRefreshToken());
    assert.match(hashRefreshToken(a), /^[0-9a-f]{64}$/);
    assert.notEqual(hashRefreshToken(a), a);
  });
});
