import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { models } from '../src/db/models/index.js';
import { abandonExpiredGuestCarts } from '../src/modules/shop/cart.service.js';
import { clearTransactionalData, prepareDatabase, reseed, sequelize } from './helpers/db.js';
import { bearer, makeAccount, makeSellerWithOwner, resetRoleCache, signIn } from './helpers/auth.js';
import { makeProduct } from './helpers/factories.js';

const app = createApp();
const ORIGIN = 'http://localhost:5173';
const guest = () => {
  const agent = request.agent(app);
  return {
    agent,
    get: () => agent.get('/api/v1/cart').set('Origin', ORIGIN),
    add: (variantId, quantity = 1) => agent.post('/api/v1/cart/items').set('Origin', ORIGIN).send({ variantId, quantity }),
    set: (variantId, quantity) => agent.patch(`/api/v1/cart/items/${variantId}`).set('Origin', ORIGIN).send({ quantity }),
    remove: (variantId) => agent.delete(`/api/v1/cart/items/${variantId}`).set('Origin', ORIGIN),
    clear: () => agent.delete('/api/v1/cart').set('Origin', ORIGIN),
  };
};
const asCustomer = (token, agent = request.agent(app)) => ({
  agent,
  get: () => agent.get('/api/v1/cart').set(bearer(token)),
  add: (variantId, quantity = 1) => agent.post('/api/v1/cart/items').set(bearer(token)).set('Origin', ORIGIN).send({ variantId, quantity }),
  merge: () => agent.post('/api/v1/cart/merge').set(bearer(token)).set('Origin', ORIGIN),
});

describe('storefront cart', () => {
  before(async () => { await prepareDatabase(); await reseed(); });
  beforeEach(async () => { await clearTransactionalData(); resetRoleCache(); });
  after(clearTransactionalData); // the connection is closed after the last group

  it('keeps a guest cart in an HttpOnly cookie, caps quantities by stock and refuses what cannot be bought', async () => {
    const { variants: [v] } = await makeProduct({ price: 79900, stock: 3 });
    await models.ProductVariant.update({ compareAtPriceMinor: 99900 }, { where: { id: v.id } });
    const g = guest();
    const empty = await g.get().expect(200);
    assert.equal(empty.body.data.items.length, 0);
    assert.equal(empty.headers['set-cookie'], undefined, 'reading an empty cart creates nothing');

    const added = await g.add(v.id, 2).expect(200);
    assert.equal(added.body.data.status, 'added');
    const cookie = added.headers['set-cookie'].find((c) => c.startsWith('sc_cart='));
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Strict/);
    assert.match(cookie, /Path=\/api\/v1\/cart/);
    const token = /sc_cart=([^;]+)/.exec(cookie)[1];
    const stored = await models.Cart.findOne({ where: { status: 'ACTIVE' } });
    assert.notEqual(stored.anonymousTokenHash, token, 'only a hash of the token is stored');

    const capped = await g.add(v.id, 5).expect(200);
    assert.equal(capped.body.data.status, 'capped');
    const line = capped.body.data.cart.items[0];
    assert.equal(line.quantity, 3);
    assert.equal(line.maxQuantity, 3);
    assert.equal(capped.body.data.cart.totals.subtotalMinor, 3 * 79900);
    assert.equal(capped.body.data.cart.totals.savingsMinor, 3 * 20000);

    await g.set(v.id, 1).expect(200);
    assert.equal((await g.get().expect(200)).body.data.items[0].quantity, 1);
    await g.set(v.id, 50).expect(200);
    assert.equal((await g.get().expect(200)).body.data.items[0].quantity, 3, 'never above what can be bought');

    const { variants: [none] } = await makeProduct({ stock: 0 });
    assert.equal((await g.add(none.id).expect(409)).body.error.code, 'OUT_OF_STOCK');
    const { variants: [draft] } = await makeProduct({ status: 'DRAFT' });
    await g.add(draft.id).expect(404);
    await g.add('00000000-0000-4000-8000-000000000000').expect(404);
    await g.add(v.id, 0).expect(400);
    await g.add(v.id, 11).expect(400);

    await g.remove(v.id).expect(200);
    assert.equal((await g.get().expect(200)).body.data.items.length, 0);
    await g.add(v.id).expect(200);
    await g.clear().expect(200);
    assert.equal((await g.get().expect(200)).body.data.items.length, 0);
  });

  it('refuses cart writes from another site and ignores a forged cookie', async () => {
    const { variants: [v] } = await makeProduct();
    await request(app).post('/api/v1/cart/items').set('Origin', 'https://evil.example').send({ variantId: v.id }).expect(403);
    const forged = await request(app).get('/api/v1/cart').set('Cookie', 'sc_cart=not-a-real-token').expect(200);
    assert.equal(forged.body.data.items.length, 0);
    const g = guest();
    await g.add(v.id).expect(200);
    const other = guest();
    assert.equal((await other.get().expect(200)).body.data.items.length, 0, 'carts never leak between visitors');
  });

  it('revalidates price, stock and availability on every read', async () => {
    const { product, variants: [v] } = await makeProduct({ price: 50000, stock: 5 });
    const { variants: [w] } = await makeProduct({ price: 20000, stock: 5 });
    const g = guest();
    await g.add(v.id, 4).expect(200);
    await g.add(w.id, 1).expect(200);

    await models.ProductVariant.update({ priceMinor: 45000 }, { where: { id: v.id } });
    await models.InventoryItem.update({ onHand: 2 }, { where: { variantId: v.id } });
    const first = (await g.get().expect(200)).body.data;
    const types = first.notices.map((n) => n.type).sort();
    assert.deepEqual(types, ['price_changed', 'quantity_reduced']);
    assert.deepEqual(first.notices.find((n) => n.type === 'price_changed'), { type: 'price_changed', variantId: v.id, title: product.title, fromMinor: 50000, toMinor: 45000 });
    assert.equal(first.items[0].quantity, 2);
    assert.equal(first.totals.subtotalMinor, 2 * 45000 + 20000);
    assert.deepEqual((await g.get().expect(200)).body.data.notices, [], 'each change is reported once');

    await models.Product.update({ status: 'INACTIVE' }, { where: { id: product.id } });
    const gone = (await g.get().expect(200)).body.data;
    assert.equal(gone.items[0].status, 'unavailable');
    assert.equal(gone.totals.subtotalMinor, 20000, 'unavailable lines are left out of the totals');
    assert.equal(gone.totals.itemCount, 1);
    assert.equal(gone.hasIssues, true);
  });

  it('gives a customer one cart across sessions and merges the guest cart after sign-in', async () => {
    const { variants: [a] } = await makeProduct({ stock: 10 });
    const { variants: [b] } = await makeProduct({ stock: 10 });
    const customer = await makeAccount();
    const first = asCustomer((await signIn(app, 'customer', customer)).token);
    // Two first adds at once must not create two carts.
    await Promise.all([first.add(a.id, 1), first.add(b.id, 1)]);
    assert.equal(await models.Cart.count({ where: { userId: customer.id, status: 'ACTIVE' } }), 1);
    const second = asCustomer((await signIn(app, 'customer', customer)).token);
    assert.equal((await second.get().expect(200)).body.data.items.length, 2, 'same cart in another session');

    const g = guest();
    await g.add(a.id, 2).expect(200);
    const { variants: [c] } = await makeProduct({ stock: 10 });
    await g.add(c.id, 1).expect(200);
    // Signing in happens in the same browser: the agent still holds the guest cookie.
    const merged = await asCustomer((await signIn(app, 'customer', customer)).token, g.agent).merge().expect(200);
    assert.equal(merged.body.data.merged, 2);
    const items = Object.fromEntries(merged.body.data.cart.items.map((i) => [i.variantId, i.quantity]));
    assert.deepEqual(items, { [a.id]: 3, [b.id]: 1, [c.id]: 1 });
    assert.ok(merged.headers['set-cookie'].some((ck) => /^sc_cart=;/.test(ck)), 'the guest cookie is cleared');
    assert.equal(await models.Cart.count({ where: { userId: null, status: 'MERGED' } }), 1);
    assert.equal((await g.get().expect(200)).body.data.items.length, 0, 'the old guest cart is no longer used');

    await request(app).post('/api/v1/cart/merge').set('Origin', ORIGIN).expect(401);
    const { owner } = await makeSellerWithOwner();
    const sellerToken = (await signIn(app, 'seller', owner)).token;
    await request(app).get('/api/v1/cart').set(bearer(sellerToken)).expect(403);
  });

  it('abandons guest carts that were not used for 30 days', async () => {
    const { variants: [v] } = await makeProduct();
    const g = guest();
    await g.add(v.id).expect(200);
    await models.Cart.update({ expiresAt: new Date(Date.now() - 1000) }, { where: { userId: null } });
    assert.equal((await g.get().expect(200)).body.data.items.length, 0, 'an expired cart is not served');
    assert.equal(await abandonExpiredGuestCarts(), 1);
  });

  it('publishes live impact figures and photo credits for listed products only', async () => {
    const { product, seller } = await makeProduct();
    await makeProduct({ seller });
    await makeProduct({ status: 'DRAFT' });
    await models.ProductMedia.create({ productId: product.id, objectKey: `products/${product.id}/00000000-0000-4000-8000-000000000001.webp`, credit: 'A. Photographer (Wikimedia Commons)', licence: 'CC BY-SA 4.0', isPrimary: true });
    const stats = (await request(app).get('/api/v1/catalogue/stats').expect(200)).body.data;
    assert.equal(stats.products, 2);
    assert.equal(stats.sellers, 1);
    const credits = (await request(app).get('/api/v1/catalogue/image-credits').expect(200)).body.data;
    assert.equal(credits.length, 1);
    assert.equal(credits[0].credit, 'A. Photographer (Wikimedia Commons)');
    assert.equal(credits[0].product.slug, product.slug);
  });

  it('tells product cards which variant to add', async () => {
    const { product, variants } = await makeProduct({ variants: 2 });
    const item = (await request(app).get('/api/v1/catalogue/search').expect(200)).body.data.items.find((i) => i.id === product.id);
    assert.equal(item.variantCount, 2);
    assert.equal(item.defaultVariantId, variants[0].id);
  });
});

describe('customer wishlist', () => {
  before(async () => { await prepareDatabase(); await reseed(); });
  beforeEach(async () => { await clearTransactionalData(); resetRoleCache(); });
  after(async () => { await clearTransactionalData(); await sequelize.close(); });

  it('saves products for a signed-in customer across sessions and merges the browser list', async () => {
    const { product: p1 } = await makeProduct();
    const { product: p2 } = await makeProduct();
    const { product: draft } = await makeProduct({ status: 'DRAFT' });
    await request(app).get('/api/v1/me/wishlist').expect(401);
    const customer = await makeAccount();
    const token = (await signIn(app, 'customer', customer)).token;
    const api = (method, path) => request(app)[method](`/api/v1/me/wishlist${path}`).set(bearer(token));

    await api('put', `/${p1.id}`).expect(200);
    await api('put', `/${p1.id}`).expect(200);
    await api('put', `/${draft.id}`).expect(404);
    assert.equal(await models.WishlistItem.count({ where: { userId: customer.id } }), 1);

    const merged = await api('post', '/merge').send({ productIds: [p2.id, p1.id, draft.id, '00000000-0000-4000-8000-000000000000'] }).expect(200);
    assert.deepEqual(merged.body.data.items.map((i) => i.id).sort(), [p1.id, p2.id].sort());

    const other = (await signIn(app, 'customer', customer)).token;
    const list = (await request(app).get('/api/v1/me/wishlist').set(bearer(other)).expect(200)).body.data;
    assert.equal(list.items.length, 2, 'same wishlist in another session');

    await models.Product.update({ status: 'INACTIVE' }, { where: { id: p2.id } });
    const after2 = (await api('get', '').expect(200)).body.data;
    assert.deepEqual(after2.items.map((i) => i.id), [p1.id]);
    assert.deepEqual(after2.unavailable.map((u) => u.productId), [p2.id]);

    await api('delete', `/${p1.id}`).expect(204);
    assert.equal((await api('get', '').expect(200)).body.data.items.length, 0);

    const someoneElse = (await signIn(app, 'customer', await makeAccount())).token;
    assert.equal((await request(app).get('/api/v1/me/wishlist').set(bearer(someoneElse)).expect(200)).body.data.unavailable.length, 0, 'never another customer\'s list');
    const { owner } = await makeSellerWithOwner();
    await request(app).get('/api/v1/me/wishlist').set(bearer((await signIn(app, 'seller', owner)).token)).expect(403);
  });
});
