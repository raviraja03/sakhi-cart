import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { clearTransactionalData, prepareDatabase, reseed, sequelize } from '../helpers/db.js';
import { bearer, makeAccount, resetRoleCache, signIn } from '../helpers/auth.js';
import { placedOrder } from '../helpers/commerce.js';

const app = createApp();
async function staff(role) {
  const user = await makeAccount({ roles: [role] });
  const { token } = await signIn(app, 'admin', user);
  const call = (m) => (p, b) => request(app)[m](`/api/v1${p}`).set(bearer(token)).send(b);
  return { user, get: (p) => request(app).get(`/api/v1${p}`).set(bearer(token)), post: call('post'), patch: call('patch') };
}
const inAWeek = () => new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
const enquiry = (over = {}) => ({
  companyName: 'Acme Pvt Ltd', contactPerson: 'Ravi Kumar', email: 'ravi@acme.example', phone: '9876543210', productInterest: 'Festive and wedding gift boxes',
  quantity: 200, budgetRange: '1l-5l', deliveryDate: inAWeek(), deliveryLocation: 'Bengaluru', customisation: 'Logo card', consent: true, ...over,
});

describe('admin: corporate enquiries and support', () => {
  before(async () => { await prepareDatabase(); await reseed(); });
  beforeEach(async () => { await clearTransactionalData(); resetRoleCache(); });
  after(async () => { await clearTransactionalData(); await sequelize.close(); });

  it('takes corporate enquiries from the storefront and works them: assign, status, follow-up, notes', async () => {
    await request(app).post('/api/v1/enquiries').send(enquiry({ consent: false })).expect(400);
    await request(app).post('/api/v1/enquiries').send(enquiry({ phone: '12345' })).expect(400);
    const sub = (await request(app).post('/api/v1/enquiries').send(enquiry()).expect(201)).body.data;
    assert.match(sub.reference, /^ENQ-[0-9A-F]{8}$/);

    const agent = await staff('SUPPORT_AGENT');
    const list = (await agent.get('/admin/enquiries?status=OPEN').expect(200)).body.data;
    assert.equal(list[0].company, 'Acme Pvt Ltd');
    assert.equal(list[0].phone, '+919876543210');
    const id = list[0].id;
    const people = (await agent.get('/admin/assignees?for=enquiries').expect(200)).body.data;
    assert.ok(people.some((p) => p.id === agent.user.id));
    const catalogue = await makeAccount({ roles: ['CATALOGUE_MANAGER'] });
    await agent.patch(`/admin/enquiries/${id}`, { assignedTo: catalogue.id }).expect(400);
    const due = new Date(Date.now() - 60_000).toISOString();
    const updated = (await agent.patch(`/admin/enquiries/${id}`, { assignedTo: agent.user.id, status: 'IN_PROGRESS', followUpAt: due }).expect(200)).body.data;
    assert.deepEqual(updated.notes.map((n) => n.kind).sort(), ['ASSIGNMENT', 'FOLLOW_UP', 'STATUS']);
    assert.equal((await agent.get('/admin/enquiries?followUp=due').expect(200)).body.data.length, 1);
    assert.equal((await agent.get('/admin/enquiries?assigned=me').expect(200)).body.data.length, 1);
    const contacted = (await agent.post(`/admin/enquiries/${id}/notes`, { body: 'Called Ravi, sending a quote', kind: 'CONTACT' }).expect(201)).body.data;
    assert.ok(contacted.lastContactedAt);
    await agent.patch(`/admin/enquiries/${id}`, { status: 'WON' }).expect(200);
    assert.equal((await agent.get('/admin/enquiries?followUp=due').expect(200)).body.data.length, 0, 'won enquiries need no follow-up');
    const content = await staff('CONTENT_MANAGER');
    await content.get('/admin/enquiries').expect(403);
  });

  it('turns contact messages into tickets and handles them: queue, assignment, replies, notes, resolution', async () => {
    const o = await placedOrder();
    const sub = (await request(app).post('/api/v1/support/messages').send({ fullName: 'Asha', email: 'asha@example.in', topic: 'Returns, refunds or cancellation', orderNumber: o.order.orderNumber.toLowerCase(), message: 'The vase arrived cracked.', consent: true }).expect(201)).body.data;
    assert.match(sub.reference, /^TKT\d+/);
    await request(app).post('/api/v1/support/messages').send({ fullName: 'Low', email: 'low@example.in', topic: 'A product question', message: 'Is this cotton?', consent: true }).expect(201);
    await request(app).post('/api/v1/support/messages').send({ fullName: 'X', email: 'x@example.in', topic: 'Hack', message: 'not a topic at all', consent: true }).expect(400);

    const agent = await staff('SUPPORT_AGENT');
    const queue = (await agent.get('/admin/support/tickets?status=OPEN').expect(200)).body.data;
    assert.equal(queue[0].priority, 'HIGH', 'refund problems come first');
    assert.equal(queue[0].orderNumber, o.order.orderNumber);
    const id = queue[0].id;
    await agent.post(`/admin/support/tickets/${id}/messages`, { body: 'Checking with the seller', internal: true }).expect(201);
    const replied = (await agent.post(`/admin/support/tickets/${id}/messages`, { body: 'Sorry! We are arranging a replacement.' }).expect(201)).body.data;
    assert.equal(replied.status, 'PENDING_CUSTOMER');
    assert.ok(replied.firstResponseAt);
    assert.equal(replied.assignedTo.id, agent.user.id, 'the first replier takes the ticket');
    assert.deepEqual(replied.messages.map((m) => [m.authorType, m.internal]), [['CUSTOMER', false], ['AGENT', true], ['AGENT', false]]);
    const resolved = (await agent.patch(`/admin/support/tickets/${id}`, { status: 'RESOLVED' }).expect(200)).body.data;
    assert.ok(resolved.resolvedAt);
    assert.equal(resolved.messages.at(-1).authorType, 'SYSTEM');
    await agent.patch(`/admin/support/tickets/${id}`, { status: 'CLOSED' }).expect(200);
    await agent.post(`/admin/support/tickets/${id}/messages`, { body: 'Too late' }).expect(409);
    assert.equal((await agent.get(`/admin/support/tickets?q=${o.order.orderNumber}`).expect(200)).body.data.length, 1);
    const finance = await staff('FINANCE_MANAGER');
    await finance.get('/admin/support/tickets').expect(403);
  });
});
