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
    assert.throws(() => parseEnv({ ...base, ...secrets, NOTIFY_SMS_PROVIDER: 'log' }), /NOTIFY_SMS_PROVIDER/);
    const env = parseEnv({ ...base, ...secrets });
    // No message (and so no one-time code) leaves the server until a provider is chosen and configured.
    assert.deepEqual([env.messaging.email, env.messaging.sms, env.messaging.whatsapp], ['disabled', 'disabled', 'disabled']);
    assert.equal(env.swaggerEnabled, false, 'API docs are off in production unless enabled explicitly');
    assert.equal(env.logLevel, 'info');
  });

  it('refuses live payment keys without explicit approval, even in production, and anywhere outside production', () => {
    const prod = {
      NODE_ENV: 'production', DATABASE_URL: 'postgres://u:p@db/x', CORS_ORIGINS: 'https://sakhicart.example',
      JWT_ACCESS_SECRET: 'a'.repeat(40), OTP_HMAC_SECRET: 'b'.repeat(40), DATA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
    };
    const live = { RAZORPAY_KEY_ID: 'rzp_live_Abc123', RAZORPAY_KEY_SECRET: 's'.repeat(20), RAZORPAY_WEBHOOK_SECRET: 'w'.repeat(20) };
    assert.throws(() => parseEnv({ ...prod, ...live }), /PAYMENTS_LIVE_APPROVED/);
    assert.throws(() => parseEnv({ ...prod, ...live, PAYMENTS_LIVE_APPROVED: 'false' }), /PAYMENTS_LIVE_APPROVED/);
    assert.equal(parseEnv({ ...prod, ...live, PAYMENTS_LIVE_APPROVED: 'true' }).payments.razorpay.live, true);
    assert.throws(() => parseEnv({ NODE_ENV: 'development', ...live, PAYMENTS_LIVE_APPROVED: 'true' }), /LIVE key/);
    // Test keys need no approval.
    assert.equal(parseEnv({ ...prod, ...live, RAZORPAY_KEY_ID: 'rzp_test_Abc123' }).payments.razorpay.live, false);
  });

  it('runs the background jobs in the API process unless RUN_JOBS=false', () => {
    assert.equal(parseEnv({}).jobs.inline, true);
    assert.equal(parseEnv({ RUN_JOBS: 'false' }).jobs.inline, false);
  });

  it('refuses a half-configured message provider and keeps credentials server-side', () => {
    assert.throws(() => parseEnv({ NOTIFY_EMAIL_PROVIDER: 'smtp' }), /SMTP_HOST, EMAIL_FROM/);
    assert.throws(() => parseEnv({ NOTIFY_SMS_PROVIDER: 'msg91', MSG91_AUTH_KEY: 'k'.repeat(20) }), /MSG91_SENDER_ID/);
    assert.throws(() => parseEnv({ NOTIFY_WHATSAPP_PROVIDER: 'meta' }), /WHATSAPP_ACCESS_TOKEN/);
    const env = parseEnv({ NOTIFY_SMS_PROVIDER: 'msg91', MSG91_AUTH_KEY: 'k'.repeat(20), MSG91_SENDER_ID: 'SAKHIC' });
    assert.equal(env.messaging.sms, 'msg91');
    assert.equal(env.messaging.email, 'log', 'development defaults to the log outbox');
  });

  it('parses the proxy and origin settings', () => {
    const env = parseEnv({ CORS_ORIGINS: 'http://a.test, http://b.test', TRUST_PROXY: '1' });
    assert.deepEqual(env.http.corsOrigins, ['http://a.test', 'http://b.test']);
    assert.equal(env.http.trustProxy, 1);
  });
});
