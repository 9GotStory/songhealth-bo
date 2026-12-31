import { env } from 'cloudflare:workers';
import { expect } from 'vitest';
import { app } from '../app';

/** The address the app is served from in tests, which is also what `app.request` assumes. */
export const APP_ORIGIN = 'http://localhost';

/** Sends JSON the way the app's own page does. */
export function sendJson(
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
  { cookie = '', bindings = env }: { cookie?: string; bindings?: Cloudflare.Env } = {},
) {
  return app.request(
    path,
    {
      method,
      headers: { 'content-type': 'application/json', origin: APP_ORIGIN, cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    bindings,
  );
}

export const get = (path: string, cookie = '', bindings: Cloudflare.Env = env) =>
  app.request(path, { headers: { cookie } }, bindings);

/** The code in the standard error envelope. */
export async function errorCodeOf(response: Response) {
  const body = (await response.json()) as { error: { code: string } };
  return body.error.code;
}

export async function expectRefusal(response: Response, status: number, code: string) {
  expect({ status: response.status, code: await errorCodeOf(response) }).toEqual({ status, code });
}

/** The `name=value` part of the session cookie that a response sets. */
export function sessionCookieFrom(response: Response): string {
  const cookie = response.headers
    .getSetCookie()
    .find((header) => header.startsWith('__Host-session='));
  return cookie?.split(';')[0] ?? '';
}

/** Signs in as a Staff and returns the cookie to send with later requests. */
export async function signInAs(staffId: number): Promise<string> {
  const response = await sendJson('POST', '/api/auth/local/sign-in', { staffId });
  if (!response.ok) {
    throw new Error(`Sign-in as staff ${staffId} failed with status ${response.status}`);
  }
  return sessionCookieFrom(response);
}
