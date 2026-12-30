import {
  ATTACHMENTS_PER_TASK,
  fileTypeOfName,
  type Attachment,
  type AttachmentMimeType,
} from '@shared/schemas/attachments';
import type { StaffIdentity } from '@shared/schemas/staff';
import { thaiToday } from '@shared/thai-time';
import { driveFor, type Drive } from '../../lib/drive';
import { DriveUnavailable } from '../../lib/drive-unavailable';
import { can } from '../permissions';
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

const ZIP = [0x50, 0x4b, 0x03, 0x04];
const OLD_OFFICE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const ANY = undefined;

/** How the content of each type begins. The new Office types are all ZIP, and so is any other ZIP. */
const SIGNATURES: Record<AttachmentMimeType, (number | undefined)[]> = {
  'image/jpeg': [0xff, 0xd8, 0xff],
  'image/png': [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  // `RIFF`, the size, `WEBP`
  'image/webp': [0x52, 0x49, 0x46, 0x46, ANY, ANY, ANY, ANY, 0x57, 0x45, 0x42, 0x50],
  // `%PDF-`
  'application/pdf': [0x25, 0x50, 0x44, 0x46, 0x2d],
  'application/msword': OLD_OFFICE,
  'application/vnd.ms-excel': OLD_OFFICE,
  'application/vnd.ms-powerpoint': OLD_OFFICE,
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ZIP,
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ZIP,
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': ZIP,
};
const LONGEST_SIGNATURE = Math.max(...Object.values(SIGNATURES).map(({ length }) => length));

/** What the file is, when its content and the end of its name agree on it. */
function typeOf(fileName: string, start: Uint8Array): AttachmentMimeType | undefined {
  const mimeType = fileTypeOfName(fileName)?.mimeType;
  return mimeType &&
    SIGNATURES[mimeType].every((byte, index) => byte === ANY || byte === start[index])
    ? mimeType
    : undefined;
}

/** Reads the first bytes of a stream, and gives them back with a stream that still has all of it. */
async function lookAhead(content: ReadableStream<Uint8Array>, length: number) {
  const reader = content.getReader();
  const start: number[] = [];
  const chunks: Uint8Array[] = [];
  while (start.length < length) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    chunks.push(value);
    start.push(...value.subarray(0, length - start.length));
  }
  const whole = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const seen = chunks.shift();
      const { done, value } = seen ? { done: false, value: seen } : await reader.read();
      if (done || !value) {
        controller.close();
      } else {
        controller.enqueue(value);
      }
    },
    cancel: (reason) => reader.cancel(reason),
  });
  return { start: Uint8Array.from(start), whole };
}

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
  const { start, whole } = await lookAhead(content, LONGEST_SIGNATURE);
  const mimeType = typeOf(fileName, start);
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
        folders: [DRIVE_FOLDER, String(Number(thaiToday().slice(0, 4)) + 543)],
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
    // Nothing but the deletion of its Task takes out a file that is on its way.
    return isStored ? { attachment: { id, ...values } } : { refusal: 'TASK_NOT_FOUND' };
  } catch (error) {
    if (error instanceof DriveUnavailable) {
      return { refusal: 'DRIVE_UNAVAILABLE' };
    }
    throw error;
  }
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
    if (error instanceof DriveUnavailable) {
      return { refusal: 'DRIVE_UNAVAILABLE' };
    }
    throw error;
  }
}
