/** One change that a Staff made. */
export interface Change {
  actorStaffId: number;
  /** The kind of item and what happened to it, as in `department.update`. */
  action: string;
  entityType: 'staff' | 'role_grant' | 'department' | 'employment_type';
  /** Leave it out for an item that the write just before this one adds. */
  entityId?: number;
  /** The item's values. Never a token, a session hash or any other secret. */
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
}

/**
 * The write that records a change. Put it directly after the change itself in the same `db.batch`, so
 * both are saved or neither is. It records nothing when the write before it changed no row, which is
 * how a write whose condition did not hold leaves no history.
 */
export function recordChange(db: D1Database, change: Change): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO audit_log
         (actor_kind, actor_staff_id, action, entity_type, entity_id, before_json, after_json)
       SELECT 'staff', ?1, ?2, ?3, coalesce(?4, CAST(last_insert_rowid() AS TEXT)), ?5, ?6
        WHERE changes() > 0`,
    )
    .bind(
      change.actorStaffId,
      change.action,
      change.entityType,
      // As text: D1 sends a JavaScript number as a decimal, which would be stored as `5.0`.
      change.entityId?.toString() ?? null,
      change.before ? JSON.stringify(change.before) : null,
      change.after ? JSON.stringify(change.after) : null,
    );
}
