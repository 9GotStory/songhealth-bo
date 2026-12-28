import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '../../lib/app-env';

/** Limits sign-in per IP address, by the numbers in `cloudflare.config.ts`. */
export const limitSignIn = createMiddleware<AppEnv>(async (c, next) => {
  // Cloudflare sets this header on every request, and replaces one that the sender made up.
  const address = c.req.header('cf-connecting-ip') ?? 'unknown';
  const { success } = await c.env.SIGN_IN_LIMITER.limit({ key: address });
  if (!success) {
    return c.json(
      { error: { code: 'RATE_LIMITED', message: 'Too many sign-in requests from this address' } },
      429,
    );
  }
  return next();
});
