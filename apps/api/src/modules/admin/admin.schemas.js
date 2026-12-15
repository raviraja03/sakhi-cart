import { z } from 'zod';
import { paginationQuery } from '../../utils/pagination.js';
import { email, phone } from '../auth/auth.schemas.js';

const uuid = z.uuid('Invalid id.');
export const idParams = { id: uuid };
const roleCode = z.string().regex(/^[A-Z][A-Z_]*$/);

export const listUsersQuery = z
  .object({
    ...paginationQuery(20),
    q: z.string().trim().min(1).max(100).optional(),
    role: roleCode.optional(),
    status: z.enum(['PENDING', 'ACTIVE', 'SUSPENDED', 'DELETED']).optional(),
    staff: z.enum(['true']).transform(() => true).optional(),
  })
  .strict();

export const createUserBody = z
  .object({
    fullName: z.string().trim().min(2).max(120),
    email,
    phone: phone.optional(),
    password: z.string().min(1).max(200),
    roles: z.array(roleCode).min(1).max(5),
  })
  .strict();

export const updateUserBody = z
  .object({ fullName: z.string().trim().min(2).max(120).optional(), status: z.enum(['ACTIVE', 'SUSPENDED']).optional() })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Provide at least one field to change.');

export const setRolesBody = z.object({ roles: z.array(roleCode).min(1).max(5) }).strict();

export const listAuditQuery = z
  .object({
    ...paginationQuery(50),
    action: z.string().trim().max(80).optional(),
    entityType: z.string().trim().max(60).optional(),
    entityId: uuid.optional(),
    actorUserId: uuid.optional(),
  })
  .strict();
