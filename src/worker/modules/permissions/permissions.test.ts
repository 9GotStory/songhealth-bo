import type { Role } from '@shared/schemas/staff';
import type { TaskStatus } from '@shared/schemas/tasks';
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
  ['reading the whole audit_log', (actor: Actor) => can(actor, 'read', { type: 'audit_log' })],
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

describe.each([
  [
    'reading the history of tasks',
    (actor: Actor) => can(actor, 'readOfTasks', { type: 'audit_log' }),
  ],
  [
    'reading the name of everyone who ever worked here',
    (actor: Actor) => can(actor, 'readEveryName', { type: 'staff' }),
  ],
])('%s', (_what, isAllowed) => {
  it.each([
    ['a schedule manager', as('schedule_manager')],
    ['an admin', as('admin')],
    ['a schedule manager who is also an admin', as('admin', 'schedule_manager')],
  ])('is allowed for %s', (_name, actor) => {
    expect(isAllowed(actor)).toBe(true);
  });

  it('is refused for someone without a Role Grant', () => {
    expect(isAllowed(as())).toBe(false);
  });
});

describe('reading the drafts of every Staff', () => {
  const isAllowed = (actor: Actor) => can(actor, 'readEveryDraft', { type: 'schedule' });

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

describe.each([
  ['editing a task', 'edit'],
  ['confirming, cancelling and restoring a task', 'changeStatus'],
  ['attaching a file to a task', 'attach'],
] as const)('%s', (_what, action) => {
  const isAllowed = (actor: Actor, creatorId: number | null) =>
    can(actor, action, { type: 'task', creatorId, status: 'confirmed' });
  const [mine, ofSomeoneElse, imported] = [1, 2, null];

  it('is allowed for its creator, with or without a Role Grant', () => {
    expect(isAllowed(as(), mine)).toBe(true);
    expect(isAllowed(as('admin'), mine)).toBe(true);
  });

  it.each([
    ['of someone else', ofSomeoneElse],
    ['that was imported', imported],
  ])('is allowed for a schedule manager alone when it is one %s', (_whose, creatorId) => {
    expect(isAllowed(as('schedule_manager'), creatorId)).toBe(true);
    expect(isAllowed(as('admin', 'schedule_manager'), creatorId)).toBe(true);
    expect(isAllowed(as(), creatorId)).toBe(false);
    expect(isAllowed(as('admin'), creatorId)).toBe(false);
  });
});

describe('deleting a task', () => {
  const isAllowed = (actor: Actor, creatorId: number | null, status: TaskStatus) =>
    can(actor, 'delete', { type: 'task', creatorId, status });
  const [mine, ofSomeoneElse, imported] = [1, 2, null];
  const everConfirmed = ['confirmed', 'cancelled'] as const;

  it('is allowed for its creator while it is a draft, and never again once confirmed', () => {
    for (const actor of [as(), as('admin')]) {
      expect(isAllowed(actor, mine, 'draft')).toBe(true);
      for (const status of everConfirmed) {
        expect(isAllowed(actor, mine, status)).toBe(false);
      }
    }
  });

  it.each(['draft', ...everConfirmed] as const)(
    'is allowed for a schedule manager whoever created it, when it is %s',
    (status) => {
      for (const creatorId of [mine, ofSomeoneElse, imported]) {
        expect(isAllowed(as('schedule_manager'), creatorId, status)).toBe(true);
        expect(isAllowed(as('admin', 'schedule_manager'), creatorId, status)).toBe(true);
      }
    },
  );

  it.each(['draft', ...everConfirmed] as const)(
    'is refused for everyone else, when it is %s',
    (status) => {
      for (const creatorId of [ofSomeoneElse, imported]) {
        expect(isAllowed(as(), creatorId, status)).toBe(false);
        expect(isAllowed(as('admin'), creatorId, status)).toBe(false);
      }
    },
  );
});

describe('taking a file out of a task', () => {
  const [me, someoneElse, imported] = [1, 2, null];
  const isAllowed = (actor: Actor, uploaderId: number, creatorId: number | null) =>
    can(actor, 'remove', { type: 'attachment', uploaderId, creatorId });

  it('is allowed for whoever attached it to a task of their own', () => {
    expect(isAllowed(as(), me, me)).toBe(true);
    expect(isAllowed(as('admin'), me, me)).toBe(true);
  });

  it.each([
    ['someone else attached to a task of theirs', someoneElse, me],
    ['they attached to a task of someone else', me, someoneElse],
    ['they attached to an Imported Task', me, imported],
    ['has nothing to do with them', someoneElse, someoneElse],
  ])(
    'is allowed for a schedule manager alone when it is one that %s',
    (_which, uploaderId, creatorId) => {
      expect(isAllowed(as('schedule_manager'), uploaderId, creatorId)).toBe(true);
      expect(isAllowed(as('admin', 'schedule_manager'), uploaderId, creatorId)).toBe(true);
      expect(isAllowed(as(), uploaderId, creatorId)).toBe(false);
      expect(isAllowed(as('admin'), uploaderId, creatorId)).toBe(false);
    },
  );
});
