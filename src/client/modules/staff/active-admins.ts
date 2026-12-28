import type { StaffListEntry } from '@shared/schemas/staff';

/** Whoever no longer works here cannot sign in, so they do not count. */
export const activeAdmins = (staff: StaffListEntry[]) =>
  staff.filter(({ status, roles }) => status === 'active' && roles.includes('admin'));

/** Ends the question before a change that takes away the second last admin. */
export const LEAVES_ONE_ADMIN = 'หลังจากนี้จะเหลือ admin คนเดียว';
