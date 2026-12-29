import type { StaffIdentity } from '@shared/schemas/staff';
import {
  TASKS_PER_MONTH,
  type MonthSchedule,
  type NewTask,
  type Task,
  type TaskDetails,
} from '@shared/schemas/tasks';
import { can } from '../permissions';
import { areActiveStaff, listStaffNames } from '../staff';
import { addTask, findTask, listTasksOfMonth, type DraftReader, type RecordOf } from './repository';

const draftReader = (staff: StaffIdentity): DraftReader => ({
  staffId: staff.id,
  readsEveryDraft: can(staff, 'readEveryDraft', { type: 'task' }),
});

/** One month of the Schedule, with the drafts that this Staff may see. */
export async function readMonth(
  db: D1Database,
  month: string,
  staff: StaffIdentity,
): Promise<MonthSchedule> {
  const found = await listTasksOfMonth(db, month, draftReader(staff));
  return {
    tasks: await withNames(db, found.slice(0, TASKS_PER_MONTH)),
    isCut: found.length > TASKS_PER_MONTH,
  };
}

/** Returns `null` for a draft of someone else, as for a Task that does not exist. */
export async function readTask(
  db: D1Database,
  id: number,
  staff: StaffIdentity,
): Promise<TaskDetails | null> {
  const found = await findTask(db, id, draftReader(staff));
  return found && ((await withNames<TaskDetails>(db, [found]))[0] ?? null);
}

export async function createTask(
  db: D1Database,
  task: NewTask,
  creatorId: number,
): Promise<{ id: number } | { refusal: 'ASSIGNEE_UNAVAILABLE' }> {
  // Someone who leaves right after this look stays in the Task, as in every older one.
  return (await areActiveStaff(db, task.assigneeIds))
    ? { id: await addTask(db, task, creatorId) }
    : { refusal: 'ASSIGNEE_UNAVAILABLE' };
}

async function withNames<Shown extends Task>(db: D1Database, records: RecordOf<Shown>[]) {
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
