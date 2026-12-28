import type { NewBindingRequest } from '@shared/schemas/auth';
import type { LineAccount } from '../../lib/line';
import { findStaffIdByCode } from '../staff';
import { addBindingRequest, findRequestObstacles } from './repository';

export type BindingRequestRefusal =
  | 'LINE_ACCOUNT_BOUND'
  | 'BINDING_REQUEST_PENDING'
  | 'TOO_MANY_BINDING_REQUESTS'
  | 'CHANGED_MEANWHILE';

/**
 * Keeps a Binding Request for an admin to review, and returns `null`, or tells why it did not. Every
 * reason is about the LINE account itself. That the code matches no one is never a reason, and is kept
 * for the admin alone, so an outsider cannot find out which codes exist.
 */
export async function sendBindingRequest(
  db: D1Database,
  account: LineAccount,
  { staffCode, requestId }: Pick<NewBindingRequest, 'staffCode' | 'requestId'>,
): Promise<BindingRequestRefusal | null> {
  const now = new Date();
  const staffId = await findStaffIdByCode(db, staffCode);
  const request = { staffId, staffCode, account, requestId, requestedAt: now };
  if (await addBindingRequest(db, request)) {
    return null;
  }

  // The write itself refuses. This looks afterwards for the reason to give.
  const obstacles = await findRequestObstacles(db, account.userId, requestId, now);
  if (obstacles.isRepeat) {
    return null;
  }
  if (obstacles.isBound) {
    return 'LINE_ACCOUNT_BOUND';
  }
  if (obstacles.isWaiting) {
    return 'BINDING_REQUEST_PENDING';
  }
  return obstacles.isOverLimit ? 'TOO_MANY_BINDING_REQUESTS' : 'CHANGED_MEANWHILE';
}
