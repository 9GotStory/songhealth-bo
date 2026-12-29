import {
  deletedTaskSchema,
  TASKS_PER_MONTH,
  taskValuesSchema,
  type NewTask,
  type StatusAction,
  type Task,
  type TaskValues,
} from '@shared/schemas/tasks';
import { recordChange } from '../audit';

/** A Task that names its people by id, since their names belong to the `staff` Module. */
export interface TaskRecord extends Omit<Task, 'assignees' | 'creator'> {
  assigneeIds: number[];
  creatorId: number | null;
}

/** One as it was at a certain moment, which `updatedAt` tells. */
export interface VersionedTaskRecord extends TaskRecord {
  updatedAt: string;
}

type RowOf<Kept extends TaskRecord> = Omit<Kept, 'isAllStaff' | 'assigneeIds'> & {
  isAllStaff: number;
  assigneeIds: string;
};

const readRow = <Row extends { isAllStaff: number; assigneeIds: string }>(row: Row) => ({
  ...row,
  isAllStaff: row.isAllStaff === 1,
  assigneeIds: JSON.parse(row.assigneeIds) as number[],
});

/** Whose drafts to read: their own, or everyone's. */
export interface DraftReader {
  staffId: number;
  readsEveryDraft: boolean;
}

/**
 * Reads one Task more than a month shows, which tells whether the month holds more. Dates compare as
 * text, so day 31 stands for the end of a shorter month too.
 */
export async function listTasksOfMonth(
  db: D1Database,
  month: string,
  { staffId, readsEveryDraft }: DraftReader,
): Promise<TaskRecord[]> {
  const { results } = await db
    .prepare(
      `SELECT id, title,
              start_date AS startDate, end_date AS endDate,
              start_time AS startTime, end_time AS endTime,
              location, description, status,
              is_all_staff AS isAllStaff,
              created_by_staff_id AS creatorId,
              (SELECT json_group_array(staff_id ORDER BY sort_order, staff_id)
                 FROM task_assignees WHERE task_id = tasks.id) AS assigneeIds
         FROM tasks
        WHERE end_date >= ?1 || '-01' AND start_date <= ?1 || '-31'
          AND (status <> 'draft' OR created_by_staff_id = ?3 OR ?4 = 1)
        ORDER BY start_date, start_time IS NULL, start_time, id
        LIMIT ?2`,
    )
    .bind(month, TASKS_PER_MONTH + 1, staffId, readsEveryDraft ? 1 : 0)
    .all<RowOf<TaskRecord>>();

  return results.map(readRow);
}

/** Returns `null` for a draft that this reader may not see, as for a Task that does not exist. */
export async function findTask(
  db: D1Database,
  id: number,
  { staffId, readsEveryDraft }: DraftReader,
): Promise<VersionedTaskRecord | null> {
  const row = await db
    .prepare(
      `SELECT id, title,
              start_date AS startDate, end_date AS endDate,
              start_time AS startTime, end_time AS endTime,
              location, description, status,
              is_all_staff AS isAllStaff,
              created_by_staff_id AS creatorId,
              (SELECT json_group_array(staff_id ORDER BY sort_order, staff_id)
                 FROM task_assignees WHERE task_id = tasks.id) AS assigneeIds,
              updated_at AS updatedAt
         FROM tasks
        WHERE id = ?1
          AND (status <> 'draft' OR created_by_staff_id = ?2 OR ?3 = 1)`,
    )
    .bind(id, staffId, readsEveryDraft ? 1 : 0)
    .first<RowOf<VersionedTaskRecord>>();

  return row && readRow(row);
}

/** Those used as often as each other come with the last one added first. */
export async function listLocations(db: D1Database): Promise<string[]> {
  const { results } = await db
    .prepare(
      `SELECT location FROM tasks
        WHERE status = 'confirmed' AND location <> ''
        GROUP BY location
        ORDER BY count(*) DESC, max(id) DESC
        LIMIT 200`,
    )
    .all<{ location: string }>();
  return results.map(({ location }) => location);
}

/** Returns the id of the new Task. */
export async function addTask(db: D1Database, task: NewTask, creatorId: number): Promise<number> {
  const [added] = await db.batch<{ id: number }>([
    db
      .prepare(
        // Above every id ever given, because the history of a deleted Task keeps its id.
        `INSERT INTO tasks (id, title, start_date, end_date, start_time, end_time, location,
                            description, status, is_all_staff, created_by_staff_id)
         VALUES ((SELECT max(id) + 1 FROM (SELECT max(id) AS id FROM tasks
                                           UNION ALL SELECT max(id) FROM deleted_tasks)),
                 ?1 ->> 'title', ?1 ->> 'startDate', ?1 ->> 'endDate', ?1 ->> 'startTime',
                 ?1 ->> 'endTime', ?1 ->> 'location', ?1 ->> 'description', ?1 ->> 'status',
                 ?1 ->> 'isAllStaff', ?2)
         RETURNING id`,
      )
      .bind(JSON.stringify(task), creatorId),
    recordChange(db, { actorStaffId: creatorId, action: 'task.create', after: task }),
    // A new row gets the highest id, and nothing else is written in between.
    db
      .prepare(
        `INSERT INTO task_assignees (task_id, staff_id, sort_order)
         SELECT (SELECT max(id) FROM tasks), value, key FROM json_each(?1)`,
      )
      .bind(JSON.stringify(task.assigneeIds)),
  ]);
  const id = added?.results[0]?.id;
  if (id === undefined) {
    throw new Error('The database returned no id for a new task');
  }
  return id;
}

/** What an edit can change, and the history keeps. The schema leaves out the rest. */
export const valuesOf = (task: TaskRecord): TaskValues => taskValuesSchema.parse(task);

/** Returns whether it was saved. It is not when someone changed the Task after `before` was read. */
export async function saveTask(
  db: D1Database,
  before: VersionedTaskRecord,
  after: TaskValues,
  action: 'task.update' | `task.${StatusAction}`,
  actorStaffId: number,
): Promise<boolean> {
  const { id } = before;
  const assigneeIds = JSON.stringify(after.assigneeIds);

  // Each write after the first goes through only when the one just before it did (`changes()`).
  const [saved] = await db.batch([
    db
      .prepare(
        // The time doubles as the version, so it moves on even when the clock has not.
        `UPDATE tasks
            SET title = ?3 ->> 'title',
                start_date = ?3 ->> 'startDate',
                end_date = ?3 ->> 'endDate',
                start_time = ?3 ->> 'startTime',
                end_time = ?3 ->> 'endTime',
                location = ?3 ->> 'location',
                description = ?3 ->> 'description',
                status = ?3 ->> 'status',
                is_all_staff = ?3 ->> 'isAllStaff',
                updated_at = max(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
                                 strftime('%Y-%m-%dT%H:%M:%fZ', updated_at, '+0.001 seconds'))
          WHERE id = ?1 AND updated_at = ?2
         RETURNING id`,
      )
      .bind(id, before.updatedAt, JSON.stringify(after)),
    recordChange(db, {
      actorStaffId,
      action,
      entityId: id,
      before: valuesOf(before),
      after,
    }),
    // Left out when there are none, because it would then change nothing and stop the next write.
    ...(after.assigneeIds.length > 0
      ? [
          db
            .prepare(
              `INSERT INTO task_assignees (task_id, staff_id, sort_order)
               SELECT ?1, value, key FROM json_each(?2) WHERE changes() > 0
               ON CONFLICT (task_id, staff_id) DO UPDATE SET sort_order = excluded.sort_order`,
            )
            .bind(id, assigneeIds),
        ]
      : []),
    db
      .prepare(
        `DELETE FROM task_assignees
          WHERE task_id = ?1 AND staff_id NOT IN (SELECT value FROM json_each(?2)) AND changes() > 0`,
      )
      .bind(id, assigneeIds),
  ]);
  return (saved?.results.length ?? 0) > 0;
}

/** Returns whether it was deleted. It is not when someone changed the Task after `before` was read. */
export async function deleteTask(
  db: D1Database,
  before: VersionedTaskRecord,
  actorStaffId: number,
): Promise<boolean> {
  const [deleted] = await db.batch([
    // Its rows in `task_assignees` go with it.
    db
      .prepare('DELETE FROM tasks WHERE id = ?1 AND updated_at = ?2 RETURNING id')
      .bind(before.id, before.updatedAt),
    recordChange(db, {
      actorStaffId,
      action: 'task.delete',
      entityId: before.id,
      before: deletedTaskSchema.parse(before),
    }),
  ]);
  return (deleted?.results.length ?? 0) > 0;
}
