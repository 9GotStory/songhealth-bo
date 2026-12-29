import type { Role } from '@shared/schemas/staff';
import { describe, expect, it } from 'vitest';
import { can } from '.';

type Actor = Parameters<typeof can>[0];

const as = (...roles: Role[]): Actor => ({ id: 1, roles });

// One group for each row of the permission table (ADR 0010).
describe.each([
  ['managing a staff', (actor: Actor) => can(actor, 'manage', { type: 'staff' })],
  ['managing a line_binding', (actor: Actor) => can(actor, 'manage', { type: 'line_binding' })],
  ['managing a role_grant', (actor: Actor) => can(actor, 'manage', { type: 'role_grant' })],
  ['managing a department', (actor: Actor) => can(actor, 'manage', { type: 'department' })],
  [
    'managing an employment_type',
    (actor: Actor) => can(actor, 'manage', { type: 'employment_type' }),
  ],
  ['reading the audit_log', (actor: Actor) => can(actor, 'read', { type: 'audit_log' })],
])('%s', (_what, isAllowed) => {
  it.each([
    ['an admin', as('admin')],
    ['an admin who also manages the schedule', as('admin', 'schedule_manager')],
  ])('is allowed for %s', (_name, actor) => {
    expect(isAllowed(actor)).toBe(true);
  });

  it.each([
    ['someone without a Role Grant', as()],
    ['a schedule manager', as('schedule_manager')],
  ])('is refused for %s', (_name, actor) => {
    expect(isAllowed(actor)).toBe(false);
  });
});

describe('reading the drafts of every Staff', () => {
  const isAllowed = (actor: Actor) => can(actor, 'readEveryDraft', { type: 'task' });

  it.each([
    ['a schedule manager', as('schedule_manager')],
    ['a schedule manager who is also an admin', as('admin', 'schedule_manager')],
  ])('is allowed for %s', (_name, actor) => {
    expect(isAllowed(actor)).toBe(true);
  });

  it.each([
    ['someone without a Role Grant', as()],
    ['an admin', as('admin')],
  ])('is refused for %s', (_name, actor) => {
    expect(isAllowed(actor)).toBe(false);
  });
});
