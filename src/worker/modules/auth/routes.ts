import { zValidator } from '@hono/zod-validator';
import { localSignInSchema } from '@shared/schemas/auth';
import { Hono } from 'hono';
import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '../../lib/app-env';
import { rejectInvalid } from '../../lib/validation';
import { findActiveStaff, listActiveStaff } from '../staff';
import { endSession, startSession } from './session';

/** Sign-in without LINE exists on a developer's machine only. Every other environment refuses it. */
const localOnly = createMiddleware<AppEnv>(async (c, next) => {
  if (c.env.APP_ENV !== 'local') {
    return c.json(
      { error: { code: 'LOCAL_ONLY', message: 'Only available in local development' } },
      403,
    );
  }
  return next();
});

export const authRoutes = new Hono<AppEnv>()
  .get('/session', (c) => c.json({ staff: c.get('staff') }))
  .post('/sign-out', async (c) => {
    await endSession(c);
    return c.body(null, 204);
  })
  .use('/local/*', localOnly)
  .get('/local/staff', async (c) => c.json({ staff: await listActiveStaff(c.env.DB) }))
  .post('/local/sign-in', zValidator('json', localSignInSchema, rejectInvalid), async (c) => {
    const staff = await findActiveStaff(c.env.DB, c.req.valid('json').staffId);
    if (!staff) {
      return c.json({ error: { code: 'STAFF_NOT_FOUND', message: 'No such active staff' } }, 404);
    }
    await startSession(c, staff.id);
    return c.json({ staff });
  });
