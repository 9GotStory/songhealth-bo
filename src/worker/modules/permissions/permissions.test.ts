import type { Role } from '@shared/schemas/staff';
import { describe, expect, it } from 'vitest';
import { can } from '.';

const as = (...roles: Role[]) => ({ id: 1, roles });

// One group for each row of the permission table (ADR 0010).
describe.each(['staff', 'role_grant', 'department', 'employment_type'] as const)(
  'managing a %s',
  (type) => {
    it.each([
      ['an admin', as('admin')],
      ['an admin who also manages the schedule', as('admin', 'schedule_manager')],
    ])('is allowed for %s', (_name, actor) => {
      expect(can(actor, 'manage', { type })).toBe(true);
    });

    it.each([
      ['someone without a Role Grant', as()],
      ['a schedule manager', as('schedule_manager')],
    ])('is refused for %s', (_name, actor) => {
      expect(can(actor, 'manage', { type })).toBe(false);
    });
  },
);
