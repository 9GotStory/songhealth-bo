import type { StaffListEntry } from '@shared/schemas/staff';
import { ApiError, failureAdvice } from '@/lib/api';

/** Whoever no longer works here cannot sign in, so they do not count. */
export const activeAdmins = (staff: StaffListEntry[]) =>
  staff.filter(({ status, roles }) => status === 'active' && roles.includes('admin'));

/** Ends the question before a change that takes away the second last admin. */
export const LEAVES_ONE_ADMIN = 'หลังจากนี้จะเหลือ admin คนเดียว';

const FIRST_GIVE_ANOTHER = 'ให้สิทธิ์ admin กับบุคลากรอีกคนก่อน';

/** Stands where the button for `action` would. */
export const lastAdminReason = (action: string) =>
  `คนนี้เป็น admin คนเดียว จึง${action}ไม่ได้ ${FIRST_GIVE_ANOTHER}`;

export const isLastAdminRefusal = (error: unknown) =>
  error instanceof ApiError && error.code === 'LAST_ADMIN';

/** `failureAdvice` for a change that the last admin is kept from. */
export const adminChangeAdvice = (error: unknown) =>
  isLastAdminRefusal(error)
    ? `คนนี้เป็น admin คนเดียวที่เหลือ ${FIRST_GIVE_ANOTHER}`
    : failureAdvice(error);
