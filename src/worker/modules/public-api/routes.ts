import { zValidator } from '@hono/zod-validator';
import { publicTasksQuerySchema } from '@shared/schemas/public-api';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { AppEnv } from '../../lib/app-env';
import { limitPerAddress } from '../../lib/rate-limit';
import { rejectInvalid } from '../../lib/validation';
import { readPublicTasks } from '../tasks';

/** Open to everyone, so nothing here may read the session. `docs/public-api.md` is its manual. */
export const publicApiRoutes = new Hono<AppEnv>()
  // First, so that a page of another website can read a refusal too. It never lets cookies through.
  .use(cors({ origin: '*', allowMethods: ['GET'] }))
  .use(async (c, next) => {
    // A Cancelled Task must be gone from the next answer.
    c.header('cache-control', 'no-store');
    await next();
  })
  .use(limitPerAddress((env) => env.PUBLIC_API_LIMITER, 'Too many requests from this address'))
  .get('/v1/tasks', zValidator('query', publicTasksQuerySchema, rejectInvalid), async (c) =>
    c.json(await readPublicTasks(c.env.DB, c.req.valid('query'))),
  );
