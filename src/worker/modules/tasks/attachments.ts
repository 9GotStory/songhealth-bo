import { ATTACHMENTS_PER_TASK, type Attachment } from '@shared/schemas/attachments';
import type { StaffIdentity } from '@shared/schemas/staff';
import { ERA_DIFFERENCE, thaiToday } from '@shared/thai-time';
import { driveFor, type Drive } from '../../lib/drive';
import { DriveUnavailable } from '../../lib/drive-unavailable';
import { can } from '../permissions';
import { identifyFile } from './file-signature';
import {
  countAttachments,
  findAttachment,
  findTask,
  forgetAttachment,
  reserveAttachment,
  takeOutAttachment,
  storeAttachment,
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
        await discard(env.DB, drive, id, driveFileId);
      }
    }
    if (isStored) {
      return { attachment: { id, ...values } };
    }
    // The Task was cancelled or deleted meanwhile. If not, the file took longer than it may.
    return { refusal: (await refusalToAttach(env.DB, taskId, staff)) ?? 'DRIVE_UNAVAILABLE' };
  } catch (error) {
    return driveRefusal(error);
  }
}

/** For what a use of Drive threw. Anything but Drive itself is no refusal. */
function driveRefusal(error: unknown): { refusal: 'DRIVE_UNAVAILABLE' } {
  if (error instanceof DriveUnavailable) {
    return { refusal: 'DRIVE_UNAVAILABLE' };
  }
  throw error;
}

/** Takes out a file that did not get all the way. Its row stays until Drive surely has it in the trash. */
async function discard(db: D1Database, drive: Drive, id: number, driveFileId: string) {
  try {
    await takeOutAttachment(db, id);
    if (await drive.trash(driveFileId)) {
      await forgetAttachment(db, id);
    }
  } catch (error) {
    console.error(`Attachment ${id} is left for a later clean-up`, error);
  }
}

/** Opens a file of a Task that this person may see, a cancelled one too. */
export async function openAttachment(
  env: Cloudflare.Env,
  taskId: number,
  id: number,
  staff: StaffIdentity,
): Promise<
  | { attachment: Attachment; content: ReadableStream }
  | { refusal: 'TASK_NOT_FOUND' | 'ATTACHMENT_NOT_FOUND' | 'DRIVE_UNAVAILABLE' }
> {
  if (!(await findTask(env.DB, taskId, draftReader(staff)))) {
    return { refusal: 'TASK_NOT_FOUND' };
  }
  const found = await findAttachment(env.DB, taskId, id);
  if (!found) {
    return { refusal: 'ATTACHMENT_NOT_FOUND' };
  }
  const { driveFileId, ...attachment } = found;
  try {
    const content = await driveFor(env).open(driveFileId);
    return content ? { attachment, content } : { refusal: 'ATTACHMENT_NOT_FOUND' };
  } catch (error) {
    return driveRefusal(error);
  }
}
