import {
  changeSchema,
  type Change,
  type ChangeList,
  type ChangePageQuery,
  type ChangeQuery,
} from '@shared/schemas/audit';

/** The kind of item is the first half of the action, except that a file belongs to the history of its Task. */
function entityTypeOf(action: Change['action']) {
  const [kind] = action.split('.');
  return kind === 'attachment' ? 'task' : kind;
}

/** One change that a Staff is making. Each action takes the values that reading it back expects. */
type NewChange = NewChangeOf<Change>;

type NewChangeOf<Kind extends Change> = Kind extends Change
  ? {
      actorStaffId: number;
      /** The kind of item and what happened to it, as in `department.update`. */
      action: Kind['action'];
      /** Leave it out for an item that the write just before this one adds. */
      entityId?: number;
      /** The item's values. Never a token, a session hash or any other secret. */
      before?: NonNullable<Kind['before']>;
      after?: NonNullable<Kind['after']>;
      /** Why, when the Staff gave a reason. */
      note?: string;
    }
  : never;

/**
 * The write that records a change. Put it directly after the change itself in the same `db.batch`, so
 * both are saved or neither is. It records nothing when the write before it changed no row, which is
 * how a write whose condition did not hold leaves no history.
 */
export function recordChange(db: D1Database, change: NewChange): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO audit_log
         (actor_kind, actor_staff_id, action, entity_type, entity_id, before_json, after_json, note)
       SELECT 'staff', ?1, ?2, ?3, coalesce(?4, CAST(last_insert_rowid() AS TEXT)), ?5, ?6, ?7
        WHERE changes() > 0`,
    )
    .bind(
      change.actorStaffId,
      change.action,
      entityTypeOf(change.action),
      // As text: D1 sends a JavaScript number as a decimal, which would be stored as `5.0`.
      change.entityId?.toString() ?? null,
      change.before ? JSON.stringify(change.before) : null,
      change.after ? JSON.stringify(change.after) : null,
      change.note ?? '',
    );
}

interface ChangeRow {
  id: number;
  occurred_at: string;
  actor_kind: string;
  actor_staff_id: number | null;
  action: string;
  entity_type: string;
  entity_id: string;
  before_json: string | null;
  after_json: string | null;
  note: string;
}

const readValues = (json: string | null): unknown => json && JSON.parse(json);

/** Leaves out every value that the schema does not name. */
const toChange = (row: ChangeRow): Change =>
  changeSchema.parse({
    id: row.id,
    occurredAt: row.occurred_at,
    actor: { kind: row.actor_kind, staffId: row.actor_staff_id },
    action: row.action,
    entityType: row.entity_type,
    entityId: Number(row.entity_id),
    before: readValues(row.before_json),
    after: readValues(row.after_json),
    note: row.note,
  });

const PAGE_SIZE = 50;

// One statement for each set of filters, so that each finds its place in an index. With both filters
// that is the person's, and the kind of item is checked row by row. The System Owner is no Staff, so their
// rows are checked one by one among those that name none.
function selectChanges(
  db: D1Database,
  { type, actor, before = Number.MAX_SAFE_INTEGER }: ChangeQuery,
  limit: number,
): D1PreparedStatement {
  const actorStaffId = actor === 'owner' ? null : actor;
  // The files are in the history of their Tasks, where only the action tells them apart, so it is
  // checked row by row too.
  const [entityType, actions] = type === 'attachment' ? ['task', 'attachment.*'] : [type, '*'];
  if (type !== undefined && actor !== undefined) {
    return db
      .prepare(
        `SELECT * FROM audit_log
          WHERE id < ?1 AND actor_staff_id IS ?3 AND (?3 IS NOT NULL OR actor_kind = 'owner')
            AND entity_type = ?4 AND action GLOB ?5
          ORDER BY id DESC LIMIT ?2`,
      )
      .bind(before, limit, actorStaffId, entityType, actions);
  }
  if (actor !== undefined) {
    return db
      .prepare(
        `SELECT * FROM audit_log
          WHERE id < ?1 AND actor_staff_id IS ?3 AND (?3 IS NOT NULL OR actor_kind = 'owner')
          ORDER BY id DESC LIMIT ?2`,
      )
      .bind(before, limit, actorStaffId);
  }
  if (type !== undefined) {
    return db
      .prepare(
        `SELECT * FROM audit_log
          WHERE id < ?1 AND entity_type = ?3 AND action GLOB ?4
          ORDER BY id DESC LIMIT ?2`,
      )
      .bind(before, limit, entityType, actions);
  }
  return db
    .prepare(`SELECT * FROM audit_log WHERE id < ?1 ORDER BY id DESC LIMIT ?2`)
    .bind(before, limit);
}

/** Reads one page. The statement asks for `PAGE_SIZE + 1` rows, which tells whether there is another. */
async function readPage(statement: D1PreparedStatement): Promise<ChangeList> {
  const { results } = await statement.all<ChangeRow>();
  const changes = results.slice(0, PAGE_SIZE).map(toChange);
  return {
    changes,
    nextBefore: results.length > PAGE_SIZE ? (changes.at(-1)?.id ?? null) : null,
  };
}

export const listChanges = (db: D1Database, query: ChangeQuery): Promise<ChangeList> =>
  readPage(selectChanges(db, query, PAGE_SIZE + 1));

/** What happened to one Task, which may be gone. */
export const listChangesOfTask = (
  db: D1Database,
  taskId: number,
  { before = Number.MAX_SAFE_INTEGER }: ChangePageQuery,
): Promise<ChangeList> =>
  readPage(
    db
      .prepare(
        `SELECT * FROM audit_log
          WHERE id < ?1 AND entity_type = 'task' AND entity_id = ?3
          ORDER BY id DESC LIMIT ?2`,
      )
      // As text, for the reason that `recordChange` gives.
      .bind(before, PAGE_SIZE + 1, String(taskId)),
  );
