import { zValidator } from '@hono/zod-validator';
import { approvalSchema, reviewSchema } from '@shared/schemas/auth';
import { idParamSchema } from '@shared/schemas/staff';
import { Hono, type Context } from 'hono';
import type { AppEnv } from '../../lib/app-env';
import { rejectInvalid } from '../../lib/validation';
import { requirePermission } from '../permissions';
import { approveRequest, endBinding, type ReviewRefusal } from './line-binding-review';
import { listBindingsOfStaff, listPendingBindings } from './repository';

const REFUSALS = {
  LINE_BINDING_NOT_FOUND: { status: 404, message: 'No such LINE binding' },
  LINE_BINDING_CHANGED: {
    status: 409,
    message: 'Someone else decided this LINE binding, or its owner took the request back',
  },
  STAFF_MISMATCH: { status: 409, message: 'The code of this request matches another staff' },
  STAFF_UNAVAILABLE: { status: 409, message: 'No such active staff' },
  CHANGED_MEANWHILE: { status: 409, message: 'The staff got another LINE binding meanwhile' },
} as const satisfies Record<ReviewRefusal, unknown>;

function refuse(c: Context<AppEnv>, code: ReviewRefusal) {
  const { status, message } = REFUSALS[code];
  return c.json({ error: { code, message } }, status);
}

/** What an admin does with the LINE Bindings of others. */
export const lineBindingRoutes = new Hono<AppEnv>()
  .use(requirePermission('manage', { type: 'line_binding' }))
  .get('/pending', async (c) => c.json({ bindings: await listPendingBindings(c.env.DB) }))
  .get('/staff/:id', zValidator('param', idParamSchema, rejectInvalid), async (c) =>
    c.json({ bindings: await listBindingsOfStaff(c.env.DB, c.req.valid('param').id) }),
  )
  .post(
    '/:id/approve',
    zValidator('param', idParamSchema, rejectInvalid),
    zValidator('json', approvalSchema, rejectInvalid),
    async (c) => {
      const { id } = c.req.valid('param');
      const result = await approveRequest(c.env.DB, id, c.req.valid('json'), c.get('staff').id);
      return 'binding' in result ? c.json(result) : refuse(c, result.refusal);
    },
  )
  .post(
    '/:id/reject',
    zValidator('param', idParamSchema, rejectInvalid),
    zValidator('json', reviewSchema, rejectInvalid),
    async (c) => {
      const { id } = c.req.valid('param');
      const review = c.req.valid('json');
      const result = await endBinding(c.env.DB, 'reject', id, review, c.get('staff').id);
      return 'binding' in result ? c.json(result) : refuse(c, result.refusal);
    },
  )
  .post(
    '/:id/revoke',
    zValidator('param', idParamSchema, rejectInvalid),
    zValidator('json', reviewSchema, rejectInvalid),
    async (c) => {
      const { id } = c.req.valid('param');
      const review = c.req.valid('json');
      const result = await endBinding(c.env.DB, 'revoke', id, review, c.get('staff').id);
      return 'binding' in result ? c.json(result) : refuse(c, result.refusal);
    },
  );
