import { zValidator } from '@hono/zod-validator';
import { changePageQuerySchema, changeQuerySchema } from '@shared/schemas/audit';
import { idParamSchema } from '@shared/schemas/staff';
import { Hono } from 'hono';
import type { AppEnv } from '../../lib/app-env';
import { rejectInvalid } from '../../lib/validation';
import { requirePermission } from '../permissions';
import { listChangesOfTask } from './repository';
import { readChanges } from './service';

/** Reading only: nothing changes or deletes the history. */
export const auditRoutes = new Hono<AppEnv>()
  .use(requirePermission('readOfTasks', { type: 'audit_log' }))
  .get('/', zValidator('query', changeQuerySchema, rejectInvalid), async (c) =>
    c.json(await readChanges(c.env.DB, c.req.valid('query'), c.get('staff'))),
  )
  .get(
    '/tasks/:id',
    zValidator('param', idParamSchema, rejectInvalid),
    zValidator('query', changePageQuerySchema, rejectInvalid),
    async (c) =>
      c.json(await listChangesOfTask(c.env.DB, c.req.valid('param').id, c.req.valid('query'))),
  );
