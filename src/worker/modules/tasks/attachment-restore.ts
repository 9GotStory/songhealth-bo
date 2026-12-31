import { ATTACHMENTS_PER_TASK, type Attachment } from '@shared/schemas/attachments';
import type { StaffIdentity } from '@shared/schemas/staff';
import { driveFor } from '../../lib/drive';
import { can } from '../permissions';
import { driveRefusal, type DriveRefusal, type FindRefusal } from './attachments';
import { trashRemoved } from './drive-trash';
import {
  countAttachments,
  expectOutOfTrash,
  findRemovedAttachment,
  findTask,
  forgetAttachment,
  restoreAttachment,
  type RemovedAttachmentRecord,
} from './repository';
import { draftReader } from './service';

type RestoreRefusal = FindRefusal | 'FORBIDDEN' | 'TASK_CANCELLED' | 'TOO_MANY_ATTACHMENTS';

/** The Removed Attachment, when this person may bring it back to this Task as it is now. */
async function findToRestore(
  db: D1Database,
  taskId: number,
  id: number,
  staff: StaffIdentity,
): Promise<{ found: RemovedAttachmentRecord } | { refusal: RestoreRefusal }> {
  const task = await findTask(db, taskId, draftReader(staff));
  if (!task) {
    return { refusal: 'TASK_NOT_FOUND' };
  }
  const found = await findRemovedAttachment(db, taskId, id, new Date());
  if (!found) {
    return { refusal: 'ATTACHMENT_NOT_FOUND' };
  }
  const { uploaderId } = found;
  // Whoever may take a file out may bring it back.
  if (!can(staff, 'remove', { type: 'attachment', uploaderId, creatorId: task.creatorId })) {
    return { refusal: 'FORBIDDEN' };
  }
  if (task.status === 'cancelled') {
    return { refusal: 'TASK_CANCELLED' };
  }
  return (await countAttachments(db, taskId)) < ATTACHMENTS_PER_TASK
    ? { found }
    : { refusal: 'TOO_MANY_ATTACHMENTS' };
}

/** Brings a file back to its Task, which shows it only once Drive has it out of the trash. */
export async function restoreFile(
  env: Cloudflare.Env,
  taskId: number,
  id: number,
  staff: StaffIdentity,
): Promise<{ attachment: Attachment } | { refusal: RestoreRefusal | DriveRefusal }> {
  let result = await findToRestore(env.DB, taskId, id, staff);
  /** Out of the trash, and not in the Task either. */
  let astray: RemovedAttachmentRecord | undefined;
  try {
    while ('found' in result) {
      const { found } = result;
      await expectOutOfTrash(env.DB, found);
      if (!(await driveFor(env).untrash(found.driveFileId))) {
        await forgetAttachment(env.DB, id);
        return { refusal: 'ATTACHMENT_NOT_IN_DRIVE' };
      }
      astray = found;
      if (await restoreAttachment(env.DB, taskId, found, staff.id, new Date())) {
        astray = undefined;
        const { fileName, mimeType, sizeBytes } = found;
        return { attachment: { id, fileName, mimeType, sizeBytes, isRemovable: true } };
      }
      // Something has changed since the look at it. When that is only that the file went to the trash
      // after all, it is asked for once more.
      result = await findToRestore(env.DB, taskId, id, staff);
    }
    return result;
  } catch (error) {
    return driveRefusal(error);
  } finally {
    if (astray) {
      await trashRemoved(env, astray);
    }
  }
}
