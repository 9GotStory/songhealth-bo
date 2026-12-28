import { createMiddleware } from 'hono/factory';
import type { AppEnv } from './app-env';

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Accepts a request that changes data only from the app's own pages. Browsers always name the origin
 * of such a request, so one without it is refused too. Hono's `csrf()` checks form posts only.
 */
export const requireOwnOrigin = createMiddleware<AppEnv>(async (c, next) => {
  if (!READ_METHODS.has(c.req.method) && c.req.header('origin') !== new URL(c.req.url).origin) {
    return c.json(
      { error: { code: 'FOREIGN_ORIGIN', message: 'Request must come from this application' } },
      403,
    );
  }
  return next();
});
