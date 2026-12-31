import { ATTACHMENT_RESTORE_MS, type RemovedAttachment } from '@shared/schemas/attachments';
import { PUBLIC_TASKS_MAX, type PublicMonths, type PublicTasks } from '@shared/schemas/public-api';
import type { StaffIdentity } from '@shared/schemas/staff';
import {
  problemsOfDays,
  STATUS_AFTER,
  TASKS_PER_MONTH,
  type DayProblems,
  type MonthSchedule,
  type NewTask,
  type StatusAction,
  type TaskAction,
  type TaskDeletion,
  type TaskDetails,
  type TaskEdit,
  type TaskStatus,
  type TaskStatusChange,
  type TaskValues,
} from '@shared/schemas/tasks';
import { thaiToday } from '@shared/thai-time';
import { waitUntil } from 'cloudflare:workers';
import { can } from '../permissions';
import { areActiveStaff, listStaffNames } from '../staff';
import { moveToTrash } from './drive-trash';
import {
  addTask,
  deleteTask,
  findTask,
  listAttachments,
  listPublicTasks,
  listRemovedAttachments,
  listTasksOfMonth,
  saveTask,
  valuesOf,
  type DraftReader,
  type TaskRecord,
  type VersionedTaskRecord,
} from './repository';

export const draftReader = (staff: StaffIdentity): DraftReader => ({
  staffId: staff.id,
  readsEveryDraft: can(staff, 'readEveryDraft', { type: 'schedule' }),
});

/** The only way on from each status. Nothing leads back to a draft. */
const ACTION_FROM = {
  draft: 'confirm',
  confirmed: 'cancel',
  cancelled: 'restore',
} as const satisfies Record<TaskStatus, StatusAction>;

const statusAfter = (status: TaskStatus) => STATUS_AFTER[ACTION_FROM[status]];

function actionsFor(staff: StaffIdentity, { status, creatorId }: TaskRecord): TaskAction[] {
  const task = { type: 'task', creatorId, status } as const;
  return [
    ...(can(staff, 'edit', task) && status !== 'cancelled' ? (['edit'] as const) : []),
    ...(can(staff, 'changeStatus', task) ? [ACTION_FROM[status]] : []),
    ...(can(staff, 'delete', task) ? (['delete'] as const) : []),
    ...(can(staff, 'attach', task) && status !== 'cancelled' ? (['attach'] as const) : []),
  ];
}

/** The Public View of these months. */
export async function readPublicTasks(db: D1Database, months: PublicMonths): Promise<PublicTasks> {
  const found = await listPublicTasks(db, months);
  return { tasks: found.slice(0, PUBLIC_TASKS_MAX), isCut: found.length > PUBLIC_TASKS_MAX };
}

/** One month of the Schedule, with the drafts that this Staff may see. */
export async function readMonth(
  db: D1Database,
  month: string,
  staff: StaffIdentity,
): Promise<MonthSchedule> {
  const found = await listTasksOfMonth(db, month, draftReader(staff));
  const shown = found.slice(0, TASKS_PER_MONTH);
  const personOf = await peopleIn(db, shown);
  const nameOf = (id: number) => ({ id, name: personOf(id).name });
  return {
    tasks: shown.map(({ assigneeIds, creatorId, ...task }) => ({
      ...task,
      assignees: assigneeIds.map(nameOf),
      creator: creatorId === null ? null : nameOf(creatorId),
    })),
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
  if (!found) {
    return null;
  }
  const { assigneeIds, creatorId, ...task } = found;
  const [personOf, attachments, removedAttachments] = await Promise.all([
    peopleIn(db, [found]),
    listAttachments(db, id),
    listRestorable(db, found, staff),
  ]);
  return {
    ...task,
    assignees: assigneeIds.map(personOf),
    creator: creatorId === null ? null : { id: creatorId, name: personOf(creatorId).name },
    attachments: attachments.map(({ uploaderId, ...attachment }) => ({
      ...attachment,
      isRemovable:
        task.status !== 'cancelled' &&
        can(staff, 'remove', { type: 'attachment', uploaderId, creatorId }),
    })),
    removedAttachments,
    actions: actionsFor(staff, found),
  };
}

/** The Removed Attachments that this person may bring back. None while the Task is cancelled. */
async function listRestorable(
  db: D1Database,
  { id: taskId, creatorId, status }: TaskRecord,
  staff: StaffIdentity,
): Promise<RemovedAttachment[]> {
  if (status === 'cancelled') {
    return [];
  }
  const removed = (await listRemovedAttachments(db, taskId, new Date())).filter(({ uploaderId }) =>
    can(staff, 'remove', { type: 'attachment', uploaderId, creatorId }),
  );
  const names = await listStaffNames(
    db,
    removed.flatMap(({ removerId }) => removerId ?? []),
  );
  return removed.map(({ id, fileName, mimeType, sizeBytes, removerId, removedAt }) => ({
    id,
    fileName,
    mimeType,
    sizeBytes,
    removedAt,
    removedBy: (removerId !== null && names.get(removerId)?.name) || null,
    restorableUntil: new Date(Date.parse(removedAt) + ATTACHMENT_RESTORE_MS).toISOString(),
  }));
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

type ChangeRefusal =
  | 'TASK_NOT_FOUND'
  | 'FORBIDDEN'
  | 'CHANGED_MEANWHILE'
  | 'TASK_CANCELLED'
  | 'STATUS_CHANGE_NOT_ALLOWED'
  | 'ASSIGNEE_UNAVAILABLE';

type Refused = { refusal: ChangeRefusal };

/** Replaces the fields of a Task, and confirms a draft when asked to, all as one change in the history. */
export async function editTask(
  db: D1Database,
  id: number,
  { updatedAt, ...values }: TaskEdit,
  staff: StaffIdentity,
): Promise<{ task: TaskDetails } | Refused | { problems: DayProblems }> {
  const found = await findToChange(db, id, updatedAt, staff, 'edit');
  if ('refusal' in found) {
    return found;
  }
  const { before } = found;
  if (before.status === 'cancelled') {
    return { refusal: 'TASK_CANCELLED' };
  }
  if (values.status !== before.status && values.status !== statusAfter(before.status)) {
    return { refusal: 'STATUS_CHANGE_NOT_ALLOWED' };
  }
  const problems = problemsOfDays(values, thaiToday(), before);
  if (Object.keys(problems).length > 0) {
    return { problems };
  }
  // Whoever is in the Task already may have left since. Someone new must work here, as for a new Task.
  const added = values.assigneeIds.filter((staffId) => !before.assigneeIds.includes(staffId));
  if (!(await areActiveStaff(db, added))) {
    return { refusal: 'ASSIGNEE_UNAVAILABLE' };
  }
  return save(db, before, values, staff);
}

/** Confirms, cancels or restores a Task, whatever its days and people are by now. */
export async function changeTaskStatus(
  db: D1Database,
  id: number,
  { status, updatedAt }: TaskStatusChange,
  staff: StaffIdentity,
): Promise<{ task: TaskDetails } | Refused> {
  const found = await findToChange(db, id, updatedAt, staff, 'changeStatus');
  if ('refusal' in found) {
    return found;
  }
  const { before } = found;
  return status === statusAfter(before.status)
    ? save(db, before, { ...valuesOf(before), status }, staff)
    : { refusal: 'STATUS_CHANGE_NOT_ALLOWED' };
}

/** Deletes a Task for good. The history keeps a copy, and its files go to the trash of Drive. */
export async function removeTask(
  env: Cloudflare.Env,
  id: number,
  { updatedAt, fileCount }: TaskDeletion,
  staff: StaffIdentity,
): Promise<{ isDeleted: true } | Refused> {
  const found = await findToChange(env.DB, id, updatedAt, staff, 'delete');
  if ('refusal' in found) {
    return found;
  }
  const files = await listAttachments(env.DB, id);
  const takenOut =
    files.length === fileCount && (await deleteTask(env.DB, found.before, files, staff.id));
  if (!takenOut) {
    return { refusal: 'CHANGED_MEANWHILE' };
  }
  waitUntil(moveToTrash(env, takenOut));
  return { isDeleted: true };
}

/**
 * Finds the Task as this person saw it. A draft that they may not see does not exist, whatever they ask,
 * and every other reason to refuse comes after that one.
 */
async function findToChange(
  db: D1Database,
  id: number,
  updatedAt: string,
  staff: StaffIdentity,
  action: 'edit' | 'changeStatus' | 'delete',
): Promise<{ before: VersionedTaskRecord } | Refused> {
  const before = await findTask(db, id, draftReader(staff));
  if (!before) {
    return { refusal: 'TASK_NOT_FOUND' };
  }
  const { creatorId, status } = before;
  if (!can(staff, action, { type: 'task', creatorId, status })) {
    return { refusal: 'FORBIDDEN' };
  }
  return before.updatedAt === updatedAt ? { before } : { refusal: 'CHANGED_MEANWHILE' };
}

/** Writes nothing when nothing is different. The caller has checked the change of status. */
async function save(
  db: D1Database,
  before: VersionedTaskRecord,
  after: TaskValues,
  staff: StaffIdentity,
): Promise<{ task: TaskDetails } | Refused> {
  const current = valuesOf(before);
  const keys = Object.keys(after) as (keyof TaskValues)[];
  if (keys.some((key) => JSON.stringify(after[key]) !== JSON.stringify(current[key]))) {
    const action =
      after.status === before.status
        ? 'task.update'
        : (`task.${ACTION_FROM[before.status]}` as const);
    if (!(await saveTask(db, before, after, action, staff.id))) {
      return { refusal: 'CHANGED_MEANWHILE' };
    }
  }
  const task = await readTask(db, before.id, staff);
  return task ? { task } : { refusal: 'TASK_NOT_FOUND' };
}

/** Gives everyone these Tasks name, by id. */
async function peopleIn(db: D1Database, tasks: TaskRecord[]) {
  const people = await listStaffNames(
    db,
    tasks.flatMap(({ assigneeIds, creatorId }) =>
      creatorId === null ? assigneeIds : [...assigneeIds, creatorId],
    ),
  );
  // The database lets a Task name only people it holds, and nobody is ever deleted.
  return (id: number) => ({ id, ...(people.get(id) ?? { name: '', isActive: false }) });
}
