import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { models } from '../src/db/models/index.js';
import { clearTransactionalData, prepareDatabase, sequelize } from './helpers/db.js';
import { bearer, makeAccount, resetRoleCache, signIn } from './helpers/auth.js';
import { makeCategory, makeProduct, makeSeller } from './helpers/factories.js';

// Phase 4: explore products by district. Districts come from the master (migration 0022); a product belongs to its
// seller's district; only products the storefront shows are listed or counted.

const app = createApp();
const v1 = (p) => `/api/v1${p}`;
const get = (p) => request(app).get(v1(p));
const sql = async (query, replacements) => (await sequelize.query(query, { replacements }))[0];

let rajasthan;
let gujarat;
let jaipur;
let udaipur;
let category;

const districtOf = async (sellerId) => (await sql('SELECT district_id FROM sellers WHERE id = :sellerId', { sellerId }))[0].district_id;

describe('districts', () => {
  before(async () => {
    await prepareDatabase();
    [rajasthan] = await sql("SELECT id, name FROM regions WHERE slug = 'rajasthan'");
    [gujarat] = await sql("SELECT id, name FROM regions WHERE slug = 'gujarat'");
    [jaipur] = await sql("SELECT id FROM districts WHERE slug = 'jaipur' AND region_id = :id", { id: rajasthan.id });
    [udaipur] = await sql("SELECT id FROM districts WHERE slug = 'udaipur' AND region_id = :id", { id: rajasthan.id });
  });
  beforeEach(async () => {
    await clearTransactionalData();
    resetRoleCache();
    category = await makeCategory();
  });
  after(async () => {
    await sequelize.close();
  });

  describe('master data', () => {
    it('holds the 41 current districts of Rajasthan, with Hindi names, under the existing state record', async () => {
      const [{ count }] = await sql('SELECT count(*)::int AS count FROM districts WHERE region_id = :id', { id: rajasthan.id });
      assert.equal(count, 41);
      const [{ missing }] = await sql("SELECT count(*)::int AS missing FROM districts WHERE name_hi IS NULL OR name_hi = ''");
      assert.equal(missing, 0);
      const [{ states }] = await sql("SELECT count(*)::int AS states FROM regions WHERE slug = 'rajasthan'");
      assert.equal(states, 1, 'the state is not duplicated');
    });

    it('keeps district slugs unique within a state', async () => {
      await assert.rejects(models.District.create({ regionId: rajasthan.id, slug: 'jaipur', name: 'Jaipur again' }));
    });
  });

  describe('linking sellers to districts', () => {
    it('links a seller from their own district and state text, ignoring case, spaces, hyphens and the word "district"', async () => {
      const a = await makeSeller({ district: '  jaipur district ', state: 'Rajasthan' });
      const b = await makeSeller({ district: 'Sawai-Madhopur', state: 'rajasthan' });
      const c = await makeSeller({ district: 'Chittaurgarh', state: 'Rajasthan' }); // listed spelling
      const d = await makeSeller({ district: 'उदयपुर', state: 'Rajasthan' }); // Hindi name
      assert.equal(await districtOf(a.id), jaipur.id);
      assert.ok(await districtOf(b.id));
      assert.ok(await districtOf(c.id));
      assert.equal(await districtOf(d.id), udaipur.id);
    });

    it('uses the seller region when set, and never links a district of another state', async () => {
      const inRegion = await makeSeller({ district: 'Udaipur', regionId: rajasthan.id });
      assert.equal(await districtOf(inRegion.id), udaipur.id);
      const otherState = await makeSeller({ district: 'Jaipur', state: 'Gujarat' });
      assert.equal(await districtOf(otherState.id), null);
      const otherRegion = await makeSeller({ district: 'Jaipur', regionId: gujarat.id, state: 'Rajasthan' });
      assert.equal(await districtOf(otherRegion.id), null);
    });

    it('leaves unknown text unlinked and relinks when the district text changes', async () => {
      const seller = await makeSeller({ district: 'Somewhere', state: 'Rajasthan' });
      assert.equal(await districtOf(seller.id), null);
      await seller.update({ district: 'Jaipur' });
      assert.equal(await districtOf(seller.id), jaipur.id);
      await seller.update({ district: 'Nowhere' });
      assert.equal(await districtOf(seller.id), null);
    });

    it('normalises Unicode and spelling: precomposed or decomposed nukta, no nukta, chandrabindu, punctuation and suffixes', async () => {
      const key = async (text) => (await sql('SELECT sakhi_district_key(:text) AS k', { text }))[0].k;
      const decomposed = 'बाड\u093Cमेर'; // ड + nukta, as stored
      const precomposed = 'बा\u095Cमेर'; // ड़ as one character
      assert.equal(await key(precomposed), await key(decomposed));
      assert.equal(await key('बाडमेर'), await key(decomposed)); // typed without the dot
      assert.equal(await key('बाँसवाड़ा'), await key('बांसवाड़ा')); // chandrabindu or anusvara
      assert.equal(await key('Jaipur Dist.'), 'jaipur');
      assert.equal(await key('Jaipur (Distt.)'), 'jaipur');
      assert.equal(await key('Jaipur, district'), 'jaipur');
      assert.equal(await key('जयपुर ज़िला'), await key('जयपुर'));
      assert.equal(await key('जयपुर जिला'), await key('जयपुर'));
      assert.equal(await key('Sawai-Madhopur'), await key('Sawai Madhopur'));
      assert.equal(await key('  '), null);

      const pre = await makeSeller({ district: precomposed, state: 'Rajasthan' });
      const [barmer] = await sql("SELECT id FROM districts WHERE slug = 'barmer'");
      assert.equal(await districtOf(pre.id), barmer.id);
      const variant = await makeSeller({ district: 'करोली', state: 'Rajasthan' }); // common Hindi variant (alias)
      const [karauli] = await sql("SELECT id FROM districts WHERE slug = 'karauli'");
      assert.equal(await districtOf(variant.id), karauli.id);
      const suffixed = await makeSeller({ district: 'Jaipur Dist.', state: 'Rajasthan' });
      assert.equal(await districtOf(suffixed.id), jaipur.id);
    });

    it('records an automatic link as AUTO and leaves unmatched text unlinked', async () => {
      const auto = await makeSeller({ district: 'Jaipur', state: 'Rajasthan' });
      const none = await makeSeller({ district: 'Jaipur Outskirts', state: 'Rajasthan' });
      const rows = await sql('SELECT id, district_source FROM sellers WHERE id IN (:ids)', { ids: [auto.id, none.id] });
      assert.equal(rows.find((r) => r.id === auto.id).district_source, 'AUTO');
      assert.equal(rows.find((r) => r.id === none.id).district_source, null);
    });

    it('never lets automatic matching replace an administrator choice, including an explicit "no district"', async () => {
      const seller = await makeSeller({ district: 'Jaipur Outskirts', state: 'Rajasthan' });
      await sql("UPDATE sellers SET district_id = :id, district_source = 'ADMIN' WHERE id = :seller", { id: udaipur.id, seller: seller.id });
      await seller.reload();
      await seller.update({ district: 'Jaipur' }); // would match Jaipur automatically
      assert.equal(await districtOf(seller.id), udaipur.id);
      await sql("UPDATE sellers SET district_id = NULL, district_source = 'ADMIN' WHERE id = :seller", { seller: seller.id });
      await seller.reload();
      await seller.update({ district: 'Udaipur' });
      assert.equal(await districtOf(seller.id), null);
    });

    it('keeps the seller text exactly as typed', async () => {
      const seller = await makeSeller({ district: ' jaipur district ', state: 'Rajasthan' });
      const [row] = await sql('SELECT district FROM sellers WHERE id = :id', { id: seller.id });
      assert.equal(row.district, ' jaipur district ');
    });
  });

  describe('GET /districts', () => {
    it('lists the districts of a state with counts that follow the storefront visibility rule', async () => {
      const seller = await makeSeller({ district: 'Jaipur', state: 'Rajasthan' });
      await makeProduct({ seller, category });
      await makeProduct({ seller, category, status: 'OUT_OF_STOCK', approvedAt: new Date(), publishedAt: new Date() });
      await makeProduct({ seller, category, status: 'DRAFT' }); // not on the storefront
      await makeProduct({ seller, category, status: 'PENDING_REVIEW' });
      const suspended = await makeSeller({ district: 'Jaipur', state: 'Rajasthan', status: 'SUSPENDED' });
      await makeProduct({ seller: suspended, category }); // seller not active
      const hidden = await makeCategory({ isActive: false });
      await makeProduct({ seller, category: hidden }); // category hidden

      const res = await get('/districts?state=rajasthan').expect(200);
      assert.equal(res.body.data.length, 41);
      const jaipurRow = res.body.data.find((d) => d.slug === 'jaipur');
      assert.deepEqual(
        { ...jaipurRow, id: undefined },
        { id: undefined, slug: 'jaipur', name: 'Jaipur', nameHi: 'जयपुर', state: { slug: 'rajasthan', name: 'Rajasthan' }, productCount: 2, sellerCount: 1 },
      );
      assert.equal(res.body.data.find((d) => d.slug === 'udaipur').productCount, 0);
      assert.match(res.headers['cache-control'], /max-age=60/);
    });

    it('counts exactly what the district listing returns, for every district', async () => {
      const a = await makeSeller({ district: 'Jaipur', state: 'Rajasthan' });
      const b = await makeSeller({ district: 'Udaipur', state: 'Rajasthan' });
      const c = await makeSeller({ district: 'Jaipur', state: 'Rajasthan' });
      for (let i = 0; i < 3; i += 1) await makeProduct({ seller: a, category });
      await makeProduct({ seller: b, category });
      await makeProduct({ seller: b, category, status: 'REJECTED' });
      await makeProduct({ seller: c, category, status: 'OUT_OF_STOCK', approvedAt: new Date(), publishedAt: new Date() });
      await makeProduct({ seller: c, category, status: 'INACTIVE', approvedAt: new Date() });
      const list = (await get('/districts?state=rajasthan').expect(200)).body.data;
      for (const d of list.filter((x) => ['jaipur', 'udaipur', 'tonk'].includes(x.slug))) {
        const search = (await get(`/catalogue/search?district=${d.id}&pageSize=100&facets=false`).expect(200)).body.data;
        assert.equal(d.productCount, search.total, `${d.slug} count`);
        assert.equal(d.sellerCount, new Set(search.items.map((p) => p.seller.id)).size, `${d.slug} sellers`);
        const one = (await get(`/districts/rajasthan/${d.slug}`).expect(200)).body.data;
        assert.equal(one.productCount, d.productCount);
      }
      assert.deepEqual(list.filter((d) => d.productCount > 0).map((d) => [d.slug, d.productCount]), [['jaipur', 4], ['udaipur', 1]]);
    });

    it('is rate limited like the other search endpoints', async () => {
      const res = await get('/districts?state=rajasthan').expect(200);
      assert.ok(res.headers.ratelimit || res.headers['ratelimit-policy']);
    });

    it('searches in English, Hindi and listed spellings', async () => {
      assert.deepEqual((await get('/districts?state=rajasthan&q=udai').expect(200)).body.data.map((d) => d.slug), ['udaipur']);
      assert.deepEqual((await get(`/districts?q=${encodeURIComponent('जोधपुर')}`).expect(200)).body.data.map((d) => d.slug), ['jodhpur']);
      assert.deepEqual((await get('/districts?q=chittaur').expect(200)).body.data.map((d) => d.slug), ['chittorgarh']);
      assert.deepEqual((await get('/districts?q=zzz').expect(200)).body.data, []);
    });

    it('treats LIKE wildcards in the search as text', async () => {
      assert.deepEqual((await get('/districts?q=%25').expect(200)).body.data, []);
    });

    it('returns 404 for an unknown state and 400 for invalid parameters', async () => {
      assert.equal((await get('/districts?state=atlantis').expect(404)).body.error.code, 'NOT_FOUND');
      await get('/districts?state=Not%20A%20Slug').expect(400);
      await get('/districts?region=rajasthan').expect(400); // unknown parameter
    });
  });

  describe('GET /districts/:state/:district', () => {
    it('returns one district, and 404 for an unknown district or a district of another state', async () => {
      const res = await get('/districts/rajasthan/udaipur').expect(200);
      assert.equal(res.body.data.id, udaipur.id);
      assert.equal(res.body.data.nameHi, 'उदयपुर');
      await get('/districts/rajasthan/atlantis').expect(404);
      await get('/districts/gujarat/udaipur').expect(404);
      await get('/districts/rajasthan/UDAIPUR').expect(400);
    });

    it('hides an inactive district', async () => {
      await sql("UPDATE districts SET is_active = false WHERE slug = 'tonk'");
      try {
        await get('/districts/rajasthan/tonk').expect(404);
        assert.equal((await get('/districts?state=rajasthan').expect(200)).body.data.length, 40);
      } finally {
        await sql("UPDATE districts SET is_active = true WHERE slug = 'tonk'");
      }
    });
  });

  describe('district filter on the catalogue', () => {
    it('lists only storefront products of sellers in the district, with pagination', async () => {
      const inJaipur = await makeSeller({ district: 'Jaipur', state: 'Rajasthan' });
      const inUdaipur = await makeSeller({ district: 'Udaipur', state: 'Rajasthan' });
      const unlinked = await makeSeller({ district: 'Jaipur Outskirts', state: 'Rajasthan' });
      const mine = [];
      for (let i = 0; i < 3; i += 1) mine.push((await makeProduct({ seller: inJaipur, category, price: 10000 * (i + 1) })).product.id);
      await makeProduct({ seller: inJaipur, category, status: 'DRAFT' });
      await makeProduct({ seller: inUdaipur, category });
      await makeProduct({ seller: unlinked, category });

      const first = await get(`/catalogue/search?district=${jaipur.id}&pageSize=2&sort=price-asc`).expect(200);
      assert.equal(first.body.data.total, 3);
      assert.equal(first.body.data.pageCount, 2);
      assert.deepEqual(first.body.data.items.map((p) => p.id), mine.slice(0, 2));
      assert.equal(first.body.data.items[0].seller.slug, inJaipur.slug);
      const second = await get(`/catalogue/search?district=${jaipur.id}&pageSize=2&page=2&sort=price-asc`).expect(200);
      assert.deepEqual(second.body.data.items.map((p) => p.id), mine.slice(2));

      const plain = await get(`/products?district=${jaipur.id}`).expect(200);
      assert.equal(plain.body.meta.pagination.total, 3);

      const both = await get(`/catalogue/search?district=${jaipur.id}&district=${udaipur.id}`).expect(200);
      assert.equal(both.body.data.total, 4);
    });

    it('gives each product the seller linked district (for the location line), or null when not linked', async () => {
      const linked = await makeSeller({ district: 'jaipur dist.', state: 'Rajasthan' });
      const unlinked = await makeSeller({ district: 'Jaipur Outskirts', state: 'Rajasthan' });
      const p1 = (await makeProduct({ seller: linked, category })).product;
      const p2 = (await makeProduct({ seller: unlinked, category })).product;
      const items = (await get(`/products/by-ids?ids=${p1.id},${p2.id}`).expect(200)).body.data;
      const one = items.find((p) => p.id === p1.id);
      assert.deepEqual(one.seller.districtRef, { slug: 'jaipur', name: 'Jaipur', nameHi: 'जयपुर', state: { slug: 'rajasthan', name: 'Rajasthan' } });
      assert.equal(one.seller.district, 'jaipur dist.', 'the seller text is still there');
      assert.equal(items.find((p) => p.id === p2.id).seller.districtRef, null);
      const detail = (await get(`/products/${p1.slug}`).expect(200)).body.data;
      assert.equal(detail.seller.districtRef.slug, 'jaipur');
    });

    it('combines with the other filters and the text search', async () => {
      const seller = await makeSeller({ district: 'Jaipur', state: 'Rajasthan' });
      const other = await makeCategory();
      await makeProduct({ seller, category, title: 'Blue pottery vase' });
      await makeProduct({ seller, category: other, title: 'Lac bangle set' });
      const byCategory = await get(`/catalogue/search?district=${jaipur.id}&category=${other.slug}`).expect(200);
      assert.equal(byCategory.body.data.total, 1);
      const byText = await get(`/catalogue/search?district=${jaipur.id}&q=pottery`).expect(200);
      assert.deepEqual(byText.body.data.items.map((p) => p.title), ['Blue pottery vase']);
    });

    it('returns an empty page for a real district with no products', async () => {
      const res = await get(`/catalogue/search?district=${udaipur.id}`).expect(200);
      assert.equal(res.body.data.total, 0);
      assert.deepEqual(res.body.data.items, []);
    });

    it('rejects an unknown or inactive district id with 404, and a malformed one with 400', async () => {
      const unknown = '00000000-0000-4000-8000-000000000000';
      assert.equal((await get(`/catalogue/search?district=${unknown}`).expect(404)).body.error.message, 'District not found.');
      await get(`/catalogue/search?district=${jaipur.id}&district=${unknown}`).expect(404);
      await get('/catalogue/search?district=jaipur').expect(400); // names are never accepted, only ids
      await get(`/products?district=${unknown}`).expect(404);
      await sql("UPDATE districts SET is_active = false WHERE id = :id", { id: udaipur.id });
      try {
        await get(`/catalogue/search?district=${udaipur.id}`).expect(404);
      } finally {
        await sql('UPDATE districts SET is_active = true WHERE id = :id', { id: udaipur.id });
      }
    });
  });

  describe('PUT /admin/sellers/:id/district', () => {
    async function verifier() {
      const user = await makeAccount({ roles: ['SELLER_VERIFIER'] });
      const { token } = await signIn(app, 'admin', user);
      return token;
    }

    it('links an unmatched seller to a district of their state, shows it in the admin view, and audits it', async () => {
      const token = await verifier();
      const seller = await makeSeller({ district: 'Jaipur Outskirts', state: 'Rajasthan', verificationStatus: 'SUBMITTED', status: 'PENDING', approvedAt: null, submittedAt: new Date() });
      const view = await request(app).get(v1(`/admin/sellers/${seller.id}`)).set(bearer(token)).expect(200);
      assert.equal(view.body.data.district.linked, null);
      assert.equal(view.body.data.district.options.length, 41);

      const res = await request(app).put(v1(`/admin/sellers/${seller.id}/district`)).set(bearer(token)).send({ districtId: jaipur.id }).expect(200);
      assert.equal(res.body.data.district.linked.slug, 'jaipur');
      assert.equal(await districtOf(seller.id), jaipur.id);
      const [row] = await sql('SELECT district FROM sellers WHERE id = :id', { id: seller.id });
      assert.equal(row.district, 'Jaipur Outskirts', 'the seller text is kept');
      const [audit] = await sql("SELECT before_data, after_data FROM audit_logs WHERE action = 'seller.district_link' AND entity_id = :id", { id: seller.id });
      assert.deepEqual(audit.before_data, { districtId: null, source: null });
      assert.deepEqual(audit.after_data, { districtId: jaipur.id, source: 'ADMIN' });

      await request(app).put(v1(`/admin/sellers/${seller.id}/district`)).set(bearer(token)).send({ districtId: null }).expect(200);
      assert.equal(await districtOf(seller.id), null);
    });

    it('refuses a district of another state, an unknown id and a caller without sellers.review', async () => {
      const token = await verifier();
      const seller = await makeSeller({ district: 'Ahmedabad', state: 'Gujarat' });
      const wrong = await request(app).put(v1(`/admin/sellers/${seller.id}/district`)).set(bearer(token)).send({ districtId: jaipur.id }).expect(400);
      assert.match(wrong.body.error.fields.districtId, /state/);
      assert.equal(await districtOf(seller.id), null);
      await request(app).put(v1(`/admin/sellers/${seller.id}/district`)).set(bearer(token)).send({ districtId: 'nope' }).expect(400);
      await request(app).put(v1(`/admin/sellers/${seller.id}/district`)).set(bearer(token)).send({ districtId: jaipur.id, extra: 1 }).expect(400);

      const viewer = await makeAccount({ roles: ['CATALOGUE_MANAGER'] });
      const { token: other } = await signIn(app, 'admin', viewer);
      await request(app).put(v1(`/admin/sellers/${seller.id}/district`)).set(bearer(other)).send({ districtId: null }).expect(403);
      await request(app).put(v1(`/admin/sellers/${seller.id}/district`)).send({ districtId: null }).expect(401);
    });
  });
describe('keeping admin links, region deletion and the homepage section', () => {
    it('keeps an admin link when the applicant later edits their district text', async () => {
      const user = await makeAccount({ roles: ['SELLER_VERIFIER'] });
      const { token } = await signIn(app, 'admin', user);
      const seller = await makeSeller({ district: 'Jaipur Outskirts', state: 'Rajasthan', verificationStatus: 'SUBMITTED', status: 'PENDING', approvedAt: null, submittedAt: new Date() });
      const res = await request(app).put(v1(`/admin/sellers/${seller.id}/district`)).set(bearer(token)).send({ districtId: jaipur.id }).expect(200);
      assert.equal(res.body.data.district.source, 'ADMIN');
      await seller.reload();
      await seller.update({ district: 'Udaipur' });
      assert.equal(await districtOf(seller.id), jaipur.id);
    });

    it('refuses to delete a state that has districts, with the usual in-use conflict, and deletes nothing', async () => {
      const user = await makeAccount({ roles: ['CATALOGUE_MANAGER'] });
      const { token } = await signIn(app, 'admin', user);
      const region = (await request(app).post(v1('/admin/regions')).set(bearer(token)).send({ name: 'Test State', regionType: 'STATE' }).expect(201)).body.data;
      await models.District.create({ regionId: region.id, slug: 'test-district', name: 'Test District' });
      const res = await request(app).delete(v1(`/admin/regions/${region.id}`)).set(bearer(token)).expect(409);
      assert.equal(res.body.error.code, 'IN_USE');
      assert.equal(res.body.error.details.districts, 1);
      assert.equal(await models.District.count({ where: { regionId: region.id } }), 1);
      assert.ok(await models.Region.findByPk(region.id));
      const raj = await request(app).delete(v1(`/admin/regions/${rajasthan.id}`)).set(bearer(token)).expect(409);
      assert.equal(raj.body.error.details.districts, 41);
      await models.District.destroy({ where: { regionId: region.id } });
      await request(app).delete(v1(`/admin/regions/${region.id}`)).set(bearer(token)).expect(200);
    });

    it('adds the district section hidden, so the storefront shows it only after an administrator switches it on', async () => {
      const [row] = await sql("SELECT id, is_visible, config FROM homepage_sections WHERE section_key = 'districts'");
      assert.equal(row.is_visible, false);
      assert.deepEqual(row.config, { state: 'rajasthan' });
      const before = (await get('/cms/homepage').expect(200)).body.data;
      assert.ok(!before.sections.some((x) => x.key === 'districts'));
      const user = await makeAccount({ roles: ['CONTENT_MANAGER'] });
      const { token } = await signIn(app, 'admin', user);
      await request(app).patch(v1(`/admin/cms/homepage-sections/${row.id}`)).set(bearer(token)).send({ isVisible: true }).expect(200);
      try {
        const after = (await get('/cms/homepage').expect(200)).body.data;
        const section = after.sections.find((x) => x.key === 'districts');
        assert.deepEqual(section.config, { state: 'rajasthan' });
      } finally {
        await sql("UPDATE homepage_sections SET is_visible = false WHERE section_key = 'districts'");
      }
    });
  });
});
