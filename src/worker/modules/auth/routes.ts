import { zValidator } from '@hono/zod-validator';
import { lineSignInSchema, localSignInSchema, newBindingRequestSchema } from '@shared/schemas/auth';
import { Hono, type Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '../../lib/app-env';
import { verifyLineToken } from '../../lib/line';
import { rejectInvalid } from '../../lib/validation';
import { findActiveStaff, listActiveStaff } from '../staff';
import { sendBindingRequest, type BindingRequestRefusal } from './binding-requests';
import { lineBindingRoutes } from './line-binding-routes';
import { signInWithLineAccount } from './line-sign-in';
import { limitSignIn } from './rate-limit';
import { findBindingOfStaff, withdrawBindingRequest } from './repository';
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

/** The answer when LINE did not say whose account it is. */
const refuseUnverified = (c: Context<AppEnv>, result: 'unavailable' | 'rejected') =>
  result === 'unavailable'
    ? c.json(
        { error: { code: 'LINE_UNAVAILABLE', message: 'LINE could not verify the token' } },
        503,
      )
    : c.json(
        { error: { code: 'LINE_TOKEN_REJECTED', message: 'LINE did not accept the token' } },
        401,
      );

const BINDING_REQUEST_REFUSALS: Record<BindingRequestRefusal, string> = {
  LINE_ACCOUNT_BOUND: 'This LINE account is bound already',
  BINDING_REQUEST_PENDING: 'This LINE account has a request that waits for an admin',
  TOO_MANY_BINDING_REQUESTS: 'This LINE account has sent too many requests in the last hour',
  CHANGED_MEANWHILE: 'The requests of this LINE account changed meanwhile',
};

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
      if (check.result !== 'verified') {
        return refuseUnverified(c, check.result);
      }
      return c.json(await signInWithLineAccount(c, check.account.userId));
    },
  )
  .post(
    '/line/binding-requests',
    limitSignIn,
    zValidator('json', newBindingRequestSchema, rejectInvalid),
    async (c) => {
      const { idToken, ...request } = c.req.valid('json');
      const check = await verifyLineToken(idToken, c.env.LINE_LOGIN_CHANNEL_ID);
      if (check.result !== 'verified') {
        return refuseUnverified(c, check.result);
      }
      const refusal = await sendBindingRequest(c.env.DB, check.account, request);
      if (refusal) {
        return c.json(
          { error: { code: refusal, message: BINDING_REQUEST_REFUSALS[refusal] } },
          refusal === 'TOO_MANY_BINDING_REQUESTS' ? 429 : 409,
        );
      }
      return c.json(await signInWithLineAccount(c, check.account.userId));
    },
  )
  .post(
    '/line/binding-requests/withdraw',
    limitSignIn,
    zValidator('json', lineSignInSchema, rejectInvalid),
    async (c) => {
      const check = await verifyLineToken(c.req.valid('json').idToken, c.env.LINE_LOGIN_CHANNEL_ID);
      if (check.result !== 'verified') {
        return refuseUnverified(c, check.result);
      }
      await withdrawBindingRequest(c.env.DB, check.account.userId, new Date());
      // An admin may have decided first. Then this tells what they decided.
      return c.json(await signInWithLineAccount(c, check.account.userId));
    },
  )
  .get('/line/binding', async (c) =>
    c.json({ binding: await findBindingOfStaff(c.env.DB, c.get('staff').id) }),
  )
  .route('/line-bindings', lineBindingRoutes)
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
