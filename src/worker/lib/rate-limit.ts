import { createMiddleware } from 'hono/factory';
import type { AppEnv } from './app-env';

/** Limits requests per IP address, by the numbers that `cloudflare.config.ts` gives this limiter. */
export const limitPerAddress = (
  limiterOf: (env: AppEnv['Bindings']) => RateLimit,
  message: string,
) =>
  createMiddleware<AppEnv>(async (c, next) => {
    // Cloudflare sets this header on every request, and replaces one that the sender made up.
    const address = c.req.header('cf-connecting-ip') ?? 'unknown';
    const { success } = await limiterOf(c.env).limit({ key: address });
    if (!success) {
      return c.json({ error: { code: 'RATE_LIMITED', message } }, 429);
    }
    return next();
  });
