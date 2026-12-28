import type { LineSignInResponse } from '@shared/schemas/auth';
import type { Context } from 'hono';
import type { AppEnv } from '../../lib/app-env';
import { findActiveStaff } from '../staff';
import { findLineBinding } from './repository';
import { startSession } from './session';

/** Signs in the Staff bound to a LINE account that LINE has verified, or tells why there is none. */
export async function signInWithLineAccount(
  c: Context<AppEnv>,
  lineUserId: string,
): Promise<LineSignInResponse> {
  const binding = await findLineBinding(c.env.DB, lineUserId);
  if (binding?.status === 'pending') {
    return { outcome: 'pending' };
  }
  if (binding?.status === 'rejected') {
    return { outcome: 'rejected', note: binding.note };
  }
  // A withdrawn or revoked one leaves the account free to ask again, as if it never had.
  if (binding?.status !== 'approved' || binding.staffId === null) {
    return { outcome: 'unbound' };
  }

  const staff = await findActiveStaff(c.env.DB, binding.staffId);
  if (!staff) {
    return { outcome: 'inactive' };
  }
  const isStillBound = await startSession(c, staff.id, lineUserId);
  return isStillBound ? { outcome: 'signed-in', staff } : { outcome: 'unbound' };
}
