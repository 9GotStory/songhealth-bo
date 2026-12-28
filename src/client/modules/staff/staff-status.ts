import type { StaffStatus } from '@shared/schemas/staff';

/** What the screen calls each status. */
export const STATUS_LABELS: Record<StaffStatus, string> = {
  active: 'ปฏิบัติงานอยู่',
  inactive: 'ไม่ปฏิบัติงาน',
};
