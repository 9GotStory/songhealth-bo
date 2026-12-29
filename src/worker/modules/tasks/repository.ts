import { TASKS_PER_MONTH, type Task } from '@shared/schemas/tasks';

/** A Task that names its people by id, since their names belong to the `staff` Module. */
export type TaskRecord = Omit<Task, 'assignees' | 'creator'> & {
  assigneeIds: number[];
  creatorId: number | null;
};

type TaskRow = Omit<TaskRecord, 'isAllStaff' | 'assigneeIds'> & {
  isAllStaff: number;
  assigneeIds: string;
};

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
    .all<TaskRow>();

  return results.map((row) => ({
    ...row,
    isAllStaff: row.isAllStaff === 1,
    assigneeIds: JSON.parse(row.assigneeIds) as number[],
  }));
}
