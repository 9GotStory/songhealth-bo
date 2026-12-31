import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { except } from 'hono/combine';
import { HTTPException } from 'hono/http-exception';
import { secureHeaders } from 'hono/secure-headers';
import type { AppEnv } from './lib/app-env';
import { requireOwnOrigin } from './lib/own-origin';
import { auditRoutes } from './modules/audit/routes';
import { authRoutes } from './modules/auth/routes';
import { requireSession } from './modules/auth/session';
import { healthRoutes } from './modules/health/routes';
import { publicApiRoutes } from './modules/public-api/routes';
import { staffRoutes } from './modules/staff/routes';
import { tasksRoutes } from './modules/tasks/routes';

const MAX_BODY_BYTES = 64 * 1024;

// These take a whole file and have a `bodyLimit` of their own. Every other route keeps the one above.
const UPLOAD_ROUTES = ['/api/tasks/:id/attachments'];

// Every API route needs a session, except the ones listed here. A route that nobody lists stays closed.
const PUBLIC_ROUTES = [
  '/api/health',
  '/api/auth/line',
  '/api/auth/line/sign-in',
  '/api/auth/line/binding-requests',
  '/api/auth/line/binding-requests/withdraw',
  '/api/auth/local/*',
  '/api/tasks/attachment-links/:token',
  '/api/public/v1/tasks',
];

const baseApp = new Hono<AppEnv>();

baseApp.use('/api/*', secureHeaders());
baseApp.use(
  '/api/*',
  except(
    UPLOAD_ROUTES,
    bodyLimit({
      maxSize: MAX_BODY_BYTES,
      onError: (c) =>
        c.json(
          {
            error: {
              code: 'PAYLOAD_TOO_LARGE',
              message: `Request body must not exceed ${MAX_BODY_BYTES} bytes`,
            },
          },
          413,
        ),
    }),
  ),
);

baseApp.use('/api/*', requireOwnOrigin);
baseApp.use('/api/*', except(PUBLIC_ROUTES, requireSession));

baseApp.onError((err, c) => {
  if (err instanceof HTTPException) {
    return c.json(
      {
        error: {
          code: err.status === 400 ? 'BAD_REQUEST' : 'HTTP_ERROR',
          message: err.message || 'Request failed',
        },
      },
      err.status,
    );
  }

  console.error(`Unhandled error on ${c.req.method} ${c.req.path}`, err);

  return c.json(
    {
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected error occurred',
      },
    },
    500,
  );
});

// Mount each module here. Keep the calls chained so the client can infer the route types.
const apiRoutes = new Hono<AppEnv>()
  .route('/health', healthRoutes)
  .route('/auth', authRoutes)
  .route('/staff', staffRoutes)
  .route('/tasks', tasksRoutes)
  .route('/audit', auditRoutes)
  .route('/public', publicApiRoutes);

const app = baseApp.route('/api', apiRoutes);

app.notFound((c) => {
  if (c.req.path.startsWith('/api/')) {
    return c.json(
      {
        error: {
          code: 'NOT_FOUND',
          message: `Route ${c.req.method} ${c.req.path} not found`,
        },
      },
      404,
    );
  }

  return c.text('Not Found', 404);
});

export type AppType = typeof app;
export { app };
