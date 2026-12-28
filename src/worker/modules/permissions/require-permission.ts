import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '../../lib/app-env';
import { can, type Action, type Resource } from './rules';

/** Answers 403 to everyone the rules refuse, before the route looks at the request. */
export const requirePermission = <Type extends Resource['type']>(
  action: Action<Type>,
  resource: Resource<Type>,
) =>
  createMiddleware<AppEnv>(async (c, next) => {
    if (!can(c.get('staff'), action, resource)) {
      return c.json({ error: { code: 'FORBIDDEN', message: 'Not allowed for this staff' } }, 403);
    }
    return next();
  });
