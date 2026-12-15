import { Router } from 'express';
import { requirePermission } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { ok } from '../../utils/response.js';
import * as svc from './settings.service.js';
import { z } from './shared.js';

export const settingsRouter = Router();
settingsRouter.get('/admin/settings', requirePermission('settings.manage'), async (req, res) => ok(req, res, await svc.listSettings()));
settingsRouter.patch('/admin/settings/:key', requirePermission('settings.manage'), validate({
  params: { key: z.string().regex(/^[a-z0-9_.]+$/).max(80) }, body: z.object({ value: z.unknown() }).strict(),
}), async (req, res) => ok(req, res, await svc.updateSetting(req, req.valid.params.key, req.valid.body.value)));
settingsRouter.get('/admin/permissions', requirePermission('roles.manage'), async (req, res) => ok(req, res, await svc.listPermissions()));
settingsRouter.put('/admin/roles/:code/permissions', requirePermission('roles.manage'), validate({
  params: { code: z.string().regex(/^[A-Z][A-Z_]*$/) }, body: z.object({ permissions: z.array(z.string().regex(/^[a-z_]+\.[a-z_]+$/)).max(100) }).strict(),
}), async (req, res) => ok(req, res, await svc.setRolePermissions(req, req.valid.params.code, req.valid.body.permissions)));

export const publicSettingsRouter = Router();
publicSettingsRouter.get('/settings/public', (_req, res, next) => { res.setHeader('Cache-Control', 'public, max-age=300'); next(); }, async (req, res) => ok(req, res, await svc.publicSettings()));
