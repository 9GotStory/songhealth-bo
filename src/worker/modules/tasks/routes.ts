import { zValidator } from '@hono/zod-validator';
import { monthQuerySchema } from '@shared/schemas/tasks';
import { Hono } from 'hono';
import type { AppEnv } from '../../lib/app-env';
import { rejectInvalid } from '../../lib/validation';
import { readMonth } from './service';

export const tasksRoutes = new Hono<AppEnv>().get(
  '/',
  zValidator('query', monthQuerySchema, rejectInvalid),
  async (c) => c.json(await readMonth(c.env.DB, c.req.valid('query').month, c.get('staff'))),
);
