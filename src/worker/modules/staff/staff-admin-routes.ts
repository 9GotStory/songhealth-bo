import { zValidator } from '@hono/zod-validator';
import { idParamSchema, newStaffSchema, staffChangeSchema } from '@shared/schemas/staff';
import { Hono } from 'hono';
import type { AppEnv } from '../../lib/app-env';
import { rejectInvalid } from '../../lib/validation';
import { requirePermission } from '../permissions';
import { findStaffRecord, listStaff } from './repository';
import { changeStaff, createStaff } from './service';

const REFUSALS = {
  STAFF_NOT_FOUND: { status: 404, message: 'No such staff' },
  STAFF_CODE_TAKEN: { status: 409, message: 'Another staff has this code' },
  DEPARTMENT_UNAVAILABLE: { status: 409, message: 'The department is closed or does not exist' },
  EMPLOYMENT_TYPE_UNAVAILABLE: {
    status: 409,
    message: 'The employment type is closed or does not exist',
  },
  CHANGED_MEANWHILE: { status: 409, message: 'Someone else changed this staff at the same time' },
} as const;

// Named on each route: this shares its address with `/me`, which is open to everyone signed in.
const adminOnly = requirePermission('manage', { type: 'staff' });

/** What an admin does with Staff. */
export const staffAdminRoutes = new Hono<AppEnv>()
  .get('/', adminOnly, async (c) => c.json({ staff: await listStaff(c.env.DB) }))
  .post('/', adminOnly, zValidator('json', newStaffSchema, rejectInvalid), async (c) => {
    const result = await createStaff(c.env.DB, c.req.valid('json'), c.get('staff').id);
    if ('staff' in result) {
      return c.json(result, 201);
    }
    const { status, message } = REFUSALS[result.refusal];
    return c.json({ error: { code: result.refusal, message } }, status);
  })
  .get('/:id', adminOnly, zValidator('param', idParamSchema, rejectInvalid), async (c) => {
    const staff = await findStaffRecord(c.env.DB, c.req.valid('param').id);
    if (staff) {
      return c.json({ staff });
    }
    const { status, message } = REFUSALS.STAFF_NOT_FOUND;
    return c.json({ error: { code: 'STAFF_NOT_FOUND', message } }, status);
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
      const { status, message } = REFUSALS[result.refusal];
      return c.json({ error: { code: result.refusal, message } }, status);
    },
  );
