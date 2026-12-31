import { ATTACHMENTS_PER_TASK, type Attachment } from '@shared/schemas/attachments';
import type { StaffIdentity } from '@shared/schemas/staff';
import { driveFor } from '../../lib/drive';
import { driveRefusal, findToRemove, type DriveRefusal, type RemovalRefusal } from './attachments';
import { settleInDrive } from './drive-trash';
import {
  countAttachments,
  clearTrashed,
  findRemovedAttachment,
  forgetAttachment,
  restoreAttachment,
  type RemovedAttachmentRecord,
} from './repository';

type RestoreRefusal = RemovalRefusal | 'TOO_MANY_ATTACHMENTS';

/**
 * The Removed Attachment, when this person may bring it back to this Task as it is now. Whoever may take
 * a file out may bring it back.
 */
async function findToRestore(
  db: D1Database,
  taskId: number,
  id: number,
  staff: StaffIdentity,
): Promise<{ found: RemovedAttachmentRecord } | { refusal: RestoreRefusal }> {
  const result = await findToRemove(db, taskId, staff, () =>
    findRemovedAttachment(db, taskId, id, new Date()),
  );
  if ('refusal' in result) {
    return result;
  }
  return (await countAttachments(db, taskId)) < ATTACHMENTS_PER_TASK
    ? result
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
      await clearTrashed(env.DB, found);
      if (!(await driveFor(env).untrash(found.driveFileId))) {
        await forgetAttachment(env.DB, id);
        return { refusal: 'ATTACHMENT_NOT_IN_DRIVE' };
      }
      astray = found;
      if (await restoreAttachment(env.DB, taskId, found, staff.id, new Date())) {
        astray = undefined;
        // A move to the trash that was still under way may have won without anyone hearing of it.
        await settleInDrive(env, found, true);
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
      await settleInDrive(env, astray);
    }
  }
}
