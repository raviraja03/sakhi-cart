import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { models } from '../../src/db/models/index.js';
import { clearTransactionalData, prepareDatabase, reseed, sequelize } from '../helpers/db.js';
import { bearer, makeAccount, resetRoleCache, signIn } from '../helpers/auth.js';
import { makeProduct } from '../helpers/factories.js';

const app = createApp();

describe('admin: product editing', () => {
  before(async () => { await prepareDatabase(); await reseed(); });
  beforeEach(async () => { await clearTransactionalData(); resetRoleCache(); });
  after(async () => { await clearTransactionalData(); await sequelize.close(); });

  it('lets a moderator correct content without sending a live product back to review', async () => {
    const { product } = await makeProduct({ title: 'Indgo cushon' });
    const { token } = await signIn(app, 'admin', await makeAccount({ roles: ['CATALOGUE_MANAGER'] }));
    const patch = (body) => request(app).patch(`/api/v1/admin/products/${product.id}`).set(bearer(token)).send(body);

    const res = await patch({ title: 'Indigo cushion', materials: ['Cotton'], reason: 'Spelling' }).expect(200);
    assert.equal(res.body.data.title, 'Indigo cushion');
    assert.equal(res.body.data.status, 'ACTIVE');
    assert.deepEqual(res.body.data.materials, ['cotton']);
    assert.match(res.body.data.history[0].note, /Corrected by the Sakhi Cart team: title, materials\. Spelling/);
    const audit = await models.AuditLog.findOne({ where: { action: 'product.moderator_edit', entityId: product.id } });
    assert.equal(audit.beforeData.title, 'Indgo cushon');

    for (const body of [{ priceMinor: 1 }, { madeToOrder: true }, { status: 'ACTIVE' }, { reason: 'only a reason' }]) await patch(body).expect(400);
    const search = await request(app).get('/api/v1/catalogue/search?q=indigo').expect(200);
    assert.equal(search.body.data.total, 1, 'search reflects the correction');
    const verifier = (await signIn(app, 'admin', await makeAccount({ roles: ['SELLER_VERIFIER'] }))).token;
    await request(app).patch(`/api/v1/admin/products/${product.id}`).set(bearer(verifier)).send({ title: 'x y z' }).expect(403);
  });
});
