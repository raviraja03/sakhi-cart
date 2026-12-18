import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { models } from '../../src/db/models/index.js';
import { resetProviders } from '../../src/integrations/messaging/index.js';
import { failNextSends, sentMessages } from '../../src/integrations/messaging/log.js';
import { clearOutbox, lastOtpFor } from '../../src/integrations/notifier.js';
import { setConsent } from '../../src/modules/notifications/consent.service.js';
import { notify } from '../../src/modules/notifications/notify.service.js';
import { dispatchDue, recoverStale } from '../../src/modules/notifications/worker.js';
import { clearTransactionalData, prepareDatabase, reseed, sequelize } from '../helpers/db.js';
import { bearer, makeAccount, makeSellerWithOwner, resetRoleCache, signIn, uniquePhone } from '../helpers/auth.js';

const app = createApp();
const api = (token) => {
  const call = (m) => (p, b) => request(app)[m](`/api/v1${p}`).set(bearer(token)).send(b);
  return { get: (p) => request(app).get(`/api/v1${p}`).set(bearer(token)), post: call('post'), patch: call('patch'), put: call('put'), delete: call('delete') };
};
async function staff(role) {
  const user = await makeAccount({ roles: [role] });
  return { user, ...api((await signIn(app, 'admin', user)).token) };
}
async function customer(over = {}) {
  const user = await makeAccount({ fullName: 'Asha Verma', phone: uniquePhone(), ...over });
  return { user, ...api((await signIn(app, 'customer', user)).token) };
}
const rows = (where) => models.Notification.findAll({ where, order: [['channel', 'ASC']] });
const byChannel = async (where) => Object.fromEntries((await rows(where)).map((n) => [n.channel, n]));
const minutesFrom = (base, m) => new Date(base.getTime() + m * 60_000);

describe('notifications: outbox, consent, delivery and administration', () => {
  before(async () => { await prepareDatabase(); await reseed(); });
  beforeEach(async () => { await clearTransactionalData(); resetRoleCache(); clearOutbox(); });
  afterEach(() => {
    env.messaging.email = 'log';
    env.messaging.sms = 'log';
    env.messaging.whatsapp = 'log';
    env.auth.otpDelivery = 'channels';
    resetProviders();
  });
  after(async () => { await clearTransactionalData(); await sequelize.close(); });

  it('queues e-mail, puts the in-app copy in the inbox, never repeats a change, and sends from the queue', async () => {
    const asha = await customer();
    assert.equal(await notify('account.registered', { userId: asha.user.id }), 2);
    assert.equal(await notify('account.registered', { userId: asha.user.id }), 2, 'the same change is offered again');
    const list = await rows({ userId: asha.user.id });
    assert.equal(list.length, 2, '…but written once (dedupe key)');
    const { EMAIL: mail, IN_APP: inApp } = Object.fromEntries(list.map((n) => [n.channel, n]));
    assert.equal(mail.status, 'QUEUED');
    assert.equal(mail.recipient, asha.user.email);
    assert.match(mail.body, /^Hello Asha,/);
    assert.equal(inApp.status, 'SENT');
    assert.equal(inApp.provider, 'inbox');

    assert.deepEqual(await dispatchDue(), { sent: 1, retry: 0, failed: 0, skipped: 0 });
    const [out] = sentMessages({ channel: 'EMAIL' });
    assert.equal(out.to, asha.user.email);
    assert.match(out.html, /^<!doctype html>/i);
    await mail.reload();
    assert.equal(mail.status, 'SENT');
    assert.equal(mail.providerMessageId, out.messageId);
    assert.equal(await models.NotificationAttempt.count({ where: { notificationId: mail.id, outcome: 'SENT' } }), 1);
    assert.deepEqual(await dispatchDue(), { sent: 0, retry: 0, failed: 0, skipped: 0 }, 'nothing is sent twice');

    const box = (await asha.get('/me/notifications').expect(200)).body.data;
    assert.equal(box.unread, 1);
    assert.equal(box.items[0].event, 'account.registered');
    assert.ok(!('recipient' in box.items[0]));
    await asha.post(`/me/notifications/${box.items[0].id}/read`).expect(200);
    assert.equal((await asha.get('/me/notifications?unread=true').expect(200)).body.data.items.length, 0);
    const other = await customer();
    await other.post(`/me/notifications/${box.items[0].id}/read`).expect(404);
    await request(app).get('/api/v1/me/notifications').expect(401);
  });

  it('writes messages only if the business change commits, and a notification error never undoes the change', async () => {
    const asha = await makeAccount();
    await assert.rejects(sequelize.transaction(async (transaction) => {
      await notify('account.registered', { userId: asha.id }, transaction);
      throw new Error('the change failed');
    }));
    assert.equal(await models.Notification.count(), 0);

    await sequelize.transaction(async (transaction) => {
      assert.equal(await notify('account.registered', { userId: 'not-a-uuid' }, transaction), 0, 'the error is logged and swallowed');
      await models.User.update({ fullName: 'Asha V' }, { where: { id: asha.id }, transaction });
    });
    assert.equal((await models.User.findByPk(asha.id)).fullName, 'Asha V', 'the business change committed');
  });

  it('respects opt-outs except for essential messages, and needs an explicit opt-in for WhatsApp', async () => {
    const admin = await staff('SUPER_ADMIN');
    await admin.patch('/admin/notifications/events/account.registered', { channels: ['EMAIL', 'WHATSAPP', 'IN_APP'] }).expect(200);
    await admin.patch('/admin/notifications/events/account.registered', { channels: ['SMS'] }).expect(400);

    const asha = await customer();
    const prefs = (await asha.put('/me/communication-preferences', { email: false }).expect(200)).body.data;
    assert.deepEqual([prefs.email, prefs.sms, prefs.whatsapp], [false, true, false]);
    await notify('account.registered', { userId: asha.user.id });
    let ch = await byChannel({ userId: asha.user.id });
    assert.equal(ch.EMAIL.status, 'SKIPPED');
    assert.equal(ch.EMAIL.skipReason, 'OPTED_OUT');
    assert.equal(ch.WHATSAPP.skipReason, 'NO_CONSENT');
    assert.equal(ch.IN_APP.status, 'SENT');

    const ravi = await customer({ fullName: 'Ravi Kumar' });
    await ravi.put('/me/communication-preferences', { whatsapp: true }).expect(200);
    assert.equal((await models.CustomerProfile.findOne({ where: { userId: ravi.user.id } })).whatsappConsent, true, 'the profile opt-in follows');
    await notify('account.registered', { userId: ravi.user.id });
    ch = await byChannel({ userId: ravi.user.id });
    assert.equal(ch.WHATSAPP.status, 'QUEUED');
    assert.equal(ch.WHATSAPP.recipient, ravi.user.phone);
    await ravi.put('/me/communication-preferences', { whatsapp: false }).expect(200);
    assert.equal((await ch.WHATSAPP.reload()).status, 'CANCELLED', 'withdrawing stops what is still waiting');
    assert.deepEqual((await ravi.get('/me/communication-preferences').expect(200)).body.data.whatsapp, false);

    const agent = await staff('SUPPORT_AGENT');
    const seen = (await agent.get(`/admin/customers/${ravi.user.id}/communication`).expect(200)).body.data;
    assert.deepEqual(seen.history.map((h) => `${h.channel}:${h.status}`), ['WHATSAPP:WITHDRAWN', 'WHATSAPP:GRANTED']);

    // Essential: a seller who opted out of e-mail still hears that the store was approved.
    const { seller, owner } = await makeSellerWithOwner();
    await sequelize.transaction((t) => setConsent(owner.id, 'EMAIL', false, { source: 'ACCOUNT_SETTINGS' }, t));
    await notify('seller.approved', { sellerId: seller.id });
    ch = await byChannel({ userId: owner.id });
    assert.equal(ch.EMAIL.status, 'QUEUED');
    assert.equal(ch.SMS.skipReason, 'NO_ADDRESS', 'the owner has no phone number');
  });

  it('skips a switched-off event, a channel with no provider, and a message with no approved wording', async () => {
    const admin = await staff('SUPER_ADMIN');
    const asha = await makeAccount();
    await admin.patch('/admin/notifications/events/account.registered', { isEnabled: false }).expect(200);
    assert.equal(await notify('account.registered', { userId: asha.id }), 0);
    await admin.patch('/admin/notifications/events/account.registered', { isEnabled: true }).expect(200);
    await admin.patch('/admin/notifications/events/auth.otp', { isEnabled: false }).expect(409);
    await admin.patch('/admin/notifications/events/auth.otp', { channels: [] }).expect(409);

    env.messaging.email = 'disabled';
    resetProviders();
    await notify('account.registered', { userId: asha.id });
    assert.equal((await byChannel({ userId: asha.id })).EMAIL.skipReason, 'CHANNEL_NOT_CONFIGURED');
    const providers = (await admin.get('/admin/notifications/overview').expect(200)).body.data.providers;
    assert.equal(providers.find((p) => p.channel === 'EMAIL').enabled, false);
    assert.ok(!JSON.stringify(providers).match(/password|token|auth.?key/i), 'no credentials in the overview');

    env.messaging.email = 'log';
    resetProviders();
    const { seller, owner } = await makeSellerWithOwner();
    await models.NotificationTemplate.update({ status: 'RETIRED', retiredAt: new Date() }, { where: { code: 'seller.approved', channel: 'EMAIL', status: 'APPROVED' } });
    await notify('seller.approved', { sellerId: seller.id });
    assert.equal((await byChannel({ userId: owner.id })).EMAIL.skipReason, 'NO_APPROVED_TEMPLATE');
  });

  it('retries with back-off, stops at a permanent failure, and lets staff send again or cancel', async () => {
    const asha = await makeAccount({ email: 'asha.verma@example.in' });
    await notify('account.registered', { userId: asha.id });
    const mail = (await byChannel({ userId: asha.id })).EMAIL;

    failNextSends('EMAIL', { times: 1, message: 'Connection reset' });
    const t0 = new Date();
    assert.equal((await dispatchDue({ now: t0 })).retry, 1);
    await mail.reload();
    assert.equal(mail.status, 'QUEUED');
    assert.equal(mail.attempts, 1);
    assert.equal(mail.lastError, 'Connection reset');
    assert.ok(Math.abs(mail.scheduledAt - minutesFrom(t0, 1)) < 1000, 'tried again a minute later');
    assert.equal((await dispatchDue({ now: t0 })).sent, 0, 'not before its time');
    assert.equal((await dispatchDue({ now: minutesFrom(t0, 2) })).sent, 1);
    assert.deepEqual((await models.NotificationAttempt.findAll({ where: { notificationId: mail.id }, order: [['attempt', 'ASC']] })).map((a) => a.outcome), ['RETRY', 'SENT']);

    const ravi = await makeAccount({ email: 'ravi@example.in' });
    await notify('account.registered', { userId: ravi.id });
    const bad = (await byChannel({ userId: ravi.id })).EMAIL;
    failNextSends('EMAIL', { retryable: false, message: '550 mailbox unavailable' });
    assert.equal((await dispatchDue()).failed, 1);
    assert.equal((await bad.reload()).status, 'FAILED');

    const agent = await staff('SUPPORT_AGENT');
    const log = (await agent.get('/admin/notifications/log?status=FAILED').expect(200)).body.data;
    assert.equal(log.length, 1);
    assert.equal(log[0].recipient, 'ra***@example.in', 'staff see a masked address');
    assert.equal(log[0].lastError, '550 mailbox unavailable');
    const entry = (await agent.get(`/admin/notifications/log/${bad.id}`).expect(200)).body.data;
    assert.deepEqual(entry.attemptsLog.map((a) => a.outcome), ['FAILED']);
    await agent.post(`/admin/notifications/log/${bad.id}/retry`).expect(403);

    const content = await staff('CONTENT_MANAGER');
    const again = (await content.post(`/admin/notifications/log/${bad.id}/retry`).expect(200)).body.data;
    assert.equal(again.status, 'QUEUED');
    assert.equal(again.maxAttempts, 4);
    assert.equal((await dispatchDue()).sent, 1);
    await content.post(`/admin/notifications/log/${bad.id}/retry`).expect(409);

    const sam = await makeAccount();
    await notify('account.registered', { userId: sam.id });
    const waiting = (await byChannel({ userId: sam.id })).EMAIL;
    await content.post(`/admin/notifications/log/${waiting.id}/cancel`).expect(200);
    assert.equal((await dispatchDue()).sent, 0);
    assert.equal(await models.AuditLog.count({ where: { action: 'notification.cancel' } }), 1);
  });

  it('gives up after the last attempt and puts back messages a stopped sender left behind', async () => {
    const asha = await makeAccount();
    await notify('account.registered', { userId: asha.id });
    const mail = (await byChannel({ userId: asha.id })).EMAIL;
    await mail.update({ maxAttempts: 2 });
    failNextSends('EMAIL', { times: 2 });
    const t0 = new Date();
    assert.equal((await dispatchDue({ now: t0 })).retry, 1);
    assert.equal((await dispatchDue({ now: minutesFrom(t0, 2) })).failed, 1, 'the second retryable failure is the last');
    assert.equal((await mail.reload()).status, 'FAILED');

    const ravi = await makeAccount();
    await notify('account.registered', { userId: ravi.id });
    const stuck = (await byChannel({ userId: ravi.id })).EMAIL;
    await stuck.update({ status: 'SENDING', attempts: 1, claimedAt: minutesFrom(new Date(), -11) });
    assert.equal(await recoverStale(), 1);
    assert.equal((await stuck.reload()).status, 'QUEUED');
    assert.equal((await dispatchDue()).sent, 1);
  });

  it('versions wording with four-eyes approval, fixes it once submitted, and uses the new version', async () => {
    const author = await staff('CONTENT_MANAGER');
    const approver = await staff('SUPER_ADMIN');
    const draft = { event: 'account.registered', channel: 'EMAIL', subject: 'Namaste {{name}}', body: 'Welcome {{name}}! Your account: {{accountUrl}}' };
    const unknown = await author.post('/admin/notifications/templates', { ...draft, body: 'Hi {{firstName}}' }).expect(400);
    assert.match(JSON.stringify(unknown.body), /Unknown variable/);
    await author.post('/admin/notifications/templates', { ...draft, body: 'Hi <b>{{name}}</b>' }).expect(400);
    const v2 = (await author.post('/admin/notifications/templates', draft).expect(201)).body.data;
    assert.equal(v2.version, 2);
    assert.equal(v2.status, 'DRAFT');
    assert.equal(v2.preview.subject, 'Namaste Asha');
    await author.post('/admin/notifications/templates', draft).expect(409);

    await author.post(`/admin/notifications/templates/${v2.id}/submit`).expect(200);
    await author.patch(`/admin/notifications/templates/${v2.id}`, { body: 'Changed {{name}}' }).expect(409);
    await author.post(`/admin/notifications/templates/${v2.id}/approve`, {}).expect(403);
    await assert.rejects(models.NotificationTemplate.update({ body: 'Sneaky {{name}}' }, { where: { id: v2.id } }), /fixed once submitted/);
    await approver.post(`/admin/notifications/templates/${v2.id}/reject`, { note: 'no' }).expect(400);
    const approved = (await approver.post(`/admin/notifications/templates/${v2.id}/approve`, { note: 'Looks good' }).expect(200)).body.data;
    assert.equal(approved.status, 'APPROVED');
    assert.deepEqual(approved.history.map((h) => `${h.version}:${h.status}`), ['2:APPROVED', '1:RETIRED']);

    const asha = await makeAccount({ fullName: 'Asha Verma' });
    await notify('account.registered', { userId: asha.id });
    const mail = (await byChannel({ userId: asha.id })).EMAIL;
    assert.equal(mail.subject, 'Namaste Asha');
    assert.equal(mail.templateId, v2.id);
    await assert.rejects(models.NotificationTemplate.destroy({ where: { id: v2.id } }), /cannot be deleted/);

    // SMS and WhatsApp need the id the provider registered the wording under.
    const sms = (await approver.post('/admin/notifications/templates', { event: 'order.confirmed', channel: 'SMS', body: 'Order {{orderNumber}} confirmed: {{amount}}.' }).expect(201)).body.data;
    await approver.post(`/admin/notifications/templates/${sms.id}/submit`).expect(200);
    const missing = await author.post(`/admin/notifications/templates/${sms.id}/approve`, {}).expect(403);
    assert.equal(missing.body.error.code, 'FORBIDDEN', 'a content manager cannot approve');
    const other = await staff('SUPER_ADMIN');
    assert.match(JSON.stringify((await other.post(`/admin/notifications/templates/${sms.id}/approve`, {}).expect(400)).body), /DLT/);
    await approver.post(`/admin/notifications/templates/${sms.id}/withdraw`).expect(200);
    await approver.patch(`/admin/notifications/templates/${sms.id}`, { providerTemplateId: '64ab12cd' }).expect(200);
    await approver.post(`/admin/notifications/templates/${sms.id}/submit`).expect(200);
    await other.post(`/admin/notifications/templates/${sms.id}/approve`, {}).expect(200);

    const agent = await staff('SUPPORT_AGENT');
    await agent.get('/admin/notifications/templates?event=order.confirmed').expect(200);
    await agent.post('/admin/notifications/templates', draft).expect(403);
    await (await staff('CATALOGUE_MANAGER')).get('/admin/notifications/log').expect(403);
  });

  it('sends one-time codes at once, keeps them out of the log, and refuses when the channel is off', async () => {
    const phone = uniquePhone();
    await request(app).post('/api/v1/auth/register').send({ fullName: 'Asha Verma', phone }).expect(202);
    const { code } = lastOtpFor(phone);
    const [row] = await rows({ eventCode: 'auth.otp' });
    assert.equal(row.status, 'SENT');
    assert.equal(row.channel, 'SMS');
    assert.ok(!row.body.includes(code), 'the stored copy has the code blanked out');
    assert.match(row.body, /••••••/);
    assert.equal((await dispatchDue()).sent, 0, 'codes are never queued');
    const admin = await staff('SUPER_ADMIN');
    await admin.post(`/admin/notifications/log/${row.id}/retry`).expect(409);

    env.messaging.sms = 'disabled';
    resetProviders();
    const res = await request(app).post('/api/v1/auth/register').send({ fullName: 'Ravi Kumar', phone: uniquePhone() }).expect(503);
    assert.equal(res.body.error.code, 'OTP_DELIVERY_UNAVAILABLE');

    env.messaging.sms = 'log';
    resetProviders();
    failNextSends('SMS', { retryable: true });
    await request(app).post('/api/v1/auth/register').send({ fullName: 'Sam', phone: uniquePhone() }).expect(503);
    assert.equal(await models.Notification.count({ where: { eventCode: 'auth.otp', status: 'FAILED' } }), 1);
  });
});
