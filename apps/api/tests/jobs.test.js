// Background jobs and worker monitoring (Milestone 2, phase 10).
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { JOBS, jobStatus, runJob, startJobs } from '../src/jobs/index.js';
import { purgeExpiredSecurityRecords } from '../src/jobs/retention.js';
import { makeAccount } from './helpers/auth.js';
import { clearTransactionalData, prepareDatabase, sequelize } from './helpers/db.js';

const app = createApp();
const heartbeat = async (job) => (await sequelize.query('SELECT * FROM job_heartbeats WHERE job = :job', { replacements: { job }, type: 'SELECT' }))[0];

describe('background jobs and their heartbeats', () => {
  before(prepareDatabase);
  beforeEach(clearTransactionalData);
  after(async () => { await clearTransactionalData(); await sequelize.close(); });

  it('runs every real job once against the database without error, and records a heartbeat for each', async () => {
    for (const job of JOBS) {
      const result = await runJob(job);
      assert.ok(result.ok, `${job.name} failed`);
      const row = await heartbeat(job.name);
      assert.equal(Number(row.runs), 1);
      assert.equal(Number(row.failures), 0);
      assert.ok(row.last_success_at && row.last_finished_at);
      assert.equal(row.interval_seconds, Math.ceil(job.everyMs / 1000));
    }
    const status = await jobStatus();
    assert.deepEqual(status.map((s) => s.status), JOBS.map(() => 'ok'));
    const res = await request(app).get('/health/jobs').expect(200);
    assert.equal(res.body.data.status, 'ok');
    assert.equal(res.body.data.jobs.length, JOBS.length);
  });

  it('reports never-run, failing and stale jobs, and /health/jobs answers 503 without leaking the error text', async () => {
    let res = await request(app).get('/api/v1/health/jobs').expect(503);
    assert.ok(res.body.data.jobs.every((j) => j.status === 'never'));

    for (const job of JOBS) await runJob(job);
    const failing = { ...JOBS[0], run: async () => { throw new Error('database password is hunter2'); } };
    await runJob(failing);
    let row = await heartbeat(failing.name);
    assert.equal(Number(row.failures), 1);
    assert.match(row.last_error, /hunter2/, 'the error is kept for operators in the table');
    res = await request(app).get('/health/jobs').expect(503);
    assert.equal(res.body.data.jobs.find((j) => j.job === failing.name).status, 'failing');
    assert.ok(!JSON.stringify(res.body).includes('hunter2'), 'the public health answer never contains error text');

    // A later success clears the failing state; the failure count is kept.
    await runJob(JOBS[0]);
    row = await heartbeat(JOBS[0].name);
    assert.equal(Number(row.failures), 1);
    assert.equal((await jobStatus()).find((j) => j.job === JOBS[0].name).status, 'ok');

    // No finished run within three intervals (at least five minutes) is stale.
    const later = new Date(Date.now() + 4 * 3_600_000);
    const stale = (await jobStatus(later)).filter((j) => j.status === 'stale').map((j) => j.job);
    assert.deepEqual(stale.sort(), JOBS.filter((j) => j.everyMs * 3 < 4 * 3_600_000).map((j) => j.name).sort());
  });

  it('schedules: first run soon after start, no overlapping runs, and stop() waits for a run in progress', async () => {
    let active = 0;
    let maxActive = 0;
    let runs = 0;
    let release;
    const gate = new Promise((r) => { release = r; });
    const slow = {
      name: 'test-slow', everyMs: 20, description: 'test',
      async run() {
        active++; maxActive = Math.max(maxActive, active); runs++;
        await gate;
        active--;
      },
    };
    const stop = startJobs({ jobs: [slow], firstRunDelayMs: 1 });
    await new Promise((r) => setTimeout(r, 150)); // many intervals pass while the first run is still going
    assert.equal(runs, 1);
    assert.equal(maxActive, 1);
    let stopped = false;
    const stopping = stop().then(() => { stopped = true; });
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(stopped, false, 'stop() waits for the run in progress');
    release();
    await stopping;
    assert.equal(active, 0);
    assert.equal(Number((await heartbeat('test-slow')).runs), 1);
  });

  it('removes only expired security records: old one-time codes, old sign-in attempts and long-dead sessions', async () => {
    const user = await makeAccount();
    const day = 86_400_000;
    const ago = (days) => new Date(Date.now() - days * day);
    const otp = (expires) => sequelize.query(
      "INSERT INTO otp_codes (purpose, channel, destination, code_hmac, max_attempts, expires_at, created_at) VALUES ('LOGIN', 'EMAIL', 'x@example.test', 'h', 5, :expires, :expires) RETURNING id",
      { replacements: { expires }, type: 'SELECT' });
    const [[oldOtp], [freshOtp]] = [await otp(ago(2)), await otp(ago(0.5))];
    const attempt = (at) => sequelize.query("INSERT INTO login_attempts (identifier_hash, succeeded, created_at) VALUES ('h', false, :at) RETURNING id", { replacements: { at }, type: 'SELECT' });
    const [[oldAttempt], [recentAttempt]] = [await attempt(ago(91)), await attempt(ago(89))];
    const session = (expires, absolute) => sequelize.query(
      "INSERT INTO user_sessions (user_id, family_id, refresh_token_hash, audience, expires_at, absolute_expires_at) VALUES (:user, gen_random_uuid(), md5(random()::text), 'customer', :expires, :absolute) RETURNING id",
      { replacements: { user: user.id, expires, absolute }, type: 'SELECT' });
    const [[deadSession], [recentlyExpired], [stillValid]] = [await session(ago(40), ago(35)), await session(ago(40), ago(10)), await session(ago(-1), ago(-20))];

    const result = await purgeExpiredSecurityRecords();
    assert.deepEqual(result, { otp: 1, attempts: 1, sessions: 1 });
    const ids = async (table) => (await sequelize.query(`SELECT id FROM ${table}`, { type: 'SELECT' })).map((r) => r.id);
    assert.deepEqual(await ids('otp_codes'), [freshOtp.id]);
    assert.deepEqual(await ids('login_attempts'), [recentAttempt.id]);
    assert.deepEqual((await ids('user_sessions')).sort(), [recentlyExpired.id, stillValid.id].sort());
    assert.ok(oldOtp && oldAttempt && deadSession);
    // Users, and everything else, are untouched.
    assert.equal((await sequelize.query('SELECT count(*)::int AS n FROM users WHERE id = :id', { replacements: { id: user.id }, type: 'SELECT' }))[0].n, 1);
  });
});
