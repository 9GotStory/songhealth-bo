import type { StaffIdentity } from '@shared/schemas/staff';
import { TASKS_PER_MONTH, type MonthSchedule, type Task } from '@shared/schemas/tasks';
import { can } from '../permissions';
import { listStaffNames } from '../staff';
import { listTasksOfMonth, type TaskRecord } from './repository';

/** One month of the Schedule, with the drafts that this Staff may see. */
export async function readMonth(
  db: D1Database,
  month: string,
  staff: StaffIdentity,
): Promise<MonthSchedule> {
  const found = await listTasksOfMonth(db, month, {
    staffId: staff.id,
    readsEveryDraft: can(staff, 'readEveryDraft', { type: 'task' }),
  });
  return {
    tasks: await withNames(db, found.slice(0, TASKS_PER_MONTH)),
    isCut: found.length > TASKS_PER_MONTH,
  };
}

async function withNames(db: D1Database, records: TaskRecord[]): Promise<Task[]> {
  const names = await listStaffNames(
    db,
    records.flatMap(({ assigneeIds, creatorId }) =>
      creatorId === null ? assigneeIds : [...assigneeIds, creatorId],
    ),
  );
  // The database lets a Task name only people it holds, and nobody is ever deleted.
  const personOf = (id: number) => ({ id, name: names.get(id) ?? '' });

  return records.map(({ assigneeIds, creatorId, ...task }) => ({
    ...task,
    assignees: assigneeIds.map(personOf),
    creator: creatorId === null ? null : personOf(creatorId),
  }));
}
