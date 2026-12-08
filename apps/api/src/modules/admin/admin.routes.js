import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { requireAudience, requireMfaWhenEnabled, requirePermission } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { created, ok, okPaginated } from '../../utils/response.js';
import {
  createUserBody, decisionBody, idParams, listAuditQuery, listSellersQuery, listUsersQuery, rejectBody, setRolesBody, updateUserBody,
} from './admin.schemas.js';
import * as svc from './admin.service.js';

export const adminRouter = Router();
// Every admin route needs: a valid session issued for the admin portal, MFA when enforced, and a specific permission.
adminRouter.use('/admin', authenticate, requireAudience('admin'), requireMfaWhenEnabled);

const page = (req, res, { items, total }) =>
  okPaginated(req, res, items, { page: req.valid.query.page, pageSize: req.valid.query.pageSize, total });

// Users
adminRouter.get('/admin/users', requirePermission('users.manage'), validate({ query: listUsersQuery }), async (req, res) =>
  page(req, res, await svc.listUsers(req.valid.query)));
adminRouter.post('/admin/users', requirePermission('users.manage'), validate({ body: createUserBody }), async (req, res) =>
  created(req, res, await svc.createUser(req, req.valid.body)));
adminRouter.get('/admin/users/:id', requirePermission('users.manage'), validate({ params: idParams }), async (req, res) =>
  ok(req, res, await svc.getUser(req.valid.params.id)));
adminRouter.patch('/admin/users/:id', requirePermission('users.manage'), validate({ params: idParams, body: updateUserBody }), async (req, res) =>
  ok(req, res, await svc.updateUser(req, req.valid.params.id, req.valid.body)));
adminRouter.put('/admin/users/:id/roles', requirePermission('users.manage', 'roles.manage'), validate({ params: idParams, body: setRolesBody }), async (req, res) =>
  ok(req, res, await svc.setUserRoles(req, req.valid.params.id, req.valid.body.roles)));
adminRouter.post('/admin/users/:id/revoke-sessions', requirePermission('users.manage'), validate({ params: idParams }), async (req, res) =>
  ok(req, res, await svc.revokeUserSessions(req, req.valid.params.id)));
adminRouter.get('/admin/roles', requirePermission('roles.manage'), async (req, res) => ok(req, res, await svc.listRoles()));

// Sellers
adminRouter.get('/admin/sellers', requirePermission('sellers.view'), validate({ query: listSellersQuery }), async (req, res) =>
  page(req, res, await svc.listSellers(req.valid.query)));
adminRouter.get('/admin/sellers/:id', requirePermission('sellers.view'), validate({ params: idParams }), async (req, res) =>
  ok(req, res, await svc.getSeller(req.valid.params.id)));
adminRouter.post('/admin/sellers/:id/approve', requirePermission('sellers.approve'), validate({ params: idParams, body: decisionBody }), async (req, res) =>
  ok(req, res, await svc.approveSeller(req, req.valid.params.id, req.valid.body.note)));
adminRouter.post('/admin/sellers/:id/reject', requirePermission('sellers.approve'), validate({ params: idParams, body: rejectBody }), async (req, res) =>
  ok(req, res, await svc.rejectSeller(req, req.valid.params.id, req.valid.body.note)));
adminRouter.post('/admin/sellers/:id/suspend', requirePermission('sellers.suspend'), validate({ params: idParams, body: decisionBody }), async (req, res) =>
  ok(req, res, await svc.suspendSeller(req, req.valid.params.id, req.valid.body.note)));
adminRouter.post('/admin/sellers/:id/reinstate', requirePermission('sellers.suspend'), validate({ params: idParams, body: decisionBody }), async (req, res) =>
  ok(req, res, await svc.reinstateSeller(req, req.valid.params.id, req.valid.body.note)));

// Audit log
adminRouter.get('/admin/audit-logs', requirePermission('audit.view'), validate({ query: listAuditQuery }), async (req, res) =>
  page(req, res, await svc.listAuditLogs(req.valid.query)));
