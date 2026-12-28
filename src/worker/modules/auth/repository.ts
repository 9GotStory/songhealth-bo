export interface NewSession {
  tokenHash: string;
  staffId: number;
  createdAt: Date;
  expiresAt: Date;
}

export async function addSession(db: D1Database, session: NewSession): Promise<void> {
  await db
    .prepare(
      'INSERT INTO sessions (token_hash, staff_id, created_at, expires_at) VALUES (?1, ?2, ?3, ?4)',
    )
    .bind(
      session.tokenHash,
      session.staffId,
      session.createdAt.toISOString(),
      session.expiresAt.toISOString(),
    )
    .run();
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
