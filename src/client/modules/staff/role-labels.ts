import type { Role } from '@shared/schemas/staff';

/** What the screen calls each Role Grant. */
export const ROLE_LABELS: Record<Role, string> = {
  admin: 'admin',
  schedule_manager: 'ผู้ดูแลตารางงาน',
};
