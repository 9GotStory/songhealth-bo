import {
  ATTACHMENT_RESTORE_MS,
  ATTACHMENTS_PER_TASK,
  type AttachmentValues,
} from '@shared/schemas/attachments';
import { PUBLIC_TASKS_MAX, type PublicMonths, type PublicTask } from '@shared/schemas/public-api';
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

/** One in the Schedule, with how many files it has. */
export interface ScheduledTaskRecord extends TaskRecord {
  attachmentCount: number;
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
): Promise<ScheduledTaskRecord[]> {
  const { results } = await db
    .prepare(
      `SELECT id, title,
              start_date AS startDate, end_date AS endDate,
              start_time AS startTime, end_time AS endTime,
              location, description, status,
              is_all_staff AS isAllStaff,
              created_by_staff_id AS creatorId,
              (SELECT json_group_array(staff_id ORDER BY sort_order, staff_id)
                 FROM task_assignees WHERE task_id = tasks.id) AS assigneeIds,
              (SELECT count(*) FROM task_attachments
                WHERE task_id = tasks.id AND removed_at IS NULL
                  AND task_attachments.status = 'stored') AS attachmentCount
         FROM tasks
        WHERE end_date >= ?1 || '-01' AND start_date <= ?1 || '-31'
          AND (status <> 'draft' OR created_by_staff_id = ?3 OR ?4 = 1)
        ORDER BY start_date, start_time IS NULL, start_time, id
        LIMIT ?2`,
    )
    .bind(month, TASKS_PER_MONTH + 1, staffId, readsEveryDraft ? 1 : 0)
    .all<RowOf<ScheduledTaskRecord>>();

  return results.map(readRow);
}

/**
 * What the Public View shows of these months, and one Task more than an answer holds, which tells
 * whether there are more. A column is public only when this query names it, so it shares nothing with
 * the queries for Staff.
 */
export async function listPublicTasks(
  db: D1Database,
  { from, to }: PublicMonths,
): Promise<PublicTask[]> {
  const { results } = await db
    .prepare(
      `SELECT public_id AS id, title,
              start_date AS startDate, end_date AS endDate,
              start_time AS startTime, end_time AS endTime,
              nullif(location, '') AS location
         FROM tasks
        WHERE status = 'confirmed'
          AND end_date >= ?1 || '-01' AND start_date <= ?2 || '-31'
        -- A bare id would be the public one, which is random.
        ORDER BY start_date, start_time IS NULL, start_time, tasks.id
        LIMIT ?3`,
    )
    .bind(from, to, PUBLIC_TASKS_MAX + 1)
    .all<PublicTask>();
  return results;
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

/** An Attachment that names whoever attached it. */
export interface AttachmentRecord extends AttachmentValues {
  id: number;
  uploaderId: number;
}

/** One that can be opened, with what must never leave the Worker. */
export interface StoredAttachmentRecord extends AttachmentRecord {
  driveFileId: string;
}

/** A file of a Removed Attachment. */
export interface RemovedAttachmentRecord extends StoredAttachmentRecord {
  /** `null` when that was before the system kept it. */
  removerId: number | null;
  /** Tells this time from any other that the same file was taken out. */
  removedAt: string;
}

/** A file that is gone from the system, and that Drive may still have. */
export interface DiscardedFile {
  id: number;
  driveFileId: string;
  /** Whether Drive had all of it. If not, it may still be on its way. */
  wasStored: boolean;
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

/**
 * Deletes a Task and takes out its files, one on its way too. Returns those files, or `null` when it
 * was not deleted: someone changed the Task after `before` was read, or its files after `files` were.
 */
export async function deleteTask(
  db: D1Database,
  before: VersionedTaskRecord,
  files: AttachmentRecord[],
  actorStaffId: number,
): Promise<DiscardedFile[] | null> {
  const [takenOut, deleted] = await db.batch([
    // The version of the Task does not tell of its files, and the history must name each of them.
    db
      .prepare(
        `UPDATE task_attachments SET removed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
          WHERE task_id = ?1 AND removed_at IS NULL
            AND EXISTS (SELECT 1 FROM tasks WHERE id = ?1 AND updated_at = ?2)
            AND (SELECT json_group_array(id ORDER BY id) FROM task_attachments
                  WHERE task_id = ?1 AND removed_at IS NULL AND status = 'stored') = ?3
         RETURNING id, drive_file_id AS driveFileId, status`,
      )
      .bind(before.id, before.updatedAt, JSON.stringify(files.map(({ id }) => id))),
    // When the files are not those that were read, the write before this one took out none (`changes()`):
    // either one is still in use, or the last one is already gone. Its rows in `task_assignees` go with it.
    db
      .prepare(
        `DELETE FROM tasks
          WHERE id = ?1 AND updated_at = ?2
            AND (?3 = 0 OR changes() > 0)
            AND NOT EXISTS (SELECT 1 FROM task_attachments WHERE task_id = ?1 AND removed_at IS NULL)
         RETURNING id`,
      )
      .bind(before.id, before.updatedAt, files.length),
    recordChange(db, {
      actorStaffId,
      action: 'task.delete',
      entityId: before.id,
      before: deletedTaskSchema.parse({
        ...before,
        fileNames: files.map(({ fileName }) => fileName),
      }),
    }),
  ]);
  if (!deleted?.results.length) {
    return null;
  }
  const rows = (takenOut?.results ?? []) as { id: number; driveFileId: string; status: string }[];
  return rows.map(({ id, driveFileId, status }) => ({
    id,
    driveFileId,
    wasStored: status === 'stored',
  }));
}

/** The files of a Task in the order they were attached. One that is still on its way is not shown. */
export async function listAttachments(db: D1Database, taskId: number): Promise<AttachmentRecord[]> {
  const { results } = await db
    .prepare(
      `SELECT id, file_name AS fileName, mime_type AS mimeType, size_bytes AS sizeBytes,
              uploaded_by_staff_id AS uploaderId
         FROM task_attachments
        WHERE task_id = ?1 AND removed_at IS NULL AND status = 'stored'
        ORDER BY id
        LIMIT ?2`,
    )
    .bind(taskId, ATTACHMENTS_PER_TASK)
    .all<AttachmentRecord>();
  return results;
}

export const findAttachment = (db: D1Database, taskId: number, id: number) =>
  db
    .prepare(
      `SELECT id, file_name AS fileName, mime_type AS mimeType, size_bytes AS sizeBytes,
              drive_file_id AS driveFileId, uploaded_by_staff_id AS uploaderId
         FROM task_attachments
        WHERE id = ?1 AND task_id = ?2 AND removed_at IS NULL AND status = 'stored'`,
    )
    .bind(id, taskId)
    .first<StoredAttachmentRecord>();

/** How many of the places for files are taken. One on its way takes a place for an hour at most. */
export async function countAttachments(db: D1Database, taskId: number): Promise<number> {
  const count = await db
    .prepare(
      `SELECT count(*) AS taken FROM task_attachments
        WHERE task_id = ?1 AND removed_at IS NULL
          AND (status = 'stored' OR created_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 hour'))`,
    )
    .bind(taskId)
    .first<number>('taken');
  return count ?? 0;
}

/**
 * Adds the row of a file that is about to be sent, and returns its id. Returns `null` when the Task has
 * no place left, is cancelled or is gone, which two requests at once can only find out here. It counts
 * places as `countAttachments` does.
 */
export const reserveAttachment = (
  db: D1Database,
  taskId: number,
  { fileName, mimeType, sizeBytes, driveFileId }: AttachmentValues & { driveFileId: string },
  staffId: number,
): Promise<number | null> =>
  db
    .prepare(
      `INSERT INTO task_attachments
         (task_id, drive_file_id, file_name, mime_type, size_bytes, uploaded_by_staff_id)
       SELECT id, ?2, ?3, ?4, ?5, ?6 FROM tasks
        WHERE id = ?1 AND status <> 'cancelled'
          AND (SELECT count(*) FROM task_attachments
                WHERE task_id = ?1 AND removed_at IS NULL
                  AND (status = 'stored'
                       OR created_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 hour'))) < ?7
       RETURNING id`,
    )
    .bind(taskId, driveFileId, fileName, mimeType, sizeBytes, staffId, ATTACHMENTS_PER_TASK)
    .first<number>('id');

/**
 * Shows a file that Drive now has, and records it under its Task. Returns whether it did. It does not
 * when the Task was cancelled or deleted while the file was on its way, or when that took so long that
 * the file has lost its place. The version of the Task stays as it is.
 */
export async function storeAttachment(
  db: D1Database,
  id: number,
  taskId: number,
  after: AttachmentValues,
  actorStaffId: number,
): Promise<boolean> {
  const [stored] = await db.batch([
    db
      .prepare(
        `UPDATE task_attachments SET status = 'stored'
          WHERE id = ?1 AND status = 'uploading' AND removed_at IS NULL
            AND created_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 hour')
            AND EXISTS (SELECT 1 FROM tasks
                         WHERE tasks.id = task_id AND tasks.status <> 'cancelled')
         RETURNING id`,
      )
      .bind(id),
    recordChange(db, { actorStaffId, action: 'attachment.create', entityId: taskId, after }),
  ]);
  return (stored?.results.length ?? 0) > 0;
}

/**
 * Hides a file of a Task at once, and records it under the Task. Returns whether it did. It does not when
 * someone else took it out first, or cancelled the Task. The version of the Task stays as it is. The links
 * to the file go too, or they would open it again once it is restored.
 */
export async function removeAttachment(
  db: D1Database,
  taskId: number,
  { id, fileName, mimeType, sizeBytes }: AttachmentRecord,
  actorStaffId: number,
): Promise<boolean> {
  const [removed] = await db.batch([
    db
      .prepare(
        `UPDATE task_attachments
            SET removed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), removed_by_staff_id = ?2
          WHERE id = ?1 AND removed_at IS NULL
            AND EXISTS (SELECT 1 FROM tasks
                         WHERE tasks.id = task_id AND tasks.status <> 'cancelled')
         RETURNING id`,
      )
      .bind(id, actorStaffId),
    recordChange(db, {
      actorStaffId,
      action: 'attachment.delete',
      entityId: taskId,
      before: { fileName, mimeType, sizeBytes },
    }),
    db
      .prepare(
        `DELETE FROM attachment_links
          WHERE attachment_id IN (SELECT id FROM task_attachments
                                   WHERE id = ?1 AND removed_at IS NOT NULL)`,
      )
      .bind(id),
  ]);
  return (removed?.results.length ?? 0) > 0;
}

/** Files taken out up to this moment are past their 30 days. */
const lastOverdue = (now: Date) => new Date(now.getTime() - ATTACHMENT_RESTORE_MS).toISOString();

/** The most Removed Attachments that a Task shows. Older ones are left out. */
const REMOVED_PER_TASK = 100;

/** The Removed Attachments of a Task, the last one taken out first. */
export async function listRemovedAttachments(
  db: D1Database,
  taskId: number,
  now: Date,
): Promise<Omit<RemovedAttachmentRecord, 'driveFileId'>[]> {
  const { results } = await db
    .prepare(
      `SELECT id, file_name AS fileName, mime_type AS mimeType, size_bytes AS sizeBytes,
              uploaded_by_staff_id AS uploaderId, removed_by_staff_id AS removerId,
              removed_at AS removedAt
         FROM task_attachments
        WHERE task_id = ?1 AND removed_at > ?2 AND status = 'stored'
        ORDER BY removed_at DESC, id DESC
        LIMIT ?3`,
    )
    .bind(taskId, lastOverdue(now), REMOVED_PER_TASK)
    .all<Omit<RemovedAttachmentRecord, 'driveFileId'>>();
  return results;
}

export const findRemovedAttachment = (db: D1Database, taskId: number, id: number, now: Date) =>
  db
    .prepare(
      `SELECT id, file_name AS fileName, mime_type AS mimeType, size_bytes AS sizeBytes,
              drive_file_id AS driveFileId, uploaded_by_staff_id AS uploaderId,
              removed_by_staff_id AS removerId, removed_at AS removedAt
         FROM task_attachments
        WHERE id = ?1 AND task_id = ?2 AND removed_at > ?3 AND status = 'stored'`,
    )
    .bind(id, taskId, lastOverdue(now))
    .first<RemovedAttachmentRecord>();

/**
 * Shows a Removed Attachment in its Task again, and records it there. Returns whether it did. It does not
 * when the file went to the trash since `clearTrashed`, when someone else restored it first, or when
 * the Task has no place left, is cancelled or is gone. It counts places as `countAttachments` does. The
 * version of the Task stays as it is.
 */
export async function restoreAttachment(
  db: D1Database,
  taskId: number,
  { id, removedAt, fileName, mimeType, sizeBytes }: RemovedAttachmentRecord,
  actorStaffId: number,
  now: Date,
): Promise<boolean> {
  const [restored] = await db.batch([
    db
      .prepare(
        `UPDATE task_attachments SET removed_at = NULL, removed_by_staff_id = NULL
          WHERE id = ?1 AND task_id = ?2 AND removed_at = ?3 AND removed_at > ?4
            AND trashed_at IS NULL AND status = 'stored'
            AND EXISTS (SELECT 1 FROM tasks WHERE id = ?2 AND status <> 'cancelled')
            AND (SELECT count(*) FROM task_attachments
                  WHERE task_id = ?2 AND removed_at IS NULL
                    AND (status = 'stored'
                         OR created_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 hour'))) < ?5
         RETURNING id`,
      )
      .bind(id, taskId, removedAt, lastOverdue(now), ATTACHMENTS_PER_TASK),
    recordChange(db, {
      actorStaffId,
      action: 'attachment.restore',
      entityId: taskId,
      after: { fileName, mimeType, sizeBytes },
    }),
  ]);
  return (restored?.results.length ?? 0) > 0;
}

/**
 * When the file was taken out of its Task. `null` while it is in use, and `undefined` when its row is
 * gone.
 */
export async function findRemoval(db: D1Database, id: number): Promise<string | null | undefined> {
  const row = await db
    .prepare('SELECT removed_at AS removedAt FROM task_attachments WHERE id = ?1')
    .bind(id)
    .first<{ removedAt: string | null }>();
  return row?.removedAt;
}

type Removal = Pick<RemovedAttachmentRecord, 'id' | 'removedAt'>;

/** Notes that Drive has the file in its trash. Returns whether it is still taken out as it was then. */
export async function markTrashed(db: D1Database, { id, removedAt }: Removal): Promise<boolean> {
  const { meta } = await db
    .prepare(
      `UPDATE task_attachments SET trashed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        WHERE id = ?1 AND removed_at = ?2`,
    )
    .bind(id, removedAt)
    .run();
  return meta.changes > 0;
}

/**
 * Before Drive is asked for the file back. From then on nobody can tell where it is until Drive has it in
 * the trash again, which `restoreAttachment` then sees.
 */
export async function clearTrashed(db: D1Database, { id, removedAt }: Removal): Promise<void> {
  await db
    .prepare('UPDATE task_attachments SET trashed_at = NULL WHERE id = ?1 AND removed_at = ?2')
    .bind(id, removedAt)
    .run();
}

/** Hides a file that did not get all the way. Its row stays, so that what Drive has is not forgotten. */
export async function hideFailedUpload(db: D1Database, id: number): Promise<void> {
  await db
    .prepare(
      `UPDATE task_attachments
          SET removed_at = coalesce(removed_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        WHERE id = ?1`,
    )
    .bind(id)
    .run();
}

/** For a file that cannot come back: it went with its Task, never got all the way, or is gone from Drive. */
export async function forgetAttachment(db: D1Database, id: number): Promise<void> {
  await db
    .prepare('DELETE FROM task_attachments WHERE id = ?1 AND removed_at IS NOT NULL')
    .bind(id)
    .run();
}

interface AttachmentLinkRow {
  tokenHash: string;
  sessionHash: string;
  attachmentId: number;
  expiresAt: Date;
}

/**
 * Adds a link, and forgets every one that has expired. Returns whether it was added. It is not when the
 * file was taken out meanwhile.
 */
export async function addAttachmentLink(
  db: D1Database,
  { tokenHash, sessionHash, attachmentId, expiresAt }: AttachmentLinkRow,
  now: Date,
): Promise<boolean> {
  const [, added] = await db.batch([
    db.prepare('DELETE FROM attachment_links WHERE expires_at <= ?1').bind(now.toISOString()),
    db
      .prepare(
        `INSERT INTO attachment_links (token_hash, session_token_hash, attachment_id, expires_at)
         SELECT ?1, ?2, id, ?4 FROM task_attachments WHERE id = ?3 AND removed_at IS NULL`,
      )
      .bind(tokenHash, sessionHash, attachmentId, expiresAt.toISOString()),
  ]);
  return (added?.meta.changes ?? 0) > 0;
}

interface FoundAttachmentLink {
  sessionHash: string;
  attachmentId: number;
  taskId: number;
}

/** Returns `null` when there is no such link, it has expired, or its Task is deleted. */
export async function findAttachmentLink(
  db: D1Database,
  tokenHash: string,
  now: Date,
): Promise<FoundAttachmentLink | null> {
  return db
    .prepare(
      `SELECT session_token_hash AS sessionHash, attachment_id AS attachmentId, task_id AS taskId
         FROM attachment_links JOIN task_attachments ON task_attachments.id = attachment_id
        WHERE token_hash = ?1 AND expires_at > ?2 AND task_id IS NOT NULL`,
    )
    .bind(tokenHash, now.toISOString())
    .first<FoundAttachmentLink>();
}
