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
}

/** The LINE Binding that decides for a LINE account: the approved one, or else its latest request. */
export async function findLineBinding(
  db: D1Database,
  lineUserId: string,
): Promise<LineBinding | null> {
  return db
    .prepare(
      `SELECT staff_id AS staffId, status FROM line_bindings
        WHERE line_user_id = ?1
        ORDER BY status = 'approved' DESC, requested_at DESC, id DESC
        LIMIT 1`,
    )
    .bind(lineUserId)
    .first<LineBinding>();
}
