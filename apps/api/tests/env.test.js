import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseEnv } from '../src/config/env.js';

describe('environment configuration', () => {
  it('applies safe defaults and treats empty values as unset', () => {
    const env = parseEnv({ NODE_ENV: 'development', SEED_ADMIN_PASSWORD: '', DATABASE_URL: '' });
    assert.equal(env.port, 4000);
    assert.equal(env.swaggerEnabled, true);
    assert.equal(env.seed.adminPassword, undefined);
  });

  it('rejects invalid values with a readable message', () => {
    assert.throws(() => parseEnv({ PORT: 'abc' }), /PORT/);
    assert.throws(() => parseEnv({ DATABASE_URL: 'not a url' }), /DATABASE_URL/);
  });

  it('is strict in production', () => {
    assert.throws(() => parseEnv({ NODE_ENV: 'production' }), /DATABASE_URL/);
    assert.throws(
      () => parseEnv({ NODE_ENV: 'production', DATABASE_URL: 'postgres://u:p@db/x', CORS_ORIGINS: '*' }),
      /CORS_ORIGINS/,
    );
    const base = { NODE_ENV: 'production', DATABASE_URL: 'postgres://u:p@db/x', CORS_ORIGINS: 'https://sakhicart.example' };
    assert.throws(() => parseEnv(base), /JWT_ACCESS_SECRET/);
    assert.throws(() => parseEnv({ ...base, JWT_ACCESS_SECRET: 'short', OTP_HMAC_SECRET: 'short' }), /32/);
    const secrets = { JWT_ACCESS_SECRET: 'a'.repeat(40), OTP_HMAC_SECRET: 'b'.repeat(40), DATA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64') };
    assert.throws(() => parseEnv({ ...base, JWT_ACCESS_SECRET: 'a'.repeat(40), OTP_HMAC_SECRET: 'b'.repeat(40) }), /DATA_ENCRYPTION_KEY/);
    assert.throws(() => parseEnv({ ...base, ...secrets, DATA_ENCRYPTION_KEY: 'c2hvcnQ=' }), /32 random bytes/);
    assert.throws(() => parseEnv({ ...base, ...secrets, OTP_DELIVERY: 'log' }), /OTP_DELIVERY/);
    const env = parseEnv({ ...base, ...secrets });
    assert.equal(env.auth.otpDelivery, 'disabled');
    assert.equal(env.swaggerEnabled, false, 'API docs are off in production unless enabled explicitly');
    assert.equal(env.logLevel, 'info');
  });

  it('parses the proxy and origin settings', () => {
    const env = parseEnv({ CORS_ORIGINS: 'http://a.test, http://b.test', TRUST_PROXY: '1' });
    assert.deepEqual(env.http.corsOrigins, ['http://a.test', 'http://b.test']);
    assert.equal(env.http.trustProxy, 1);
  });
});
