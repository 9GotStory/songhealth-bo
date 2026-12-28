import { zValidator } from '@hono/zod-validator';
import { categoryChangeSchema, categoryIdSchema, newCategorySchema } from '@shared/schemas/staff';
import { Hono } from 'hono';
import type { AppEnv } from '../../lib/app-env';
import { rejectInvalid } from '../../lib/validation';
import { requirePermission } from '../permissions';
import { addCategory, listCategories, type CategoryType } from './repository';
import { changeCategory } from './service';

const REFUSALS = {
  CATEGORY_NOT_FOUND: { status: 404, message: 'No such entry in the list' },
  NAME_TAKEN: { status: 409, message: 'The name is already in the list' },
  CHANGED_MEANWHILE: { status: 409, message: 'Someone else changed the list at the same time' },
} as const;

/** The same routes for each of the two lists, for an admin only. */
export const categoryRoutes = (type: CategoryType) =>
  new Hono<AppEnv>()
    .use(requirePermission('manage', { type }))
    .get('/', async (c) => c.json({ categories: await listCategories(c.env.DB, type) }))
    .post('/', zValidator('json', newCategorySchema, rejectInvalid), async (c) => {
      const { name } = c.req.valid('json');
      const category = await addCategory(c.env.DB, type, name, c.get('staff').id);
      return category
        ? c.json({ category }, 201)
        : c.json({ error: { code: 'NAME_TAKEN', message: REFUSALS.NAME_TAKEN.message } }, 409);
    })
    .patch(
      '/:id',
      zValidator('param', categoryIdSchema, rejectInvalid),
      zValidator('json', categoryChangeSchema, rejectInvalid),
      async (c) => {
        const { id } = c.req.valid('param');
        const change = c.req.valid('json');
        const result = await changeCategory(c.env.DB, type, id, change, c.get('staff').id);
        if ('category' in result) {
          return c.json(result);
        }
        const { status, message } = REFUSALS[result.refusal];
        return c.json({ error: { code: result.refusal, message } }, status);
      },
    );
