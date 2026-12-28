import type { Role } from '@shared/schemas/staff';

/** What the screen calls each Role Grant. */
export const ROLE_LABELS: Record<Role, string> = {
  admin: 'admin',
  schedule_manager: 'ผู้ดูแลตารางงาน',
};

/** The Role Grant itself, to follow a verb such as `ให้`. */
export const GRANT_NAMES: Record<Role, string> = {
  admin: 'สิทธิ์ admin',
  schedule_manager: 'สิทธิ์ผู้ดูแลตารางงาน',
};
