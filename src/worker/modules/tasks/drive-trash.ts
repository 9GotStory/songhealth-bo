import { driveFor } from '../../lib/drive';
import { forgetAttachment, type TakenOutFile } from './repository';

/**
 * Asks Drive once to move each file to its trash. Whatever fails keeps its row, which is hidden by now,
 * for a later clean-up. It never throws, and nobody has to wait for it.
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
