import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '../../lib/app-env';
import { findActiveStaff } from '../staff';
import { addSession, deleteSession, findSessionStaffId } from './repository';

const SESSION_COOKIE = 'session';
const SESSION_SECONDS = 7 * 24 * 60 * 60;

// The `host` prefix names the cookie `__Host-session`, which no other host can set.
const cookieOptions = {
  prefix: 'host',
  path: '/',
  secure: true,
  httpOnly: true,
  sameSite: 'Strict',
} as const;

const toHex = (bytes: Uint8Array) =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return toHex(new Uint8Array(digest));
}

/**
 * Signs a Staff in on this browser. The caller has already established who they are, and passes the
 * LINE account when that is how. Returns `false` when that account is no longer bound to them.
 */
export async function startSession(
  c: Context<AppEnv>,
  staffId: number,
  lineUserId: string | null = null,
): Promise<boolean> {
  const token = toHex(crypto.getRandomValues(new Uint8Array(32)));
  const createdAt = new Date();
  const session = {
    tokenHash: await hashToken(token),
    staffId,
    createdAt,
    expiresAt: new Date(createdAt.getTime() + SESSION_SECONDS * 1000),
  };
  if (!(await addSession(c.env.DB, session, lineUserId))) {
    return false;
  }
  setCookie(c, SESSION_COOKIE, token, { ...cookieOptions, maxAge: SESSION_SECONDS });
  return true;
}

/** Signs out this browser only. */
export async function endSession(c: Context<AppEnv>): Promise<void> {
  const token = deleteCookie(c, SESSION_COOKIE, cookieOptions);
  if (token) {
    await deleteSession(c.env.DB, await hashToken(token));
  }
}

/** Lets a request through only with a live session, and gives routes its Staff as `c.get('staff')`. */
export const requireSession = createMiddleware<AppEnv>(async (c, next) => {
  const token = getCookie(c, SESSION_COOKIE, 'host');
  const staffId = token
    ? await findSessionStaffId(c.env.DB, await hashToken(token), new Date())
    : null;
  const staff = staffId === null ? null : await findActiveStaff(c.env.DB, staffId);
  if (!staff) {
    return c.json({ error: { code: 'UNAUTHENTICATED', message: 'Sign-in required' } }, 401);
  }

  c.set('staff', staff);
  return next();
});
