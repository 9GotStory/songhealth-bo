import { Hono } from 'hono';
import type { AppEnv } from '../../lib/app-env';
import { categoryRoutes } from './category-routes';
import { requirePermission } from '../permissions';
import { findStaffDetails, listEveryName, listStaffDirectory } from './repository';
import { staffAdminRoutes } from './staff-admin-routes';

export const staffRoutes = new Hono<AppEnv>()
  .get('/me', async (c) => {
    const staff = c.get('staff');
    const details = await findStaffDetails(c.env.DB, staff.id);
    if (!details) {
      return c.json({ error: { code: 'STAFF_NOT_FOUND', message: 'No such staff' } }, 404);
    }
    return c.json({ profile: { ...staff, ...details } });
  })
  .get('/directory', async (c) => c.json({ staff: await listStaffDirectory(c.env.DB) }))
  .get('/names', requirePermission('readEveryName', { type: 'staff' }), async (c) =>
    c.json({ staff: await listEveryName(c.env.DB) }),
  )
  .route('/departments', categoryRoutes('department'))
  .route('/employment-types', categoryRoutes('employment_type'))
  // Last, so that `/:id` does not take the addresses above.
  .route('/', staffAdminRoutes);
