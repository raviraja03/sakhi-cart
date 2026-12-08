import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { models } from '../src/db/models/index.js';
import { clearTransactionalData, prepareDatabase, sequelize } from './helpers/db.js';
import { PASSWORD, bearer, makeAccount, resetRoleCache, signIn } from './helpers/auth.js';

const app = createApp();
const refresh = (agent, audience = 'customer', headers = {}) => agent.post('/api/v1/auth/refresh').set(headers).send({ audience });
const me = (token) => request(app).get('/api/v1/me').set(bearer(token));

describe('sessions, refresh rotation and revocation', () => {
  before(prepareDatabase);
  beforeEach(async () => { await clearTransactionalData(); resetRoleCache(); });
  after(async () => { await clearTransactionalData(); await sequelize.close(); });

  it('rejects missing, malformed, tampered and expired access tokens', async () => {
    const user = await makeAccount();
    const { token, sessionId } = await signIn(app, 'customer', user);
    await me(token).expect(200);
    await request(app).get('/api/v1/me').expect(401);
    await request(app).get('/api/v1/me').set({ Authorization: 'Bearer nonsense' }).expect(401);
    await me(`${token.slice(0, -3)}abc`).expect(401);
    const forged = jwt.sign({ sub: user.id, sid: sessionId, aud: 'customer' }, 'x'.repeat(40), { expiresIn: 60 });
    await me(forged).expect(401);
    const none = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from(JSON.stringify({ sub: user.id, sid: sessionId, aud: 'customer' })).toString('base64url')}.`;
    await me(none).expect(401);
    const expired = jwt.sign({ sub: user.id, sid: sessionId, aud: 'customer' }, env.auth.accessSecret, { expiresIn: -10 });
    const res = await me(expired).expect(401);
    assert.equal(res.body.error.code, 'TOKEN_EXPIRED');
  });

  it('keeps privileges out of the token: it carries only subject, session and audience', async () => {
    const { token } = await signIn(app, 'admin', await makeAccount({ roles: ['SUPER_ADMIN'] }));
    const claims = jwt.decode(token);
    assert.deepEqual(Object.keys(claims).sort(), ['aud', 'exp', 'iat', 'iss', 'sid', 'sub']);
    assert.equal(claims.exp - claims.iat, env.auth.accessTtlSeconds);
  });

  it('refuses a token minted for another portal', async () => {
    const admin = await makeAccount({ roles: ['SUPER_ADMIN'] });
    const { token, sessionId } = await signIn(app, 'admin', admin);
    const swapped = jwt.sign({ sub: admin.id, sid: sessionId, aud: 'customer' }, env.auth.accessSecret, { expiresIn: 60 });
    await request(app).get('/api/v1/admin/users').set(bearer(swapped)).expect(401);
    await request(app).get('/api/v1/admin/users').set(bearer(token)).expect(200);
  });

  it('rotates the refresh token and issues a working access token', async () => {
    const { agent, token } = await signIn(app, 'customer', await makeAccount());
    const res = await refresh(agent).expect(200);
    assert.ok(res.body.data.accessToken);
    assert.notEqual(res.body.data.accessToken, token);
    await me(res.body.data.accessToken).expect(200);
    const rows = await models.UserSession.count();
    assert.equal(rows, 2, 'the old row is kept (revoked) so reuse can be detected');
    assert.equal(await models.UserSession.count({ where: { revokedAt: null } }), 1);
  });

  it('detects reuse of a rotated token and revokes the whole family', async () => {
    const user = await makeAccount();
    const { agent } = await signIn(app, 'customer', user);
    const stolen = agent.jar.getCookies({ path: '/api/v1/auth', domain: '127.0.0.1', secure: false, script: false }).map((c) => `${c.name}=${c.value}`).join('; ');
    const first = await refresh(agent).expect(200);
    await sequelize.query("UPDATE user_sessions SET revoked_at = revoked_at - interval '1 minute' WHERE revoked_reason = 'ROTATED'");
    const replay = await request(app).post('/api/v1/auth/refresh').set('Cookie', stolen).send({ audience: 'customer' }).expect(401);
    assert.equal(replay.body.error.code, 'INVALID_REFRESH_TOKEN');
    assert.equal(await models.UserSession.count({ where: { userId: user.id, revokedAt: null } }), 0);
    await me(first.body.data.accessToken).expect(401); // even the legitimate newest session is dead
    assert.ok(await models.AuditLog.findOne({ where: { action: 'auth.refresh_token_reuse_detected' } }));
  });

  it('tolerates a double-submit inside the grace window without killing the family', async () => {
    const { agent } = await signIn(app, 'customer', await makeAccount());
    const cookie = agent.jar.getCookies({ path: '/api/v1/auth', domain: '127.0.0.1', secure: false, script: false }).map((c) => `${c.name}=${c.value}`).join('; ');
    await refresh(agent).expect(200);
    const again = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie).send({ audience: 'customer' });
    assert.equal(again.status, 401);
    assert.equal(await models.UserSession.count({ where: { revokedAt: null } }), 1, 'the family survives');
  });

  it('enforces idle and absolute lifetimes', async () => {
    const { agent } = await signIn(app, 'customer', await makeAccount());
    await sequelize.query("UPDATE user_sessions SET absolute_expires_at = now() - interval '1 second'");
    await refresh(agent).expect(401);
    const second = await signIn(app, 'customer', await makeAccount());
    await sequelize.query("UPDATE user_sessions SET expires_at = now() - interval '1 second' WHERE revoked_at IS NULL");
    await refresh(second.agent).expect(401);
  });

  it('will not refresh a session for a suspended user, and kills the access token too', async () => {
    const user = await makeAccount();
    const { agent, token } = await signIn(app, 'customer', user);
    await user.update({ status: 'SUSPENDED' });
    await me(token).expect(401);
    await refresh(agent).expect((r) => assert.ok([401, 403].includes(r.status)));
  });

  it('does not accept the refresh cookie of one portal for another', async () => {
    const { agent } = await signIn(app, 'customer', await makeAccount());
    await refresh(agent, 'admin').expect(401);
    await refresh(agent, 'seller').expect(401);
  });

  it('applies the Origin check to cookie endpoints', async () => {
    const { agent } = await signIn(app, 'customer', await makeAccount());
    const evil = await refresh(agent, 'customer', { Origin: 'https://evil.example' }).expect(403);
    assert.ok(['UNTRUSTED_ORIGIN', 'CORS_ORIGIN_DENIED'].includes(evil.body.error.code));
    await agent.post('/api/v1/auth/logout').set({ Origin: 'https://evil.example' }).send({ audience: 'customer' }).expect(403);
    await refresh(agent, 'customer', { Origin: env.http.corsOrigins[0] }).expect(200);
  });

  it('logs out: revokes the session, clears the cookie, and the access token dies at once', async () => {
    const { agent, token } = await signIn(app, 'customer', await makeAccount());
    const out = await agent.post('/api/v1/auth/logout').send({ audience: 'customer' }).expect(204);
    assert.match(out.headers['set-cookie'][0], /sc_rt_customer=;/);
    await me(token).expect(401);
    await refresh(agent).expect(401);
    await agent.post('/api/v1/auth/logout').send({ audience: 'customer' }).expect(204); // idempotent
  });

  it('logs out everywhere, and one user cannot end another user\'s sessions', async () => {
    const [a, b] = [await makeAccount(), await makeAccount()];
    const a1 = await signIn(app, 'customer', a);
    const a2 = await signIn(app, 'customer', a);
    const b1 = await signIn(app, 'customer', b);
    await request(app).post('/api/v1/auth/logout-all').set(bearer(a1.token)).expect(200);
    await me(a1.token).expect(401);
    await me(a2.token).expect(401);
    await me(b1.token).expect(200);
  });

  it('changing the password revokes other sessions and keeps the current one', async () => {
    const user = await makeAccount();
    const one = await signIn(app, 'customer', user);
    const two = await signIn(app, 'customer', user);
    const wrong = await request(app).post('/api/v1/me/password').set(bearer(one.token)).send({ currentPassword: 'nope-nope-nope', newPassword: 'Another-Pass-77!' });
    assert.equal(wrong.status, 400);
    await request(app).post('/api/v1/me/password').set(bearer(one.token)).send({ currentPassword: PASSWORD, newPassword: 'Another-Pass-77!' }).expect(204);
    await me(one.token).expect(200);
    await me(two.token).expect(401);
    await request(app).post('/api/v1/auth/login').send({ identifier: user.email, password: PASSWORD }).expect(401);
    await request(app).post('/api/v1/auth/login').send({ identifier: user.email, password: 'Another-Pass-77!' }).expect(200);
  });

  it('never stores the refresh token itself', async () => {
    const { agent } = await signIn(app, 'customer', await makeAccount());
    const cookie = agent.jar.getCookies({ path: '/api/v1/auth', domain: '127.0.0.1', secure: false, script: false })[0].value;
    const row = await models.UserSession.findOne();
    assert.ok(!JSON.stringify(row.toJSON()).includes(cookie));
  });
});
