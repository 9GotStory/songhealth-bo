import { ATTACHMENT_LINK_MS, kindOfMimeType } from '@shared/schemas/attachments';
import type { StaffIdentity } from '@shared/schemas/staff';
import { hashToken, newToken } from '../../lib/token';
import { findStaffOfSession } from '../auth';
import {
  findToOpen,
  openInDrive,
  type DriveRefusal,
  type FindRefusal,
  type OpenedAttachment,
} from './attachments';
import { addAttachmentLink, findAttachmentLink } from './repository';

/**
 * Makes a link that opens one file without a session, for a browser that has none. Drive is asked for
 * the file first, so that whoever leaves the page for the link finds a file there.
 */
export async function makeAttachmentLink(
  env: Cloudflare.Env,
  taskId: number,
  id: number,
  { staff, sessionHash }: { staff: StaffIdentity; sessionHash: string },
): Promise<
  | { token: string }
  | { refusal: FindRefusal | DriveRefusal | 'ATTACHMENT_IS_PICTURE' | 'UNAUTHENTICATED' }
> {
  const result = await findToOpen(env.DB, taskId, id, staff);
  if ('refusal' in result) {
    return result;
  }
  if (kindOfMimeType(result.found.mimeType) === 'image') {
    return { refusal: 'ATTACHMENT_IS_PICTURE' };
  }
  const opened = await openInDrive(env, result.found);
  if ('refusal' in opened) {
    return opened;
  }
  await opened.content.cancel();

  const token = newToken();
  const now = new Date();
  const link = {
    tokenHash: await hashToken(token),
    sessionHash,
    attachmentId: id,
    expiresAt: new Date(now.getTime() + ATTACHMENT_LINK_MS),
  };
  try {
    return (await addAttachmentLink(env.DB, link, now))
      ? { token }
      : { refusal: 'ATTACHMENT_NOT_FOUND' };
  } catch (error) {
    // The database takes no link of a session that ended while Drive answered.
    if (await findStaffOfSession(env.DB, sessionHash)) {
      throw error;
    }
    return { refusal: 'UNAUTHENTICATED' };
  }
}

/**
 * Opens the file of a link as whoever asked for the link, so it ends with their session and with their
 * right to see the Task. `ended` does not tell why, or whether there ever was such a link.
 */
export async function openAttachmentLink(
  env: Cloudflare.Env,
  token: string,
): Promise<OpenedAttachment | { failure: 'ended' | 'unavailable' }> {
  const link = await findAttachmentLink(env.DB, await hashToken(token), new Date());
  const staff = link && (await findStaffOfSession(env.DB, link.sessionHash));
  if (!staff) {
    return { failure: 'ended' };
  }
  const result = await findToOpen(env.DB, link.taskId, link.attachmentId, staff);
  if ('refusal' in result) {
    return { failure: 'ended' };
  }
  const opened = await openInDrive(env, result.found);
  return 'refusal' in opened ? { failure: 'unavailable' } : opened;
}
