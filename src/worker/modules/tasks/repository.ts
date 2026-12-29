import { TASKS_PER_MONTH, type NewTask, type Task, type TaskDetails } from '@shared/schemas/tasks';
import { recordChange } from '../audit';

/** A Task that names its people by id, since their names belong to the `staff` Module. */
export type RecordOf<Shown extends Task> = Omit<Shown, 'assignees' | 'creator'> & {
  assigneeIds: number[];
  creatorId: number | null;
};

type RowOf<Shown extends Task> = Omit<RecordOf<Shown>, 'isAllStaff' | 'assigneeIds'> & {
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
): Promise<RecordOf<Task>[]> {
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
    .all<RowOf<Task>>();

  return results.map(readRow);
}

/** Returns `null` for a draft that this reader may not see, as for a Task that does not exist. */
export async function findTask(
  db: D1Database,
  id: number,
  { staffId, readsEveryDraft }: DraftReader,
): Promise<RecordOf<TaskDetails> | null> {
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
    .first<RowOf<TaskDetails>>();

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
        `INSERT INTO tasks (title, start_date, end_date, start_time, end_time, location,
                            description, status, is_all_staff, created_by_staff_id)
         VALUES (?1 ->> 'title', ?1 ->> 'startDate', ?1 ->> 'endDate', ?1 ->> 'startTime',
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
