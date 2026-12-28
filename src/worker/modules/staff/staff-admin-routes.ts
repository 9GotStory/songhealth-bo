import { zValidator } from '@hono/zod-validator';
import {
  idParamSchema,
  newStaffSchema,
  roleParamSchema,
  staffChangeSchema,
} from '@shared/schemas/staff';
import { Hono, type Context } from 'hono';
import type { AppEnv } from '../../lib/app-env';
import { rejectInvalid } from '../../lib/validation';
import { requirePermission } from '../permissions';
import { findStaffRecord, grantRole, listStaff } from './repository';
import { changeStaff, createStaff, withdrawRole } from './service';

const REFUSALS = {
  STAFF_NOT_FOUND: { status: 404, message: 'No such staff' },
  STAFF_CODE_TAKEN: { status: 409, message: 'Another staff has this code' },
  DEPARTMENT_UNAVAILABLE: { status: 409, message: 'The department is closed or does not exist' },
  EMPLOYMENT_TYPE_UNAVAILABLE: {
    status: 409,
    message: 'The employment type is closed or does not exist',
  },
  LAST_ADMIN: { status: 409, message: 'Nobody else who works here is an admin' },
  CHANGED_MEANWHILE: { status: 409, message: 'Someone else changed this staff at the same time' },
} as const;

function refuse(c: Context<AppEnv>, code: keyof typeof REFUSALS) {
  const { status, message } = REFUSALS[code];
  return c.json({ error: { code, message } }, status);
}

// Named on each route: this shares its address with `/me`, which is open to everyone signed in.
const adminOnly = requirePermission('manage', { type: 'staff' });
const grantsAdminOnly = requirePermission('manage', { type: 'role_grant' });

/** What an admin does with Staff. */
export const staffAdminRoutes = new Hono<AppEnv>()
  .get('/', adminOnly, async (c) => c.json({ staff: await listStaff(c.env.DB) }))
  .post('/', adminOnly, zValidator('json', newStaffSchema, rejectInvalid), async (c) => {
    const result = await createStaff(c.env.DB, c.req.valid('json'), c.get('staff').id);
    if ('staff' in result) {
      return c.json(result, 201);
    }
    return refuse(c, result.refusal);
  })
  .get('/:id', adminOnly, zValidator('param', idParamSchema, rejectInvalid), async (c) => {
    const staff = await findStaffRecord(c.env.DB, c.req.valid('param').id);
    return staff ? c.json({ staff }) : refuse(c, 'STAFF_NOT_FOUND');
  })
  .patch(
    '/:id',
    adminOnly,
    zValidator('param', idParamSchema, rejectInvalid),
    zValidator('json', staffChangeSchema, rejectInvalid),
    async (c) => {
      const { id } = c.req.valid('param');
      const result = await changeStaff(c.env.DB, id, c.req.valid('json'), c.get('staff').id);
      if ('staff' in result) {
        return c.json(result);
      }
      return refuse(c, result.refusal);
    },
  )
  .put(
    '/:id/roles/:role',
    grantsAdminOnly,
    zValidator('param', roleParamSchema, rejectInvalid),
    async (c) => {
      const { id, role } = c.req.valid('param');
      const staff = await grantRole(c.env.DB, id, role, c.get('staff').id);
      return staff ? c.json({ staff }) : refuse(c, 'STAFF_NOT_FOUND');
    },
  )
  .delete(
    '/:id/roles/:role',
    grantsAdminOnly,
    zValidator('param', roleParamSchema, rejectInvalid),
    async (c) => {
      const { id, role } = c.req.valid('param');
      const result = await withdrawRole(c.env.DB, id, role, c.get('staff').id);
      if ('staff' in result) {
        return c.json(result);
      }
      return refuse(c, result.refusal);
    },
  );
