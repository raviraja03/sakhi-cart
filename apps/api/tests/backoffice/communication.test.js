import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { models } from '../../src/db/models/index.js';
import { clearOutbox } from '../../src/integrations/notifier.js';
import { runEnquiryReminders } from '../../src/modules/backoffice/quotations.service.js';
import { clearTransactionalData, prepareDatabase, reseed, sequelize } from '../helpers/db.js';
import { bearer, makeAccount, resetRoleCache, signIn } from '../helpers/auth.js';
import { placedOrder } from '../helpers/commerce.js';
import { PDF, PNG } from '../helpers/onboarding.js';

const app = createApp();
const as = (token) => {
  const call = (m) => (p, b) => request(app)[m](`/api/v1${p}`).set(bearer(token)).send(b);
  return { token, get: (p) => request(app).get(`/api/v1${p}`).set(bearer(token)), post: call('post'), patch: call('patch') };
};
async function staff(role) {
  const user = await makeAccount({ roles: [role] });
  return { user, ...as((await signIn(app, 'admin', user)).token) };
}
async function shopper(user) {
  return { user, ...as((await signIn(app, 'customer', user)).token) };
}
const isoDay = (days) => new Date(Date.now() + 5.5 * 3_600_000 + days * 86_400_000).toISOString().slice(0, 10);
const queued = (where) => models.Notification.findAll({ where: { ...where, status: ['QUEUED', 'SENT'] } });

describe('customer communication: support and enquiries', () => {
  before(async () => { await prepareDatabase(); await reseed(); });
  beforeEach(async () => { await clearTransactionalData(); resetRoleCache(); clearOutbox(); });
  after(async () => { await clearTransactionalData(); await sequelize.close(); });

describe('customer support tickets with attachments', () => {

  it('lets a customer open a ticket about their own order with files, and staff reply, note and resolve', async () => {
    const o = await placedOrder();
    const asha = await shopper(o.customer);
    const orders = (await asha.get('/me/support/orders').expect(200)).body.data;
    assert.deepEqual(orders.map((x) => x.id), [o.order.id]);

    const someoneElse = await placedOrder();
    await request(app).post('/api/v1/me/support/tickets').set(bearer(asha.token))
      .send({ subject: 'Cracked vase', category: 'ORDER', orderId: someoneElse.order.id, message: 'The vase arrived cracked.' }).expect(400);
    await request(app).post('/api/v1/me/support/tickets').set(bearer(asha.token))
      .field('subject', 'Cracked vase').field('message', 'The vase arrived cracked.')
      .attach('files', Buffer.from('MZ not an image'), 'photo.png').expect(415);

    const ticket = (await request(app).post('/api/v1/me/support/tickets').set(bearer(asha.token))
      .field('subject', 'Cracked vase').field('category', 'RETURN_REFUND').field('orderId', o.order.id).field('message', 'The vase arrived cracked. Photos attached.')
      .attach('files', PNG(), 'crack.png').attach('files', PDF(), 'invoice.pdf').expect(201)).body.data;
    assert.equal(ticket.status, 'OPEN');
    assert.equal(ticket.order.orderNumber, o.order.orderNumber);
    const [first] = ticket.messages;
    assert.deepEqual(first.attachments.map((a) => a.fileName).sort(), ['crack.png', 'invoice.pdf']);
    assert.equal(await models.SupportAttachment.count({ where: { ticketId: ticket.id } }), 2);
    assert.equal((await queued({ eventCode: 'support.ticket_created', userId: asha.user.id })).length, 2, 'e-mail and in-app acknowledgement');

    const file = first.attachments.find((a) => a.fileName === 'crack.png');
    const download = await asha.get(`/me/support/attachments/${file.id}`).expect(200);
    assert.match(download.headers['content-disposition'], /^attachment;/);
    assert.equal(download.headers['content-type'], 'image/png');
    const stranger = await shopper(someoneElse.customer);
    await stranger.get(`/me/support/attachments/${file.id}`).expect(404);
    await stranger.get(`/me/support/tickets/${ticket.id}`).expect(404);

    const agent = await staff('SUPPORT_AGENT');
    const seen = (await agent.get(`/admin/support/tickets/${ticket.id}`).expect(200)).body.data;
    assert.equal(seen.messages[0].attachments.length, 2);
    await agent.get(`/admin/support/attachments/${file.id}`).expect(200);

    const note = (await request(app).post(`/api/v1/admin/support/tickets/${ticket.id}/messages`).set(bearer(agent.token))
      .field('body', 'Courier damage, raise a claim.').field('internal', 'true').attach('files', PDF(), 'claim.pdf').expect(201)).body.data;
    const noteFile = note.messages.at(-1).attachments[0];
    assert.equal(note.messages.at(-1).internal, true);
    assert.equal(note.status, 'OPEN', 'an internal note changes nothing for the customer');
    await asha.get(`/me/support/attachments/${noteFile.id}`).expect(404);

    const replied = (await agent.post(`/admin/support/tickets/${ticket.id}/messages`, { body: 'Sorry! A replacement is on its way.' }).expect(201)).body.data;
    assert.equal(replied.status, 'PENDING_CUSTOMER');
    assert.equal(replied.assignedTo.id, agent.user.id, 'the first replier takes the ticket');
    assert.equal((await queued({ eventCode: 'support.agent_replied', userId: asha.user.id })).length, 2);

    const mine = (await asha.get(`/me/support/tickets/${ticket.id}`).expect(200)).body.data;
    assert.deepEqual(mine.messages.map((m) => m.from), ['YOU', 'SAKHI_CART'], 'no internal notes or system lines');
    assert.ok(!JSON.stringify(mine).includes('raise a claim'));
    assert.equal(mine.awaitingYou, true);

    const back = (await asha.post(`/me/support/tickets/${ticket.id}/messages`, { message: 'Thank you, received it.' }).expect(201)).body.data;
    assert.equal(back.status, 'OPEN');
    const solved = (await asha.post(`/me/support/tickets/${ticket.id}/resolve`).expect(200)).body.data;
    assert.equal(solved.status, 'RESOLVED');
    await agent.patch(`/admin/support/tickets/${ticket.id}`, { status: 'CLOSED' }).expect(200);
    await asha.post(`/me/support/tickets/${ticket.id}/messages`, { message: 'One more thing please' }).expect(409);
    assert.deepEqual((await asha.get('/me/support/tickets').expect(200)).body.data.map((t) => t.status), ['CLOSED']);
  });

  it('refuses more than three files and leaves nothing behind', async () => {
    const o = await placedOrder();
    const asha = await shopper(o.customer);
    let req = request(app).post('/api/v1/me/support/tickets').set(bearer(asha.token)).field('subject', 'Many photos').field('message', 'Here are all my photos.');
    for (let i = 0; i < 4; i += 1) req = req.attach('files', PNG(), `p${i}.png`);
    await req.expect(400);
    assert.equal(await models.SupportTicket.count(), 0);
    assert.equal(await models.SupportAttachment.count(), 0);
  });
});

describe('corporate enquiries: acknowledgement, quotations and follow-up reminders', () => {

  const form = {
    companyName: 'Acme Pvt Ltd', contactPerson: 'Ravi Kumar', email: 'ravi@acme.example', phone: '9876543210', productInterest: 'Festive and wedding gift boxes',
    quantity: 200, budgetRange: '1l-5l', deliveryDate: isoDay(30), deliveryLocation: 'Bengaluru', consent: true,
  };

  it('acknowledges the enquiry by e-mail and runs quotations through their statuses', async () => {
    await request(app).post('/api/v1/enquiries').send(form).expect(201);
    const [ack] = await models.Notification.findAll({ where: { eventCode: 'enquiry.received' } });
    assert.equal(ack.recipient, 'ravi@acme.example');
    assert.equal(ack.status, 'QUEUED');

    const agent = await staff('SUPPORT_AGENT');
    const [{ id }] = (await agent.get('/admin/enquiries').expect(200)).body.data;
    await agent.post(`/admin/enquiries/${id}/quotations`, { amountMinor: 12_000_000, validUntil: isoDay(-1), summary: '200 gift boxes' }).expect(400);
    const q1 = (await agent.post(`/admin/enquiries/${id}/quotations`, { amountMinor: 12_000_000, validUntil: isoDay(14), summary: '200 gift boxes with logo cards' }).expect(201)).body.data;
    assert.match(q1.number, /^QT\d+$/);
    assert.equal(q1.version, 1);
    await agent.post(`/admin/enquiries/${id}/quotations`, { amountMinor: 1_000_000, validUntil: isoDay(14), summary: 'Second open one' }).expect(409);
    await agent.patch(`/admin/quotations/${q1.id}`, { amountMinor: 11_500_000 }).expect(200);
    assert.equal((await agent.post(`/admin/quotations/${q1.id}/send`, {}).expect(200)).body.data.status, 'SENT');
    await agent.patch(`/admin/quotations/${q1.id}`, { amountMinor: 1 }).expect(400);
    await agent.patch(`/admin/quotations/${q1.id}`, { amountMinor: 11_000_000 }).expect(409);
    let e = (await agent.get(`/admin/enquiries/${id}`).expect(200)).body.data;
    assert.equal(e.status, 'QUOTED');
    assert.deepEqual(e.quotation, { status: 'SENT', number: q1.number, amountMinor: 11_500_000, validUntil: isoDay(14) });
    assert.equal((await agent.get('/admin/enquiries?quotation=SENT').expect(200)).body.data.length, 1);
    assert.equal((await agent.get('/admin/enquiries?quotation=NONE').expect(200)).body.data.length, 0);

    await agent.post(`/admin/quotations/${q1.id}/decline`, {}).expect(400);
    await agent.post(`/admin/quotations/${q1.id}/withdraw`, { note: 'Revising the price' }).expect(200);
    const q2 = (await agent.post(`/admin/enquiries/${id}/quotations`, { amountMinor: 10_000_000, validUntil: isoDay(10), summary: 'Revised: 200 gift boxes' }).expect(201)).body.data;
    assert.equal(q2.version, 2);
    await agent.post(`/admin/quotations/${q2.id}/send`, {}).expect(200);
    await agent.post(`/admin/quotations/${q2.id}/accept`, { note: 'PO received' }).expect(200);
    e = (await agent.get(`/admin/enquiries/${id}`).expect(200)).body.data;
    assert.equal(e.status, 'WON');
    assert.deepEqual(e.quotations.map((q) => `${q.version}:${q.status}`), ['2:ACCEPTED', '1:WITHDRAWN']);
    assert.ok(e.notes.filter((n) => n.kind === 'QUOTATION').length >= 5);
    await agent.post(`/admin/enquiries/${id}/quotations`, { amountMinor: 1_000_000, validUntil: isoDay(10), summary: 'After winning' }).expect(409);
    await (await staff('CONTENT_MANAGER')).post(`/admin/quotations/${q2.id}/withdraw`, {}).expect(403);
  });

  it('reminds the assignee once per follow-up date and expires quotations past their validity', async () => {
    await request(app).post('/api/v1/enquiries').send(form).expect(201);
    const agent = await staff('SUPPORT_AGENT');
    const [{ id }] = (await agent.get('/admin/enquiries').expect(200)).body.data;
    await agent.patch(`/admin/enquiries/${id}`, { assignedTo: agent.user.id, followUpAt: new Date(Date.now() - 60_000).toISOString() }).expect(200);

    assert.equal((await runEnquiryReminders()).reminded, 1);
    assert.equal((await runEnquiryReminders()).reminded, 0, 'once per follow-up date');
    const reminders = await models.Notification.findAll({ where: { eventCode: 'enquiry.follow_up_due', userId: agent.user.id } });
    assert.deepEqual(reminders.map((n) => n.channel).sort(), ['EMAIL', 'IN_APP']);
    assert.equal(await models.EnquiryNote.count({ where: { enquiryId: id, kind: 'REMINDER' } }), 1);

    await agent.patch(`/admin/enquiries/${id}`, { followUpAt: new Date(Date.now() - 1000).toISOString() }).expect(200);
    assert.equal((await runEnquiryReminders()).reminded, 1, 'a new follow-up date reminds again');

    const q = (await agent.post(`/admin/enquiries/${id}/quotations`, { amountMinor: 5_000_000, validUntil: isoDay(3), summary: 'Short validity quote' }).expect(201)).body.data;
    await agent.post(`/admin/quotations/${q.id}/send`, {}).expect(200);
    await sequelize.query("UPDATE enquiry_quotations SET valid_until = valid_until - 10 WHERE id = :id", { replacements: { id: q.id } });
    await agent.post(`/admin/quotations/${q.id}/accept`, {}).expect(409);
    assert.equal((await runEnquiryReminders()).expired, 1);
    assert.equal((await models.EnquiryQuotation.findByPk(q.id)).status, 'EXPIRED');
  });
});
});
