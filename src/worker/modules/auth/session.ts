import type { StaffIdentity } from '@shared/schemas/staff';
import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '../../lib/app-env';
import { hashToken, newToken } from '../../lib/token';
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

/**
 * Signs a Staff in on this browser. The caller has already established who they are, and passes the
 * LINE account when that is how. Returns `false` when that account is no longer bound to them.
 */
export async function startSession(
  c: Context<AppEnv>,
  staffId: number,
  lineUserId: string | null = null,
): Promise<boolean> {
  const token = newToken();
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

/**
 * Who a session belongs to now. `null` once it has ended, for whatever reason. `sessionHash` is what
 * routes get as `c.get('sessionHash')`.
 */
export async function findStaffOfSession(
  db: D1Database,
  sessionHash: string,
): Promise<StaffIdentity | null> {
  const staffId = await findSessionStaffId(db, sessionHash, new Date());
  return staffId === null ? null : findActiveStaff(db, staffId);
}

/** Lets a request through only with a live session, and gives routes its Staff as `c.get('staff')`. */
export const requireSession = createMiddleware<AppEnv>(async (c, next) => {
  const token = getCookie(c, SESSION_COOKIE, 'host');
  const sessionHash = token && (await hashToken(token));
  const staff = sessionHash ? await findStaffOfSession(c.env.DB, sessionHash) : null;
  if (!sessionHash || !staff) {
    return c.json({ error: { code: 'UNAUTHENTICATED', message: 'Sign-in required' } }, 401);
  }

  c.set('staff', staff);
  c.set('sessionHash', sessionHash);
  return next();
});
