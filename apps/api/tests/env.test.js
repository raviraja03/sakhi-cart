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
    const env = parseEnv({ NODE_ENV: 'production', DATABASE_URL: 'postgres://u:p@db/x', CORS_ORIGINS: 'https://sakhicart.example' });
    assert.equal(env.swaggerEnabled, false, 'API docs are off in production unless enabled explicitly');
    assert.equal(env.logLevel, 'info');
  });

  it('parses the proxy and origin settings', () => {
    const env = parseEnv({ CORS_ORIGINS: 'http://a.test, http://b.test', TRUST_PROXY: '1' });
    assert.deepEqual(env.http.corsOrigins, ['http://a.test', 'http://b.test']);
    assert.equal(env.http.trustProxy, 1);
  });
});
