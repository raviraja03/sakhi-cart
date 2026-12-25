import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import sharp from 'sharp';
import { createApp } from '../../src/app.js';
import { models } from '../../src/db/models/index.js';
import { clearTransactionalData, prepareDatabase, reseed, sequelize } from '../helpers/db.js';
import { bearer, makeAccount, resetRoleCache, signIn } from '../helpers/auth.js';

const app = createApp();
async function editor(role = 'CONTENT_MANAGER') {
  const { token } = await signIn(app, 'admin', await makeAccount({ roles: [role] }));
  const call = (m) => (p, b) => request(app)[m](`/api/v1${p}`).set(bearer(token)).send(b);
  return { token, get: (p) => request(app).get(`/api/v1${p}`).set(bearer(token)), post: call('post'), patch: call('patch'), put: call('put'), delete: (p) => request(app).delete(`/api/v1${p}`).set(bearer(token)) };
}
const pub = (p) => request(app).get(`/api/v1${p}`);

describe('admin: content (CMS)', () => {
  before(async () => { await prepareDatabase(); await reseed(); });
  beforeEach(async () => { await clearTransactionalData(); resetRoleCache(); });
  after(async () => { await clearTransactionalData(); await sequelize.close(); });

  it('manages banners with images and schedules; only live banners are public', async () => {
    const e = await editor();
    await e.post('/admin/cms/banners', { placement: 'HOME_HERO', title: 'Diwali', linkUrl: 'javascript:alert(1)' }).expect(400);
    const live = (await e.post('/admin/cms/banners', { placement: 'HOME_HERO', title: 'Diwali gifts', linkUrl: '/collections/festive', altText: 'Lit diyas' }).expect(201)).body.data;
    await e.post('/admin/cms/banners', { placement: 'HOME_HERO', title: 'Later', startsAt: new Date(Date.now() + 86_400_000).toISOString() }).expect(201);
    const png = await sharp({ create: { width: 1600, height: 600, channels: 3, background: '#fa0' } }).png().toBuffer();
    const img = await request(app).post(`/api/v1/admin/banners/${live.id}/image`).set(bearer(e.token)).attach('file', png, { filename: 'b.png', contentType: 'image/png' }).expect(201);
    assert.match(img.body.data.imageUrl, /\/media\/cms\//);
    const home = (await pub('/cms/homepage').expect(200)).body.data;
    assert.deepEqual(home.banners.map((b) => b.title), ['Diwali gifts']);
    assert.ok(home.banners[0].imageUrl);
  });

  it('keeps Hindi and English banner text, a button label and a separate phone image (Phase 3)', async () => {
    const e = await editor();
    // A heading is needed in at least one language.
    await e.post('/admin/cms/banners', { placement: 'HOME_HERO', subtitle: 'No heading' }).expect(400);
    // Hindi only is allowed.
    const hiOnly = (await e.post('/admin/cms/banners', { placement: 'HOME_HERO', titleHi: 'दिवाली उपहार', subtitleHi: 'हाथ से बने दीये', ctaLabelHi: 'अभी देखें', sortOrder: 2 }).expect(201)).body.data;
    assert.equal(hiOnly.title, null);
    assert.equal(hiOnly.titleHi, 'दिवाली उपहार');
    // Both languages.
    const both = (await e.post('/admin/cms/banners', {
      placement: 'HOME_HERO', title: 'Festive gifts', titleHi: 'त्योहार के उपहार', subtitle: 'Made by women artisans', subtitleHi: 'महिला कारीगरों द्वारा बनाए गए',
      ctaLabel: 'Shop gifts', ctaLabelHi: 'उपहार खरीदें', altText: 'Brass diyas', altTextHi: 'पीतल के दीये', linkUrl: '/collections/festive', sortOrder: 1,
    }).expect(201)).body.data;
    assert.equal(both.ctaLabel, 'Shop gifts');
    assert.equal(both.altTextHi, 'पीतल के दीये');
    // Removing the only heading is refused; removing one of two is fine.
    await e.patch(`/admin/cms/banners/${hiOnly.id}`, { titleHi: null }).expect(400);
    await e.patch(`/admin/cms/banners/${both.id}`, { titleHi: null }).expect(200);
    await e.patch(`/admin/cms/banners/${both.id}`, { titleHi: 'त्योहार के उपहार' }).expect(200);
    await e.post('/admin/cms/banners', { placement: 'HOME_HERO', title: 'x', ctaLabel: 'y'.repeat(41) }).expect(400);

    // Main and phone images are stored separately; a phone image is optional.
    const wide = await sharp({ create: { width: 1600, height: 600, channels: 3, background: '#c81050' } }).png().toBuffer();
    const tall = await sharp({ create: { width: 800, height: 1000, channels: 3, background: '#176b3a' } }).png().toBuffer();
    const upload = (id, buf, variant) => request(app).post(`/api/v1/admin/banners/${id}/image${variant ? `?variant=${variant}` : ''}`).set(bearer(e.token)).attach('file', buf, { filename: 'b.png', contentType: 'image/png' });
    await upload(both.id, wide).expect(201);
    const phone = await upload(both.id, tall, 'mobile').expect(201);
    assert.match(phone.body.data.imageUrl, /\/media\/cms\//);
    await upload(both.id, tall, 'tablet').expect(400);
    await request(app).post(`/api/v1/admin/banners/${both.id}/image?variant=mobile`).set(bearer(e.token)).attach('file', Buffer.from('not an image'), { filename: 'b.txt', contentType: 'text/plain' }).expect(415);

    let home = (await pub('/cms/homepage').expect(200)).body.data;
    assert.deepEqual(home.banners.map((b) => b.titleHi), ['त्योहार के उपहार', 'दिवाली उपहार']);
    const [first, second] = home.banners;
    assert.ok(first.imageUrl && first.mobileImageUrl && first.mobileImageSmallUrl);
    assert.notEqual(first.imageUrl, first.mobileImageUrl);
    assert.equal(second.imageUrl, null);
    assert.equal(second.mobileImageUrl, null);

    // Removing the phone image keeps the main one.
    const removed = (await e.delete(`/admin/banners/${both.id}/image?variant=mobile`).expect(200)).body.data;
    assert.equal(removed.mobileImageUrl, null);
    assert.ok(removed.imageUrl);
    await e.delete(`/admin/banners/${both.id}/image`).expect(200);
    home = (await pub('/cms/homepage').expect(200)).body.data;
    assert.equal(home.banners[0].imageUrl, null);
    const audit = await models.AuditLog.findAll({ where: { entityId: both.id, action: 'banner.image_remove' } });
    assert.equal(audit.length, 2);

    // Other roles still cannot manage banners or their images.
    const support = await editor('SUPPORT_AGENT');
    await support.delete(`/admin/banners/${both.id}/image?variant=mobile`).expect(403);
  });

  it('serves banners written before Phase 3 (English only, no phone image) unchanged', async () => {
    const e = await editor();
    await e.post('/admin/cms/banners', { placement: 'HOME_HERO', title: 'Old banner', subtitle: 'English only', linkUrl: '/shop' }).expect(201);
    const [b] = (await pub('/cms/homepage').expect(200)).body.data.banners;
    assert.equal(b.title, 'Old banner');
    assert.equal(b.subtitle, 'English only');
    assert.equal(b.titleHi, null);
    assert.equal(b.ctaLabel, null);
    assert.equal(b.mobileImageUrl, null);
  });

  it('shows, hides and reorders homepage sections', async () => {
    const e = await editor();
    // Sections are reference data that survive between tests and runs, so do not assume the seeded order or visibility.
    const sections = (await e.get('/admin/cms/homepage-sections').expect(200)).body.data;
    assert.ok(sections.length >= 3 && sections.some((s) => s.key === 'hero'));
    assert.deepEqual(sections.map((s) => s.sortOrder), [...sections.map((s) => s.sortOrder)].sort((a, b) => a - b));
    await e.patch(`/admin/cms/homepage-sections/${sections[2].id}`, { isVisible: true }).expect(200);
    await e.patch(`/admin/cms/homepage-sections/${sections[1].id}`, { isVisible: false }).expect(200);
    const order = [sections[2].id, sections[0].id, ...sections.slice(3).map((s) => s.id), sections[1].id];
    await e.put('/admin/cms/homepage-sections/order', { ids: order.slice(1) }).expect(400);
    await e.put('/admin/cms/homepage-sections/order', { ids: order }).expect(200);
    const home = (await pub('/cms/homepage').expect(200)).body.data;
    assert.equal(home.sections[0].key, sections[2].key);
    assert.ok(!home.sections.some((s) => s.key === sections[1].key));
  });

  it('chooses the collection and size of the homepage product sections', async () => {
    const e = await editor();
    const sections = (await e.get('/admin/cms/homepage-sections').expect(200)).body.data;
    const best = sections.find((s) => s.key === 'best_sellers');
    const hero = sections.find((s) => s.key === 'hero');
    assert.equal(best.configurable, true);
    assert.equal(best.config.collection, 'best-sellers');
    try {
      await e.patch(`/admin/cms/homepage-sections/${best.id}`, { config: { collection: 'diwali-gifts' } }).expect(400);
      await models.Collection.create({ slug: 'diwali-gifts', title: 'Diwali gifts' });
      await e.patch(`/admin/cms/homepage-sections/${best.id}`, { config: { collection: 'diwali-gifts', limit: 30 } }).expect(400);
      const saved = (await e.patch(`/admin/cms/homepage-sections/${best.id}`, { config: { collection: 'diwali-gifts', limit: 6 } }).expect(200)).body.data;
      assert.deepEqual(saved.config, { collection: 'diwali-gifts', limit: 6 });
      await e.patch(`/admin/cms/homepage-sections/${hero.id}`, { config: { collection: 'diwali-gifts' } }).expect(400);
      await e.patch(`/admin/cms/homepage-sections/${best.id}`, { isVisible: true }).expect(200);
      const home = (await pub('/cms/homepage').expect(200)).body.data;
      assert.deepEqual(home.sections.find((s) => s.key === 'best_sellers').config, { collection: 'diwali-gifts', limit: 6 });
    } finally {
      await models.HomepageSection.update({ config: {} }, { where: { id: best.id } }); // sections outlive the test
    }
  });

  it('publishes brand stories on their own list', async () => {
    const e = await editor();
    const brand = (await e.post('/admin/cms/pages', { pageType: 'BRAND_STORY', title: 'Why we started Sakhi Cart', body: 'It began in a village market.' }).expect(201)).body.data;
    assert.equal(brand.type, 'BRAND_STORY');
    await e.post(`/admin/cms/pages/${brand.id}/status`, { status: 'PUBLISHED' }).expect(200);
    assert.deepEqual((await pub('/cms/brand-stories').expect(200)).body.data.map((p) => p.slug), ['why-we-started-sakhi-cart']);
    assert.deepEqual((await pub('/cms/stories').expect(200)).body.data, [], 'not mixed with artisan stories');
    assert.equal((await e.get('/admin/cms/pages?type=BRAND_STORY').expect(200)).body.meta.pagination.total, 1);
  });

  it('drafts, publishes and archives pages and artisan stories; drafts are never public', async () => {
    const e = await editor();
    const about = (await e.post('/admin/cms/pages', { pageType: 'PAGE', title: 'About Sakhi Cart', slug: 'about', body: 'We help women artisans sell.\n\nमहिला कारीगर ₹ सशक्त।' }).expect(201)).body.data;
    assert.equal(about.status, 'DRAFT');
    await pub('/cms/pages/about').expect(404);
    await e.post(`/admin/cms/pages/${about.id}/status`, { status: 'PUBLISHED' }).expect(200);
    assert.match((await pub('/cms/pages/about').expect(200)).body.data.body, /महिला कारीगर ₹/);
    await e.post('/admin/cms/pages', { pageType: 'PAGE', title: 'Copy', slug: 'about' }).expect(400);
    const story = (await e.post('/admin/cms/pages', { pageType: 'STORY', title: 'Meena and the loom', body: 'Her story.' }).expect(201)).body.data;
    assert.equal(story.slug, 'meena-and-the-loom');
    await e.post(`/admin/cms/pages/${story.id}/status`, { status: 'PUBLISHED' }).expect(200);
    assert.deepEqual((await pub('/cms/stories').expect(200)).body.data.map((s) => s.slug), ['meena-and-the-loom']);
    await e.delete(`/admin/cms/pages/${story.id}`).expect(409);
    await e.post(`/admin/cms/pages/${story.id}/status`, { status: 'ARCHIVED' }).expect(200);
    await e.delete(`/admin/cms/pages/${story.id}`).expect(200);
    assert.equal((await e.get('/admin/cms/pages?type=PAGE').expect(200)).body.meta.pagination.total, 1);
  });

  it('publishes FAQs and versioned policies only with legal approval', async () => {
    const e = await editor();
    await e.post('/admin/cms/faqs', { category: 'Orders', question: 'Can I cancel?', answer: 'Yes, before it ships.', isPublished: true }).expect(201);
    await e.post('/admin/cms/faqs', { category: 'Orders', question: 'Draft question?', answer: 'Not yet public.' }).expect(201);
    assert.equal((await pub('/cms/faqs').expect(200)).body.data.length, 1);

    const v1 = (await e.post('/admin/cms/policies', { key: 'return-policy', title: 'Returns', body: 'Returns are accepted within the window set by the client.' }).expect(201)).body.data;
    await e.post('/admin/cms/policies', { key: 'return-policy', title: 'Returns', body: 'A second draft while one exists.' }).expect(409);
    await e.post(`/admin/cms/policy-versions/${v1.id}/publish`, { legallyApproved: false }).expect(400);
    await e.post(`/admin/cms/policy-versions/${v1.id}/publish`, { legallyApproved: true }).expect(200);
    await e.patch(`/admin/cms/policy-versions/${v1.id}`, { body: 'Editing a published version is refused.' }).expect(409);
    const v2 = (await e.post('/admin/cms/policies', { key: 'return-policy', title: 'Returns', body: 'Version two of the returns policy text.' }).expect(201)).body.data;
    assert.equal(v2.version, 2);
    assert.equal((await pub('/cms/policies/return-policy').expect(200)).body.data.version, 1);
    await e.post(`/admin/cms/policy-versions/${v2.id}/publish`, { legallyApproved: true }).expect(200);
    assert.equal((await pub('/cms/policies/return-policy').expect(200)).body.data.version, 2);
    const versions = (await e.get('/admin/cms/policies/return-policy').expect(200)).body.data;
    assert.deepEqual(versions.map((v) => v.status), ['PUBLISHED', 'RETIRED']);
    assert.ok(await models.AuditLog.findOne({ where: { action: 'policy.publish' } }));
  });

  it('is limited to cms.manage', async () => {
    const support = await editor('SUPPORT_AGENT');
    await support.get('/admin/cms/banners').expect(403);
    await support.post('/admin/cms/faqs', { category: 'x', question: 'Question?', answer: 'Answer.' }).expect(403);
  });
});
