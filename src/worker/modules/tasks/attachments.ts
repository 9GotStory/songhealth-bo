import {
  ATTACHMENTS_PER_TASK,
  type Attachment,
  type AttachmentValues,
} from '@shared/schemas/attachments';
import type { StaffIdentity } from '@shared/schemas/staff';
import { ERA_DIFFERENCE, thaiToday } from '@shared/thai-time';
import { waitUntil } from 'cloudflare:workers';
import { driveFor } from '../../lib/drive';
import { DriveUnavailable } from '../../lib/drive-unavailable';
import { can } from '../permissions';
import { moveToTrash, settleInDrive } from './drive-trash';
import { identifyFile } from './file-signature';
import {
  countAttachments,
  findAttachment,
  findTask,
  removeAttachment,
  reserveAttachment,
  storeAttachment,
  hideFailedUpload,
  type StoredAttachmentRecord,
} from './repository';
import { draftReader } from './service';

const DRIVE_FOLDER = 'ไฟล์แนบงาน';

export interface NewFile {
  fileName: string;
  /** As the request declared it. A file of any other size is not kept. */
  sizeBytes: number;
  content: ReadableStream<Uint8Array>;
}

type AttachRefusal =
  | 'TASK_NOT_FOUND'
  | 'FORBIDDEN'
  | 'TASK_CANCELLED'
  | 'TOO_MANY_ATTACHMENTS'
  | 'FILE_TYPE_NOT_ACCEPTED'
  | 'DRIVE_UNAVAILABLE';

/** Why this person cannot attach a file to this Task as it is now. `undefined` when they can. */
async function refusalToAttach(
  db: D1Database,
  taskId: number,
  staff: StaffIdentity,
): Promise<AttachRefusal | undefined> {
  const task = await findTask(db, taskId, draftReader(staff));
  if (!task) {
    return 'TASK_NOT_FOUND';
  }
  const { creatorId, status } = task;
  if (!can(staff, 'attach', { type: 'task', creatorId, status })) {
    return 'FORBIDDEN';
  }
  if (status === 'cancelled') {
    return 'TASK_CANCELLED';
  }
  return (await countAttachments(db, taskId)) < ATTACHMENTS_PER_TASK
    ? undefined
    : 'TOO_MANY_ATTACHMENTS';
}

/**
 * Passes a file on to Drive and adds it to the Task. The row comes first, so a file that Drive holds
 * is always known here, even when this stops halfway.
 */
export async function attachFile(
  env: Cloudflare.Env,
  taskId: number,
  { fileName, sizeBytes, content }: NewFile,
  staff: StaffIdentity,
): Promise<{ attachment: Attachment } | { refusal: AttachRefusal }> {
  const refusal = await refusalToAttach(env.DB, taskId, staff);
  if (refusal) {
    return { refusal };
  }
  const { mimeType, whole } = await identifyFile(fileName, content);
  if (!mimeType) {
    return { refusal: 'FILE_TYPE_NOT_ACCEPTED' };
  }

  const drive = driveFor(env);
  const values = { fileName, mimeType, sizeBytes };
  try {
    const driveFileId = await drive.newFileId();
    const id = await reserveAttachment(env.DB, taskId, { ...values, driveFileId }, staff.id);
    if (id === null) {
      // The Task has changed since the look at it.
      return { refusal: (await refusalToAttach(env.DB, taskId, staff)) ?? 'TOO_MANY_ATTACHMENTS' };
    }
    let isStored = false;
    try {
      await drive.upload({
        id: driveFileId,
        name: `${taskId} ${fileName}`,
        folders: [DRIVE_FOLDER, String(Number(thaiToday().slice(0, 4)) + ERA_DIFFERENCE)],
        mimeType,
        sizeBytes,
        content: whole,
      });
      isStored = await storeAttachment(env.DB, id, taskId, values, staff.id);
    } finally {
      if (!isStored) {
        await discard(env, id, driveFileId);
      }
    }
    if (isStored) {
      // Whoever may attach a file may take the same one out again.
      return { attachment: { id, ...values, isRemovable: true } };
    }
    // The Task was cancelled or deleted meanwhile. If not, the file took longer than it may.
    return { refusal: (await refusalToAttach(env.DB, taskId, staff)) ?? 'DRIVE_UNAVAILABLE' };
  } catch (error) {
    return driveRefusal(error);
  }
}

/** For what a use of Drive threw. Anything but Drive itself is no refusal. */
export function driveRefusal(error: unknown): { refusal: 'DRIVE_UNAVAILABLE' } {
  if (error instanceof DriveUnavailable) {
    return { refusal: 'DRIVE_UNAVAILABLE' };
  }
  throw error;
}

/** Takes out a file that did not get all the way. Its row stays until Drive surely has it in the trash. */
async function discard(env: Cloudflare.Env, id: number, driveFileId: string) {
  try {
    await hideFailedUpload(env.DB, id);
    await moveToTrash(env, [{ id, driveFileId, wasStored: false }]);
  } catch (error) {
    console.error(`Attachment ${id} is left for a later clean-up`, error);
  }
}

export interface OpenedAttachment {
  attachment: AttachmentValues;
  content: ReadableStream;
}

export type FindRefusal = 'TASK_NOT_FOUND' | 'ATTACHMENT_NOT_FOUND';
export type DriveRefusal = 'ATTACHMENT_NOT_IN_DRIVE' | 'DRIVE_UNAVAILABLE';

/** Opens a file of a Task that this person may see, a cancelled one too. */
export async function openAttachment(
  env: Cloudflare.Env,
  taskId: number,
  id: number,
  staff: StaffIdentity,
): Promise<OpenedAttachment | { refusal: FindRefusal | DriveRefusal }> {
  const result = await findToOpen(env.DB, taskId, id, staff);
  return 'refusal' in result ? result : openInDrive(env, result.found);
}

/** The file, when this person may open it. */
export async function findToOpen(
  db: D1Database,
  taskId: number,
  id: number,
  staff: StaffIdentity,
): Promise<{ found: StoredAttachmentRecord } | { refusal: FindRefusal }> {
  if (!(await findTask(db, taskId, draftReader(staff)))) {
    return { refusal: 'TASK_NOT_FOUND' };
  }
  const found = await findAttachment(db, taskId, id);
  return found ? { found } : { refusal: 'ATTACHMENT_NOT_FOUND' };
}

export async function openInDrive(
  env: Cloudflare.Env,
  found: StoredAttachmentRecord,
): Promise<OpenedAttachment | { refusal: DriveRefusal }> {
  try {
    const content = await driveFor(env).open(found.driveFileId);
    return content ? { attachment: found, content } : { refusal: 'ATTACHMENT_NOT_IN_DRIVE' };
  } catch (error) {
    return driveRefusal(error);
  }
}

export type RemovalRefusal =
  'TASK_NOT_FOUND' | 'ATTACHMENT_NOT_FOUND' | 'FORBIDDEN' | 'TASK_CANCELLED';

/** What `find` gets, when this person may take that file out of this Task as it is now. */
export async function findToRemove<Found extends StoredAttachmentRecord>(
  db: D1Database,
  taskId: number,
  staff: StaffIdentity,
  find: () => Promise<Found | null>,
): Promise<{ found: Found } | { refusal: RemovalRefusal }> {
  const task = await findTask(db, taskId, draftReader(staff));
  if (!task) {
    return { refusal: 'TASK_NOT_FOUND' };
  }
  const found = await find();
  if (!found) {
    return { refusal: 'ATTACHMENT_NOT_FOUND' };
  }
  const { uploaderId } = found;
  if (!can(staff, 'remove', { type: 'attachment', uploaderId, creatorId: task.creatorId })) {
    return { refusal: 'FORBIDDEN' };
  }
  return task.status === 'cancelled' ? { refusal: 'TASK_CANCELLED' } : { found };
}

/** Takes a file out of a Task at once, whether or not Drive can be reached to move it to the trash. */
export async function takeOutFile(
  env: Cloudflare.Env,
  taskId: number,
  id: number,
  staff: StaffIdentity,
): Promise<{ isRemoved: true } | { refusal: RemovalRefusal }> {
  const look = () => findToRemove(env.DB, taskId, staff, () => findAttachment(env.DB, taskId, id));
  const result = await look();
  if ('refusal' in result) {
    return result;
  }
  const { found } = result;
  if (!(await removeAttachment(env.DB, taskId, found, staff.id))) {
    // The file or its Task has changed since the look at it.
    const now = await look();
    return 'refusal' in now ? now : { refusal: 'ATTACHMENT_NOT_FOUND' };
  }
  waitUntil(settleInDrive(env, found));
  return { isRemoved: true };
}
