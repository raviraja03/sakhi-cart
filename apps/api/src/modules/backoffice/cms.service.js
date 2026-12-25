import { UniqueConstraintError } from 'sequelize';
import { models, sequelize } from '../../db/models/index.js';
import { mediaUrl } from '../../integrations/mediaStore.js';
import { ApiError } from '../../utils/ApiError.js';
import { recordAudit } from '../audit/audit.service.js';
import { slugify } from '../auth/normalize.js';
import { removePublicImage, storePublicImage } from './images.js';
import { like, page } from './shared.js';

/**
 * Content: homepage banners and sections, pages (About and other pages), artisan stories, journal posts, FAQs and policy
 * versions. Page bodies are PLAIN TEXT (blank lines separate paragraphs): the storefront renders them as text, never as
 * HTML, so content cannot carry scripts. Policies are versioned; publishing one needs the legal approval box ticked and
 * retires the previously published version.
 */

const smallOf = (key) => key && key.replace(/\.webp$/, '-sm.webp');
const withImage = (key) => ({ imageUrl: mediaUrl(key), imageSmallUrl: mediaUrl(smallOf(key)) });

async function audited(req, action, entityType, entityId, before, after, transaction) {
  await recordAudit(req, { action, entityType, entityId, before, after }, { transaction });
}

// ---- Banners -------------------------------------------------------------------------------------------------------

// English text in title/subtitle/altText/ctaLabel, Hindi in the *Hi fields (migration 0021). mobileImageUrl is the
// optional phone picture; without it the storefront crops the main image.
const toBanner = (b) => ({
  id: b.id, placement: b.placement, title: b.title, titleHi: b.titleHi, subtitle: b.subtitle, subtitleHi: b.subtitleHi,
  altText: b.altText, altTextHi: b.altTextHi, ctaLabel: b.ctaLabel, ctaLabelHi: b.ctaLabelHi, linkUrl: b.linkUrl, sortOrder: b.sortOrder,
  startsAt: b.startsAt, endsAt: b.endsAt, isActive: b.isActive, ...withImage(b.imageKey),
  mobileImageUrl: mediaUrl(b.mobileImageKey), mobileImageSmallUrl: mediaUrl(smallOf(b.mobileImageKey)),
  live: b.isActive && (!b.startsAt || new Date(b.startsAt) <= new Date()) && (!b.endsAt || new Date(b.endsAt) > new Date()),
});

export async function listBanners({ placement } = {}) {
  const list = await models.Banner.findAll({ where: placement ? { placement } : {}, order: [['placement', 'ASC'], ['sortOrder', 'ASC'], ['createdAt', 'ASC']] });
  return list.map(toBanner);
}

export async function saveBanner(req, id, input) {
  return sequelize.transaction(async (transaction) => {
    let banner;
    let before = null;
    if (id) {
      banner = await models.Banner.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
      if (!banner) throw ApiError.notFound('Banner not found.');
      before = toBanner(banner);
      const title = 'title' in input ? input.title : banner.title;
      const titleHi = 'titleHi' in input ? input.titleHi : banner.titleHi;
      if (!title && !titleHi) throw ApiError.validation({ title: 'Give a heading in English or Hindi.' });
      await banner.update(input, { transaction });
    } else {
      banner = await models.Banner.create(input, { transaction });
    }
    await audited(req, id ? 'banner.update' : 'banner.create', 'banner', banner.id, before, input, transaction);
    return toBanner(banner);
  });
}

export async function deleteBanner(req, id) {
  const banner = await models.Banner.findByPk(id);
  if (!banner) throw ApiError.notFound('Banner not found.');
  await sequelize.transaction(async (transaction) => {
    await banner.destroy({ transaction });
    await audited(req, 'banner.delete', 'banner', id, toBanner(banner), null, transaction);
  });
  await Promise.all([removePublicImage(banner.imageKey), removePublicImage(banner.mobileImageKey)]);
  return { deleted: true };
}

/** Field that holds a banner's main (desktop) or phone image. */
const bannerImageField = (variant) => (variant === 'mobile' ? 'mobileImageKey' : 'imageKey');

/**
 * Sets the image of a banner (cms/<banner>/...) or a page hero (cms/<page>/...). For a banner, variant 'mobile' sets the
 * phone image instead of the main one.
 */
export async function setImage(req, kind, id, buffer, variant = 'desktop') {
  const model = kind === 'banner' ? models.Banner : models.CmsPage;
  const field = kind === 'banner' ? bannerImageField(variant) : 'heroImageKey';
  const record = await model.findByPk(id);
  if (!record) throw ApiError.notFound(kind === 'banner' ? 'Banner not found.' : 'Page not found.');
  const stored = await storePublicImage('cms', id, buffer);
  const previous = record[field];
  try {
    await sequelize.transaction(async (transaction) => {
      await record.update({ [field]: stored.key }, { transaction });
      await audited(req, `${kind}.image_set`, kind === 'banner' ? 'banner' : 'cms_page', id, { [field]: previous }, { [field]: stored.key }, transaction);
    });
  } catch (error) {
    await removePublicImage(stored.key);
    throw error;
  }
  await removePublicImage(previous);
  return { ...withImage(stored.key), width: stored.width, height: stored.height };
}

/** Removes a banner's main or phone image (the files and the reference). A banner without images shows its text only. */
export async function removeBannerImage(req, id, variant = 'desktop') {
  const field = bannerImageField(variant);
  const banner = await models.Banner.findByPk(id);
  if (!banner) throw ApiError.notFound('Banner not found.');
  const previous = banner[field];
  if (!previous) return toBanner(banner);
  await sequelize.transaction(async (transaction) => {
    await banner.update({ [field]: null }, { transaction });
    await audited(req, 'banner.image_remove', 'banner', id, { [field]: previous }, { [field]: null }, transaction);
  });
  await removePublicImage(previous);
  return toBanner(banner);
}

// ---- Homepage sections ------------------------------------------------------------------------------------------------

const toSection = (s) => ({
  id: s.id, key: s.sectionKey, title: s.title, subtitle: s.subtitle, isVisible: s.isVisible, sortOrder: s.sortOrder,
  config: PRODUCT_SECTIONS[s.sectionKey] ? { ...PRODUCT_SECTIONS[s.sectionKey], ...s.config } : s.config, configurable: Boolean(PRODUCT_SECTIONS[s.sectionKey]),
});
export async function listSections() {
  return (await models.HomepageSection.findAll({ order: [['sortOrder', 'ASC'], ['sectionKey', 'ASC']] })).map(toSection);
}
/** Sections that list products from a collection; the CMS chooses the collection and how many products show. */
export const PRODUCT_SECTIONS = { best_sellers: { collection: 'best-sellers', limit: 12 }, new_arrivals: { collection: 'new-arrivals', limit: 8 }, festive: { collection: 'festive-gifting', limit: 4 } };

export async function updateSection(req, id, input) {
  return sequelize.transaction(async (transaction) => {
    const s = await models.HomepageSection.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!s) throw ApiError.notFound('Section not found.');
    if (input.config) {
      if (!PRODUCT_SECTIONS[s.sectionKey]) throw ApiError.validation({ config: 'This section has no settings to change.' });
      const collection = await models.Collection.findOne({ where: { slug: input.config.collection, isActive: true }, attributes: ['id'], transaction });
      if (!collection) throw ApiError.validation({ 'config.collection': 'Choose an active collection.' });
      input = { ...input, config: { ...PRODUCT_SECTIONS[s.sectionKey], ...s.config, ...input.config } };
    }
    const before = toSection(s);
    await s.update({ ...input, updatedBy: req.auth.userId }, { transaction });
    await audited(req, 'homepage_section.update', 'homepage_section', id, before, input, transaction);
    return toSection(s);
  });
}
/** Saves a new order for every section at once (ids in display order). */
export async function reorderSections(req, ids) {
  return sequelize.transaction(async (transaction) => {
    const all = await models.HomepageSection.findAll({ transaction });
    if (all.length !== ids.length || !all.every((s) => ids.includes(s.id))) throw ApiError.validation({ ids: 'List every section exactly once.' });
    for (const [i, id] of ids.entries()) await models.HomepageSection.update({ sortOrder: (i + 1) * 10, updatedBy: req.auth.userId }, { where: { id }, transaction });
    await audited(req, 'homepage_section.reorder', 'homepage_section', null, null, { ids }, transaction);
    return listSections();
  });
}

// ---- Pages, artisan stories, journal ---------------------------------------------------------------------------------

const toPage = (p) => ({
  id: p.id, slug: p.slug, locale: p.locale, type: p.pageType ?? p.page_type, title: p.title, summary: p.summary, body: p.body, status: p.status,
  seoTitle: p.seoTitle ?? p.seo_title, seoDescription: p.seoDescription ?? p.seo_description, publishedAt: p.publishedAt ?? p.published_at,
  sellerId: p.sellerId ?? p.seller_id, sellerName: p.seller_name, updatedAt: p.updatedAt ?? p.updated_at, ...withImage(p.heroImageKey ?? p.hero_image_key),
});

export function listPages({ type, status, q, page: p, pageSize }) {
  const where = [];
  const r = {};
  if (type) { where.push('c.page_type = :type'); r.type = type; }
  if (status) { where.push('c.status = :status'); r.status = status; }
  if (q) { where.push('(c.title ILIKE :like OR c.slug ILIKE :like)'); r.like = like(q); }
  return page('c.*, s.display_name AS seller_name', 'FROM cms_pages c LEFT JOIN sellers s ON s.id = c.seller_id', where, r, { page: p, pageSize, orderBy: 'c.updated_at DESC, c.id', map: toPage });
}

export async function getPage(id) {
  const p = await models.CmsPage.findByPk(id);
  if (!p) throw ApiError.notFound('Page not found.');
  return toPage(p);
}

export async function savePage(req, id, input) {
  try {
    return await sequelize.transaction(async (transaction) => {
      let pageRow;
      let before = null;
      const values = { ...input, updatedBy: req.auth.userId };
      if (input.title && !input.slug && !id) values.slug = slugify(input.title);
      if (values.pageType && values.pageType !== 'STORY') values.sellerId = null;
      if (id) {
        pageRow = await models.CmsPage.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
        if (!pageRow) throw ApiError.notFound('Page not found.');
        before = toPage(pageRow);
        await pageRow.update(values, { transaction });
      } else {
        pageRow = await models.CmsPage.create({ ...values, authorId: req.auth.userId, status: 'DRAFT' }, { transaction });
      }
      await audited(req, id ? 'cms_page.update' : 'cms_page.create', 'cms_page', pageRow.id, before && { title: before.title, status: before.status }, { title: values.title, slug: values.slug }, transaction);
      return toPage(pageRow);
    });
  } catch (error) {
    if (error instanceof UniqueConstraintError) throw ApiError.validation({ slug: 'Another page already uses this web address.' });
    throw error;
  }
}

export async function setPageStatus(req, id, status) {
  return sequelize.transaction(async (transaction) => {
    const p = await models.CmsPage.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!p) throw ApiError.notFound('Page not found.');
    if (status === 'PUBLISHED' && !p.body.trim()) throw ApiError.validation({ body: 'Write the page before publishing it.' });
    const before = p.status;
    await p.update({ status, updatedBy: req.auth.userId, ...(status === 'PUBLISHED' && !p.publishedAt && { publishedAt: new Date() }) }, { transaction });
    await audited(req, `cms_page.${status.toLowerCase()}`, 'cms_page', id, { status: before }, { status }, transaction);
    return toPage(p);
  });
}

export async function deletePage(req, id) {
  const p = await models.CmsPage.findByPk(id);
  if (!p) throw ApiError.notFound('Page not found.');
  if (p.status === 'PUBLISHED') throw ApiError.conflict('Unpublish (archive) the page before deleting it.');
  await sequelize.transaction(async (transaction) => {
    await p.destroy({ transaction });
    await audited(req, 'cms_page.delete', 'cms_page', id, { title: p.title, slug: p.slug }, null, transaction);
  });
  await removePublicImage(p.heroImageKey);
  return { deleted: true };
}

// ---- FAQs ----------------------------------------------------------------------------------------------------------

const toFaq = (f) => ({ id: f.id, category: f.category, question: f.question, answer: f.answer, sortOrder: f.sortOrder, isPublished: f.isPublished, locale: f.locale });
export async function listFaqs() {
  return (await models.Faq.findAll({ order: [['category', 'ASC'], ['sortOrder', 'ASC'], ['createdAt', 'ASC']] })).map(toFaq);
}
export async function saveFaq(req, id, input) {
  return sequelize.transaction(async (transaction) => {
    let faq;
    if (id) {
      faq = await models.Faq.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
      if (!faq) throw ApiError.notFound('Question not found.');
      await faq.update(input, { transaction });
    } else {
      faq = await models.Faq.create(input, { transaction });
    }
    await audited(req, id ? 'faq.update' : 'faq.create', 'faq', faq.id, null, input, transaction);
    return toFaq(faq);
  });
}
export async function deleteFaq(req, id) {
  const faq = await models.Faq.findByPk(id);
  if (!faq) throw ApiError.notFound('Question not found.');
  await sequelize.transaction(async (transaction) => {
    await faq.destroy({ transaction });
    await audited(req, 'faq.delete', 'faq', id, toFaq(faq), null, transaction);
  });
  return { deleted: true };
}

// ---- Policies (versioned) -----------------------------------------------------------------------------------------------

const toPolicy = (p) => ({
  id: p.id, key: p.policyKey, version: p.version, locale: p.locale, title: p.title, body: p.body, status: p.status, legallyApproved: p.legallyApproved,
  effectiveFrom: p.effectiveFrom, approvedBy: p.approvedBy, createdAt: p.createdAt, updatedAt: p.updatedAt,
});

/** Every policy key with its published version (if any) and its latest version. */
export async function listPolicies() {
  const all = await models.PolicyVersion.findAll({ order: [['policyKey', 'ASC'], ['version', 'DESC']] });
  const keys = [...new Set(all.map((p) => p.policyKey))];
  return keys.map((key) => {
    const versions = all.filter((p) => p.policyKey === key);
    return { key, title: versions[0].title, published: versions.find((v) => v.status === 'PUBLISHED') ? toPolicy(versions.find((v) => v.status === 'PUBLISHED')) : null, latest: toPolicy(versions[0]), versions: versions.length };
  });
}

export async function policyVersions(key) {
  const versions = await models.PolicyVersion.findAll({ where: { policyKey: key }, order: [['version', 'DESC']] });
  if (!versions.length) throw ApiError.notFound('Policy not found.');
  return versions.map(toPolicy);
}

/** A new DRAFT version of a policy (the first version creates the policy). Published versions are never edited. */
export async function draftPolicy(req, { key, title, body }) {
  return sequelize.transaction(async (transaction) => {
    const last = await models.PolicyVersion.findOne({ where: { policyKey: key, locale: 'en' }, order: [['version', 'DESC']], transaction, lock: transaction.LOCK.UPDATE });
    if (last?.status === 'DRAFT') throw ApiError.conflict('There is already a draft of this policy. Edit that draft instead.');
    const v = await models.PolicyVersion.create({ policyKey: key, locale: 'en', version: (last?.version ?? 0) + 1, title, body, status: 'DRAFT' }, { transaction });
    await audited(req, 'policy.draft', 'policy_version', v.id, null, { key, version: v.version }, transaction);
    return toPolicy(v);
  });
}

export async function updatePolicyDraft(req, id, input) {
  return sequelize.transaction(async (transaction) => {
    const v = await models.PolicyVersion.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!v) throw ApiError.notFound('Policy version not found.');
    if (v.status !== 'DRAFT') throw ApiError.conflict('Published and retired versions cannot be edited. Start a new draft.');
    await v.update(input, { transaction });
    await audited(req, 'policy.update_draft', 'policy_version', id, null, { title: input.title }, transaction);
    return toPolicy(v);
  });
}

/** Publishes a draft. The person publishing confirms legal approval; the previously published version is retired. */
export async function publishPolicy(req, id, { legallyApproved }) {
  if (!legallyApproved) throw ApiError.validation({ legallyApproved: 'Confirm that this version has been approved by the legal reviewer.' });
  return sequelize.transaction(async (transaction) => {
    const v = await models.PolicyVersion.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!v) throw ApiError.notFound('Policy version not found.');
    if (v.status !== 'DRAFT') throw ApiError.conflict('Only a draft can be published.');
    await models.PolicyVersion.update({ status: 'RETIRED' }, { where: { policyKey: v.policyKey, locale: v.locale, status: 'PUBLISHED' }, transaction });
    await v.update({ status: 'PUBLISHED', legallyApproved: true, effectiveFrom: new Date(), approvedBy: req.auth.userId }, { transaction });
    await audited(req, 'policy.publish', 'policy_version', id, null, { key: v.policyKey, version: v.version }, transaction);
    return toPolicy(v);
  });
}

// ---- Public reads (storefront) --------------------------------------------------------------------------------------

export async function publicHomepage() {
  const [sections, banners] = await Promise.all([
    models.HomepageSection.findAll({ where: { isVisible: true }, order: [['sortOrder', 'ASC']] }),
    listBanners(),
  ]);
  return { sections: sections.map((s) => { const { key, title, subtitle, config } = toSection(s); return { key, title, subtitle, config }; }), banners: banners.filter((b) => b.live) };
}

/** Public view of a page: no workflow fields, and the seller an artisan story is about (only while that seller is active). */
async function withSellers(pages) {
  const ids = [...new Set(pages.map((p) => p.sellerId).filter(Boolean))];
  const sellers = ids.length ? new Map((await models.Seller.findAll({ where: { id: ids, status: 'ACTIVE' }, attributes: ['id', 'slug', 'displayName'] })).map((x) => [x.id, { slug: x.slug, displayName: x.displayName }])) : new Map();
  return pages.map((p) => {
    const { status: _s, sellerId, sellerName: _n, updatedAt: _u, ...rest } = toPage(p);
    return { ...rest, seller: sellers.get(sellerId) ?? null };
  });
}

export async function publicPage(slug) {
  const p = await models.CmsPage.findOne({ where: { slug, status: 'PUBLISHED', locale: 'en' } });
  if (!p) throw ApiError.notFound('Page not found.');
  return (await withSellers([p]))[0];
}

export async function publicPages(type) {
  const list = await models.CmsPage.findAll({ where: { pageType: type, status: 'PUBLISHED', locale: 'en' }, order: [['publishedAt', 'DESC']] });
  return (await withSellers(list)).map(({ body: _body, ...rest }) => rest);
}

export async function publicFaqs() {
  return (await models.Faq.findAll({ where: { isPublished: true, locale: 'en' }, order: [['category', 'ASC'], ['sortOrder', 'ASC']] })).map(toFaq);
}

export async function publicPolicy(key) {
  const v = await models.PolicyVersion.findOne({ where: { policyKey: key, locale: 'en', status: 'PUBLISHED' } });
  if (!v) throw ApiError.notFound('Policy not found.');
  return { key: v.policyKey, version: v.version, title: v.title, body: v.body, effectiveFrom: v.effectiveFrom };
}
