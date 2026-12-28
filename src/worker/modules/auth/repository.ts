import type { LineBindingSummary } from '@shared/schemas/auth';
import type { LineAccount } from '../../lib/line';

export interface NewSession {
  tokenHash: string;
  staffId: number;
  createdAt: Date;
  expiresAt: Date;
}

/**
 * Adds a session, and tells whether it did. With `lineUserId`, it does so only while an approved LINE
 * Binding still ties that account to the Staff, because revoking one ends only the sessions that exist.
 */
export async function addSession(
  db: D1Database,
  session: NewSession,
  lineUserId: string | null,
): Promise<boolean> {
  const { meta } = await db
    .prepare(
      `INSERT INTO sessions (token_hash, staff_id, created_at, expires_at)
       SELECT ?1, ?2, ?3, ?4
        WHERE ?5 IS NULL
           OR EXISTS (SELECT 1 FROM line_bindings
                       WHERE line_user_id = ?5 AND staff_id = ?2 AND status = 'approved')`,
    )
    .bind(
      session.tokenHash,
      session.staffId,
      session.createdAt.toISOString(),
      session.expiresAt.toISOString(),
      lineUserId,
    )
    .run();
  return meta.changes > 0;
}

/** Returns `null` when there is no such session or it has expired. */
export async function findSessionStaffId(
  db: D1Database,
  tokenHash: string,
  now: Date,
): Promise<number | null> {
  return db
    .prepare('SELECT staff_id FROM sessions WHERE token_hash = ?1 AND expires_at > ?2')
    .bind(tokenHash, now.toISOString())
    .first<number>('staff_id');
}

export async function deleteSession(db: D1Database, tokenHash: string): Promise<void> {
  await db.prepare('DELETE FROM sessions WHERE token_hash = ?1').bind(tokenHash).run();
}

export interface LineBinding {
  /** `null` when the code that was entered matches no one. */
  staffId: number | null;
  status: 'pending' | 'approved' | 'rejected' | 'revoked' | 'withdrawn';
  /** What the admin wrote when they decided. */
  note: string;
}

/** The LINE Binding that decides for a LINE account: the approved one, or else its latest request. */
export async function findLineBinding(
  db: D1Database,
  lineUserId: string,
): Promise<LineBinding | null> {
  return db
    .prepare(
      `SELECT staff_id AS staffId, status, review_note AS note FROM line_bindings
        WHERE line_user_id = ?1
        ORDER BY status = 'approved' DESC, requested_at DESC, id DESC
        LIMIT 1`,
    )
    .bind(lineUserId)
    .first<LineBinding>();
}

interface NewBindingRequest {
  staffId: number | null;
  /** As it was typed. */
  staffCode: string;
  account: LineAccount;
  requestId: string;
  requestedAt: Date;
}

/** How many requests one LINE account may send, whatever became of them. */
const REQUEST_LIMIT = 5;
const LIMIT_PERIOD_MS = 60 * 60 * 1000;

const limitPeriodStart = (now: Date) => new Date(now.getTime() - LIMIT_PERIOD_MS).toISOString();

/**
 * Returns whether it was added. It is not when the account is bound, already waits, has reached the
 * limit, or sent this very request before.
 */
export async function addBindingRequest(
  db: D1Database,
  { staffId, staffCode, account, requestId, requestedAt }: NewBindingRequest,
): Promise<boolean> {
  const { meta } = await db
    .prepare(
      `INSERT INTO line_bindings
         (staff_id, entered_staff_code, line_user_id, line_display_name, status, request_id, requested_at)
       SELECT ?1, ?2, ?3, ?4, 'pending', ?5, ?6
        WHERE NOT EXISTS (SELECT 1 FROM line_bindings WHERE line_user_id = ?3 AND status = 'approved')
          AND (SELECT count(*) FROM line_bindings WHERE line_user_id = ?3 AND requested_at > ?7) < ?8
       ON CONFLICT DO NOTHING`,
    )
    .bind(
      staffId,
      staffCode,
      account.userId,
      account.displayName,
      requestId,
      requestedAt.toISOString(),
      limitPeriodStart(requestedAt),
      REQUEST_LIMIT,
    )
    .run();
  return meta.changes > 0;
}

interface RequestObstacles {
  /** The account has sent the request with this ID before. */
  isRepeat: boolean;
  isBound: boolean;
  isWaiting: boolean;
  isOverLimit: boolean;
}

/** What can keep an account from adding the request `requestId` at `now`. */
export async function findRequestObstacles(
  db: D1Database,
  lineUserId: string,
  requestId: string,
  now: Date,
): Promise<RequestObstacles> {
  const row = await db
    .prepare(
      `SELECT EXISTS (SELECT 1 FROM line_bindings WHERE line_user_id = ?1 AND request_id = ?2) AS isRepeat,
              EXISTS (SELECT 1 FROM line_bindings WHERE line_user_id = ?1 AND status = 'approved') AS isBound,
              EXISTS (SELECT 1 FROM line_bindings WHERE line_user_id = ?1 AND status = 'pending') AS isWaiting,
              (SELECT count(*) FROM line_bindings WHERE line_user_id = ?1 AND requested_at > ?3) >= ?4 AS isOverLimit`,
    )
    .bind(lineUserId, requestId, limitPeriodStart(now), REQUEST_LIMIT)
    .first<Record<keyof RequestObstacles, number>>();
  return {
    isRepeat: row?.isRepeat === 1,
    isBound: row?.isBound === 1,
    isWaiting: row?.isWaiting === 1,
    isOverLimit: row?.isOverLimit === 1,
  };
}

/** Withdraws the request that waits for an admin, if this account has one. It stays as history. */
export async function withdrawBindingRequest(
  db: D1Database,
  lineUserId: string,
  now: Date,
): Promise<void> {
  await db
    .prepare(
      `UPDATE line_bindings SET status = 'withdrawn', reviewed_at = ?2
        WHERE line_user_id = ?1 AND status = 'pending'`,
    )
    .bind(lineUserId, now.toISOString())
    .run();
}

/** Never selects the LINE user ID, which stays in the Worker. */
export async function findBindingOfStaff(
  db: D1Database,
  staffId: number,
): Promise<LineBindingSummary | null> {
  return db
    .prepare(
      `SELECT line_display_name AS displayName FROM line_bindings
        WHERE staff_id = ?1 AND status = 'approved'`,
    )
    .bind(staffId)
    .first<LineBindingSummary>();
}
