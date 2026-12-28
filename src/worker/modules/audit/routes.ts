import { zValidator } from '@hono/zod-validator';
import { changeQuerySchema } from '@shared/schemas/audit';
import { Hono } from 'hono';
import type { AppEnv } from '../../lib/app-env';
import { rejectInvalid } from '../../lib/validation';
import { listChanges } from './repository';

/** Reading only: nothing changes or deletes the history. `app.ts` decides who may read it. */
export const auditRoutes = new Hono<AppEnv>().get(
  '/',
  zValidator('query', changeQuerySchema, rejectInvalid),
  async (c) => c.json(await listChanges(c.env.DB, c.req.valid('query'))),
);
