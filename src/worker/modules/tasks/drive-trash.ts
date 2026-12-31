import { driveFor } from '../../lib/drive';
import {
  findRemoval,
  forgetAttachment,
  markTrashed,
  type StoredAttachmentRecord,
  type DiscardedFile,
} from './repository';

/**
 * For files that cannot come back. Asks Drive once to move each one to its trash. Whatever fails keeps its
 * row, which is hidden by now, for a later clean-up. It never throws, and nobody has to wait for it.
 */
export async function moveToTrash(env: Cloudflare.Env, files: DiscardedFile[]): Promise<void> {
  const drive = driveFor(env);
  await Promise.all(
    files.map(async ({ id, driveFileId, wasStored }) => {
      try {
        // Someone deleted a stored file by hand when Drive has none. One on its way may still arrive.
        if ((await drive.trash(driveFileId)) || wasStored) {
          await forgetAttachment(env.DB, id);
        }
      } catch (error) {
        console.error(`Attachment ${id} is left for a later clean-up`, error);
      }
    }),
  );
}

/**
 * Puts a file where its row says: in the trash of Drive once it is taken out of its Task or its row is
 * gone, and out of the trash while the Task has it. Someone may take it out or restore it at any moment,
 * so this looks at the row again after each answer of Drive. Like `moveToTrash`, it leaves what fails for a
 * later clean-up and never throws.
 */
export async function settleInDrive(
  env: Cloudflare.Env,
  { id, driveFileId }: Pick<StoredAttachmentRecord, 'id' | 'driveFileId'>,
  /** Whether a file that the Task has may be in the trash all the same. */
  mayBeInTrash = false,
): Promise<void> {
  const drive = driveFor(env);
  try {
    for (;;) {
      const removedAt = await findRemoval(env.DB, id);
      if (removedAt === undefined) {
        // The Task was deleted. A late answer to a restore may have taken the file out of the trash since.
        await drive.trash(driveFileId);
        return;
      }
      if (removedAt === null) {
        if (!mayBeInTrash) {
          return;
        }
        await drive.untrash(driveFileId);
        mayBeInTrash = false;
        continue;
      }
      mayBeInTrash = true;
      try {
        if (!(await drive.trash(driveFileId))) {
          await forgetAttachment(env.DB, id);
          return;
        }
        if (await markTrashed(env.DB, { id, removedAt })) {
          return;
        }
      } catch (error) {
        // Drive may have done it without saying so, which matters only to a file that is back in use.
        if ((await findRemoval(env.DB, id)) !== null) {
          throw error;
        }
      }
    }
  } catch (error) {
    console.error(`Attachment ${id} is left for a later clean-up`, error);
  }
}
