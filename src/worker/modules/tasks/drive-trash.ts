import { driveFor } from '../../lib/drive';
import {
  findRemoval,
  forgetAttachment,
  markTrashed,
  type StoredAttachmentRecord,
  type TakenOutFile,
} from './repository';

/**
 * For files that cannot come back. Asks Drive once to move each one to its trash. Whatever fails keeps its
 * row, which is hidden by now, for a later clean-up. It never throws, and nobody has to wait for it.
 */
export async function moveToTrash(env: Cloudflare.Env, files: TakenOutFile[]): Promise<void> {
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
 * Moves the file of a Removed Attachment to the trash of Drive. Someone may restore it at any moment, so
 * this looks at the row again after each answer of Drive, until the file is where the row says: in the
 * trash, or out of it when the file is back in its Task. Like `moveToTrash`, it leaves what fails for a
 * later clean-up and never throws.
 */
export async function trashRemoved(
  env: Cloudflare.Env,
  { id, driveFileId }: Pick<StoredAttachmentRecord, 'id' | 'driveFileId'>,
): Promise<void> {
  const drive = driveFor(env);
  let mayBeInTrash = false;
  try {
    for (;;) {
      const removedAt = await findRemoval(env.DB, id);
      if (removedAt === undefined) {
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
