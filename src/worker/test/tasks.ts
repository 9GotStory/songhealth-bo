import type { TaskStatus } from '@shared/schemas/tasks';
import { env } from 'cloudflare:workers';

interface NewTask {
  title?: string;
  startDate: string;
  /** The same day when left out. */
  endDate?: string;
  startTime?: string;
  endTime?: string;
  location?: string;
  description?: string;
  status?: TaskStatus;
  isAllStaff?: boolean;
  /** Nobody for an Imported Task. */
  createdBy?: number;
  /** In the order that the task shows them. */
  assignees?: number[];
}

/** Adds one fictional Task directly to D1, for tests that need something in the Schedule. */
export async function addTask({
  title = 'งานทดสอบ',
  startDate,
  endDate = startDate,
  startTime,
  endTime,
  location = '',
  description = '',
  status = 'confirmed',
  isAllStaff = false,
  createdBy,
  assignees = [],
}: NewTask): Promise<number> {
  const row = await env.DB.prepare(
    // An id of a deleted Task has a history already.
    `INSERT INTO tasks (id, title, start_date, end_date, start_time, end_time, location, description,
                        status, is_all_staff, created_by_staff_id)
     VALUES ((SELECT max(id) + 1 FROM (SELECT max(id) AS id FROM tasks
                                       UNION ALL SELECT max(id) FROM deleted_tasks)), ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
     RETURNING id`,
  )
    .bind(
      title,
      startDate,
      endDate,
      startTime ?? null,
      endTime ?? null,
      location,
      description,
      status,
      isAllStaff ? 1 : 0,
      createdBy ?? null,
    )
    .first<{ id: number }>();
  if (!row) {
    throw new Error('Failed to add task');
  }

  // Written last to first, so the order can only come from sort_order.
  for (const [index, staffId] of [...assignees.entries()].reverse()) {
    await env.DB.prepare(
      'INSERT INTO task_assignees (task_id, staff_id, sort_order) VALUES (?1, ?2, ?3)',
    )
      .bind(row.id, staffId, index)
      .run();
  }
  return row.id;
}
