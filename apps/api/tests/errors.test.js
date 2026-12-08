import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import request from 'supertest';
import { ConnectionError, UniqueConstraintError } from 'sequelize';
import { z } from 'zod';
import { errorHandler, toApiError } from '../src/middleware/errorHandler.js';
import { requestId } from '../src/middleware/requestId.js';
import { createRateLimiter } from '../src/middleware/security.js';
import { validate } from '../src/middleware/validate.js';
import { ApiError } from '../src/utils/ApiError.js';

describe('centralised error handling', () => {
  it('maps database and library errors to safe API errors', () => {
    assert.equal(toApiError(new UniqueConstraintError({ message: 'dup' })).status, 409);
    assert.equal(toApiError(new ConnectionError(new Error('ECONNREFUSED 10.0.0.5:5432'))).status, 503);
    const unknown = toApiError(new Error('secret connection string postgres://u:p@h/db'));
    assert.equal(unknown.status, 500);
    assert.ok(!unknown.message.includes('postgres://'));
  });

  it('never returns stack traces or internal messages for unexpected errors', async () => {
    const app = express();
    app.use(requestId);
    app.get('/boom', () => {
      throw new Error('password=hunter2 at /srv/app/secret.js');
    });
    app.get('/async-boom', async () => {
      throw new ApiError(422, 'RULE', 'Not allowed.', { fields: { a: 'bad' } });
    });
    app.use(errorHandler);

    const res = await request(app).get('/boom').expect(500);
    assert.equal(res.body.error.code, 'INTERNAL_ERROR');
    assert.ok(!JSON.stringify(res.body).includes('hunter2'));
    assert.ok(!JSON.stringify(res.body).includes('secret.js'));

    const handled = await request(app).get('/async-boom').expect(422); // Express 5 forwards async rejections
    assert.deepEqual(handled.body.error, { code: 'RULE', message: 'Not allowed.', fields: { a: 'bad' } });
  });

  it('validate() coerces, strips defaults in and rejects unknown keys', async () => {
    const app = express();
    app.use(express.json());
    app.post('/items', validate({ body: { name: z.string().min(2), qty: z.coerce.number().int().default(1) } }), (req, res) => res.json(req.valid.body));
    app.use(errorHandler);
    const ok = await request(app).post('/items').send({ name: 'ab' }).expect(200);
    assert.deepEqual(ok.body, { name: 'ab', qty: 1 });
    const bad = await request(app).post('/items').send({ name: 'a', extra: true }).expect(400);
    assert.ok(bad.body.error.fields['name']);
    assert.match(bad.body.error.fields['body'] ?? bad.body.error.fields[''] ?? JSON.stringify(bad.body.error.fields), /Unknown field|extra/);
  });

  it('rate limiter answers 429 in the standard envelope', async () => {
    const app = express();
    app.use(requestId);
    app.use(createRateLimiter({ windowMs: 60_000, limit: 2 }));
    app.get('/x', (_req, res) => res.json({ ok: true }));
    app.use(errorHandler);
    await request(app).get('/x').expect(200);
    await request(app).get('/x').expect(200);
    const limited = await request(app).get('/x').expect(429);
    assert.equal(limited.body.error.code, 'RATE_LIMITED');
    assert.ok(limited.headers['ratelimit'] || limited.headers['ratelimit-policy']);
  });
});
