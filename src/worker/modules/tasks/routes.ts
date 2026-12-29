import { zValidator } from '@hono/zod-validator';
import { idParamSchema } from '@shared/schemas/staff';
import { monthQuerySchema, newTaskSchema } from '@shared/schemas/tasks';
import { Hono, type Context } from 'hono';
import type { AppEnv } from '../../lib/app-env';
import { rejectInvalid } from '../../lib/validation';
import { listLocations } from './repository';
import { createTask, readMonth, readTask } from './service';

const REFUSALS = {
  TASK_NOT_FOUND: { status: 404, message: 'No such task' },
  ASSIGNEE_UNAVAILABLE: { status: 409, message: 'An assignee no longer works here' },
} as const;

function refuse(c: Context<AppEnv>, code: keyof typeof REFUSALS) {
  const { status, message } = REFUSALS[code];
  return c.json({ error: { code, message } }, status);
}

export const tasksRoutes = new Hono<AppEnv>()
  .get('/', zValidator('query', monthQuerySchema, rejectInvalid), async (c) =>
    c.json(await readMonth(c.env.DB, c.req.valid('query').month, c.get('staff'))),
  )
  .post('/', zValidator('json', newTaskSchema, rejectInvalid), async (c) => {
    const result = await createTask(c.env.DB, c.req.valid('json'), c.get('staff').id);
    return 'id' in result ? c.json(result, 201) : refuse(c, result.refusal);
  })
  .get('/locations', async (c) => c.json({ locations: await listLocations(c.env.DB) }))
  .get('/:id', zValidator('param', idParamSchema, rejectInvalid), async (c) => {
    const task = await readTask(c.env.DB, c.req.valid('param').id, c.get('staff'));
    return task ? c.json({ task }) : refuse(c, 'TASK_NOT_FOUND');
  });
