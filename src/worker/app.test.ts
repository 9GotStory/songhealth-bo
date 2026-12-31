import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { app } from './app';
import { errorCodeOf, get, sendJson, signInAs } from './test/client';
import { envWithFailingDatabase } from './test/failing-database';
import { addStaff } from './test/staff';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('API behavior shared by every module', () => {
  it('requires a session on every route that is not declared public', async () => {
    const publicRoutes = [
      'GET /api/health',
      'GET /api/auth/line',
      'POST /api/auth/line/sign-in',
      'POST /api/auth/line/binding-requests',
      'POST /api/auth/line/binding-requests/withdraw',
      'GET /api/auth/local/staff',
      'POST /api/auth/local/sign-in',
      'GET /api/tasks/attachment-links/:token',
      'GET /api/public/v1/tasks',
    ];
    // `ALL` entries are middleware. Every other entry is a route that a client can call.
    const routes = app.routes.filter(({ method }) => method !== 'ALL');
    const closed = [...new Set(routes.map(({ method, path }) => `${method} ${path}`))].filter(
      (route) => !publicRoutes.includes(route),
    );
    expect(closed).toContain('GET /api/auth/session');

    for (const route of closed) {
      const [method = '', path = ''] = route.split(' ');
      const response = await app.request(
        path,
        { method, headers: { origin: 'http://localhost' } },
        env,
      );
      expect(response.status, route).toBe(401);
      expect(await errorCodeOf(response), route).toBe('UNAUTHENTICATED');
    }
  });

  it('opens the public health route without a session', async () => {
    expect((await get('/api/health')).status).toBe(200);
  });

  it('keeps a route that does not exist closed too, and answers 404 after sign-in', async () => {
    expect((await get('/api/does-not-exist')).status).toBe(401);

    const response = await get('/api/does-not-exist', await signInAs(await addStaff()));
    expect(response.status).toBe(404);
    expect(await errorCodeOf(response)).toBe('NOT_FOUND');
  });

  it('rejects an oversized body with the standard error envelope', async () => {
    const response = await sendJson('POST', '/api/auth/local/sign-in', {
      // Valid apart from its size: the schema ignores unknown fields.
      staffId: await addStaff(),
      padding: 'a'.repeat(100 * 1024),
    });

    expect(response.status).toBe(413);
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await errorCodeOf(response)).toBe('PAYLOAD_TOO_LARGE');
  });

  it('logs unexpected errors without leaking details in the 500 response', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = new Error('no such table: sessions');

    const response = await get(
      '/api/auth/session',
      '__Host-session=any',
      envWithFailingDatabase(error),
    );
    expect(response.status).toBe(500);

    const text = await response.text();
    expect(text).toContain('INTERNAL_SERVER_ERROR');
    expect(text).not.toContain('no such table');
    expect(consoleError).toHaveBeenCalledWith(expect.any(String), error);
  });
});
