import { zValidator } from '@hono/zod-validator';
import { lineSignInSchema, localSignInSchema } from '@shared/schemas/auth';
import { Hono } from 'hono';
import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '../../lib/app-env';
import { verifyLineToken } from '../../lib/line';
import { limitSignIn } from '../../lib/rate-limit';
import { rejectInvalid } from '../../lib/validation';
import { findActiveStaff, listActiveStaff } from '../staff';
import { signInWithLineAccount } from './line-sign-in';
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
  .get('/line', (c) => c.json({ liffId: c.env.LINE_LIFF_ID }))
  .post(
    '/line/sign-in',
    limitSignIn,
    zValidator('json', lineSignInSchema, rejectInvalid),
    async (c) => {
      const check = await verifyLineToken(c.req.valid('json').idToken, c.env.LINE_LOGIN_CHANNEL_ID);
      if (check.result === 'unavailable') {
        return c.json(
          { error: { code: 'LINE_UNAVAILABLE', message: 'LINE could not verify the token' } },
          503,
        );
      }
      if (check.result === 'rejected') {
        return c.json(
          { error: { code: 'LINE_TOKEN_REJECTED', message: 'LINE did not accept the token' } },
          401,
        );
      }
      return c.json(await signInWithLineAccount(c, check.userId));
    },
  )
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
