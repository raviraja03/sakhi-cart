import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { requirePermission } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { created, ok, okPaginated } from '../../utils/response.js';
import { dateParam, idParams, paginationQuery, q, uuid, z } from '../backoffice/shared.js';
import * as admin from './admin.service.js';
import { CHANNELS, EVENTS } from './catalog.js';
import { getPreferences, updatePreferences } from './consent.service.js';
import * as inbox from './inbox.service.js';

const channel = z.enum(CHANNELS);
const event = z.enum(EVENTS.map((e) => e.code));
const nonEmpty = (v) => Object.keys(v).length > 0;
const text = (max) => z.string().trim().min(1).max(max);
const providerTemplateId = z.string().trim().max(100).nullable().optional();

// ---- Staff (mounted inside the admin router) ----------------------------------------------------------------------------
export const adminNotificationsRouter = Router();
const view = requirePermission('notifications.view');
const manage = requirePermission('notifications.manage');
const approve = requirePermission('notifications.approve');

adminNotificationsRouter.get('/admin/notifications/overview', view, async (req, res) => ok(req, res, await admin.overview()));
adminNotificationsRouter.get('/admin/notifications/events', view, async (req, res) => ok(req, res, await admin.listEvents()));
adminNotificationsRouter.patch('/admin/notifications/events/:code', manage, validate({
  params: { code: event }, body: z.object({ channels: z.array(channel).max(4).optional(), isEnabled: z.boolean().optional() }).strict().refine(nonEmpty, 'Provide at least one field.'),
}), async (req, res) => ok(req, res, await admin.updateEvent(req, req.valid.params.code, req.valid.body)));

adminNotificationsRouter.get('/admin/notifications/templates', view, validate({
  query: z.object({ ...paginationQuery(50), event: event.optional(), channel: channel.optional(), status: z.enum(['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'RETIRED']).optional() }).strict(),
}), async (req, res) => {
  const { items, total } = await admin.listTemplates(req.valid.query);
  okPaginated(req, res, items, { page: req.valid.query.page, pageSize: req.valid.query.pageSize, total });
});
adminNotificationsRouter.get('/admin/notifications/templates/:id', view, validate({ params: idParams }), async (req, res) => ok(req, res, await admin.getTemplate(req.valid.params.id)));
adminNotificationsRouter.post('/admin/notifications/templates', manage, validate({
  body: z.object({ event, channel, subject: text(150).nullable().optional(), body: text(10_000), providerTemplateId }).strict(),
}), async (req, res) => created(req, res, await admin.createDraft(req, req.valid.body)));
adminNotificationsRouter.patch('/admin/notifications/templates/:id', manage, validate({
  params: idParams, body: z.object({ subject: text(150).nullable().optional(), body: text(10_000).optional(), providerTemplateId }).strict().refine(nonEmpty, 'Provide at least one field.'),
}), async (req, res) => ok(req, res, await admin.updateDraft(req, req.valid.params.id, req.valid.body)));
adminNotificationsRouter.delete('/admin/notifications/templates/:id', manage, validate({ params: idParams }), async (req, res) => ok(req, res, await admin.deleteDraft(req, req.valid.params.id)));
for (const action of ['submit', 'withdraw']) {
  adminNotificationsRouter.post(`/admin/notifications/templates/:id/${action}`, manage, validate({ params: idParams }), async (req, res) => ok(req, res, await admin.templateAction(req, req.valid.params.id, action)));
}
adminNotificationsRouter.post('/admin/notifications/templates/:id/approve', approve, validate({ params: idParams, body: z.object({ note: z.string().trim().max(500).optional() }).strict() }), async (req, res) =>
  ok(req, res, await admin.templateAction(req, req.valid.params.id, 'approve', req.valid.body)));
adminNotificationsRouter.post('/admin/notifications/templates/:id/reject', approve, validate({ params: idParams, body: z.object({ note: text(500).min(5, 'Say what should change (at least 5 characters).') }).strict() }), async (req, res) =>
  ok(req, res, await admin.templateAction(req, req.valid.params.id, 'reject', req.valid.body)));
adminNotificationsRouter.post('/admin/notifications/preview', view, validate({
  body: z.object({ event, channel, subject: z.string().max(150).nullable().optional(), body: z.string().max(10_000) }).strict(),
}), async (req, res) => ok(req, res, admin.preview(req.valid.body)));

adminNotificationsRouter.get('/admin/notifications/log', view, validate({
  query: z.object({
    ...paginationQuery(50), q, status: z.enum(['QUEUED', 'SENDING', 'SENT', 'DELIVERED', 'FAILED', 'CANCELLED', 'SKIPPED']).optional(), channel: z.enum(['EMAIL', 'SMS', 'WHATSAPP']).optional(),
    event: event.optional(), from: dateParam.optional(), to: dateParam.optional(), entityId: uuid.optional(),
  }).strict(),
}), async (req, res) => {
  const { items, total } = await admin.listLog(req.valid.query);
  okPaginated(req, res, items, { page: req.valid.query.page, pageSize: req.valid.query.pageSize, total });
});
adminNotificationsRouter.get('/admin/notifications/log/:id', view, validate({ params: idParams }), async (req, res) => ok(req, res, await admin.getLogEntry(req.valid.params.id)));
adminNotificationsRouter.post('/admin/notifications/log/:id/retry', manage, validate({ params: idParams }), async (req, res) => ok(req, res, await admin.retryMessage(req, req.valid.params.id)));
adminNotificationsRouter.post('/admin/notifications/log/:id/cancel', manage, validate({ params: idParams }), async (req, res) => ok(req, res, await admin.cancelMessage(req, req.valid.params.id)));
adminNotificationsRouter.get('/admin/customers/:id/communication', requirePermission('customers.view'), validate({ params: idParams }), async (req, res) => ok(req, res, await admin.personConsent(req.valid.params.id)));

// ---- The signed-in person: in-app inbox and communication choices -------------------------------------------------
export const meNotificationsRouter = Router();
meNotificationsRouter.use('/me/notifications', authenticate);
meNotificationsRouter.use('/me/communication-preferences', authenticate);

meNotificationsRouter.get('/me/notifications', validate({
  query: z.object({ unread: z.enum(['true', 'false']).transform((v) => v === 'true').optional(), limit: z.coerce.number().int().min(1).max(100).default(30), before: z.coerce.date().optional() }).strict(),
}), async (req, res) => ok(req, res, await inbox.inbox(req.auth.userId, req.valid.query)));
meNotificationsRouter.post('/me/notifications/read-all', async (req, res) => ok(req, res, await inbox.markAllRead(req.auth.userId)));
meNotificationsRouter.post('/me/notifications/:id/read', validate({ params: idParams }), async (req, res) => ok(req, res, await inbox.markRead(req.auth.userId, req.valid.params.id)));
meNotificationsRouter.get('/me/communication-preferences', async (req, res) => ok(req, res, await getPreferences(req.auth.userId)));
meNotificationsRouter.put('/me/communication-preferences', validate({
  body: z.object({ email: z.boolean().optional(), sms: z.boolean().optional(), whatsapp: z.boolean().optional() }).strict().refine(nonEmpty, 'Provide at least one choice.'),
}), async (req, res) => ok(req, res, await updatePreferences(req, req.valid.body)));
