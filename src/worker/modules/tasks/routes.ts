import { zValidator } from '@hono/zod-validator';
import { idParamSchema } from '@shared/schemas/staff';
import {
  monthQuerySchema,
  newTaskSchema,
  taskDeletionQuerySchema,
  taskEditSchema,
  taskStatusChangeSchema,
} from '@shared/schemas/tasks';
import { Hono, type Context } from 'hono';
import type { AppEnv } from '../../lib/app-env';
import { answerInvalid, rejectInvalid } from '../../lib/validation';
import { listLocations } from './repository';
import { changeTaskStatus, createTask, editTask, readMonth, readTask, removeTask } from './service';

const REFUSALS = {
  TASK_NOT_FOUND: { status: 404, message: 'No such task' },
  ASSIGNEE_UNAVAILABLE: { status: 409, message: 'An assignee no longer works here' },
  FORBIDDEN: { status: 403, message: 'Not allowed for this staff' },
  CHANGED_MEANWHILE: { status: 409, message: 'Someone else changed this task first' },
  TASK_CANCELLED: { status: 409, message: 'A cancelled task must be restored before it is edited' },
  STATUS_CHANGE_NOT_ALLOWED: { status: 409, message: 'The task cannot go to this status' },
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
  })
  .put(
    '/:id',
    zValidator('param', idParamSchema, rejectInvalid),
    zValidator('json', taskEditSchema, rejectInvalid),
    async (c) => {
      const { id } = c.req.valid('param');
      const result = await editTask(c.env.DB, id, c.req.valid('json'), c.get('staff'));
      if ('problems' in result) {
        const problems = Object.entries(result.problems);
        return answerInvalid(
          c,
          problems.map(([path, message]) => ({ path, message })),
        );
      }
      return 'task' in result ? c.json(result) : refuse(c, result.refusal);
    },
  )
  .delete(
    '/:id',
    zValidator('param', idParamSchema, rejectInvalid),
    zValidator('query', taskDeletionQuerySchema, rejectInvalid),
    async (c) => {
      const { id } = c.req.valid('param');
      const { updatedAt } = c.req.valid('query');
      const result = await removeTask(c.env.DB, id, updatedAt, c.get('staff'));
      return 'refusal' in result ? refuse(c, result.refusal) : c.body(null, 204);
    },
  )
  .put(
    '/:id/status',
    zValidator('param', idParamSchema, rejectInvalid),
    zValidator('json', taskStatusChangeSchema, rejectInvalid),
    async (c) => {
      const { id } = c.req.valid('param');
      const result = await changeTaskStatus(c.env.DB, id, c.req.valid('json'), c.get('staff'));
      return 'task' in result ? c.json(result) : refuse(c, result.refusal);
    },
  );
