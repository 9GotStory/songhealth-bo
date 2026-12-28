import { Hono } from 'hono';
import type { AppEnv } from '../../lib/app-env';
import { findStaffDetails } from './repository';

export const staffRoutes = new Hono<AppEnv>().get('/me', async (c) => {
  const staff = c.get('staff');
  const details = await findStaffDetails(c.env.DB, staff.id);
  if (!details) {
    return c.json({ error: { code: 'STAFF_NOT_FOUND', message: 'No such staff' } }, 404);
  }
  return c.json({ profile: { ...staff, ...details } });
});
