// Content and customer communication (Milestone 2, Phase 9): the notification permissions on databases seeded before this
// phase, the events the platform sends messages about (with the channels switched on by default), and the first version
// of every template's wording.
//
// Wording is a business decision. Outside production the built-in wording is approved so development and tests can send
// messages; in production it is seeded as PENDING_APPROVAL and nothing is sent until a person with notifications.approve
// approves it (Settings > Notifications). Idempotent: existing events and templates are never changed.
import { env } from '../../src/config/env.js';
import { models } from '../../src/db/models/index.js';
import { EVENTS } from '../../src/modules/notifications/catalog.js';
import { up as syncRolesAndPermissions } from './001_roles_permissions.js';

export async function seedNotificationCatalog({ transaction }, { approve = !env.isProduction } = {}) {
  await models.NotificationEvent.bulkCreate(
    EVENTS.map((e) => ({ code: e.code, name: e.name, description: e.description, audience: e.audience, essential: e.essential, allowedChannels: e.allowed, channels: e.channels, isEnabled: true })),
    { transaction, ignoreDuplicates: true },
  );
  const existing = new Set((await models.NotificationTemplate.findAll({ attributes: ['code', 'channel', 'locale'], transaction })).map((t) => `${t.code}|${t.channel}|${t.locale}`));
  const now = new Date();
  const rows = EVENTS.flatMap((e) => Object.entries(e.templates)
    .filter(([channel]) => !existing.has(`${e.code}|${channel}|en`))
    .map(([channel, t]) => ({
      code: e.code, channel, locale: 'en', version: 1, subject: t.subject ?? null, body: t.body,
      ...(approve ? { status: 'APPROVED', approvedAt: now } : { status: 'PENDING_APPROVAL', submittedAt: now }),
    })));
  if (rows.length) await models.NotificationTemplate.bulkCreate(rows, { transaction });
}

export async function up(context) {
  await syncRolesAndPermissions(context);
  // Reference-only seeding is for a real store: wording waits for approval, as in production.
  await seedNotificationCatalog(context, context.referenceOnly ? { approve: false } : {});
}

export async function down({ transaction }) {
  // Templates that were sent are referenced by the log and approved ones are kept as history: only remove what was never used.
  await models.NotificationTemplate.destroy({ where: { status: ['DRAFT', 'PENDING_APPROVAL', 'REJECTED'] }, transaction });
  await models.Permission.destroy({ where: { code: ['notifications.view', 'notifications.manage', 'notifications.approve'] }, transaction });
}
