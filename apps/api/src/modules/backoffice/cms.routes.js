import { Router } from 'express';
import { requirePermission } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { created, ok, okPaginated } from '../../utils/response.js';
import * as svc from './cms.service.js';
import { imageUpload } from './images.js';
import { idParams, paginationQuery, q, uuid, z } from './shared.js';

export const cmsRouter = Router();
const manage = requirePermission('cms.manage');
const nonEmpty = (v) => Object.keys(v).length > 0;
const slug = z.string().trim().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Lowercase letters, digits and hyphens.').max(120);
const plain = (max) => z.string().trim().max(max);
const optionalPlain = (max) => plain(max).nullable().optional();
const link = z.string().trim().max(300).refine((v) => v.startsWith('/') || /^https:\/\//.test(v), 'Use a path on this site (/shop) or an https:// link.');

// Text in English (title, subtitle, altText, ctaLabel) and Hindi (the *Hi fields). A heading is needed in at least one
// language; every other text field is optional, and the storefront falls back to the other language when one is empty.
const heading = plain(120).min(2, 'At least 2 characters.').nullable().optional();
const banner = z.object({
  placement: z.enum(['HOME_HERO', 'HOME_STRIP', 'CATEGORY', 'ANNOUNCEMENT']), title: heading, titleHi: heading,
  subtitle: optionalPlain(240), subtitleHi: optionalPlain(240), altText: optionalPlain(200), altTextHi: optionalPlain(200),
  ctaLabel: optionalPlain(40), ctaLabelHi: optionalPlain(40), linkUrl: link.nullable().optional(), sortOrder: z.number().int().min(0).max(10000).default(0), startsAt: z.coerce.date().nullable().optional(), endsAt: z.coerce.date().nullable().optional(),
  isActive: z.boolean().default(true),
}).strict();
const window = (v) => !v.startsAt || !v.endsAt || v.endsAt > v.startsAt;
const hasHeading = (v) => Boolean(v.title || v.titleHi);
// Which of a banner's two pictures an upload or removal is for: the main (desktop) image or the phone image.
const imageVariant = z.object({ variant: z.enum(['desktop', 'mobile']).default('desktop') }).strict();
cmsRouter.get('/admin/cms/banners', manage, async (req, res) => ok(req, res, await svc.listBanners()));
cmsRouter.post('/admin/cms/banners', manage, validate({ body: banner.refine(hasHeading, { message: 'Give a heading in English or Hindi.', path: ['title'] }).refine(window, { message: 'The end must be after the start.', path: ['endsAt'] }) }), async (req, res) => created(req, res, await svc.saveBanner(req, null, req.valid.body)));
cmsRouter.patch('/admin/cms/banners/:id', manage, validate({ params: idParams, body: banner.partial().strict().refine(nonEmpty, 'Provide at least one field.').refine(window, { message: 'The end must be after the start.', path: ['endsAt'] }) }), async (req, res) =>
  ok(req, res, await svc.saveBanner(req, req.valid.params.id, req.valid.body)));
cmsRouter.delete('/admin/cms/banners/:id', manage, validate({ params: idParams }), async (req, res) => ok(req, res, await svc.deleteBanner(req, req.valid.params.id)));
cmsRouter.post('/admin/banners/:id/image', manage, imageUpload, validate({ params: idParams, query: imageVariant }), async (req, res) =>
  created(req, res, await svc.setImage(req, 'banner', req.valid.params.id, req.file.buffer, req.valid.query.variant)));
cmsRouter.delete('/admin/banners/:id/image', manage, validate({ params: idParams, query: imageVariant }), async (req, res) =>
  ok(req, res, await svc.removeBannerImage(req, req.valid.params.id, req.valid.query.variant)));
cmsRouter.post('/admin/cms/pages/:id/image', manage, imageUpload, validate({ params: idParams }), async (req, res) => created(req, res, await svc.setImage(req, 'page', req.valid.params.id, req.file.buffer)));

cmsRouter.get('/admin/cms/homepage-sections', manage, async (req, res) => ok(req, res, await svc.listSections()));
cmsRouter.patch('/admin/cms/homepage-sections/:id', manage, validate({
  params: idParams,
  body: z.object({
    title: plain(120).min(2).optional(), subtitle: optionalPlain(240), isVisible: z.boolean().optional(),
    // Product sections (best sellers, new arrivals, festive): which collection they show and how many products.
    config: z.object({ collection: slug, limit: z.number().int().min(1).max(24).optional() }).strict().optional(),
  }).strict().refine(nonEmpty, 'Provide at least one field.'),
}), async (req, res) => ok(req, res, await svc.updateSection(req, req.valid.params.id, req.valid.body)));
cmsRouter.put('/admin/cms/homepage-sections/order', manage, validate({ body: z.object({ ids: z.array(uuid).min(1).max(50) }).strict() }), async (req, res) => ok(req, res, await svc.reorderSections(req, req.valid.body.ids)));

const pageBody = z.object({
  pageType: z.enum(['PAGE', 'STORY', 'BRAND_STORY', 'JOURNAL']), title: plain(160).min(2), slug: slug.optional(), summary: optionalPlain(400), body: plain(50_000).default(''),
  seoTitle: optionalPlain(70), seoDescription: optionalPlain(160), sellerId: uuid.nullable().optional(),
}).strict();
cmsRouter.get('/admin/cms/pages', manage, validate({ query: z.object({ ...paginationQuery(25), q, type: z.enum(['PAGE', 'STORY', 'BRAND_STORY', 'JOURNAL', 'LANDING']).optional(), status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).optional() }).strict() }), async (req, res) => {
  const { items, total } = await svc.listPages(req.valid.query);
  okPaginated(req, res, items, { page: req.valid.query.page, pageSize: req.valid.query.pageSize, total });
});
cmsRouter.get('/admin/cms/pages/:id', manage, validate({ params: idParams }), async (req, res) => ok(req, res, await svc.getPage(req.valid.params.id)));
cmsRouter.post('/admin/cms/pages', manage, validate({ body: pageBody }), async (req, res) => created(req, res, await svc.savePage(req, null, req.valid.body)));
cmsRouter.patch('/admin/cms/pages/:id', manage, validate({ params: idParams, body: pageBody.partial().strict().refine(nonEmpty, 'Provide at least one field.') }), async (req, res) =>
  ok(req, res, await svc.savePage(req, req.valid.params.id, req.valid.body)));
cmsRouter.post('/admin/cms/pages/:id/status', manage, validate({ params: idParams, body: z.object({ status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']) }).strict() }), async (req, res) =>
  ok(req, res, await svc.setPageStatus(req, req.valid.params.id, req.valid.body.status)));
cmsRouter.delete('/admin/cms/pages/:id', manage, validate({ params: idParams }), async (req, res) => ok(req, res, await svc.deletePage(req, req.valid.params.id)));

const faq = z.object({ category: plain(60).min(2), question: plain(300).min(5), answer: plain(5000).min(5), sortOrder: z.number().int().min(0).max(10000).default(0), isPublished: z.boolean().default(false) }).strict();
cmsRouter.get('/admin/cms/faqs', manage, async (req, res) => ok(req, res, await svc.listFaqs()));
cmsRouter.post('/admin/cms/faqs', manage, validate({ body: faq }), async (req, res) => created(req, res, await svc.saveFaq(req, null, req.valid.body)));
cmsRouter.patch('/admin/cms/faqs/:id', manage, validate({ params: idParams, body: faq.partial().strict().refine(nonEmpty, 'Provide at least one field.') }), async (req, res) => ok(req, res, await svc.saveFaq(req, req.valid.params.id, req.valid.body)));
cmsRouter.delete('/admin/cms/faqs/:id', manage, validate({ params: idParams }), async (req, res) => ok(req, res, await svc.deleteFaq(req, req.valid.params.id)));

const policyKey = z.string().regex(/^[a-z]+(-[a-z]+)*$/, 'Lowercase words joined by hyphens, e.g. return-policy.').max(60);
cmsRouter.get('/admin/cms/policies', manage, async (req, res) => ok(req, res, await svc.listPolicies()));
cmsRouter.get('/admin/cms/policies/:key', manage, validate({ params: { key: policyKey } }), async (req, res) => ok(req, res, await svc.policyVersions(req.valid.params.key)));
cmsRouter.post('/admin/cms/policies', manage, validate({ body: z.object({ key: policyKey, title: plain(160).min(2), body: plain(100_000).min(20, 'Write the policy (at least 20 characters).') }).strict() }), async (req, res) =>
  created(req, res, await svc.draftPolicy(req, req.valid.body)));
cmsRouter.patch('/admin/cms/policy-versions/:id', manage, validate({ params: idParams, body: z.object({ title: plain(160).min(2).optional(), body: plain(100_000).min(20).optional() }).strict().refine(nonEmpty, 'Provide at least one field.') }), async (req, res) =>
  ok(req, res, await svc.updatePolicyDraft(req, req.valid.params.id, req.valid.body)));
cmsRouter.post('/admin/cms/policy-versions/:id/publish', manage, validate({ params: idParams, body: z.object({ legallyApproved: z.boolean() }).strict() }), async (req, res) =>
  ok(req, res, await svc.publishPolicy(req, req.valid.params.id, req.valid.body)));

/** Public content for the storefront (no authentication). Mounted on the public v1 router. */
export const publicCmsRouter = Router();
const cache = (_req, res, next) => { res.setHeader('Cache-Control', 'public, max-age=60'); next(); };
publicCmsRouter.get('/cms/homepage', cache, async (req, res) => ok(req, res, await svc.publicHomepage()));
publicCmsRouter.get('/cms/pages/:slug', cache, validate({ params: { slug } }), async (req, res) => ok(req, res, await svc.publicPage(req.valid.params.slug)));
publicCmsRouter.get('/cms/stories', cache, async (req, res) => ok(req, res, await svc.publicPages('STORY')));
publicCmsRouter.get('/cms/brand-stories', cache, async (req, res) => ok(req, res, await svc.publicPages('BRAND_STORY')));
publicCmsRouter.get('/cms/journal', cache, async (req, res) => ok(req, res, await svc.publicPages('JOURNAL')));
publicCmsRouter.get('/cms/faqs', cache, async (req, res) => ok(req, res, await svc.publicFaqs()));
publicCmsRouter.get('/cms/policies/:key', cache, validate({ params: { key: policyKey } }), async (req, res) => ok(req, res, await svc.publicPolicy(req.valid.params.key)));
