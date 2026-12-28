import {
  BINDING_REQUESTS_PER_HOUR,
  type LineBindingRecord,
  type LineBindingStatus,
  type LineBindingSummary,
} from '@shared/schemas/auth';
import type { LineAccount } from '../../lib/line';
import { recordChange } from '../audit';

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
  status: LineBindingStatus;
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

interface BindingRequestRow {
  staffId: number | null;
  /** As it was typed. */
  staffCode: string;
  account: LineAccount;
  requestId: string;
  requestedAt: Date;
}

const LIMIT_PERIOD_MS = 60 * 60 * 1000;

const limitPeriodStart = (now: Date) => new Date(now.getTime() - LIMIT_PERIOD_MS).toISOString();

/**
 * Returns whether it was added. It is not when the account is bound, already waits, has reached the
 * limit, or sent this very request before.
 */
export async function addBindingRequest(
  db: D1Database,
  { staffId, staffCode, account, requestId, requestedAt }: BindingRequestRow,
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
      BINDING_REQUESTS_PER_HOUR,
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
    .bind(lineUserId, requestId, limitPeriodStart(now), BINDING_REQUESTS_PER_HOUR)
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

/**
 * Every request that waits for an admin, oldest first. Those for the same Staff stand together, where
 * the oldest of them would. Never selects the LINE user ID.
 */
export async function listPendingBindings(db: D1Database): Promise<LineBindingRecord[]> {
  const { results } = await db
    .prepare(
      `SELECT id, staff_id AS staffId, line_display_name AS displayName,
              entered_staff_code AS enteredCode, status, requested_at AS requestedAt,
              reviewed_at AS reviewedAt, reviewed_by_staff_id AS reviewedBy, review_note AS note
         FROM line_bindings
        WHERE status = 'pending'
        ORDER BY min(requested_at) OVER (PARTITION BY coalesce(staff_id, -id)),
                 coalesce(staff_id, -id), requested_at, id
        LIMIT 500`,
    )
    .all<LineBindingRecord>();
  return results;
}

export async function findBindingRecord(
  db: D1Database,
  id: number,
): Promise<LineBindingRecord | null> {
  return db
    .prepare(
      `SELECT id, staff_id AS staffId, line_display_name AS displayName,
              entered_staff_code AS enteredCode, status, requested_at AS requestedAt,
              reviewed_at AS reviewedAt, reviewed_by_staff_id AS reviewedBy, review_note AS note
         FROM line_bindings
        WHERE id = ?1`,
    )
    .bind(id)
    .first<LineBindingRecord>();
}

/** Every request that was for this Staff, newest first. Never selects the LINE user ID. */
export async function listBindingsOfStaff(
  db: D1Database,
  staffId: number,
): Promise<LineBindingRecord[]> {
  const { results } = await db
    .prepare(
      `SELECT id, staff_id AS staffId, line_display_name AS displayName,
              entered_staff_code AS enteredCode, status, requested_at AS requestedAt,
              reviewed_at AS reviewedAt, reviewed_by_staff_id AS reviewedBy, review_note AS note
         FROM line_bindings
        WHERE staff_id = ?1
        ORDER BY requested_at DESC, id DESC
        LIMIT 500`,
    )
    .bind(staffId)
    .all<LineBindingRecord>();
  return results;
}

/** The LINE Binding that a Staff signs in with now. */
export async function findApprovedBinding(
  db: D1Database,
  staffId: number,
): Promise<LineBindingRecord | null> {
  return db
    .prepare(
      `SELECT id, staff_id AS staffId, line_display_name AS displayName,
              entered_staff_code AS enteredCode, status, requested_at AS requestedAt,
              reviewed_at AS reviewedAt, reviewed_by_staff_id AS reviewedBy, review_note AS note
         FROM line_bindings
        WHERE staff_id = ?1 AND status = 'approved'`,
    )
    .bind(staffId)
    .first<LineBindingRecord>();
}

/** A LINE Binding as it was and as an admin leaves it. */
export interface ReviewedBinding {
  before: LineBindingRecord;
  after: LineBindingRecord & { reviewedBy: number };
}

/** What the history keeps. The rest says who and when, which every row of the history does. */
const valuesForHistory = ({ staffId, displayName, enteredCode, status }: LineBindingRecord) => ({
  staffId,
  displayName,
  enteredCode,
  status,
});

const recordReview = (
  db: D1Database,
  action: 'approve' | 'reject' | 'revoke',
  { before, after }: ReviewedBinding,
) =>
  recordChange(db, {
    actorStaffId: after.reviewedBy,
    action: `line_binding.${action}`,
    entityId: before.id,
    before: valuesForHistory(before),
    after: valuesForHistory(after),
    note: after.note,
  });

/**
 * Approves a request, and with `replaced` revokes the LINE Binding that the Staff had. Returns whether
 * it did both. It does neither when the request no longer waits, or the Staff is bound by then to
 * another account than the one that `replaced` names.
 */
export async function saveApproval(
  db: D1Database,
  approved: ReviewedBinding,
  replaced: ReviewedBinding | null,
): Promise<boolean> {
  const { id, staffId, reviewedAt, reviewedBy, note } = approved.after;
  const revocation = replaced
    ? [
        db
          .prepare(
            `UPDATE line_bindings
                SET status = 'revoked', reviewed_at = ?3, reviewed_by_staff_id = ?4, review_note = ?5
              WHERE id = ?1 AND status = 'approved'
                AND EXISTS (SELECT 1 FROM line_bindings WHERE id = ?2 AND status = 'pending')`,
          )
          .bind(replaced.before.id, id, reviewedAt, reviewedBy, replaced.after.note),
        recordReview(db, 'revoke', replaced),
      ]
    : [];
  const results = await db.batch([
    ...revocation,
    db
      .prepare(
        `UPDATE line_bindings
            SET status = 'approved', staff_id = ?2, reviewed_at = ?3, reviewed_by_staff_id = ?4,
                review_note = ?5
          WHERE id = ?1 AND status = 'pending'
            AND NOT EXISTS (SELECT 1 FROM line_bindings WHERE staff_id = ?2 AND status = 'approved')
         RETURNING id`,
      )
      .bind(id, staffId, reviewedAt, reviewedBy, note),
    recordReview(db, 'approve', approved),
  ]);
  return (results.at(-2)?.results.length ?? 0) > 0;
}

/** Rejects a request that waits, or revokes a LINE Binding. Returns whether it was still there to end. */
export async function saveEnd(
  db: D1Database,
  action: 'reject' | 'revoke',
  ended: ReviewedBinding,
): Promise<boolean> {
  const { before, after } = ended;
  const [saved] = await db.batch([
    db
      .prepare(
        `UPDATE line_bindings
            SET status = ?3, reviewed_at = ?4, reviewed_by_staff_id = ?5, review_note = ?6
          WHERE id = ?1 AND status = ?2
         RETURNING id`,
      )
      .bind(before.id, before.status, after.status, after.reviewedAt, after.reviewedBy, after.note),
    recordReview(db, action, ended),
  ]);
  return (saved?.results.length ?? 0) > 0;
}
