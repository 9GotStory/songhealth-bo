import type { Approval, LineBindingRecord, Review } from '@shared/schemas/auth';
import { findActiveStaff } from '../staff';
import {
  findApprovedBinding,
  findBindingRecord,
  saveApproval,
  saveEnd,
  type ReviewedBinding,
} from './repository';

export type ReviewRefusal =
  | 'LINE_BINDING_NOT_FOUND'
  | 'LINE_BINDING_CHANGED'
  | 'STAFF_MISMATCH'
  | 'STAFF_UNAVAILABLE'
  | 'CHANGED_MEANWHILE';

type ReviewResult = { binding: LineBindingRecord } | { refusal: ReviewRefusal };

const review = (
  before: LineBindingRecord,
  status: 'approved' | 'rejected' | 'revoked',
  note: string,
  reviewedBy: number,
): ReviewedBinding => ({
  before,
  after: { ...before, status, note, reviewedBy, reviewedAt: new Date().toISOString() },
});

/** Binds the account that sent the request to a Staff, in place of the one they had. */
export async function approveRequest(
  db: D1Database,
  id: number,
  { staffId, replaces, note }: Approval,
  actorStaffId: number,
): Promise<ReviewResult> {
  const request = await findBindingRecord(db, id);
  if (!request) {
    return { refusal: 'LINE_BINDING_NOT_FOUND' };
  }
  if (request.status !== 'pending') {
    return { refusal: 'LINE_BINDING_CHANGED' };
  }
  if (request.staffId !== null && request.staffId !== staffId) {
    return { refusal: 'STAFF_MISMATCH' };
  }
  // Someone who leaves right after this is kept out by every sign-in and every request.
  if (!(await findActiveStaff(db, staffId))) {
    return { refusal: 'STAFF_UNAVAILABLE' };
  }

  const { before, after } = review(request, 'approved', note, actorStaffId);
  const approved = { before, after: { ...after, staffId } };
  const current = await findApprovedBinding(db, staffId);
  if ((current?.id ?? null) !== replaces) {
    return { refusal: 'CHANGED_MEANWHILE' };
  }
  const replaced = current && review(current, 'revoked', '', actorStaffId);
  if (await saveApproval(db, approved, replaced)) {
    return { binding: approved.after };
  }
  // The write itself refuses. This looks afterwards for the reason to give.
  const stillWaits = (await findBindingRecord(db, id))?.status === 'pending';
  return { refusal: stillWaits ? 'CHANGED_MEANWHILE' : 'LINE_BINDING_CHANGED' };
}

/** Rejects a request that waits, or revokes a LINE Binding that is in force. */
export async function endBinding(
  db: D1Database,
  action: 'reject' | 'revoke',
  id: number,
  { note }: Review,
  actorStaffId: number,
): Promise<ReviewResult> {
  const binding = await findBindingRecord(db, id);
  if (!binding) {
    return { refusal: 'LINE_BINDING_NOT_FOUND' };
  }
  const [from, to] =
    action === 'reject' ? (['pending', 'rejected'] as const) : (['approved', 'revoked'] as const);
  const ended = review(binding, to, note, actorStaffId);
  return binding.status === from && (await saveEnd(db, action, ended))
    ? { binding: ended.after }
    : { refusal: 'LINE_BINDING_CHANGED' };
}
